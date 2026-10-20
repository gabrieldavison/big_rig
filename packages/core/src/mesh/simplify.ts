/**
 * Deterministic Ramer–Douglas–Peucker simplification for closed contours.
 *
 * A closed loop has no natural endpoints, so it is split at a stable far point:
 * the vertex farthest from the first vertex (ties resolve to the lowest index).
 * Both halves are then simplified as open polylines and re-joined. A reduced loop
 * that would fall below three unique points, flip orientation, or touch/cross
 * itself is rejected in favour of the original loop, so simplification never
 * changes topology.
 *
 * Every retained point is an original contour point: RDP never invents vertices,
 * and the maximum deviation of a removed point from the simplified polyline is
 * bounded by the tolerance.
 */

import type { Vec2 } from '../geometry/point.js';
import { contourSignedArea, createContour, type Contour } from './contours.js';

/** Working simplification tolerance from the plan, in viewBox user units. */
export const DEFAULT_SIMPLIFY_TOLERANCE = 0.08;

/** Minimum number of unique points a simplified loop may keep. */
export const MIN_LOOP_POINTS = 3;

function assertTolerance(tolerance: number): void {
  if (!Number.isFinite(tolerance) || tolerance < 0) {
    throw new RangeError('Simplification tolerance must be a finite, non-negative number.');
  }
}

/** Squared distance from `point` to the segment `start`–`end`. */
function segmentDistanceSquared(point: Vec2, start: Vec2, end: Vec2): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared === 0) {
    const ex = point.x - start.x;
    const ey = point.y - start.y;
    return ex * ex + ey * ey;
  }

  let t = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;

  const px = start.x + dx * t - point.x;
  const py = start.y + dy * t - point.y;
  return px * px + py * py;
}

/** Iterative RDP over an open polyline; endpoints are always kept. */
function simplifyOpenPolyline(points: readonly Vec2[], tolerance: number): Vec2[] {
  const count = points.length;
  if (count <= 2) return points.map((point) => ({ x: point.x, y: point.y }));

  const keep = new Uint8Array(count);
  keep[0] = 1;
  keep[count - 1] = 1;

  const toleranceSquared = tolerance * tolerance;
  const stack: number[] = [0, count - 1];

  while (stack.length > 0) {
    const last = stack.pop();
    const first = stack.pop();
    if (first === undefined || last === undefined) break;
    if (last - first < 2) continue;

    const start = points[first];
    const end = points[last];
    if (start === undefined || end === undefined) continue;

    let farthestIndex = -1;
    let farthestDistance = -1;

    for (let index = first + 1; index < last; index += 1) {
      const point = points[index];
      if (point === undefined) continue;
      const distanceSquared = segmentDistanceSquared(point, start, end);
      if (distanceSquared > farthestDistance) {
        farthestDistance = distanceSquared;
        farthestIndex = index;
      }
    }

    if (farthestIndex >= 0 && farthestDistance > toleranceSquared) {
      keep[farthestIndex] = 1;
      stack.push(first, farthestIndex, farthestIndex, last);
    }
  }

  const result: Vec2[] = [];
  for (let index = 0; index < count; index += 1) {
    const point = points[index];
    if (keep[index] === 1 && point !== undefined) result.push({ x: point.x, y: point.y });
  }
  return result;
}

/**
 * Normalize a loop for simplification: finite points only, no repeated closing
 * point, no consecutive duplicates.
 */
function uniqueLoopPoints(points: readonly Vec2[]): Vec2[] {
  const result: Vec2[] = [];

  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const previous = result[result.length - 1];
    if (previous !== undefined && previous.x === point.x && previous.y === point.y) continue;
    result.push({ x: point.x, y: point.y });
  }

  const first = result[0];
  const last = result[result.length - 1];
  if (result.length > 1 && first !== undefined && last !== undefined) {
    if (first.x === last.x && first.y === last.y) result.pop();
  }

  return result;
}

/** Sign of the orientation of `a`, `b`, `c` (0 when exactly collinear). */
function orientationSign(a: Vec2, b: Vec2, c: Vec2): number {
  const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  if (cross > 0) return 1;
  if (cross < 0) return -1;
  return 0;
}

function onSegment(a: Vec2, b: Vec2, point: Vec2): boolean {
  return (
    Math.min(a.x, b.x) <= point.x &&
    point.x <= Math.max(a.x, b.x) &&
    Math.min(a.y, b.y) <= point.y &&
    point.y <= Math.max(a.y, b.y)
  );
}

/** Closed-segment intersection test; touching and collinear overlap count. */
function segmentsIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  if (
    Math.max(a.x, b.x) < Math.min(c.x, d.x) ||
    Math.max(c.x, d.x) < Math.min(a.x, b.x) ||
    Math.max(a.y, b.y) < Math.min(c.y, d.y) ||
    Math.max(c.y, d.y) < Math.min(a.y, b.y)
  ) {
    return false;
  }

  const o1 = orientationSign(a, b, c);
  const o2 = orientationSign(a, b, d);
  const o3 = orientationSign(c, d, a);
  const o4 = orientationSign(c, d, b);

  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(a, b, c)) return true;
  if (o2 === 0 && onSegment(a, b, d)) return true;
  if (o3 === 0 && onSegment(c, d, a)) return true;
  if (o4 === 0 && onSegment(c, d, b)) return true;
  return false;
}

/** One loop edge with its bounding box, used by the simplicity sweep. */
interface LoopEdge {
  a: Vec2;
  b: Vec2;
  index: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function isAdjacentEdge(first: number, second: number, count: number): boolean {
  const difference = Math.abs(first - second);
  return difference === 1 || difference === count - 1;
}

/**
 * True when the loop has no repeated vertices and no crossing/overlapping edges.
 *
 * Edges are swept in `minX` order and only compared with the still-active ones,
 * so the common near-planar case stays close to linear. Only pair tests that
 * survive the bounding-box screen are evaluated exactly.
 */
function isSimpleLoop(points: readonly Vec2[]): boolean {
  const count = points.length;
  if (count < 3) return false;

  const edges: LoopEdge[] = [];
  for (let index = 0; index < count; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % count];
    if (a === undefined || b === undefined) return false;
    edges.push({
      a,
      b,
      index,
      minX: Math.min(a.x, b.x),
      maxX: Math.max(a.x, b.x),
      minY: Math.min(a.y, b.y),
      maxY: Math.max(a.y, b.y),
    });
  }

  edges.sort((first, second) => first.minX - second.minX || first.index - second.index);

  for (let first = 0; first < edges.length; first += 1) {
    const edge = edges[first];
    if (edge === undefined) continue;

    for (let second = first + 1; second < edges.length; second += 1) {
      const other = edges[second];
      if (other === undefined) continue;
      if (other.minX > edge.maxX) break;
      if (isAdjacentEdge(edge.index, other.index, count)) continue;
      if (other.minY > edge.maxY || edge.minY > other.maxY) continue;
      if (segmentsIntersect(edge.a, edge.b, other.a, other.b)) return false;
    }
  }

  return true;
}

/**
 * Simplify one closed contour with RDP, in viewBox units.
 *
 * The loop is split at the vertex farthest from its first point, both halves are
 * simplified, and the kept points are re-joined in their original order. At
 * least `MIN_LOOP_POINTS` (3) unique points are always retained. A tolerance of
 * 0 removes only exactly redundant points.
 *
 * Simplification never invents vertices. If the reduced loop would drop below
 * three points, change its orientation sign, or touch/cross itself, the original
 * loop is returned unchanged instead of reporting a topologically different
 * shape. Thin features whose width is below the tolerance therefore survive
 * intact rather than collapsing.
 */
export function simplifyContour(
  contour: Contour,
  tolerance: number = DEFAULT_SIMPLIFY_TOLERANCE,
): Contour {
  assertTolerance(tolerance);

  const points = uniqueLoopPoints(contour.points);
  if (points.length <= MIN_LOOP_POINTS) return createContour(points);

  const first = points[0];
  if (first === undefined) return createContour(points);

  let farIndex = -1;
  let farDistance = -1;

  for (let index = 1; index < points.length; index += 1) {
    const point = points[index];
    if (point === undefined) continue;
    const dx = point.x - first.x;
    const dy = point.y - first.y;
    const distanceSquared = dx * dx + dy * dy;
    if (distanceSquared > farDistance) {
      farDistance = distanceSquared;
      farIndex = index;
    }
  }

  if (farIndex <= 0 || farDistance <= 0) return createContour(points);

  const leading = points.slice(0, farIndex + 1);
  const trailing = points.slice(farIndex);
  trailing.push({ x: first.x, y: first.y });

  const simplifiedLeading = simplifyOpenPolyline(leading, tolerance);
  const simplifiedTrailing = simplifyOpenPolyline(trailing, tolerance);

  // Drop the duplicated split point (end of leading, start of trailing) and the
  // repeated first point that closes the trailing chain.
  const merged = simplifiedLeading.concat(simplifiedTrailing.slice(1, -1));
  const unique = uniqueLoopPoints(merged);

  if (unique.length < MIN_LOOP_POINTS) return createContour(points);
  if (unique.length === points.length) return createContour(points);

  const originalSign = Math.sign(contourSignedArea(points));
  const simplifiedSign = Math.sign(contourSignedArea(unique));
  if (simplifiedSign !== originalSign) return createContour(points);
  if (!isSimpleLoop(unique)) return createContour(points);

  return createContour(unique);
}

/** Simplify every contour in order, keeping the input sequence. */
export function simplifyContours(
  contours: readonly Contour[],
  tolerance: number = DEFAULT_SIMPLIFY_TOLERANCE,
): Contour[] {
  return contours.map((contour) => simplifyContour(contour, tolerance));
}
