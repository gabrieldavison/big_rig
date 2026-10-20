/**
 * Marching-squares contour extraction from a binary ink mask.
 *
 * The mask samples pixel centers, `origin + (index + 0.5) * pixelSize`. This
 * module evaluates the 0.5 level set on that sample lattice, so a contour point
 * sits half way between an ink sample and a background sample. For straight
 * runs that is exactly a pixel boundary; at corners the level set chamfers by up
 * to half a pixel. Every coordinate that would fall outside the covered
 * rectangle is clamped onto it, so contours never leak out of the mask area.
 *
 * Border handling: samples outside the mask are background. The padded lattice
 * therefore has no transitions that could leave the raster, so every extracted
 * contour is closed by construction.
 *
 * Saddle rule: a cell whose ink corners are diagonal (case 5 or case 10) is
 * split into two segments that each surround a single ink corner. Ink is thus
 * treated as 4-connected and background as 8-connected. Two diagonally touching
 * ink pixels never produce a pinched figure-eight; they produce two separate
 * simple loops. The rule is applied identically for both saddle cases and never
 * consults neighbouring cells, so the result is deterministic.
 *
 * Orientation: the traversal keeps ink on the `(-dy, dx)` side of each directed
 * segment. In this y-down user space that makes outer boundaries clockwise on
 * screen with a positive shoelace area, and hole boundaries counter-clockwise
 * with a negative shoelace area.
 *
 * Determinism: cells are visited in row-major order, segments are chained from
 * the first unvisited segment, and loops start at that segment's first point.
 * Identical masks therefore produce byte-identical output.
 */

import type { Vec2 } from '../geometry/point.js';
import type { RasterMask } from '../raster/mask.js';

/**
 * Orientation of a closed loop.
 *
 * `cw` is clockwise as displayed (y grows downwards) and has a positive signed
 * area; `ccw` is the reverse and has a negative signed area.
 */
export type ContourOrientation = 'cw' | 'ccw';

/**
 * One closed loop in viewBox user units.
 *
 * `points` does not repeat its first point; the loop is implicitly closed.
 * Loops always have at least three distinct points.
 */
export interface Contour {
  /** Loop vertices in viewBox/user units (y down), first point not repeated. */
  points: Vec2[];
  /** Shoelace signed area in viewBox units²; positive for `cw` loops. */
  signedArea: number;
  /** Always `true` for extracted and simplified contours. */
  closed: boolean;
  /** Derived from the sign of `signedArea`. */
  orientation: ContourOrientation;
}

/** Default isocontour threshold; mask samples are 0 (background) or 1 (ink). */
export const CONTOUR_THRESHOLD = 0.5;

export interface ExtractContoursOptions {
  /** Sample value at or above which a sample is ink. Defaults to 0.5. */
  threshold?: number;
  /**
   * Drop exactly collinear interior points (straight raster runs). Defaults to
   * `true`; the shoelace area is unaffected. Loops always keep at least three
   * points.
   */
  dropCollinear?: boolean;
  /** Discard contours whose absolute area is below this many viewBox units². */
  minArea?: number;
}

/** Shoelace signed area of an implicitly closed loop. */
export function contourSignedArea(points: readonly Vec2[]): number {
  const count = points.length;
  if (count < 3) return 0;

  let sum = 0;
  for (let index = 0; index < count; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % count];
    if (current === undefined || next === undefined) continue;
    sum += current.x * next.y - next.x * current.y;
  }

  return sum / 2;
}

/** Map a signed area to the y-down orientation label. */
export function contourOrientation(signedArea: number): ContourOrientation {
  return signedArea >= 0 ? 'cw' : 'ccw';
}

/**
 * Build a contour from an implicitly or explicitly closed point list.
 *
 * A repeated final point identical to the first is removed; points are copied so
 * the caller keeps ownership of its array. Area and orientation are recomputed.
 */
export function createContour(points: readonly Vec2[]): Contour {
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

  const signedArea = contourSignedArea(result);
  return {
    points: result,
    signedArea,
    closed: true,
    orientation: contourOrientation(signedArea),
  };
}

/** A directed marching-squares segment in doubled lattice coordinates. */
interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Pack a doubled lattice coordinate into one integer key.
 *
 * Doubled coordinates stay within `[-2, 2 * MAX_RASTER_RESOLUTION]`, so the low
 * part always fits below the `1 << 17` multiplier and keys never collide.
 */
function packKey(x2: number, y2: number): number {
  return (x2 + 4) * 131072 + (y2 + 4);
}

/**
 * Drop points that are exactly collinear with (and between) their neighbours.
 *
 * Straight raster runs contribute one point per pixel, which carries no shape
 * information. The loop is returned unchanged when the filter would leave fewer
 * than three points.
 */
function dropCollinearPoints(points: readonly Vec2[]): Vec2[] {
  const count = points.length;
  if (count <= 3) return [...points];

  const result: Vec2[] = [];
  for (let index = 0; index < count; index += 1) {
    const previous = points[(index + count - 1) % count];
    const current = points[index];
    const next = points[(index + 1) % count];
    if (previous === undefined || current === undefined || next === undefined) continue;

    const ax = current.x - previous.x;
    const ay = current.y - previous.y;
    const bx = next.x - current.x;
    const by = next.y - current.y;
    const cross = ax * by - ay * bx;
    const dot = ax * bx + ay * by;

    // Exact collinearity only; `dot > 0` keeps spikes whose ends double back.
    if (cross === 0 && dot > 0) continue;
    result.push(current);
  }

  return result.length >= 3 ? result : [...points];
}

/**
 * Extract closed contours from a binary mask.
 *
 * Returns contours in deterministic discovery order (row-major over cells). An
 * empty mask yields an empty array; a fully inked mask yields one outer contour
 * around the covered rectangle.
 */
export function extractContours(
  mask: RasterMask,
  options: ExtractContoursOptions = {},
): Contour[] {
  const threshold = options.threshold ?? CONTOUR_THRESHOLD;
  if (!Number.isFinite(threshold)) {
    throw new RangeError('Contour threshold must be a finite number.');
  }
  const minArea = options.minArea ?? 0;
  if (!Number.isFinite(minArea) || minArea < 0) {
    throw new RangeError('Contour minimum area must be a finite, non-negative number.');
  }
  const dropCollinear = options.dropCollinear ?? true;

  const width = mask.width;
  const height = mask.height;
  if (!(width > 0) || !(height > 0)) return [];

  const data = mask.data;
  const covered = width * height;

  const isInk = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const index = y * width + x;
    if (index >= covered) return false;
    return (data[index] ?? 0) >= threshold;
  };

  const segments: Segment[] = [];

  for (let cellY = -1; cellY < height; cellY += 1) {
    for (let cellX = -1; cellX < width; cellX += 1) {
      const topLeft = isInk(cellX, cellY);
      const topRight = isInk(cellX + 1, cellY);
      const bottomRight = isInk(cellX + 1, cellY + 1);
      const bottomLeft = isInk(cellX, cellY + 1);

      const caseIndex =
        (topLeft ? 1 : 0) |
        (topRight ? 2 : 0) |
        (bottomRight ? 4 : 0) |
        (bottomLeft ? 8 : 0);
      if (caseIndex === 0 || caseIndex === 15) continue;

      // Cell edge midpoints in doubled lattice coordinates.
      const topX = 2 * cellX + 1;
      const topY = 2 * cellY;
      const rightX = 2 * cellX + 2;
      const rightY = 2 * cellY + 1;
      const bottomX = 2 * cellX + 1;
      const bottomY = 2 * cellY + 2;
      const leftX = 2 * cellX;
      const leftY = 2 * cellY + 1;

      // Every entry keeps ink on the `(-dy, dx)` side of the directed segment.
      switch (caseIndex) {
        case 1: // top-left ink
          segments.push({ x1: topX, y1: topY, x2: leftX, y2: leftY });
          break;
        case 2: // top-right ink
          segments.push({ x1: rightX, y1: rightY, x2: topX, y2: topY });
          break;
        case 3: // top row ink
          segments.push({ x1: rightX, y1: rightY, x2: leftX, y2: leftY });
          break;
        case 4: // bottom-right ink
          segments.push({ x1: bottomX, y1: bottomY, x2: rightX, y2: rightY });
          break;
        case 5: // saddle: top-left and bottom-right ink, kept separate
          segments.push({ x1: topX, y1: topY, x2: leftX, y2: leftY });
          segments.push({ x1: bottomX, y1: bottomY, x2: rightX, y2: rightY });
          break;
        case 6: // right column ink
          segments.push({ x1: bottomX, y1: bottomY, x2: topX, y2: topY });
          break;
        case 7: // bottom-left background
          segments.push({ x1: bottomX, y1: bottomY, x2: leftX, y2: leftY });
          break;
        case 8: // bottom-left ink
          segments.push({ x1: leftX, y1: leftY, x2: bottomX, y2: bottomY });
          break;
        case 9: // left column ink
          segments.push({ x1: topX, y1: topY, x2: bottomX, y2: bottomY });
          break;
        case 10: // saddle: top-right and bottom-left ink, kept separate
          segments.push({ x1: rightX, y1: rightY, x2: topX, y2: topY });
          segments.push({ x1: leftX, y1: leftY, x2: bottomX, y2: bottomY });
          break;
        case 11: // bottom-right background
          segments.push({ x1: rightX, y1: rightY, x2: bottomX, y2: bottomY });
          break;
        case 12: // bottom row ink
          segments.push({ x1: leftX, y1: leftY, x2: rightX, y2: rightY });
          break;
        case 13: // top-right background
          segments.push({ x1: topX, y1: topY, x2: rightX, y2: rightY });
          break;
        case 14: // top-left background
          segments.push({ x1: leftX, y1: leftY, x2: topX, y2: topY });
          break;
        default:
          break;
      }
    }
  }

  if (segments.length === 0) return [];

  // Each transition midpoint is shared by exactly two cells: it is a segment end
  // in one and a segment start in the other, so starts form a perfect map.
  const startOf = new Map<number, number>();
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    if (segment === undefined) continue;
    startOf.set(packKey(segment.x1, segment.y1), index);
  }

  const used = new Uint8Array(segments.length);
  const loops: number[][] = [];

  for (let index = 0; index < segments.length; index += 1) {
    if (used[index] === 1) continue;

    const loop: number[] = [];
    let current = index;
    let guard = 0;

    while (guard <= segments.length) {
      guard += 1;
      used[current] = 1;
      loop.push(current);

      const segment = segments[current];
      if (segment === undefined) break;
      const next = startOf.get(packKey(segment.x2, segment.y2));
      if (next === undefined || next === index || used[next] === 1) break;
      current = next;
    }

    if (loop.length > 0) loops.push(loop);
  }

  const origin = mask.origin;
  const pixelSize = mask.pixelSize;
  const minPixelX = origin.x;
  const minPixelY = origin.y;
  const maxPixelX = origin.x + width * pixelSize;
  const maxPixelY = origin.y + height * pixelSize;

  const toViewBox = (x2: number, y2: number): Vec2 => {
    const rawX = origin.x + ((x2 + 1) / 2) * pixelSize;
    const rawY = origin.y + ((y2 + 1) / 2) * pixelSize;
    return {
      x: Math.min(maxPixelX, Math.max(minPixelX, rawX)),
      y: Math.min(maxPixelY, Math.max(minPixelY, rawY)),
    };
  };

  const contours: Contour[] = [];

  for (const loop of loops) {
    const points: Vec2[] = [];
    for (const segmentIndex of loop) {
      const segment = segments[segmentIndex];
      if (segment === undefined) continue;
      points.push(toViewBox(segment.x1, segment.y1));
    }

    const filtered = dropCollinear ? dropCollinearPoints(points) : points;
    if (filtered.length < 3) continue;

    const contour = createContour(filtered);
    if (contour.points.length < 3) continue;
    if (Math.abs(contour.signedArea) < minArea) continue;
    contours.push(contour);
  }

  return contours;
}
