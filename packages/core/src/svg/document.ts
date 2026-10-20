/**
 * Headless SVG document model: sanitized source, root geometry, path records,
 * and the parsed xmldom document.
 *
 * Path coordinates remain in their element-local space; `ctm` maps them to the
 * root viewBox user space. No rendering, rasterization, or deformation happens
 * here.
 */

import type { Document, Element, Node } from '@xmldom/xmldom';

import type { AffineMatrix } from '../geometry/affine.js';
import {
  parsePathData,
  type NormalizedPath,
} from '../geometry/pathData.js';
import type { Warning } from '../types.js';
import { getCtmToRoot } from './ctm.js';
import { SvgImportError } from './errors.js';
import {
  sanitizeSvgText,
  type SvgLimits,
} from './sanitize.js';
import {
  parseSvgLength,
  parseViewBox,
  type ViewBox,
} from './units.js';
import {
  allElements,
  elementName,
  isElement,
  parseXmlDocument,
} from './xml.js';

export type FillRule = 'nonzero' | 'evenodd';

export interface PathElementRecord {
  /** The source `<path>` element inside the parsed document. */
  element: Element;
  /** Exact source `d` attribute (empty paths are skipped with a warning). */
  originalPathData: string;
  /** Absolute M/L/C/Q/Z model in the path's local user space (task 02). */
  path: NormalizedPath;
  /** Effective inherited fill rule. */
  fillRule: FillRule;
  /** Transform from path-local coordinates to root viewBox coordinates. */
  ctm: AffineMatrix;
}

export interface ParsedSvg {
  /** Sanitized SVG serialized as XML. This is the safe original text. */
  svgText: string;
  /** Parsed xmldom document (safe content, unsupported elements preserved). */
  document: Document;
  /** Root `<svg>` element. */
  root: Element;
  /** Root viewBox, or `null` when missing/invalid. Negative origins are kept. */
  viewBox: ViewBox | null;
  /** Root width in user units when resolvable (unitless, px, or absolute). */
  width: number | null;
  /** Root height in user units when resolvable (unitless, px, or absolute). */
  height: number | null;
  /** All `<path>` elements in document order with valid, non-empty `d` data. */
  paths: PathElementRecord[];
  warnings: Warning[];
}

export interface ParseSvgOptions {
  limits?: SvgLimits;
}

const UNSUPPORTED_ELEMENT_KINDS: Readonly<Record<string, string>> = {
  text: 'text',
  tspan: 'text',
  textpath: 'text',
  image: 'image',
  filter: 'filter',
  mask: 'mask',
  clippath: 'clip-path',
  use: 'use',
  foreignobject: 'foreignObject',
};

const UNSUPPORTED_MESSAGES: Readonly<Record<string, string>> = {
  text: 'Unsupported SVG <text> content is preserved but will not be deformed.',
  image: 'Unsupported SVG <image> content is preserved but will not be deformed.',
  filter: 'Unsupported SVG filter content is preserved but is not applied during deformation.',
  mask: 'Unsupported SVG mask content is preserved but is not applied during deformation.',
  'clip-path':
    'Unsupported SVG clip-path content is preserved but is not applied during deformation.',
  use: 'Unsupported SVG <use> content is preserved but will not be deformed.',
  foreignObject:
    'Unsupported <foreignObject> content is preserved after sanitization but will not be deformed.',
};

function readStyleProperty(element: Element, property: string): string | null {
  const style = element.getAttribute('style');
  if (style === null || style.trim() === '') return null;

  for (const declaration of style.split(';')) {
    const separator = declaration.indexOf(':');
    if (separator < 0) continue;
    const name = declaration.slice(0, separator).trim().toLowerCase();
    if (name !== property) continue;
    const value = declaration
      .slice(separator + 1)
      .replace(/!important\s*$/i, '')
      .trim();
    return value;
  }

  return null;
}

interface ResolvedFillRule {
  fillRule: FillRule;
  invalidValue?: string;
}

function resolveFillRule(element: Element, root: Element): ResolvedFillRule {
  let current: Node | null = element;
  let invalidValue: string | undefined;

  while (current !== null) {
    if (isElement(current)) {
      const raw =
        readStyleProperty(current, 'fill-rule') ?? current.getAttribute('fill-rule');

      if (raw !== null) {
        const value = raw.trim().toLowerCase();
        if (value === 'nonzero' || value === 'evenodd') {
          return { fillRule: value };
        }
        if (invalidValue === undefined) invalidValue = raw;
      }

      if (current === root) break;
    }
    current = current.parentNode;
  }

  return invalidValue === undefined ? { fillRule: 'nonzero' } : { fillRule: 'nonzero', invalidValue };
}

function collectUnsupportedWarnings(root: Element): Warning[] {
  const warnings: Warning[] = [];
  const seenKinds = new Set<string>();

  const note = (kind: string): void => {
    if (seenKinds.has(kind)) return;
    seenKinds.add(kind);
    warnings.push({
      code: 'unsupported-content',
      message: UNSUPPORTED_MESSAGES[kind] ?? `Unsupported SVG ${kind} content is preserved.`,
      severity: 'warning',
    });
  };

  for (const element of allElements(root)) {
    const elementKind = UNSUPPORTED_ELEMENT_KINDS[elementName(element)];
    if (elementKind !== undefined) note(elementKind);

    for (const attribute of Array.from(element.attributes)) {
      const localName = (attribute.localName ?? attribute.name).toLowerCase();
      if (localName === 'filter') note('filter');
      else if (localName === 'mask') note('mask');
      else if (localName === 'clip-path') note('clip-path');
    }
  }

  return warnings;
}

/**
 * Parse and sanitize an SVG string into the headless document model.
 *
 * The sanitizer runs first, so the returned document and `svgText` never contain
 * scripts, event handlers, JavaScript URLs, external references, or external
 * CSS resources. Unsupported safe content stays in the document and produces
 * one warning per unsupported kind.
 */
export function parseSvg(svgText: string, options: ParseSvgOptions = {}): ParsedSvg {
  const sanitized = sanitizeSvgText(svgText, options.limits);
  const document = parseXmlDocument(sanitized.svgText);
  const root = document.documentElement;

  if (!root || elementName(root) !== 'svg') {
    throw new SvgImportError(
      'not-svg',
      `Expected an <svg> root element but found ${root ? `<${root.nodeName}>` : 'no element'}. Provide an SVG document with an <svg> root.`,
    );
  }

  const warnings: Warning[] = [...sanitized.warnings];
  const rawViewBox = root.getAttribute('viewBox');
  const viewBox = parseViewBox(rawViewBox);

  if (rawViewBox !== null && rawViewBox.trim() !== '' && viewBox === null) {
    warnings.push({
      code: 'invalid-viewbox',
      message: `Invalid root viewBox "${rawViewBox}". Expected four finite numbers with positive width and height; root coordinates will fall back to user units.`,
      severity: 'warning',
    });
  }

  warnings.push(...collectUnsupportedWarnings(root));

  const paths: PathElementRecord[] = [];
  const invalidFillRuleValues = new Set<string>();
  let pathIndex = 0;

  for (const element of allElements(root)) {
    if (elementName(element) !== 'path') continue;
    pathIndex += 1;

    const originalPathData = element.getAttribute('d') ?? '';
    if (originalPathData.trim() === '') {
      warnings.push({
        code: 'path-missing-data',
        message: `Path ${pathIndex} has no "d" data and was skipped.`,
        severity: 'warning',
      });
      continue;
    }

    let path: NormalizedPath;
    try {
      path = parsePathData(originalPathData);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      warnings.push({
        code: 'invalid-path-data',
        message: `Path ${pathIndex} has invalid "d" data and was skipped: ${message}`,
        severity: 'warning',
      });
      continue;
    }

    const resolvedFillRule = resolveFillRule(element, root);
    if (
      resolvedFillRule.invalidValue !== undefined &&
      !invalidFillRuleValues.has(resolvedFillRule.invalidValue)
    ) {
      invalidFillRuleValues.add(resolvedFillRule.invalidValue);
      warnings.push({
        code: 'invalid-fill-rule',
        message: `Invalid fill-rule "${resolvedFillRule.invalidValue}" was ignored; the inherited/default nonzero rule is used.`,
        severity: 'warning',
      });
    }

    paths.push({
      element,
      originalPathData,
      path,
      fillRule: resolvedFillRule.fillRule,
      ctm: getCtmToRoot(element, root),
    });
  }

  return {
    svgText: sanitized.svgText,
    document,
    root,
    viewBox,
    width: parseSvgLength(root.getAttribute('width')),
    height: parseSvgLength(root.getAttribute('height')),
    paths,
    warnings,
  };
}
