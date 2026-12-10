/**
 * Axis-aligned bounds of the painted content in an SVG document.
 *
 * The result is expressed in the coordinate system established by `root`'s
 * viewBox (see `getCtmToRoot`), so it can be unioned directly with the root
 * viewBox. Only rendered geometry is measured: `<path>`, `<rect>`, `<circle>`,
 * `<ellipse>`, `<line>`, `<polyline>`, `<polygon>`, and `<image>`.
 *
 * Fill and stroke paint are included. `fill`, `stroke`, `stroke-width`,
 * `stroke-linejoin`, and `stroke-miterlimit` inherit from the closest ancestor
 * (inline `style` beats the presentation attribute). Strokes expand the local
 * bounds by half the stroke width; sharp miter joins add their actual tip
 * points (capped by `stroke-miterlimit`). A rotated or skewed stroke may
 * therefore slightly overestimate. That is intentional: export must never crop
 * painted artwork.
 *
 * Deliberate limitations (documented rather than guessed):
 * - `<use>` and `<text>` content is not measured. The combined project export
 *   still unions each layer's placed viewBox, which covers artwork inside the
 *   source viewBox.
 * - Opacity, markers, filters, clip paths, and masks are ignored. They can only
 *   make the painted result smaller or larger than this estimate.
 * - Definitions/reference containers (`defs`, gradients, clip paths, masks,
 *   filters, patterns, markers, symbols, metadata, `foreignObject`) are skipped,
 *   as are `display:none` and `visibility:hidden|collapse` subtrees.
 *
 * Invalid lengths, transforms, path data, or non-finite results are skipped
 * rather than thrown, so a malformed layer cannot break project export.
 */

import type { Element, Node } from '@xmldom/xmldom';

import { applyToPoint, identity, type AffineMatrix } from '../geometry/affine.js';
import type { Bounds } from '../geometry/bezier.js';
import {
  parsePathData,
  pathBoundingBox,
  transformPath,
  type DrawingSegment,
  type NormalizedPath,
  type SubPath,
} from '../geometry/pathData.js';
import type { Vec2 } from '../geometry/point.js';
import { getCtmToRoot } from './ctm.js';
import { parseSvgLength, parseViewBox } from './units.js';
import { allElements, elementName, isElement } from './xml.js';

const NON_RENDERED_SUBTREES = new Set([
  'defs',
  'clippath',
  'mask',
  'filter',
  'pattern',
  'marker',
  'symbol',
  'metadata',
  'title',
  'desc',
  'style',
  'script',
  'lineargradient',
  'radialgradient',
  'foreignobject',
  'use',
  'text',
]);

const GEOMETRY_ELEMENTS = new Set([
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'image',
]);

const DEFAULT_STROKE_WIDTH = 1;
const DEFAULT_MITER_LIMIT = 4;

const NUMBER_PATTERN = /[+-]?(?:(?:\d+\.?\d*)|(?:\.\d+))(?:[eE][+-]?\d+)?/g;

interface ReferenceSize {
  width: number;
  height: number;
}

interface PaintStyle {
  fill: string;
  stroke: string;
  strokeWidth: number;
  linejoin: string;
  miterlimit: number;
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

function pointBounds(point: Vec2): Bounds {
  return {
    minX: point.x,
    minY: point.y,
    maxX: point.x,
    maxY: point.y,
  };
}

function isFiniteBounds(bounds: Bounds): boolean {
  return (
    Number.isFinite(bounds.minX) &&
    Number.isFinite(bounds.minY) &&
    Number.isFinite(bounds.maxX) &&
    Number.isFinite(bounds.maxY)
  );
}

function referenceSize(root: Element): ReferenceSize {
  const viewBox = parseViewBox(root.getAttribute('viewBox'));
  if (viewBox !== null) {
    return { width: viewBox.width, height: viewBox.height };
  }

  const width = parseSvgLength(root.getAttribute('width'));
  const height = parseSvgLength(root.getAttribute('height'));
  return {
    width: width !== null && width > 0 ? width : 0,
    height: height !== null && height > 0 ? height : 0,
  };
}

/** SVG's percentage reference for a radius/stroke width. */
function normalizedDiagonal(size: ReferenceSize): number {
  return Math.sqrt((size.width * size.width + size.height * size.height) / 2);
}

function readStyleProperty(element: Element, property: string): string | null {
  const style = element.getAttribute('style');
  if (style === null || style.trim() === '') return null;

  for (const declaration of style.split(';')) {
    const separator = declaration.indexOf(':');
    if (separator < 0) continue;
    const name = declaration.slice(0, separator).trim().toLowerCase();
    if (name !== property) continue;
    return declaration
      .slice(separator + 1)
      .replace(/!important\s*$/i, '')
      .trim();
  }

  return null;
}

/** Value specified on this element only; inline style wins. */
function specifiedProperty(element: Element, property: string): string | null {
  const style = readStyleProperty(element, property);
  if (style !== null) return style;
  return element.getAttribute(property);
}

/** Closest ancestor-or-self value, or `null` when nobody specifies it. */
function inheritedProperty(
  element: Element,
  root: Element,
  property: string,
): string | null {
  let current: Node | null = element;
  while (current !== null) {
    if (isElement(current)) {
      const value = specifiedProperty(current, property);
      if (value !== null) return value;
      if (current === root) break;
    }
    current = current.parentNode;
  }
  return null;
}

/**
 * `display:none` hides an element and its subtree (it is not inherited).
 * `visibility` is inherited, so the closest ancestor-or-self wins.
 */
function isHidden(element: Element, root: Element): boolean {
  let current: Node | null = element;
  while (current !== null) {
    if (isElement(current)) {
      const display = specifiedProperty(current, 'display');
      if (display !== null && display.trim().toLowerCase() === 'none') return true;
      if (current === root) break;
    }
    current = current.parentNode;
  }

  const visibility = (inheritedProperty(element, root, 'visibility') ?? 'visible')
    .trim()
    .toLowerCase();
  return visibility === 'hidden' || visibility === 'collapse';
}

function isInNonRenderedSubtree(element: Element, root: Element): boolean {
  let current: Node | null = element;
  while (current !== null) {
    if (isElement(current)) {
      if (NON_RENDERED_SUBTREES.has(elementName(current))) return true;
      if (current === root) break;
    }
    current = current.parentNode;
  }
  return false;
}

function parseLength(
  element: Element,
  attribute: string,
  reference: number,
  fallback: number,
): number | null {
  const raw = element.getAttribute(attribute);
  if (raw === null || raw.trim() === '') return fallback;
  const value = parseSvgLength(raw, reference);
  return value !== null && Number.isFinite(value) ? value : null;
}

function paintStyle(
  element: Element,
  root: Element,
  size: ReferenceSize,
): PaintStyle {
  const fill = (inheritedProperty(element, root, 'fill') ?? 'black').trim().toLowerCase();
  const stroke = (inheritedProperty(element, root, 'stroke') ?? 'none')
    .trim()
    .toLowerCase();

  const rawStrokeWidth = inheritedProperty(element, root, 'stroke-width');
  const parsedStrokeWidth =
    rawStrokeWidth === null
      ? DEFAULT_STROKE_WIDTH
      : parseSvgLength(rawStrokeWidth, normalizedDiagonal(size));
  const strokeWidth =
    parsedStrokeWidth !== null && Number.isFinite(parsedStrokeWidth) && parsedStrokeWidth >= 0
      ? parsedStrokeWidth
      : DEFAULT_STROKE_WIDTH;

  const linejoin = (inheritedProperty(element, root, 'stroke-linejoin') ?? 'miter')
    .trim()
    .toLowerCase();

  const rawMiterLimit = inheritedProperty(element, root, 'stroke-miterlimit');
  const parsedMiterLimit =
    rawMiterLimit === null ? DEFAULT_MITER_LIMIT : Number(rawMiterLimit.trim());
  const miterlimit =
    Number.isFinite(parsedMiterLimit) && parsedMiterLimit > 0
      ? parsedMiterLimit
      : 1;

  return { fill, stroke, strokeWidth, linejoin, miterlimit };
}

function paintsFill(paint: PaintStyle): boolean {
  return paint.fill !== '' && paint.fill !== 'none';
}

function paintsStroke(paint: PaintStyle): boolean {
  return (
    paint.stroke !== '' &&
    paint.stroke !== 'none' &&
    paint.strokeWidth > 0
  );
}

/** Normal stroke half-width; miter tips are added separately. */
function strokeExpansion(paint: PaintStyle, stroked: boolean): number {
  return stroked ? paint.strokeWidth / 2 : 0;
}

/** Map the four corners of a local AABB through the CTM. */
function transformBounds(
  bounds: Bounds,
  matrix: AffineMatrix,
  extraPoints: readonly Vec2[] = [],
): Bounds | null {
  const points: Vec2[] = [
    { x: bounds.minX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.minY },
    { x: bounds.minX, y: bounds.maxY },
    { x: bounds.maxX, y: bounds.maxY },
    ...extraPoints,
  ];

  let result: Bounds | null = null;
  for (const point of points) {
    const transformed = applyToPoint(matrix, point);
    if (!Number.isFinite(transformed.x) || !Number.isFinite(transformed.y)) return null;
    result = mergeBounds(result, pointBounds(transformed));
  }
  return result;
}

function normalizeVector(vector: Vec2): Vec2 | null {
  const length = Math.hypot(vector.x, vector.y);
  if (!Number.isFinite(length) || length < 1e-12) return null;
  return { x: vector.x / length, y: vector.y / length };
}

function subtractPoints(from: Vec2, to: Vec2): Vec2 {
  return { x: to.x - from.x, y: to.y - from.y };
}

function startDirection(segment: DrawingSegment, start: Vec2): Vec2 | null {
  switch (segment.type) {
    case 'L':
      return normalizeVector(subtractPoints(start, segment.to));
    case 'C':
      return (
        normalizeVector(subtractPoints(start, segment.control1)) ??
        normalizeVector(subtractPoints(start, segment.control2)) ??
        normalizeVector(subtractPoints(start, segment.to))
      );
    case 'Q':
      return (
        normalizeVector(subtractPoints(start, segment.control)) ??
        normalizeVector(subtractPoints(start, segment.to))
      );
  }
}

function endDirection(segment: DrawingSegment, start: Vec2): Vec2 | null {
  switch (segment.type) {
    case 'L':
      return normalizeVector(subtractPoints(start, segment.to));
    case 'C':
      return (
        normalizeVector(subtractPoints(segment.control2, segment.to)) ??
        normalizeVector(subtractPoints(segment.control1, segment.to)) ??
        normalizeVector(subtractPoints(start, segment.to))
      );
    case 'Q':
      return (
        normalizeVector(subtractPoints(segment.control, segment.to)) ??
        normalizeVector(subtractPoints(start, segment.to))
      );
  }
}

/**
 * Outer miter tip for a join whose incoming/outgoing directions point into and
 * out of the shared vertex. Returns `null` for a straight continuation.
 */
function miterTip(
  vertex: Vec2,
  incoming: Vec2,
  outgoing: Vec2,
  halfWidth: number,
  miterLimit: number,
): Vec2 | null {
  const cross = incoming.x * outgoing.y - incoming.y * outgoing.x;
  const dot = Math.max(-1, Math.min(1, incoming.x * outgoing.x + incoming.y * outgoing.y));
  if (Math.abs(cross) < 1e-12) return null;

  // The interior angle is between the reversed incoming ray and the outgoing
  // ray, so cos(interior) = -dot. A sharp V therefore grows the miter.
  const sinHalf = Math.sqrt(Math.max(0, (1 + dot) / 2));
  if (sinHalf < 1e-12) return null;

  const distance = Math.min(halfWidth / sinHalf, halfWidth * Math.max(1, miterLimit));
  // Cross > 0 is a left turn, whose outer side is the right normals.
  const side = cross > 0 ? -1 : 1;
  const direction = normalizeVector({
    x: side * (-incoming.y - outgoing.y),
    y: side * (incoming.x + outgoing.x),
  });
  if (direction === null) return null;

  return {
    x: vertex.x + direction.x * distance,
    y: vertex.y + direction.y * distance,
  };
}

function subpathMiterTips(
  subpath: SubPath,
  halfWidth: number,
  miterLimit: number,
): Vec2[] {
  const segments = subpath.segments;
  if (segments.length === 0) return [];

  const starts: Vec2[] = [];
  let current = subpath.move.to;
  for (const segment of segments) {
    starts.push(current);
    current = segment.to;
  }

  const tips: Vec2[] = [];
  for (let index = 0; index < segments.length - 1; index += 1) {
    const segment = segments[index] as DrawingSegment;
    const next = segments[index + 1] as DrawingSegment;
    const incoming = endDirection(segment, starts[index] as Vec2);
    const outgoing = startDirection(next, starts[index + 1] as Vec2);
    if (incoming !== null && outgoing !== null) {
      const tip = miterTip(segment.to, incoming, outgoing, halfWidth, miterLimit);
      if (tip !== null) tips.push(tip);
    }
  }

  if (!subpath.closed) return tips;

  const first = segments[0] as DrawingSegment;
  const last = segments[segments.length - 1] as DrawingSegment;
  const closeDirection = normalizeVector(subtractPoints(current, subpath.move.to));
  if (closeDirection === null) return tips;

  const lastIncoming = endDirection(last, starts[starts.length - 1] as Vec2);
  if (lastIncoming !== null) {
    const tip = miterTip(current, lastIncoming, closeDirection, halfWidth, miterLimit);
    if (tip !== null) tips.push(tip);
  }

  const firstOutgoing = startDirection(first, subpath.move.to);
  if (firstOutgoing !== null) {
    const tip = miterTip(
      subpath.move.to,
      closeDirection,
      firstOutgoing,
      halfWidth,
      miterLimit,
    );
    if (tip !== null) tips.push(tip);
  }

  return tips;
}

function pathMiterTips(
  path: NormalizedPath,
  halfWidth: number,
  miterLimit: number,
): Vec2[] {
  const tips: Vec2[] = [];
  for (const subpath of path.subpaths) {
    tips.push(...subpathMiterTips(subpath, halfWidth, miterLimit));
  }
  return tips;
}

function pointsMiterTips(
  points: readonly Vec2[],
  closed: boolean,
  halfWidth: number,
  miterLimit: number,
): Vec2[] {
  if (points.length < 3) return [];
  const tips: Vec2[] = [];

  const addJoin = (previous: Vec2, vertex: Vec2, next: Vec2): void => {
    const incoming = normalizeVector(subtractPoints(previous, vertex));
    const outgoing = normalizeVector(subtractPoints(vertex, next));
    if (incoming === null || outgoing === null) return;
    const tip = miterTip(vertex, incoming, outgoing, halfWidth, miterLimit);
    if (tip !== null) tips.push(tip);
  };

  for (let index = 1; index < points.length - 1; index += 1) {
    addJoin(
      points[index - 1] as Vec2,
      points[index] as Vec2,
      points[index + 1] as Vec2,
    );
  }

  if (closed) {
    addJoin(
      points[points.length - 2] as Vec2,
      points[points.length - 1] as Vec2,
      points[0] as Vec2,
    );
    addJoin(
      points[points.length - 1] as Vec2,
      points[0] as Vec2,
      points[1] as Vec2,
    );
  }

  return tips;
}

function expandBounds(bounds: Bounds, amount: number): Bounds {
  if (amount <= 0) return bounds;
  return {
    minX: bounds.minX - amount,
    minY: bounds.minY - amount,
    maxX: bounds.maxX + amount,
    maxY: bounds.maxY + amount,
  };
}

/** Exact AABB of a transformed ellipse: linear part applied to the radii. */
function transformedEllipseBounds(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  matrix: AffineMatrix,
): Bounds | null {
  const center = applyToPoint(matrix, { x: cx, y: cy });
  const extentX = Math.hypot(matrix.a * rx, matrix.c * ry);
  const extentY = Math.hypot(matrix.b * rx, matrix.d * ry);
  if (
    !Number.isFinite(center.x) ||
    !Number.isFinite(center.y) ||
    !Number.isFinite(extentX) ||
    !Number.isFinite(extentY)
  ) {
    return null;
  }
  return {
    minX: center.x - extentX,
    minY: center.y - extentY,
    maxX: center.x + extentX,
    maxY: center.y + extentY,
  };
}

function parsePoints(value: string | null): Vec2[] | null {
  if (value === null || value.trim() === '') return null;
  const matches = value.match(new RegExp(NUMBER_PATTERN.source, 'g'));
  if (matches === null || matches.length === 0 || matches.length % 2 !== 0) {
    return null;
  }

  const points: Vec2[] = [];
  for (let index = 0; index < matches.length; index += 2) {
    const x = Number(matches[index]);
    const y = Number(matches[index + 1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    points.push({ x, y });
  }
  return points;
}

function pointsBounds(points: readonly Vec2[]): Bounds | null {
  let result: Bounds | null = null;
  for (const point of points) {
    result = mergeBounds(result, pointBounds(point));
  }
  return result;
}

function pathGeometryBounds(
  element: Element,
  matrix: AffineMatrix,
  paint: PaintStyle,
  stroked: boolean,
): Bounds | null {
  const data = element.getAttribute('d');
  if (data === null || data.trim() === '') return null;

  const path = parsePathData(data);
  if (path.subpaths.length === 0) return null;

  const expansion = strokeExpansion(paint, stroked);
  if (expansion <= 0) {
    const transformed = pathBoundingBox(transformPath(path, matrix));
    return isFiniteBounds(transformed) ? transformed : null;
  }

  const mitered =
    paint.linejoin === 'miter' || paint.linejoin === 'miter-clip'
      ? pathMiterTips(path, expansion, paint.miterlimit)
      : [];
  return transformBounds(expandBounds(pathBoundingBox(path), expansion), matrix, mitered);
}

function elementCtm(element: Element, root: Element): AffineMatrix {
  try {
    return getCtmToRoot(element, root);
  } catch {
    // A browser ignores an invalid transform, so identity is the closest
    // approximation for malformed but preserved content.
    return { ...identity };
  }
}

function elementBounds(
  element: Element,
  root: Element,
  size: ReferenceSize,
): Bounds | null {
  const name = elementName(element);

  if (name === 'image') {
    const x = parseLength(element, 'x', size.width, 0);
    const y = parseLength(element, 'y', size.height, 0);
    const width = parseLength(element, 'width', size.width, 0);
    const height = parseLength(element, 'height', size.height, 0);
    if (x === null || y === null || width === null || height === null) return null;
    if (width <= 0 || height <= 0) return null;
    return transformBounds(
      { minX: x, minY: y, maxX: x + width, maxY: y + height },
      elementCtm(element, root),
    );
  }

  if (!GEOMETRY_ELEMENTS.has(name)) return null;

  const paint = paintStyle(element, root, size);
  const stroked = paintsStroke(paint);
  const filled = paintsFill(paint) && name !== 'line';
  if (!filled && !stroked) return null;

  const matrix = elementCtm(element, root);

  if (name === 'path') {
    return pathGeometryBounds(element, matrix, paint, stroked);
  }

  if (name === 'rect') {
    const x = parseLength(element, 'x', size.width, 0);
    const y = parseLength(element, 'y', size.height, 0);
    const width = parseLength(element, 'width', size.width, 0);
    const height = parseLength(element, 'height', size.height, 0);
    if (x === null || y === null || width === null || height === null) return null;
    if (width <= 0 || height <= 0) return null;
    return transformBounds(
      expandBounds(
        { minX: x, minY: y, maxX: x + width, maxY: y + height },
        strokeExpansion(paint, stroked),
      ),
      matrix,
    );
  }

  if (name === 'circle' || name === 'ellipse') {
    const cx = parseLength(element, 'cx', size.width, 0);
    const cy = parseLength(element, 'cy', size.height, 0);
    if (cx === null || cy === null) return null;

    const rx =
      name === 'circle'
        ? parseLength(element, 'r', normalizedDiagonal(size), 0)
        : parseLength(element, 'rx', size.width, 0);
    const ry =
      name === 'circle'
        ? rx
        : parseLength(element, 'ry', size.height, 0);
    if (rx === null || ry === null || rx <= 0 || ry <= 0) return null;

    const expansion = strokeExpansion(paint, stroked);
    if (expansion > 0) {
      return transformBounds(
        expandBounds(
          { minX: cx - rx, minY: cy - ry, maxX: cx + rx, maxY: cy + ry },
          expansion,
        ),
        matrix,
      );
    }

    const bounds = transformedEllipseBounds(cx, cy, rx, ry, matrix);
    return bounds !== null && isFiniteBounds(bounds) ? bounds : null;
  }

  if (name === 'line') {
    const x1 = parseLength(element, 'x1', size.width, 0);
    const y1 = parseLength(element, 'y1', size.height, 0);
    const x2 = parseLength(element, 'x2', size.width, 0);
    const y2 = parseLength(element, 'y2', size.height, 0);
    if (x1 === null || y1 === null || x2 === null || y2 === null) return null;
    return transformBounds(
      expandBounds(
        {
          minX: Math.min(x1, x2),
          minY: Math.min(y1, y2),
          maxX: Math.max(x1, x2),
          maxY: Math.max(y1, y2),
        },
        strokeExpansion(paint, stroked),
      ),
      matrix,
    );
  }

  // polyline / polygon
  const points = parsePoints(element.getAttribute('points'));
  if (points === null) return null;
  const local = pointsBounds(points);
  if (local === null) return null;
  const expansion = strokeExpansion(paint, stroked);
  const mitered =
    expansion > 0 && (paint.linejoin === 'miter' || paint.linejoin === 'miter-clip')
      ? pointsMiterTips(points, name === 'polygon', expansion, paint.miterlimit)
      : [];
  return transformBounds(expandBounds(local, expansion), matrix, mitered);
}

/**
 * Compute the painted-content bounds in `root`'s viewBox coordinate system.
 * Returns `null` when the document paints nothing measurable.
 */
export function svgContentBounds(root: Element): Bounds | null {
  const size = referenceSize(root);
  let result: Bounds | null = null;

  for (const element of allElements(root)) {
    if (isInNonRenderedSubtree(element, root)) continue;
    if (isHidden(element, root)) continue;

    try {
      const bounds = elementBounds(element, root, size);
      if (bounds === null || !isFiniteBounds(bounds)) continue;
      result = mergeBounds(result, bounds);
    } catch {
      // Invalid transforms, path data, or unsupported content are skipped so
      // project export never fails because of one odd layer element.
    }
  }

  return result;
}
