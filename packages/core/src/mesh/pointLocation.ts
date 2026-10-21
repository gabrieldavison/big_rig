/**
 * Deterministic point location for triangle meshes.
 *
 * A uniform grid is built over the triangles (cell → triangle lists stored in a
 * CSR layout). `locateTriangle` looks up the cell that contains the query point
 * and tests the triangles registered there in ascending triangle-index order, so
 * a point that lies exactly on an edge shared by two triangles always resolves
 * the same way. Because the barycentric weights of a point on a shared edge are
 * zero for the vertex that is not on that edge, both triangles produce the same
 * interpolated result; the chosen `triangleIndex` is only a tie-breaker.
 *
 * Tolerance: containment is tested on the barycentric weights with an absolute
 * epsilon of {@link POINT_LOCATION_BARYCENTRIC_EPSILON} (`1e-12`). The weights
 * are ratios of signed areas, so in viewBox units the effective positional
 * tolerance is roughly `1e-12 × edge length` (about `1e-12` at the fixture's
 * 1.0-unit mesh scale). It only absorbs floating-point noise on an edge; it is
 * far below the pin insertion epsilon (`1e-6`).
 *
 * Outside-mesh points: {@link nearestTrianglePoint} returns the closest surface
 * point, expressed as clamped barycentric weights plus the closest edge. The
 * clamping is a continuous function of the query point, so a field built from it
 * has no jump across the mesh boundary; it is only piecewise linear (a fold at
 * the boundary) and therefore not differentiable there.
 *
 * The grid is a pure value: the mesh arrays are referenced, never mutated. Build
 * a new grid for a changed mesh (or for deformed vertex positions).
 */

import type { Vec2 } from '../geometry/point.js';
import { meshBounds, triangleSignedArea, type BBox } from './quality.js';

/** Minimal mesh view: vertices of rest or deformed geometry plus topology. */
export interface TriangleMeshView {
  readonly vertices: readonly Vec2[];
  readonly triangles: readonly (readonly [number, number, number])[];
}

/** Barycentric weights `[w0, w1, w2]` for the triangle's `[a, b, c]` vertices. */
export type Barycentric = readonly [number, number, number];

/**
 * Absolute barycentric tolerance for "the point is on/in this triangle".
 * Weights are area ratios, so this is a relative geometric tolerance.
 */
export const POINT_LOCATION_BARYCENTRIC_EPSILON = 1e-12;

/** Default upper bound on grid columns and rows. */
export const TRIANGLE_GRID_MAX_DIMENSION = 512;

/** Smallest grid cell in viewBox units (guards degenerate extents). */
export const TRIANGLE_GRID_MIN_CELL_SIZE = 1e-9;

/** Safety bound on total cell → triangle entries. */
export const TRIANGLE_GRID_MAX_ENTRIES = 4_000_000;

/** A triangle that contains the query point. */
export interface PointLocation {
  /** Index into `mesh.triangles`. */
  readonly triangleIndex: number;
  /** Weights of the query point in that triangle (all `>= 0` up to tolerance). */
  readonly barycentric: Barycentric;
}

/** Closest mesh point for a query point outside (or inside) the mesh. */
export interface NearestPointLocation extends PointLocation {
  /** Distance from the query point to the mesh surface in viewBox units. */
  readonly distance: number;
  /** Closest point on the triangle. */
  readonly closestPoint: Vec2;
  /** True when the query point is inside a triangle (`distance === 0`). */
  readonly insideTriangle: boolean;
  /**
   * Mesh edge the closest point lies on as `[startVertex, endVertex]`, or `null`
   * when the query point is inside the triangle.
   */
  readonly closestEdge: readonly [number, number] | null;
}

/** Deterministic uniform grid over a mesh's triangles. */
export interface TriangleGrid {
  /** Mesh the grid was built for (referenced, never mutated). */
  readonly mesh: TriangleMeshView;
  /** Vertex bounds of the mesh. */
  readonly bbox: BBox;
  /** World coordinate of cell `(0, 0)`'s minimum corner. */
  readonly originX: number;
  readonly originY: number;
  /** Uniform cell size in viewBox units. */
  readonly cellSize: number;
  readonly columns: number;
  readonly rows: number;
  /** CSR offsets into `cellTriangles`, length `columns * rows + 1`. */
  readonly cellStart: Int32Array;
  /** Triangle indices per cell, ascending per cell. */
  readonly cellTriangles: Int32Array;
}

/** Options for {@link createTriangleGrid}. */
export interface TriangleGridOptions {
  /** Upper bound on grid columns/rows; default 512. */
  maxDimension?: number;
  /** Explicit uniform cell size in viewBox units (may be enlarged by the entry cap). */
  cellSize?: number;
}

interface TriangleCellRange {
  minColumn: number;
  maxColumn: number;
  minRow: number;
  maxRow: number;
}

interface ClosestTrianglePoint {
  barycentric: Barycentric;
  closestPoint: Vec2;
  distance: number;
  distanceSquared: number;
  insideTriangle: boolean;
  closestEdge: readonly [number, number] | null;
}

function clampIndex(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Barycentric weights of `point` in triangle `a`, `b`, `c`.
 *
 * Returns `null` for a degenerate triangle (zero area) or non-finite input. The
 * weights are signed-area ratios, so they are positive inside the triangle
 * regardless of its winding.
 */
export function triangleBarycentric(
  point: Vec2,
  a: Vec2,
  b: Vec2,
  c: Vec2,
): Barycentric | null {
  const area = triangleSignedArea(a, b, c);
  if (!Number.isFinite(area) || !(Math.abs(area) > 0)) return null;

  const weightA = triangleSignedArea(point, b, c) / area;
  const weightB = triangleSignedArea(a, point, c) / area;
  const weightC = triangleSignedArea(a, b, point) / area;
  if (
    !Number.isFinite(weightA) ||
    !Number.isFinite(weightB) ||
    !Number.isFinite(weightC)
  ) {
    return null;
  }

  return [weightA, weightB, weightC];
}

/** Whether every barycentric weight is inside the containment tolerance. */
export function barycentricContains(
  barycentric: Barycentric,
  epsilon: number = POINT_LOCATION_BARYCENTRIC_EPSILON,
): boolean {
  return (
    barycentric[0] >= -epsilon &&
    barycentric[1] >= -epsilon &&
    barycentric[2] >= -epsilon
  );
}

function triangleVertices(
  mesh: TriangleMeshView,
  triangleIndex: number,
): readonly [Vec2, Vec2, Vec2] | null {
  const triangle = mesh.triangles[triangleIndex];
  if (triangle === undefined) return null;
  const a = mesh.vertices[triangle[0]];
  const b = mesh.vertices[triangle[1]];
  const c = mesh.vertices[triangle[2]];
  if (a === undefined || b === undefined || c === undefined) return null;
  return [a, b, c];
}

function computeCellRanges(
  mesh: TriangleMeshView,
  originX: number,
  originY: number,
  cellSize: number,
  columns: number,
  rows: number,
): (TriangleCellRange | null)[] {
  const ranges: (TriangleCellRange | null)[] = [];

  for (let triangleIndex = 0; triangleIndex < mesh.triangles.length; triangleIndex += 1) {
    const vertices = triangleVertices(mesh, triangleIndex);
    if (vertices === null) {
      ranges.push(null);
      continue;
    }
    const [a, b, c] = vertices;
    const area = triangleSignedArea(a, b, c);
    if (!Number.isFinite(area) || !(Math.abs(area) > 0)) {
      // A zero-area triangle can never contain a point or be a closest surface.
      ranges.push(null);
      continue;
    }

    const minX = Math.min(a.x, b.x, c.x);
    const minY = Math.min(a.y, b.y, c.y);
    const maxX = Math.max(a.x, b.x, c.x);
    const maxY = Math.max(a.y, b.y, c.y);
    if (
      !Number.isFinite(minX) ||
      !Number.isFinite(minY) ||
      !Number.isFinite(maxX) ||
      !Number.isFinite(maxY)
    ) {
      ranges.push(null);
      continue;
    }

    ranges.push({
      // The cell that contains a coordinate is `floor((value - origin) / cell)`,
      // inclusive at both ends, so a point exactly on a bbox edge is found.
      minColumn: clampIndex(Math.floor((minX - originX) / cellSize), 0, columns - 1),
      maxColumn: clampIndex(Math.floor((maxX - originX) / cellSize), 0, columns - 1),
      minRow: clampIndex(Math.floor((minY - originY) / cellSize), 0, rows - 1),
      maxRow: clampIndex(Math.floor((maxY - originY) / cellSize), 0, rows - 1),
    });
  }

  return ranges;
}

function totalCoverage(ranges: readonly (TriangleCellRange | null)[]): number {
  let total = 0;
  for (const range of ranges) {
    if (range === null) continue;
    total += (range.maxColumn - range.minColumn + 1) * (range.maxRow - range.minRow + 1);
  }
  return total;
}

function idealCellSize(bbox: BBox, triangleCount: number, longestExtent: number): number {
  if (!(longestExtent > 0) || triangleCount === 0) {
    return Math.max(longestExtent, TRIANGLE_GRID_MIN_CELL_SIZE);
  }
  const area = (bbox.maxX - bbox.minX) * (bbox.maxY - bbox.minY);
  if (area > 0) {
    // Roughly one candidate cell per triangle.
    return Math.sqrt(area / triangleCount);
  }
  return longestExtent / Math.max(1, Math.ceil(Math.sqrt(triangleCount)));
}

/**
 * Build a deterministic uniform grid over `mesh`'s triangles.
 *
 * Cell size targets about one cell per triangle; it is enlarged (in powers of
 * two) when the grid would exceed {@link TRIANGLE_GRID_MAX_ENTRIES} entries or
 * `maxDimension`. The build is deterministic: identical input produces an
 * identical grid and identical `cellTriangles` order.
 */
export function createTriangleGrid(
  mesh: TriangleMeshView,
  options: TriangleGridOptions = {},
): TriangleGrid {
  const maxDimension = options.maxDimension ?? TRIANGLE_GRID_MAX_DIMENSION;
  if (!Number.isInteger(maxDimension) || maxDimension < 1) {
    throw new RangeError('Triangle grid maxDimension must be a positive integer.');
  }
  if (options.cellSize !== undefined) {
    if (!Number.isFinite(options.cellSize) || options.cellSize <= 0) {
      throw new RangeError('Triangle grid cellSize must be a finite, positive number.');
    }
  }

  const bbox = meshBounds(mesh.vertices);
  const extentX = bbox.maxX - bbox.minX;
  const extentY = bbox.maxY - bbox.minY;
  const longestExtent = Math.max(extentX, extentY);
  const baseCellSize =
    options.cellSize ?? idealCellSize(bbox, mesh.triangles.length, longestExtent);

  let cellSize = TRIANGLE_GRID_MIN_CELL_SIZE;
  let columns = 1;
  let rows = 1;
  let ranges: (TriangleCellRange | null)[] = computeCellRanges(
    mesh,
    bbox.minX,
    bbox.minY,
    cellSize,
    columns,
    rows,
  );

  for (let attempt = 0; attempt < 32; attempt += 1) {
    const target = Math.max(baseCellSize * 2 ** attempt, TRIANGLE_GRID_MIN_CELL_SIZE);
    columns = extentX > 0 ? clampIndex(Math.ceil(extentX / target), 1, maxDimension) : 1;
    rows = extentY > 0 ? clampIndex(Math.ceil(extentY / target), 1, maxDimension) : 1;
    // Widen the cell so `columns * cellSize` / `rows * cellSize` cover the extent
    // exactly; rounding of `ceil` would otherwise leave a sliver uncovered.
    cellSize = Math.max(
      extentX > 0 ? extentX / columns : TRIANGLE_GRID_MIN_CELL_SIZE,
      extentY > 0 ? extentY / rows : TRIANGLE_GRID_MIN_CELL_SIZE,
      TRIANGLE_GRID_MIN_CELL_SIZE,
    );

    ranges = computeCellRanges(mesh, bbox.minX, bbox.minY, cellSize, columns, rows);
    if (totalCoverage(ranges) <= TRIANGLE_GRID_MAX_ENTRIES) break;
    // Too many entries: retry with larger cells on the next iteration.
    cellSize *= 2;
  }

  const cellCount = columns * rows;
  const cellStart = new Int32Array(cellCount + 1);
  for (const range of ranges) {
    if (range === null) continue;
    for (let row = range.minRow; row <= range.maxRow; row += 1) {
      for (let column = range.minColumn; column <= range.maxColumn; column += 1) {
        const cell = row * columns + column + 1;
        cellStart[cell] = (cellStart[cell] ?? 0) + 1;
      }
    }
  }
  for (let cell = 0; cell < cellCount; cell += 1) {
    cellStart[cell + 1] = (cellStart[cell + 1] ?? 0) + (cellStart[cell] ?? 0);
  }

  const cursor = new Int32Array(cellCount);
  for (let cell = 0; cell < cellCount; cell += 1) {
    cursor[cell] = cellStart[cell]!;
  }

  const cellTriangles = new Int32Array(cellStart[cellCount]!);
  for (let triangleIndex = 0; triangleIndex < ranges.length; triangleIndex += 1) {
    const range = ranges[triangleIndex];
    if (range === undefined || range === null) continue;
    for (let row = range.minRow; row <= range.maxRow; row += 1) {
      for (let column = range.minColumn; column <= range.maxColumn; column += 1) {
        const cell = row * columns + column;
        const write = cursor[cell] ?? 0;
        cellTriangles[write] = triangleIndex;
        cursor[cell] = write + 1;
      }
    }
  }

  return {
    mesh,
    bbox,
    originX: bbox.minX,
    originY: bbox.minY,
    cellSize,
    columns,
    rows,
    cellStart,
    cellTriangles,
  };
}

/**
 * Cell index containing `(x, y)`, or `null` when the point is off the grid.
 *
 * The grid box always contains the mesh bounds, so a point outside the box
 * cannot be inside any triangle. Points exactly on the far edge round up to
 * `columns`/`rows` and are clamped into the last cell.
 */
function cellIndexFor(grid: TriangleGrid, x: number, y: number): number | null {
  if (x < grid.originX || y < grid.originY) return null;
  const maxX = grid.originX + grid.columns * grid.cellSize;
  const maxY = grid.originY + grid.rows * grid.cellSize;
  if (x > maxX || y > maxY) return null;

  const column = clampIndex(Math.floor((x - grid.originX) / grid.cellSize), 0, grid.columns - 1);
  const row = clampIndex(Math.floor((y - grid.originY) / grid.cellSize), 0, grid.rows - 1);
  return row * grid.columns + column;
}

/**
 * Locate `point` in an existing grid.
 *
 * Triangles in the containing cell are tested in ascending index order, so the
 * result is deterministic for points on shared edges/vertices. Degenerate
 * triangles are never returned.
 */
export function locateTriangleInGrid(
  grid: TriangleGrid,
  point: Vec2,
): PointLocation | null {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  const cell = cellIndexFor(grid, point.x, point.y);
  if (cell === null) return null;

  const start = grid.cellStart[cell]!;
  const end = grid.cellStart[cell + 1]!;
  for (let index = start; index < end; index += 1) {
    const triangleIndex = grid.cellTriangles[index]!;
    const vertices = triangleVertices(grid.mesh, triangleIndex);
    if (vertices === null) continue;
    const barycentric = triangleBarycentric(point, vertices[0], vertices[1], vertices[2]);
    if (barycentric === null) continue;
    if (!barycentricContains(barycentric)) continue;
    return { triangleIndex, barycentric };
  }

  return null;
}

/**
 * Locate `point` inside `mesh`.
 *
 * Returns `null` when the point is outside every (non-degenerate) triangle. Pass
 * `grid` to reuse a prebuilt grid for the same mesh; otherwise a grid is built
 * for this call.
 */
export function locateTriangle(
  point: Vec2,
  mesh: TriangleMeshView,
  grid?: TriangleGrid,
): PointLocation | null {
  const resolved = grid ?? createTriangleGrid(mesh);
  return locateTriangleInGrid(resolved, point);
}

function closestOnSegment(
  point: Vec2,
  start: Vec2,
  end: Vec2,
): { t: number; distanceSquared: number; point: Vec2 } {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  let t = 0;
  if (lengthSquared > 0) {
    t = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const x = start.x + dx * t;
  const y = start.y + dy * t;
  const ex = point.x - x;
  const ey = point.y - y;
  return { t, distanceSquared: ex * ex + ey * ey, point: { x, y } };
}

/** Barycentric weights and closest point of `point` on triangle `a`, `b`, `c`. */
function closestPointOnTriangle(
  point: Vec2,
  a: Vec2,
  b: Vec2,
  c: Vec2,
  triangle: readonly [number, number, number],
): ClosestTrianglePoint | null {
  const barycentric = triangleBarycentric(point, a, b, c);
  if (barycentric === null) return null;
  if (barycentricContains(barycentric)) {
    return {
      barycentric,
      closestPoint: { x: point.x, y: point.y },
      distance: 0,
      distanceSquared: 0,
      insideTriangle: true,
      closestEdge: null,
    };
  }

  const edges: readonly (readonly [Vec2, Vec2, readonly [number, number]])[] = [
    [a, b, [triangle[0], triangle[1]]],
    [b, c, [triangle[1], triangle[2]]],
    [c, a, [triangle[2], triangle[0]]],
  ];

  let bestIndex = -1;
  let bestDistanceSquared = Number.POSITIVE_INFINITY;
  let bestClosest: { t: number; distanceSquared: number; point: Vec2 } | null = null;

  for (let edgeIndex = 0; edgeIndex < edges.length; edgeIndex += 1) {
    const [start, end] = edges[edgeIndex]!;
    const closest = closestOnSegment(point, start, end);
    if (closest.distanceSquared < bestDistanceSquared) {
      bestIndex = edgeIndex;
      bestDistanceSquared = closest.distanceSquared;
      bestClosest = closest;
    }
  }

  if (bestClosest === null || bestIndex < 0) return null;
  const edge = edges[bestIndex]![2];
  const t = bestClosest.t;

  // Weights come straight from the edge parameter so the mapping is continuous
  // across edge/vertex boundaries: edge 0 = a→b, 1 = b→c, 2 = c→a.
  const edgeBarycentric: Barycentric =
    bestIndex === 0 ? [1 - t, t, 0] : bestIndex === 1 ? [0, 1 - t, t] : [t, 0, 1 - t];

  return {
    barycentric: edgeBarycentric,
    closestPoint: bestClosest.point,
    distance: Math.sqrt(bestDistanceSquared),
    distanceSquared: bestDistanceSquared,
    insideTriangle: false,
    closestEdge: edge,
  };
}

/** Squared distance from `point` to the rectangle `[minX, maxX] × [minY, maxY]`; `0` inside. */
function rectangleDistanceSquared(
  point: Vec2,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): number {
  const dx = Math.max(0, minX - point.x, point.x - maxX);
  const dy = Math.max(0, minY - point.y, point.y - maxY);
  return dx * dx + dy * dy;
}

/**
 * Closest surface point of `mesh` to `point`.
 *
 * The search starts at the grid cell containing the point (clamped into the
 * grid) and expands one ring of cells at a time. After each ring it compares
 * the best distance found so far against the distance from `point` to the
 * nearest not-yet-visited grid cell (the exact lower bound for the remaining
 * work) and stops as soon as the best distance is strictly smaller, so the
 * result equals an exhaustive scan while visiting only the cells that can still
 * win. Ties resolve to the lowest triangle index. Returns `null` for an
 * empty/degenerate mesh.
 */
export function nearestTrianglePoint(
  point: Vec2,
  mesh: TriangleMeshView,
  grid?: TriangleGrid,
): NearestPointLocation | null {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  const resolved = grid ?? createTriangleGrid(mesh);
  if (resolved.cellTriangles.length === 0) return null;

  const { columns, rows, originX, originY, cellSize } = resolved;
  const centerColumn = clampIndex(
    Math.floor((point.x - originX) / cellSize),
    0,
    columns - 1,
  );
  const centerRow = clampIndex(Math.floor((point.y - originY) / cellSize), 0, rows - 1);

  const gridMaxX = originX + columns * cellSize;
  const gridMaxY = originY + rows * cellSize;

  // Held in an object so TypeScript's control-flow analysis does not assume the
  // value is still `null` after the cell-visiting closure assigns it.
  const best: {
    value: NearestPointLocation | null;
    distanceSquared: number;
    triangleIndex: number;
  } = { value: null, distanceSquared: Number.POSITIVE_INFINITY, triangleIndex: -1 };

  const visitCell = (cell: number): void => {
    const start = resolved.cellStart[cell]!;
    const end = resolved.cellStart[cell + 1]!;
    for (let index = start; index < end; index += 1) {
      const triangleIndex = resolved.cellTriangles[index]!;
      const vertices = triangleVertices(resolved.mesh, triangleIndex);
      if (vertices === null) continue;
      const triangle = resolved.mesh.triangles[triangleIndex]!;
      const closest = closestPointOnTriangle(
        point,
        vertices[0],
        vertices[1],
        vertices[2],
        [triangle[0], triangle[1], triangle[2]],
      );
      if (closest === null) continue;

      const distanceSquared = closest.distanceSquared;
      const better =
        distanceSquared < best.distanceSquared ||
        (distanceSquared === best.distanceSquared && triangleIndex < best.triangleIndex);
      if (!better) continue;

      best.distanceSquared = distanceSquared;
      best.triangleIndex = triangleIndex;
      best.value = {
        triangleIndex,
        barycentric: closest.barycentric,
        distance: closest.distance,
        closestPoint: closest.closestPoint,
        insideTriangle: closest.insideTriangle,
        closestEdge: closest.closestEdge,
      };
    }
  };

  const maxRadius = Math.max(columns, rows);
  for (let radius = 0; radius <= maxRadius; radius += 1) {
    const minColumn = centerColumn - radius;
    const maxColumn = centerColumn + radius;
    const minRow = centerRow - radius;
    const maxRow = centerRow + radius;

    const rowStart = Math.max(minRow, 0);
    const rowEnd = Math.min(maxRow, rows - 1);
    const columnStart = Math.max(minColumn, 0);
    const columnEnd = Math.min(maxColumn, columns - 1);

    for (let row = rowStart; row <= rowEnd; row += 1) {
      const borderRow = row === minRow || row === maxRow;
      if (borderRow) {
        for (let column = columnStart; column <= columnEnd; column += 1) {
          visitCell(row * columns + column);
        }
        continue;
      }
      if (minColumn >= 0) visitCell(row * columns + minColumn);
      if (maxColumn <= columns - 1) visitCell(row * columns + maxColumn);
    }

    // Lower bound for the cells that are still unvisited. Cells outside the
    // searched rectangle are exactly the cells in one of the four strips below
    // (a cell whose column *and* row are inside the rectangle has been visited),
    // so their union is the whole unvisited part of the grid. The rectangle is
    // clipped to the grid first: cells beyond the grid hold no triangles, and a
    // clamped center cell can make the searched rectangle stick out of the grid.
    const searchedMinX = originX + Math.max(minColumn, 0) * cellSize;
    const searchedMaxX = originX + (Math.min(maxColumn, columns - 1) + 1) * cellSize;
    const searchedMinY = originY + Math.max(minRow, 0) * cellSize;
    const searchedMaxY = originY + (Math.min(maxRow, rows - 1) + 1) * cellSize;

    let lowerBoundSquared = Number.POSITIVE_INFINITY;
    if (searchedMinX > originX) {
      // Cells left of the searched rectangle (every row).
      lowerBoundSquared = Math.min(
        lowerBoundSquared,
        rectangleDistanceSquared(point, originX, originY, searchedMinX, gridMaxY),
      );
    }
    if (searchedMaxX < gridMaxX) {
      // Cells right of the searched rectangle (every row).
      lowerBoundSquared = Math.min(
        lowerBoundSquared,
        rectangleDistanceSquared(point, searchedMaxX, originY, gridMaxX, gridMaxY),
      );
    }
    if (searchedMinY > originY) {
      // Cells above the searched rectangle (every column).
      lowerBoundSquared = Math.min(
        lowerBoundSquared,
        rectangleDistanceSquared(point, originX, originY, gridMaxX, searchedMinY),
      );
    }
    if (searchedMaxY < gridMaxY) {
      // Cells below the searched rectangle (every column).
      lowerBoundSquared = Math.min(
        lowerBoundSquared,
        rectangleDistanceSquared(point, originX, searchedMaxY, gridMaxX, gridMaxY),
      );
    }

    // A distance that exactly ties the bound is not enough to prune: an
    // unvisited cell can hold a triangle at exactly that distance and ties
    // resolve to the lowest triangle index. The tiny relative slack keeps that
    // tie intact when the bound and a per-triangle distance round differently.
    if (
      Number.isFinite(lowerBoundSquared) &&
      best.distanceSquared < lowerBoundSquared * (1 - 1e-12)
    ) {
      break;
    }

    if (
      minColumn <= 0 &&
      minRow <= 0 &&
      maxColumn >= columns - 1 &&
      maxRow >= rows - 1
    ) {
      break;
    }
  }

  return best.value;
}
