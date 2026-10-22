/**
 * Structure-preserving vector export.
 *
 * Export is deliberately a transformation of the sanitized source document, not
 * a re-authoring of it. A deep copy is made, the `d` attribute of each rendered
 * `<path>` is replaced with the task-15 adaptive reconstruction, and everything
 * else — element order, groups, nested `<svg>` elements, transforms, styles,
 * classes, fill/clip rules, filters/masks/clip paths, and unsupported safe
 * content — is left byte-for-byte in the clone. The root `viewBox`, `width`, and
 * `height` are preserved when the deformation stays inside the source viewport;
 * otherwise they expand to the deformed content bounds so export never crops a
 * wider or taller pose.
 *
 * Paths inside definition-only containers (`defs`, `clipPath`, `mask`, `filter`,
 * `pattern`, `marker`, `symbol`, `foreignObject`) are preserved but not deformed:
 * those containers are unsupported content and may be referenced by a `<use>`,
 * filter, mask, or clip path that the exporter must not silently rewrite.
 *
 * The identity fast path returns the sanitized source text exactly. It never
 * rounds, normalizes, or reconstructs supported paths.
 *
 * Export performs its own safety validation on the produced string: the XML
 * must parse, path/subpath counts must match, no active content or external
 * references may appear, no raster `<image>` may be introduced, and path data
 * may not contain `NaN`/`Infinity`. Failures throw {@link SvgExportValidationError}
 * rather than returning an invalid document.
 */

import type { Document, Element } from '@xmldom/xmldom';

import { applyToPoint } from '../geometry/affine.js';
import {
  cubicBoundingBox,
  quadraticBoundingBox,
  type Bounds,
} from '../geometry/bezier.js';
import { parsePathData } from '../geometry/pathData.js';
import type { Vec2 } from '../geometry/point.js';
import type { DeformationField } from '../session/field.js';
import type { Warning } from '../types.js';
import type { ParsedSvg, PathElementRecord } from './document.js';
import { parseSvg } from './document.js';
import {
  computeDeformedPathData,
  RECONSTRUCT_DEFAULT_CURVE_TOLERANCE,
  RECONSTRUCT_DEFAULT_MAX_SUBDIVISION_DEPTH,
  RECONSTRUCT_DEFAULT_PRECISION,
  type ReconstructOptions,
} from './reconstruct.js';
import { parseSvgLength } from './units.js';
import {
  allElements,
  elementName,
  isElement,
  parseXmlDocument,
  serializeXmlDocument,
} from './xml.js';

/** Default decimal places emitted by export path data. */
export const EXPORT_DEFAULT_PRECISION = RECONSTRUCT_DEFAULT_PRECISION;

/** Default curve error tolerance in root viewBox units. */
export const EXPORT_DEFAULT_CURVE_TOLERANCE = RECONSTRUCT_DEFAULT_CURVE_TOLERANCE;

/** Default maximum de Casteljau split depth. */
export const EXPORT_DEFAULT_MAX_SUBDIVISION_DEPTH =
  RECONSTRUCT_DEFAULT_MAX_SUBDIVISION_DEPTH;

/** Options for {@link exportSvg}. */
export interface ExportOptions extends ReconstructOptions {
  /**
   * Preserve unsupported safe content. Default `true`.
   *
   * The export contract never drops unsupported content, so `false` is
   * rejected explicitly instead of silently deleting text/images/filters/masks.
   */
  preserveUnsupported?: boolean;
}

/** Result of a successful export. */
export interface ExportResult {
  /** Complete SVG document text ready to download or write to disk. */
  svg: string;
  /** One warning per unsupported content kind; empty when none is present. */
  warnings: Warning[];
}

/** Stable codes for export validation failures. */
export type SvgExportValidationCode =
  | 'invalid-xml'
  | 'path-count-mismatch'
  | 'subpath-count-mismatch'
  | 'unsafe-content'
  | 'external-reference'
  | 'raster-content-introduced'
  | 'non-finite-path-data';

/** Raised when a produced document fails the export validation contract. */
export class SvgExportValidationError extends Error {
  readonly code: SvgExportValidationCode;

  constructor(code: SvgExportValidationCode, message: string) {
    super(message);
    this.name = 'SvgExportValidationError';
    this.code = code;
  }
}

interface ResolvedExportOptions extends ReconstructOptions {
  preserveUnsupported: boolean;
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

/**
 * Containers whose descendants are definitions/references rather than direct
 * rendered artwork. Their paths are preserved but not deformed.
 */
const NON_RENDERED_CONTAINERS = new Set([
  'defs',
  'clippath',
  'mask',
  'filter',
  'pattern',
  'marker',
  'symbol',
  'foreignobject',
]);

const NON_FINITE_PATH_DATA = /\b(?:NaN|Infinity)\b/i;
const EVENT_HANDLER_NAME = /^on[a-z]/i;

function resolveExportOptions(options: ExportOptions): ResolvedExportOptions {
  const preserveUnsupported = options.preserveUnsupported ?? true;
  if (preserveUnsupported !== true) {
    throw new RangeError(
      'exportSvg cannot drop unsupported SVG content. The export contract requires ' +
        'preserveUnsupported to be true; unsupported elements are preserved and reported as warnings.',
    );
  }

  return {
    precision: options.precision,
    curveTolerance: options.curveTolerance,
    maxSubdivisionDepth: options.maxSubdivisionDepth,
    preserveUnsupported,
  };
}

function reconstructOptions(options: ResolvedExportOptions): ReconstructOptions {
  const result: ReconstructOptions = {};
  if (options.precision !== undefined) result.precision = options.precision;
  if (options.curveTolerance !== undefined) result.curveTolerance = options.curveTolerance;
  if (options.maxSubdivisionDepth !== undefined) {
    result.maxSubdivisionDepth = options.maxSubdivisionDepth;
  }
  return result;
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
    const kind = UNSUPPORTED_ELEMENT_KINDS[elementName(element)];
    if (kind !== undefined) note(kind);

    for (const attribute of Array.from(element.attributes)) {
      const localName = (attribute.localName ?? attribute.name).toLowerCase();
      if (localName === 'filter') note('filter');
      else if (localName === 'mask') note('mask');
      else if (localName === 'clip-path') note('clip-path');
    }
  }

  return warnings;
}

export function isInsideNonRenderedContainer(element: Element, root: Element): boolean {
  let current = element.parentNode;
  while (current !== null && isElement(current)) {
    if (NON_RENDERED_CONTAINERS.has(elementName(current))) return true;
    if (current === root) break;
    current = current.parentNode;
  }
  return false;
}

function pathElements(root: Element): Element[] {
  return allElements(root).filter((element) => elementName(element) === 'path');
}

function elementIndexMap(elements: readonly Element[]): Map<Element, number> {
  const map = new Map<Element, number>();
  elements.forEach((element, index) => map.set(element, index));
  return map;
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

function assertFinitePathData(root: Element): void {
  for (const element of allElements(root)) {
    if (elementName(element) !== 'path') continue;
    const d = element.getAttribute('d') ?? '';
    if (NON_FINITE_PATH_DATA.test(d)) {
      throw new SvgExportValidationError(
        'non-finite-path-data',
        'Export produced a path with NaN or Infinity. The deformation field may be invalid.',
      );
    }
  }
}

function assertNoActiveContent(root: Element): void {
  for (const element of allElements(root)) {
    if (elementName(element) === 'script') {
      throw new SvgExportValidationError(
        'unsafe-content',
        'Export produced a <script> element. The sanitized source must not contain active content.',
      );
    }

    for (const attribute of Array.from(element.attributes)) {
      const qualifiedName = attribute.name;
      const localName = (attribute.localName ?? qualifiedName).toLowerCase();
      const value = attribute.value;

      if (EVENT_HANDLER_NAME.test(localName) || EVENT_HANDLER_NAME.test(qualifiedName)) {
        throw new SvgExportValidationError(
          'unsafe-content',
          `Export produced an event-handler attribute "${qualifiedName}".`,
        );
      }

      if (/^\s*(?:javascript|vbscript):/i.test(value)) {
        throw new SvgExportValidationError(
          'unsafe-content',
          `Export produced a JavaScript/VBScript URL in "${qualifiedName}".`,
        );
      }

      if (
        isReferenceAttribute(qualifiedName.toLowerCase(), localName) &&
        !isSafeInternalReference(value)
      ) {
        throw new SvgExportValidationError(
          'external-reference',
          `Export produced an external reference in "${qualifiedName}". Only same-document "#id" references are allowed.`,
        );
      }
    }
  }
}

function assertNoIntroducedRaster(outputRoot: Element, sourceRoot: Element): void {
  const countImages = (root: Element): number =>
    allElements(root).filter((element) => elementName(element) === 'image').length;

  const sourceImages = countImages(sourceRoot);
  const outputImages = countImages(outputRoot);
  if (outputImages > sourceImages) {
    throw new SvgExportValidationError(
      'raster-content-introduced',
      `Export introduced ${outputImages - sourceImages} raster <image> element(s). Vector export must not rasterize artwork.`,
    );
  }
}

function mergeBounds(target: Bounds | null, source: Bounds): Bounds {
  if (target === null) return { ...source };
  return {
    minX: Math.min(target.minX, source.minX),
    minY: Math.min(target.minY, source.minY),
    maxX: Math.max(target.maxX, source.maxX),
    maxY: Math.max(target.maxY, source.maxY),
  };
}

/** Deformed path bounds in root viewBox space (including curve extrema). */
function deformedRootBounds(
  record: PathElementRecord,
  pathData: string,
): Bounds | null {
  const path = parsePathData(pathData);
  let bounds: Bounds | null = null;

  const includePoint = (point: Vec2): void => {
    const root = applyToPoint(record.ctm, point);
    if (!Number.isFinite(root.x) || !Number.isFinite(root.y)) return;
    bounds = mergeBounds(bounds, {
      minX: root.x,
      minY: root.y,
      maxX: root.x,
      maxY: root.y,
    });
  };

  for (const subpath of path.subpaths) {
    includePoint(subpath.move.to);
    let current = subpath.move.to;

    for (const segment of subpath.segments) {
      switch (segment.type) {
        case 'L':
          includePoint(segment.to);
          break;
        case 'C':
          bounds = mergeBounds(
            bounds,
            cubicBoundingBox({
              p0: applyToPoint(record.ctm, current),
              p1: applyToPoint(record.ctm, segment.control1),
              p2: applyToPoint(record.ctm, segment.control2),
              p3: applyToPoint(record.ctm, segment.to),
            }),
          );
          break;
        case 'Q':
          bounds = mergeBounds(
            bounds,
            quadraticBoundingBox({
              p0: applyToPoint(record.ctm, current),
              p1: applyToPoint(record.ctm, segment.control),
              p2: applyToPoint(record.ctm, segment.to),
            }),
          );
          break;
      }
      current = segment.to;
    }
  }

  return bounds;
}

const NUMBER = '[+-]?(?:(?:\\d+\\.?\\d*)|(?:\\.\\d+))(?:[eE][+-]?\\d+)?';
const LENGTH = new RegExp(`^(\\s*)(${NUMBER})(\\s*)([a-zA-Z%]*)(\\s*)$`);
const SCALABLE_LENGTH_UNITS = new Set(['', 'px', 'in', 'cm', 'mm', 'q', 'pt', 'pc']);

function formatViewBoxNumber(value: number): string {
  // Preserve the exact double rather than rounding, so an expanded viewBox can
  // never crop by a fraction of a unit due to decimal shortening.
  return String(Object.is(value, -0) ? 0 : value);
}

function scaleLengthAttribute(value: string | null, factor: number): string | null {
  if (value === null) return null;
  const match = LENGTH.exec(value);
  if (match === null) return null;
  const unit = (match[4] ?? '').toLowerCase();
  if (!SCALABLE_LENGTH_UNITS.has(unit)) return null;
  const number = Number(match[2]);
  if (!Number.isFinite(number)) return null;
  return `${match[1] ?? ''}${formatViewBoxNumber(number * factor)}${match[4] ?? ''}${
    match[5] ?? ''
  }`;
}

/**
 * The source viewport. A missing/invalid viewBox can still be resolved from
 * numeric root width/height, which is the same coordinate space in that case.
 */
function sourceViewport(root: Element, viewBox: ParsedSvg['viewBox']) {
  if (viewBox !== null) return viewBox;
  const width = parseSvgLength(root.getAttribute('width'));
  const height = parseSvgLength(root.getAttribute('height'));
  if (width === null || height === null || width <= 0 || height <= 0) return null;
  return { x: 0, y: 0, width, height };
}

/** Expand the root viewport when non-identity deformation leaves it. */
function expandRootViewport(
  root: Element,
  originalViewBox: NonNullable<ParsedSvg['viewBox']>,
  contentBounds: Bounds,
): void {
  const originalMaxX = originalViewBox.x + originalViewBox.width;
  const originalMaxY = originalViewBox.y + originalViewBox.height;
  const outside =
    contentBounds.minX < originalViewBox.x ||
    contentBounds.minY < originalViewBox.y ||
    contentBounds.maxX > originalMaxX ||
    contentBounds.maxY > originalMaxY;
  if (!outside) return;

  const minX = Math.min(originalViewBox.x, contentBounds.minX);
  const minY = Math.min(originalViewBox.y, contentBounds.minY);
  const maxX = Math.max(originalMaxX, contentBounds.maxX);
  const maxY = Math.max(originalMaxY, contentBounds.maxY);
  const width = maxX - minX;
  const height = maxY - minY;
  if (
    ![minX, minY, width, height].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new RangeError(
      'Export produced non-finite or empty root viewport bounds; the deformation field may be invalid.',
    );
  }

  root.setAttribute(
    'viewBox',
    [minX, minY, width, height].map(formatViewBoxNumber).join(' '),
  );

  const widthAttribute = scaleLengthAttribute(
    root.getAttribute('width'),
    width / originalViewBox.width,
  );
  if (widthAttribute !== null) root.setAttribute('width', widthAttribute);
  const heightAttribute = scaleLengthAttribute(
    root.getAttribute('height'),
    height / originalViewBox.height,
  );
  if (heightAttribute !== null) root.setAttribute('height', heightAttribute);
}

function sumSubpaths(parsed: ParsedSvg): number {
  return parsed.paths.reduce(
    (count, record) =>
      count + record.path.subpaths.length,
    0,
  );
}

function validateExportOutput(svgText: string, source: ParsedSvg): void {
  let rawDocument: Document;
  try {
    rawDocument = parseXmlDocument(svgText);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new SvgExportValidationError(
      'invalid-xml',
      `Export produced an SVG that is not well-formed XML: ${message}`,
    );
  }

  const rawRoot = rawDocument.documentElement;
  if (!rawRoot) {
    throw new SvgExportValidationError(
      'invalid-xml',
      'Export produced a document without a root element.',
    );
  }

  assertNoActiveContent(rawRoot);
  assertNoIntroducedRaster(rawRoot, source.root);
  assertFinitePathData(rawRoot);

  let reparsed: ParsedSvg;
  try {
    reparsed = parseSvg(svgText);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new SvgExportValidationError(
      'invalid-xml',
      `The core could not parse the exported SVG again: ${message}`,
    );
  }

  const expectedPathElements = pathElements(source.root).length;
  const actualPathElements = pathElements(reparsed.root).length;
  if (actualPathElements !== expectedPathElements) {
    throw new SvgExportValidationError(
      'path-count-mismatch',
      `Export path count changed: expected ${expectedPathElements}, received ${actualPathElements}.`,
    );
  }

  if (reparsed.paths.length !== source.paths.length) {
    throw new SvgExportValidationError(
      'path-count-mismatch',
      `Export supported path count changed: expected ${source.paths.length}, received ${reparsed.paths.length}.`,
    );
  }

  const expectedSubpaths = sumSubpaths(source);
  const actualSubpaths = sumSubpaths(reparsed);
  if (actualSubpaths !== expectedSubpaths) {
    throw new SvgExportValidationError(
      'subpath-count-mismatch',
      `Export subpath count changed: expected ${expectedSubpaths}, received ${actualSubpaths}.`,
    );
  }
}

/**
 * Export a posed document while preserving its source structure.
 *
 * For a non-identity field, each rendered `<path>` record is deformed in root
 * viewBox space, inverse-mapped back to local space by task 15, and only its
 * `d` attribute is replaced in a deep copy of the sanitized document. Definition
 * paths and unsupported safe content stay exactly as they were. The root
 * viewport is widened/tallened only when the posed geometry leaves it.
 *
 * An identity field returns `parsed.svgText` unchanged and reports only
 * unsupported-content warnings (never a warning for a supported path).
 *
 * @throws RangeError for invalid options or a singular path CTM.
 * @throws SvgExportValidationError if the produced document violates the
 *   well-formedness, count, safety, raster, or finite-data checks.
 */
export function exportSvg(
  parsed: ParsedSvg,
  field: DeformationField,
  options: ExportOptions = {},
): ExportResult {
  const resolved = resolveExportOptions(options);
  const warnings = collectUnsupportedWarnings(parsed.root);

  // Identity is the exact no-op fast path: no normalization, no round-trip.
  if (field.isIdentity) {
    return { svg: parsed.svgText, warnings };
  }

  const outputDocument = parsed.document.cloneNode(true) as Document;
  const outputRoot = outputDocument.documentElement;
  if (!outputRoot) {
    throw new SvgExportValidationError(
      'invalid-xml',
      'The parsed document has no root element to export.',
    );
  }

  const sourcePaths = pathElements(parsed.root);
  const outputPaths = pathElements(outputRoot);
  if (sourcePaths.length !== outputPaths.length) {
    throw new SvgExportValidationError(
      'path-count-mismatch',
      `The cloned export document has ${outputPaths.length} paths but the source has ${sourcePaths.length}.`,
    );
  }

  const sourcePathIndex = elementIndexMap(sourcePaths);
  const reconstruct = reconstructOptions(resolved);
  let contentBounds: Bounds | null = null;

  for (const record of parsed.paths) {
    if (isInsideNonRenderedContainer(record.element, parsed.root)) continue;

    const index = sourcePathIndex.get(record.element);
    if (index === undefined) {
      throw new SvgExportValidationError(
        'path-count-mismatch',
        'A supported path record is not present in the parsed document.',
      );
    }

    const target = outputPaths[index];
    if (target === undefined) {
      throw new SvgExportValidationError(
        'path-count-mismatch',
        `The cloned export document is missing path ${index + 1}.`,
      );
    }

    const pathData = computeDeformedPathData(record, field, reconstruct);
    target.setAttribute('d', pathData);
    const bounds = deformedRootBounds(record, pathData);
    if (bounds !== null) contentBounds = mergeBounds(contentBounds, bounds);
  }

  const viewport = sourceViewport(outputRoot, parsed.viewBox);
  if (viewport !== null && contentBounds !== null) {
    expandRootViewport(outputRoot, viewport, contentBounds);
  }

  const svg = serializeXmlDocument(outputDocument);
  validateExportOutput(svg, parsed);

  return { svg, warnings };
}
