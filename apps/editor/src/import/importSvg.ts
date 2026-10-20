import {
  generateMesh,
  hashCanonicalSource,
  parseSvg,
  sanitizeSvgText,
  type ParsedSvg,
  type Warning,
} from '@big-rig/core';
import DOMPurify, { type Config } from 'dompurify';

import type { ImportedArtwork } from '../state/editorState';
import {
  mergeEditorWarnings,
  toEditorWarnings,
  type EditorWarning,
} from '../state/editorWarnings';
import { resolveWorkingViewBox } from './viewBox';

/**
 * DOMPurify is the second boundary. The canonical source has already passed the
 * core sanitizer; this pass additionally guards against browser-parser quirks
 * (mXSS, HTML integration points) before anything reaches the live DOM.
 */
const PURIFY_CONFIG: Config = {
  USE_PROFILES: { svg: true, svgFilters: true },
  ALLOW_DATA_ATTR: false,
  FORBID_TAGS: ['script', 'foreignObject', 'iframe', 'object', 'embed'],
  FORBID_ATTR: ['src', 'srcset'],
  RETURN_TRUSTED_TYPE: false,
};

function now(): number {
  return globalThis.performance.now();
}

function assertSvgFile(file: File): void {
  const nameLooksSvg = /\.svg$/i.test(file.name);
  const typeLooksSvg = file.type === 'image/svg+xml' || file.type === '';
  if (!nameLooksSvg && !typeLooksSvg) {
    throw new Error(
      `"${file.name}" is not an SVG. Choose a file with the .svg extension or the image/svg+xml type.`,
    );
  }
}

/**
 * Apply DOMPurify to the core-sanitized canonical source and re-parse the result
 * to ensure it is still a well-formed SVG document. Nothing is inserted here.
 */
export function purifyCanonicalSvg(canonicalSource: string): string {
  const purified = DOMPurify.sanitize(canonicalSource, PURIFY_CONFIG);
  const cleaned = typeof purified === 'string' ? purified : String(purified);
  const parsed = new DOMParser().parseFromString(cleaned, 'image/svg+xml');
  const parseError = parsed.querySelector('parsererror');
  if (parseError !== null) {
    throw new Error(
      `The SVG could not be prepared for rendering: ${parseError.textContent?.trim() || 'invalid XML after sanitization'}.`,
    );
  }

  const root = parsed.documentElement;
  if (!root || root.localName.toLowerCase() !== 'svg') {
    throw new Error(
      'The sanitized document has no <svg> root element after the second sanitization pass.',
    );
  }

  return cleaned;
}

function viewBoxWarning(message: string): Warning {
  return {
    code: 'derived-viewbox',
    message,
    severity: 'warning',
  };
}

/**
 * Map each parsed path record to its ordinal among all `<path>` elements in
 * document order. Invalid/empty paths are skipped by `parseSvg` but still count,
 * so the mounted DOM (same document order) can be addressed without guessing.
 */
export function collectPathOrdinals(parsed: ParsedSvg): number[] {
  const pathElements: object[] = [];
  const stack = [parsed.root];

  while (stack.length > 0) {
    const element = stack.pop() as (typeof parsed.root);
    if ((element.localName ?? element.nodeName).toLowerCase() === 'path') {
      pathElements.push(element);
    }
    const children = Array.from(element.childNodes);
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index];
      if (child !== undefined && child.nodeType === 1) {
        stack.push(child as typeof parsed.root);
      }
    }
  }

  return parsed.paths.map((record) => pathElements.indexOf(record.element));
}

/**
 * Import one SVG file through the full pipeline:
 *
 *   read → core sanitize (canonical source) → parse/validate → working viewBox →
 *   mesh generation → DOMPurify (second boundary) → validated DOM-safe source.
 *
 * The canonical source is the single source of truth for rendering, meshing, and
 * future hashing. The source string is never rewritten to add a viewBox.
 */
export async function importSvgFile(file: File): Promise<{
  artwork: ImportedArtwork;
  warnings: EditorWarning[];
}> {
  assertSvgFile(file);
  const totalStart = now();

  const text = await file.text();

  const sanitizeStart = now();
  const sanitized = sanitizeSvgText(text);
  const canonicalSource = sanitized.svgText;
  const sanitizeMs = now() - sanitizeStart;

  const parseStart = now();
  if (canonicalSource.trim() === '') {
    throw new Error('The selected file is empty. Import a non-empty SVG document.');
  }
  const parsed = parseSvg(canonicalSource);
  const parseMs = now() - parseStart;

  const decision = resolveWorkingViewBox(parsed);
  const viewBoxWarnings: Warning[] =
    decision.message === null ? [] : [viewBoxWarning(decision.message)];

  // `generateMesh` normally reads the parsed root viewBox for raster bounds. A
  // derived working viewBox is passed through a copy so the canonical source and
  // document model stay untouched.
  const meshInput: ParsedSvg = {
    ...parsed,
    viewBox: decision.workingViewBox,
  };

  const meshStart = now();
  const mesh = generateMesh(meshInput);
  const meshMs = now() - meshStart;

  const purifyStart = now();
  const domSafeSource = purifyCanonicalSvg(canonicalSource);
  const purifyMs = now() - purifyStart;

  const sourceHash = await hashCanonicalSource(canonicalSource);

  const warnings = mergeEditorWarnings(
    toEditorWarnings('sanitize', sanitized.warnings),
    toEditorWarnings('parse', parsed.warnings),
    toEditorWarnings('viewBox', viewBoxWarnings),
    toEditorWarnings('mesh', mesh.warnings),
  );

  return {
    artwork: {
      fileName: file.name,
      canonicalSource,
      sourceHash,
      domSafeSource,
      parsed,
      pathOrdinals: collectPathOrdinals(parsed),
      workingViewBox: decision.workingViewBox,
      preserveAspectRatio: parsed.root.getAttribute('preserveAspectRatio') ?? 'xMidYMid meet',
      viewBoxDecision: decision,
      pathCount: parsed.paths.length,
      mesh,
      meshSource: meshInput,
      timings: {
        sanitizeMs,
        parseMs,
        meshMs,
        purifyMs,
        totalMs: now() - totalStart,
      },
    },
    warnings,
  };
}

export function describeImportError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'SvgImportError') return error.message;
    return error.message;
  }
  return String(error);
}
