/**
 * Pin insertion into the immutable rest mesh.
 *
 * Point location is deliberately small and deterministic:
 *   1. reuse a vertex within `epsilon`;
 *   2. otherwise split the nearest triangle edge within `epsilon`;
 *   3. otherwise split the containing triangle into three.
 *
 * The epsilon is an absolute distance in viewBox user units. At the fixture's
 * default mesh scale (`targetEdgeLength` 1.0) `1e-6` is far below one raster
 * pixel, so a click is only snapped when it is effectively on the vertex/edge;
 * points farther away are inserted at their exact coordinates.
 *
 * A triangle split adds three triangles in place of one (`+2` triangle count).
 * An interior shared edge split replaces both adjacent triangles with two each
 * (`+2` overall); a boundary edge split replaces one with two (`+1`). The new
 * vertex is appended to the vertex array, so existing vertex indices stay valid.
 */

import type { Vec2 } from '../geometry/point.js';
import { meshBounds, triangleSignedArea, type Triangle } from '../mesh/quality.js';
import type { MeshData } from '../mesh/generate.js';
import { cloneMeshData } from './immutable.js';

/** Default point-location tolerance in viewBox user units. */
export const PIN_POINT_EPSILON = 1e-6;

/** Barycentric tolerance used only after vertex/edge snapping has failed. */
const BARYCENTRIC_EPSILON = 1e-12;

/** Stable failure codes for callers that need to report a warning. */
export type PinInsertionErrorCode =
  | 'invalid-point'
  | 'outside-mesh'
  | 'non-manifold-edge'
  | 'degenerate-split';

/** Raised when a point cannot be inserted into the rest mesh safely. */
export class PinInsertionError extends Error {
  readonly code: PinInsertionErrorCode;

  constructor(code: PinInsertionErrorCode, message: string) {
    super(message);
    this.name = 'PinInsertionError';
    this.code = code;
  }
}

/** Result of inserting a point into the rest mesh. */
export interface MeshInsertion {
  /** A new mesh value; the input mesh is never mutated. */
  readonly mesh: MeshData;
  /** Index of the new/reused vertex in `mesh.vertices`. */
  readonly meshVertex: number;
  /** Snapped position stored on the pin (`rest`/`position`). */
  readonly position: Vec2;
  /** Whether a vertex was reused or a triangle/edge was split. */
  readonly location: 'vertex' | 'edge' | 'triangle';
}

/** Options for {@link insertMeshVertex}. */
export interface InsertMeshVertexOptions {
  /** Absolute point-location tolerance in viewBox units; defaults to 1e-6. */
  epsilon?: number;
}

interface ClosestEdge {
  a: number;
  b: number;
  point: Vec2;
  distanceSquared: number;
}

function assertFinitePoint(point: Vec2): void {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new PinInsertionError(
      'invalid-point',
      `Pin coordinates must be finite, received (${String(point.x)}, ${String(point.y)}).`,
    );
  }
}

function resolveEpsilon(value: number | undefined): number {
  const epsilon = value ?? PIN_POINT_EPSILON;
  if (!Number.isFinite(epsilon) || epsilon < 0) {
    throw new RangeError('Pin insertion epsilon must be a finite, non-negative number.');
  }
  return epsilon;
}

function closestPointOnSegment(
  point: Vec2,
  start: Vec2,
  end: Vec2,
): { point: Vec2; distanceSquared: number } {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;

  let t = 0;
  if (lengthSquared > 0) {
    t = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }

  const projected = { x: start.x + dx * t, y: start.y + dy * t };
  const ex = point.x - projected.x;
  const ey = point.y - projected.y;
  return { point: projected, distanceSquared: ex * ex + ey * ey };
}

function pointInsideTriangle(point: Vec2, a: Vec2, b: Vec2, c: Vec2): boolean {
  const area = triangleSignedArea(a, b, c);
  if (!(Math.abs(area) > 0)) return false;

  const wa = triangleSignedArea(point, b, c) / area;
  const wb = triangleSignedArea(a, point, c) / area;
  const wc = triangleSignedArea(a, b, point) / area;
  return (
    wa >= -BARYCENTRIC_EPSILON &&
    wb >= -BARYCENTRIC_EPSILON &&
    wc >= -BARYCENTRIC_EPSILON
  );
}

/**
 * Split one triangle across edge `a`–`b` at new vertex `n`.
 *
 * Returns `null` when the triangle does not contain the edge. The original
 * winding is preserved because the two output triangles are built in the same
 * cyclic order as the input triangle.
 */
function splitTriangleOnEdge(
  triangle: Triangle,
  a: number,
  b: number,
  n: number,
): Triangle[] | null {
  const indexA = triangle.indexOf(a);
  const indexB = triangle.indexOf(b);
  if (indexA < 0 || indexB < 0) return null;

  if ((indexA + 1) % 3 === indexB) {
    const third = triangle[(indexA + 2) % 3];
    if (third === undefined) return null;
    return [
      [a, n, third],
      [n, b, third],
    ];
  }

  if ((indexB + 1) % 3 === indexA) {
    const third = triangle[(indexB + 2) % 3];
    if (third === undefined) return null;
    return [
      [b, n, third],
      [n, a, third],
    ];
  }

  return null;
}

function assertPositiveTriangles(
  vertices: readonly Vec2[],
  triangles: readonly Triangle[],
): void {
  for (const [ia, ib, ic] of triangles) {
    const a = vertices[ia];
    const b = vertices[ib];
    const c = vertices[ic];
    if (a === undefined || b === undefined || c === undefined) {
      throw new PinInsertionError('degenerate-split', 'A split triangle references a missing vertex.');
    }
    const area = triangleSignedArea(a, b, c);
    if (!Number.isFinite(area) || area <= 0) {
      throw new PinInsertionError(
        'degenerate-split',
        'Point insertion would create a degenerate or inverted triangle; the pin was not added.',
      );
    }
  }
}

function updateStats(mesh: MeshData): void {
  mesh.stats = {
    vertexCount: mesh.vertices.length,
    triangleCount: mesh.triangles.length,
    bbox: meshBounds(mesh.vertices),
    components: mesh.stats.components,
  };
}

/**
 * Insert a pin point into the rest mesh as a vertex.
 *
 * Returns a new `MeshData` value and the vertex index to store on the pin. The
 * input mesh is never mutated. Throws {@link PinInsertionError} for coordinates
 * outside the mesh or when an edge split would not stay manifold.
 */
export function insertMeshVertex(
  mesh: MeshData,
  point: Vec2,
  options: InsertMeshVertexOptions = {},
): MeshInsertion {
  assertFinitePoint(point);
  const epsilon = resolveEpsilon(options.epsilon);
  const epsilonSquared = epsilon * epsilon;

  const working = cloneMeshData(mesh);
  if (working.vertices.length === 0 || working.triangles.length === 0) {
    throw new PinInsertionError(
      'outside-mesh',
      `Cannot add a pin at (${point.x}, ${point.y}) because the rest mesh is empty.`,
    );
  }

  // 1. Reuse an existing vertex within epsilon.
  for (let index = 0; index < working.vertices.length; index += 1) {
    const vertex = working.vertices[index];
    if (vertex === undefined) continue;
    const dx = point.x - vertex.x;
    const dy = point.y - vertex.y;
    if (dx * dx + dy * dy <= epsilonSquared) {
      return {
        mesh: working,
        meshVertex: index,
        position: { x: vertex.x, y: vertex.y },
        location: 'vertex',
      };
    }
  }

  // 2. Split the nearest triangle edge within epsilon.
  let closest: ClosestEdge | null = null;
  for (let triangleIndex = 0; triangleIndex < working.triangles.length; triangleIndex += 1) {
    const triangle = working.triangles[triangleIndex];
    if (triangle === undefined) continue;

    for (let edgeIndex = 0; edgeIndex < 3; edgeIndex += 1) {
      const a = triangle[edgeIndex];
      const b = triangle[(edgeIndex + 1) % 3];
      if (a === undefined || b === undefined) continue;
      const start = working.vertices[a];
      const end = working.vertices[b];
      if (start === undefined || end === undefined) continue;

      const closestPoint = closestPointOnSegment(point, start, end);
      if (closestPoint.distanceSquared > epsilonSquared) continue;
      if (closest === null || closestPoint.distanceSquared < closest.distanceSquared) {
        closest = {
          a,
          b,
          point: closestPoint.point,
          distanceSquared: closestPoint.distanceSquared,
        };
      }
    }
  }

  if (closest !== null) {
    const newVertex = working.vertices.length;
    working.vertices.push({ x: closest.point.x, y: closest.point.y });

    const nextTriangles: Triangle[] = [];
    let adjacentTriangles = 0;
    for (const triangle of working.triangles) {
      const split = splitTriangleOnEdge(triangle, closest.a, closest.b, newVertex);
      if (split === null) {
        nextTriangles.push([triangle[0], triangle[1], triangle[2]]);
        continue;
      }
      adjacentTriangles += 1;
      nextTriangles.push(...split);
    }

    if (adjacentTriangles === 0) {
      throw new PinInsertionError(
        'outside-mesh',
        `Cannot add a pin at (${point.x}, ${point.y}) because its containing edge was not found.`,
      );
    }
    if (adjacentTriangles > 2) {
      throw new PinInsertionError(
        'non-manifold-edge',
        `Cannot split edge ${closest.a}–${closest.b}: it is shared by ${adjacentTriangles} triangles.`,
      );
    }

    assertPositiveTriangles(working.vertices, nextTriangles);
    working.triangles = nextTriangles;
    updateStats(working);

    return {
      mesh: working,
      meshVertex: newVertex,
      position: { x: closest.point.x, y: closest.point.y },
      location: 'edge',
    };
  }

  // 3. Split the containing triangle into three.
  for (let triangleIndex = 0; triangleIndex < working.triangles.length; triangleIndex += 1) {
    const triangle = working.triangles[triangleIndex];
    if (triangle === undefined) continue;
    const [a, b, c] = triangle;
    const va = working.vertices[a];
    const vb = working.vertices[b];
    const vc = working.vertices[c];
    if (va === undefined || vb === undefined || vc === undefined) continue;
    if (!pointInsideTriangle(point, va, vb, vc)) continue;

    const newVertex = working.vertices.length;
    working.vertices.push({ x: point.x, y: point.y });

    const replacement: Triangle[] = [
      [a, b, newVertex],
      [b, c, newVertex],
      [c, a, newVertex],
    ];
    assertPositiveTriangles(working.vertices, replacement);

    const nextTriangles: Triangle[] = [];
    for (let index = 0; index < working.triangles.length; index += 1) {
      const current = working.triangles[index];
      if (current === undefined) continue;
      if (index === triangleIndex) nextTriangles.push(...replacement);
      else nextTriangles.push([current[0], current[1], current[2]]);
    }

    working.triangles = nextTriangles;
    updateStats(working);

    return {
      mesh: working,
      meshVertex: newVertex,
      position: { x: point.x, y: point.y },
      location: 'triangle',
    };
  }

  throw new PinInsertionError(
    'outside-mesh',
    `Cannot add a pin at (${point.x}, ${point.y}) because it is outside the rest mesh.`,
  );
}
