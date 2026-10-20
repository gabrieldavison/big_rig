/**
 * Pure-TypeScript scanline polygon fill.
 *
 * Each path contributes flattened subpath polygons in its own local coordinate
 * space plus an optional CTM to root viewBox space. Edges are transformed once,
 * then filled independently per path; the per-path results are unioned. That
 * union is important: two separate `<path>` elements must not cancel each other
 * just because their windings oppose.
 *
 * Rows are sampled at pixel centers (`origin.y + (row + 0.5) * pixelSize`) and
 * an edge crossing contributes for the half-open interval
 * `yMin <= y < yMax`. Horizontal edges are ignored. The half-open rule, together
 * with processing all crossings at one x before filling the next span, avoids
 * double-filling horizontal edges and shared vertices. There is no
 * anti-aliasing: a pixel is ink when its center lies inside a filled span.
 */

import { applyToPoint, identity, type AffineMatrix } from '../geometry/affine.js';
import type { Bounds } from '../geometry/bezier.js';
import { flattenPath } from '../geometry/flatten.js';
import type { Vec2 } from '../geometry/point.js';
import type { FillRule, PathElementRecord } from '../svg/document.js';
import { createMask, type RasterMask } from './mask.js';

/**
 * Convenient raster input: flattened subpath polygons plus fill rule and CTM.
 *
 * A polygon that does not repeat its first point is implicitly closed, matching
 * SVG fill semantics. Open subpaths therefore still contribute a fill region.
 */
export interface RasterPath {
  /** Flattened subpath polygons in path-local user units. */
  polygons: readonly (readonly Vec2[])[];
  /** Fill rule for this element's subpaths. */
  fillRule: FillRule;
  /** Transform from path-local coordinates to root viewBox user space. */
  ctm?: AffineMatrix;
}

export interface RasterizePathsOptions {
  /**
   * Explicit viewBox bounds. When omitted, the union of transformed polygon
   * points is used. The latter excludes empty paths but is sufficient for a
   * silhouette and still handles negative origins.
   */
  bounds?: Bounds;
  /** Longest-side pixel count; defaults to 2048 and is capped at 4096. */
  resolution?: number;
}

interface ScanEdge {
  yMin: number;
  yMax: number;
  /** x at `yMin`. */
  xAtMin: number;
  /** dx/dy, used to evaluate x at the pixel-center scanline. */
  dxdy: number;
  /** +1 when the edge goes down (increasing y), -1 when it goes up. */
  winding: number;
}

interface Crossing {
  x: number;
  winding: number;
}

function isFinitePoint(point: Vec2): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

/** Build half-open scan edges from all implicitly closed polygons. */
function buildEdges(
  polygons: readonly (readonly Vec2[])[],
  ctm: AffineMatrix,
): ScanEdge[] {
  const edges: ScanEdge[] = [];

  for (const polygon of polygons) {
    if (polygon.length < 2) continue;

    const points: Vec2[] = [];
    for (const point of polygon) {
      if (!isFinitePoint(point)) continue;
      const transformed = applyToPoint(ctm, point);
      if (isFinitePoint(transformed)) points.push(transformed);
    }
    if (points.length < 2) continue;

    for (let index = 0; index < points.length; index += 1) {
      const start = points[index];
      const end = points[(index + 1) % points.length];
      if (start === undefined || end === undefined) continue;
      if (start.y === end.y) continue;

      if (end.y > start.y) {
        edges.push({
          yMin: start.y,
          yMax: end.y,
          xAtMin: start.x,
          dxdy: (end.x - start.x) / (end.y - start.y),
          winding: 1,
        });
      } else {
        edges.push({
          yMin: end.y,
          yMax: start.y,
          xAtMin: end.x,
          dxdy: (start.x - end.x) / (start.y - end.y),
          winding: -1,
        });
      }
    }
  }

  return edges;
}

/** Fill the pixel centers inside `[xStart, xEnd)` on one mask row. */
function fillSpan(mask: RasterMask, row: number, xStart: number, xEnd: number): void {
  if (!(xEnd > xStart)) return;

  const inversePixelSize = 1 / mask.pixelSize;
  const first = Math.ceil((xStart - mask.origin.x) * inversePixelSize - 0.5);
  const lastExclusive = Math.ceil((xEnd - mask.origin.x) * inversePixelSize - 0.5);
  const from = Math.max(0, first);
  const to = Math.min(mask.width, lastExclusive);

  if (to > from) {
    mask.data.fill(1, row * mask.width + from, row * mask.width + to);
  }
}

/** Fill one path's edges into the mask using its own fill rule. */
function fillPath(mask: RasterMask, edges: ScanEdge[], fillRule: FillRule): void {
  if (edges.length === 0) return;

  edges.sort(
    (a, b) =>
      a.yMin - b.yMin ||
      a.xAtMin - b.xAtMin ||
      a.yMax - b.yMax ||
      a.winding - b.winding,
  );

  const active: ScanEdge[] = [];
  const crossings: Crossing[] = [];
  let nextEdge = 0;

  for (let row = 0; row < mask.height; row += 1) {
    const y = mask.origin.y + (row + 0.5) * mask.pixelSize;

    while (nextEdge < edges.length) {
      const edge = edges[nextEdge];
      if (edge === undefined || edge.yMin > y) break;
      active.push(edge);
      nextEdge += 1;
    }

    for (let index = active.length - 1; index >= 0; index -= 1) {
      const edge = active[index];
      if (edge !== undefined && edge.yMax <= y) {
        active.splice(index, 1);
      }
    }

    if (active.length === 0) {
      if (nextEdge >= edges.length) break;
      continue;
    }

    crossings.length = 0;
    for (const edge of active) {
      const x = edge.xAtMin + (y - edge.yMin) * edge.dxdy;
      if (Number.isFinite(x)) crossings.push({ x, winding: edge.winding });
    }

    crossings.sort((a, b) => a.x - b.x || a.winding - b.winding);

    let winding = 0;
    let parity = 0;

    for (let index = 0; index < crossings.length; index += 1) {
      const crossing = crossings[index];
      if (crossing === undefined) continue;

      if (fillRule === 'evenodd') parity ^= 1;
      else winding += crossing.winding;

      const next = crossings[index + 1];
      if (next === undefined) break;

      const inside = fillRule === 'evenodd' ? parity !== 0 : winding !== 0;
      if (inside) fillSpan(mask, row, crossing.x, next.x);
    }
  }
}

function boundsOfPaths(paths: readonly RasterPath[]): Bounds | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let found = false;

  for (const path of paths) {
    const ctm = path.ctm ?? identity;
    for (const polygon of path.polygons) {
      for (const point of polygon) {
        if (!isFinitePoint(point)) continue;
        const transformed = applyToPoint(ctm, point);
        if (!isFinitePoint(transformed)) continue;
        found = true;
        if (transformed.x < minX) minX = transformed.x;
        if (transformed.y < minY) minY = transformed.y;
        if (transformed.x > maxX) maxX = transformed.x;
        if (transformed.y > maxY) maxY = transformed.y;
      }
    }
  }

  return found ? { minX, minY, maxX, maxY } : null;
}

/**
 * Rasterize flattened paths into a binary mask.
 *
 * Each path is filled with its own `nonzero` or `evenodd` rule; the results are
 * unioned. With no explicit `bounds`, the transformed polygon extents are used.
 * Empty inputs yield a finite empty 1x1 mask.
 */
export function rasterizePaths(
  paths: readonly RasterPath[],
  options: RasterizePathsOptions = {},
): RasterMask {
  const bounds =
    options.bounds ?? boundsOfPaths(paths) ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  const mask = createMask(bounds, options.resolution);

  for (const path of paths) {
    const fillRule: FillRule = path.fillRule === 'evenodd' ? 'evenodd' : 'nonzero';
    const edges = buildEdges(path.polygons, path.ctm ?? identity);
    fillPath(mask, edges, fillRule);
  }

  return mask;
}

/**
 * Adapt a parsed SVG path record (task 03) to raster input.
 *
 * The path model is not modified; flattening is a pure operation. The default
 * tolerance is small relative to the default 2048 px raster (about 0.038 viewBox
 * units per pixel for the fixture).
 */
export function rasterPathFromRecord(
  record: PathElementRecord,
  tolerance = 0.01,
): RasterPath {
  return {
    polygons: flattenPath(record.path, tolerance),
    fillRule: record.fillRule,
    ctm: record.ctm,
  };
}
