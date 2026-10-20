/**
 * SVG sanitization for untrusted input.
 *
 * The sanitizer never fetches, resolves, or evaluates anything. It parses the
 * XML, removes active content and external-resource references, serializes the
 * result, and reports every non-trivial removal as a warning. Safe presentation
 * attributes, styles, comments, and unsupported-but-inert elements are kept.
 */

import type { Element } from '@xmldom/xmldom';

import type { Warning } from '../types.js';
import { SvgImportError } from './errors.js';
import {
  elementName,
  isElement,
  parseXmlDocument,
  removeNode,
  serializeXmlDocument,
} from './xml.js';

export interface SvgLimits {
  /** Maximum UTF-8 byte length of the input SVG text. Default 10 MiB. */
  maxBytes?: number;
  /** Maximum number of `<path>` elements. Default 10,000. */
  maxPaths?: number;
  /** Maximum number of elements (including the root). Default 200,000. */
  maxElements?: number;
}

export interface ResolvedSvgLimits {
  maxBytes: number;
  maxPaths: number;
  maxElements: number;
}

export interface SanitizeResult {
  /** Sanitized SVG serialized as well-formed XML. */
  svgText: string;
  warnings: Warning[];
}

export const DEFAULT_SVG_LIMITS: ResolvedSvgLimits = {
  maxBytes: 10 * 1024 * 1024,
  maxPaths: 10_000,
  maxElements: 200_000,
};

/**
 * Elements that can execute or load external content when they appear inside
 * `<foreignObject>` (usually in the XHTML namespace). Inert foreign content is
 * preserved; these are removed with a warning.
 */
const EXECUTABLE_FOREIGN_ELEMENTS = new Set([
  'script',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'link',
  'meta',
  'base',
  'form',
  'input',
  'button',
  'select',
  'option',
  'textarea',
  'audio',
  'video',
  'source',
  'track',
]);

const CSS_IMPORT_PATTERN = /@import\b[^;]*(?:;|$)/gi;
const CSS_URL_SOURCE = 'url\\s*\\(\\s*(?:"([^"]*)"|\'([^\']*)\'|([^)]*))\\s*\\)';
const CSS_URL_PATTERN = new RegExp(CSS_URL_SOURCE, 'gi');
const COMMENT_PATTERN = /\/\*[\s\S]*?\*\//g;

interface SanitizeState {
  warnings: Warning[];
  limits: ResolvedSvgLimits;
  pathCount: number;
  elementCount: number;
}

function resolveLimits(limits: SvgLimits | undefined): ResolvedSvgLimits {
  const resolved = { ...DEFAULT_SVG_LIMITS };
  const maxBytes = limits?.maxBytes;
  const maxPaths = limits?.maxPaths;
  const maxElements = limits?.maxElements;

  if (maxBytes !== undefined && Number.isFinite(maxBytes) && maxBytes >= 0) {
    resolved.maxBytes = maxBytes;
  }
  if (maxPaths !== undefined && Number.isFinite(maxPaths) && maxPaths >= 0) {
    resolved.maxPaths = maxPaths;
  }
  if (maxElements !== undefined && Number.isFinite(maxElements) && maxElements >= 0) {
    resolved.maxElements = maxElements;
  }

  return resolved;
}

function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (const character of text) {
    const codePoint = character.codePointAt(0) as number;
    if (codePoint <= 0x7f) bytes += 1;
    else if (codePoint <= 0x7ff) bytes += 2;
    else if (codePoint <= 0xffff) bytes += 3;
    else bytes += 4;
  }
  return bytes;
}

function warn(state: SanitizeState, code: string, message: string): void {
  state.warnings.push({ code, message, severity: 'warning' });
}

function warningTarget(element: Element): string {
  const id = element.getAttribute('id');
  return id === null || id === ''
    ? `<${element.nodeName}>`
    : `<${element.nodeName} id="${id}">`;
}

function compactForSchemeCheck(value: string): string {
  return value.replace(/[\u0000-\u0020\u007f-\u009f]/g, '').toLowerCase();
}

function isJavascriptUrl(value: string): boolean {
  return /^(?:javascript|vbscript):/.test(compactForSchemeCheck(value));
}

function isEventHandlerName(name: string): boolean {
  return /^on[a-z]/i.test(name);
}

function isReferenceAttribute(qualifiedName: string, localName: string): boolean {
  return (
    localName === 'href' ||
    localName === 'src' ||
    localName === 'srcset' ||
    qualifiedName.endsWith(':href')
  );
}

function isSafeInternalReference(value: string): boolean {
  const trimmed = value.trim();
  return trimmed === '' || trimmed.startsWith('#');
}

interface CssSanitizeResult {
  css: string;
  changed: boolean;
  hadImport: boolean;
  hadExternalUrl: boolean;
  blanked: boolean;
}

interface CommentMask {
  masked: string;
  restore(css: string): string;
}

function maskCssComments(css: string): CommentMask {
  const comments: string[] = [];
  const masked = css.replace(COMMENT_PATTERN, (comment) => {
    comments.push(comment);
    return `\u0000${comments.length - 1}\u0000`;
  });

  return {
    masked,
    restore(value: string): string {
      return value.replace(/\u0000(\d+)\u0000/g, (match, index: string) => {
        return comments[Number(index)] ?? match;
      });
    },
  };
}

function decodeCssEscapes(css: string): string {
  return css.replace(
    /\\([0-9a-fA-F]{1,6})(?:\s)?|\\([\s\S])/g,
    (_match, hex: string | undefined, literal: string | undefined) => {
      if (hex !== undefined) {
        const codePoint = Number.parseInt(hex, 16);
        if (Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff) {
          return String.fromCodePoint(codePoint);
        }
        return '\uFFFD';
      }
      return literal ?? '';
    },
  );
}

function hasUnsafeCss(css: string): boolean {
  const normalized = decodeCssEscapes(css).toLowerCase();
  if (/@import\b/.test(normalized)) return true;

  const pattern = new RegExp(CSS_URL_SOURCE, 'gi');
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(normalized)) !== null) {
    const target = (match[1] ?? match[2] ?? match[3] ?? '').trim();
    if (target !== '' && !target.startsWith('#')) return true;
  }

  return false;
}

function sanitizeCssText(input: string): CssSanitizeResult {
  const comments = maskCssComments(input);
  let css = comments.masked;
  let hadImport = false;
  let hadExternalUrl = false;

  css = css.replace(CSS_IMPORT_PATTERN, () => {
    hadImport = true;
    return '';
  });

  css = css.replace(CSS_URL_PATTERN, (match, doubleQuoted, singleQuoted, raw) => {
    const target = String(doubleQuoted ?? singleQuoted ?? raw ?? '').trim();
    if (target === '' || target.startsWith('#')) return match;
    hadExternalUrl = true;
    return 'url(#big-rig-blocked-resource)';
  });

  let blanked = false;
  if (hasUnsafeCss(css)) {
    // Belt-and-braces for escaped/obfuscated CSS syntax. Active CSS cannot be
    // reliably rewritten in that case, so the declaration block/style is
    // emptied rather than risking an external fetch.
    blanked = true;
    hadExternalUrl = true;
    css = '';
  }

  css = comments.restore(css);

  return {
    css,
    changed: css !== input,
    hadImport,
    hadExternalUrl,
    blanked,
  };
}

function sanitizeCss(state: SanitizeState, element: Element, attributeName: string, value: string): string {
  const result = sanitizeCssText(value);
  if (!result.changed) return value;

  if (result.hadImport) {
    warn(
      state,
      'removed-css-import',
      `Removed external CSS @import from ${attributeName} on ${warningTarget(element)}.`,
    );
  }
  if (result.hadExternalUrl) {
    warn(
      state,
      result.blanked ? 'removed-unsafe-css' : 'removed-external-css-url',
      result.blanked
        ? `Removed obfuscated or unsafe CSS from ${attributeName} on ${warningTarget(element)}.`
        : `Replaced external CSS url(...) in ${attributeName} on ${warningTarget(element)} with an inert fragment reference.`,
    );
  }

  return result.css;
}

function sanitizeAttributes(element: Element, state: SanitizeState): void {
  const attributes = Array.from(element.attributes);

  for (const attribute of attributes) {
    const qualifiedName = attribute.name;
    const localName = (attribute.localName ?? qualifiedName).toLowerCase();
    const value = attribute.value;

    if (isEventHandlerName(localName) || isEventHandlerName(qualifiedName)) {
      element.removeAttribute(qualifiedName);
      warn(
        state,
        'removed-event-handler',
        `Removed event-handler attribute "${qualifiedName}" from ${warningTarget(element)}.`,
      );
      continue;
    }

    if (isJavascriptUrl(value)) {
      element.removeAttribute(qualifiedName);
      warn(
        state,
        'removed-javascript-url',
        `Removed javascript:/vbscript: URL from attribute "${qualifiedName}" on ${warningTarget(element)}.`,
      );
      continue;
    }

    if (isReferenceAttribute(qualifiedName.toLowerCase(), localName)) {
      if (isSafeInternalReference(value)) continue;
      element.removeAttribute(qualifiedName);
      warn(
        state,
        'removed-external-reference',
        `Removed external reference in "${qualifiedName}" on ${warningTarget(element)}; only same-document "#id" references are allowed.`,
      );
      continue;
    }

    if (/url\s*\(|@import|\\/i.test(value)) {
      const sanitized = sanitizeCss(state, element, `"${qualifiedName}"`, value);
      if (sanitized !== value) {
        element.setAttribute(qualifiedName, sanitized);
      }
    }
  }
}

function sanitizeStyleElement(element: Element, state: SanitizeState): void {
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType !== 3 && child.nodeType !== 4) continue;
    const original = child.nodeValue ?? '';
    const sanitized = sanitizeCss(state, element, 'style content', original);
    if (sanitized !== original) child.nodeValue = sanitized;
  }
}

function sanitizeElement(
  element: Element,
  state: SanitizeState,
  insideForeignObject: boolean,
): void {
  state.elementCount += 1;
  if (state.elementCount > state.limits.maxElements) {
    throw new SvgImportError(
      'too-many-elements',
      `SVG has more than ${state.limits.maxElements} elements, exceeding the import limit. Reduce the document complexity or raise the limit intentionally.`,
    );
  }

  const name = elementName(element);
  if (name === 'path') {
    state.pathCount += 1;
    if (state.pathCount > state.limits.maxPaths) {
      throw new SvgImportError(
        'too-many-paths',
        `SVG has more than ${state.limits.maxPaths} <path> elements, exceeding the import limit. Reduce the path count or raise the limit intentionally.`,
      );
    }
  }

  sanitizeAttributes(element, state);
  if (name === 'style') sanitizeStyleElement(element, state);

  const childInsideForeignObject = insideForeignObject || name === 'foreignobject';

  for (const child of Array.from(element.childNodes)) {
    if (!isElement(child)) {
      if (child.nodeType === 7) {
        removeNode(child);
        warn(
          state,
          'removed-processing-instruction',
          `Removed XML processing instruction from ${warningTarget(element)}.`,
        );
      }
      continue;
    }

    const childName = elementName(child);

    if (childName === 'script') {
      removeNode(child);
      warn(
        state,
        'removed-script',
        `Removed <script> element from ${warningTarget(element)}.`,
      );
      continue;
    }

    if (childInsideForeignObject && EXECUTABLE_FOREIGN_ELEMENTS.has(childName)) {
      removeNode(child);
      warn(
        state,
        'removed-foreign-object-content',
        `Removed executable/loading <${child.nodeName}> content from <foreignObject> in ${warningTarget(element)}.`,
      );
      continue;
    }

    sanitizeElement(child, state, childInsideForeignObject);
  }
}

/**
 * Sanitize an SVG string without fetching or executing anything.
 *
 * Strips `<script>`, processing instructions, `on*` event handlers,
 * `javascript:`/`vbscript:` URLs, non-fragment `href`/`xlink:href`/`src`
 * references, external CSS `url(...)`/`@import` in `<style>` and style-like
 * attributes, and executable/loading elements inside `<foreignObject>`.
 * Comments, safe presentation attributes, safe CSS, and inert unsupported
 * elements are preserved. Limits are enforced as errors, never silently.
 */
export function sanitizeSvgText(svgText: string, limits?: SvgLimits): SanitizeResult {
  const resolvedLimits = resolveLimits(limits);
  const byteLength = utf8ByteLength(svgText);

  if (byteLength > resolvedLimits.maxBytes) {
    throw new SvgImportError(
      'svg-too-large',
      `SVG is ${byteLength} bytes, exceeding the import limit of ${resolvedLimits.maxBytes} bytes. Reduce the file size or raise the limit intentionally.`,
    );
  }

  const document = parseXmlDocument(svgText);
  const root = document.documentElement;
  if (!root) {
    throw new SvgImportError(
      'not-svg',
      'The SVG document has no root element after parsing. Provide a well-formed <svg> document.',
    );
  }

  const state: SanitizeState = {
    warnings: [],
    limits: resolvedLimits,
    pathCount: 0,
    elementCount: 0,
  };

  if (elementName(root) === 'script') {
    removeNode(root);
    warn(state, 'removed-script', 'Removed <script> root element.');
  } else {
    sanitizeElement(root, state, false);
  }

  if (!document.documentElement) {
    throw new SvgImportError(
      'not-svg',
      'The SVG root element was removed by sanitization because it was active content. Provide an <svg> root instead.',
    );
  }

  return {
    svgText: serializeXmlDocument(document),
    warnings: state.warnings,
  };
}
