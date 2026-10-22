/**
 * Barycentric deformation field over an immutable rest mesh.
 *
 * A field binds the immutable rest mesh topology to one set of solved vertex
 * positions (`x, y` per vertex, vertex-index order). Mapping a rest-space point
 * is:
 *
 *   1. locate the containing rest triangle in a deterministic uniform grid;
 *   2. take the point's rest barycentric weights in that triangle;
 *   3. interpolate the solved vertex positions with those weights.
 *
 * Points outside the mesh never fail: the default `outside: 'nearest'` fallback
 * clamps to the closest surface point of the closest rest triangle (continuous,
 * piecewise linear, a fold at the boundary); `outside: 'mls'` evaluates the same
 * rigid MLS point transform the solver uses, which is smooth but generally does
 * not meet the boundary interpolation, so a fold can appear at the mesh edge.
 * Both are finite for finite input and deterministic.
 *
 * `inverseTransformPoint` builds a second grid over the **deformed** vertex
 * positions, locates the posed point there, and maps the deformed barycentric
 * weights back onto the rest triangle. It returns `null` for a posed point that
 * is outside the deformed mesh (no extrapolation). Inverse mapping is exact up
 * to floating point for interior points because both directions use the same
 * barycentric weights.
 *
 * Identity: when every solved position equals its rest vertex bit-for-bit the
 * field is flagged `isIdentity` and every transform is the exact identity. This
 * is the explicit, deterministic fast path that leaves the source artwork
 * unchanged; it is computed by comparison, not by an epsilon.
 *
 * Coordinates are always source-SVG viewBox user units. Callers pass **rest**
 * coordinates; the field never accepts or returns already-deformed rest
 * coordinates. `restMesh` and `positions` are treated as immutable values.
 */

import type { Vec2 } from '../geometry/point.js';
import type { MeshData } from '../mesh/generate.js';
import {
  createTriangleGrid,
  locateTriangleInGrid,
  nearestTrianglePoint,
  type Barycentric,
  type TriangleGrid,
} from '../mesh/pointLocation.js';
import type { Pin } from '../rig/types.js';
import { createMlsPointTransform, type MlsPointTransform } from '../solvers/mls.js';

/** Outside-mesh fallback for rest → current mapping. */
export type OutsideFallback = 'nearest' | 'mls';

/** Options for {@link createDeformationField}. */
export interface DeformationFieldOptions {
  /** Outside-mesh behavior; default `'nearest'`. */
  outside?: OutsideFallback;
  /**
   * Pins used by the `'mls'` outside fallback (in the same rest/current form the
   * solver receives). Ignored by `'nearest'`. Defaults to no pins, i.e. the MLS
   * fallback is then the identity.
   */
  mlsPins?: readonly Pin[];
  /** Prebuilt rest-mesh triangle grid. When omitted, one is built from `restMesh`. */
  restGrid?: TriangleGrid;
}

/** Rest → current mapping plus its inverse, bound to one solved pose. */
export interface DeformationField {
  /** Immutable rest mesh the field was built for (referenced, never mutated). */
  readonly restMesh: MeshData;
  /**
   * Solved `x, y` pairs per rest vertex. A private copy owned by the field;
   * callers must not mutate it.
   */
  readonly positions: Float64Array;
  /** Effective outside-mesh fallback. */
  readonly outside: OutsideFallback;
  /** True when `positions` equals the rest vertices exactly (bit-for-bit). */
  readonly isIdentity: boolean;

  /** Map one rest-space point to the current pose. */
  transformPoint(x: number, y: number): Vec2;
  /**
   * Map `x, y` pairs in a `Float64Array` to a new `Float64Array`. The result is
   * exactly what repeated {@link transformPoint} calls produce; the input array
   * is never modified.
   */
  transformPoints(points: Float64Array): Float64Array;
  /**
   * Map one posed point back to rest space, or `null` when it lies outside the
   * deformed mesh. Never extrapolates.
   */
  inverseTransformPoint(x: number, y: number): Vec2 | null;
}

/** True when every solved position equals its rest vertex bit-for-bit. */
export function isIdentityPositions(
  restMesh: Pick<MeshData, 'vertices'>,
  positions: Float64Array,
): boolean {
  const vertexCount = restMesh.vertices.length;
  if (positions.length !== vertexCount * 2) return false;
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const rest = restMesh.vertices[vertex];
    if (rest === undefined) return false;
    if (positions[vertex * 2] !== rest.x) return false;
    if (positions[vertex * 2 + 1] !== rest.y) return false;
  }
  return true;
}

function interpolatePositions(
  positions: Float64Array,
  triangle: readonly [number, number, number],
  barycentric: Barycentric,
): Vec2 {
  const [a, b, c] = triangle;
  const wa = barycentric[0];
  const wb = barycentric[1];
  const wc = barycentric[2];
  return {
    x: wa * positions[a * 2]! + wb * positions[b * 2]! + wc * positions[c * 2]!,
    y: wa * positions[a * 2 + 1]! + wb * positions[b * 2 + 1]! + wc * positions[c * 2 + 1]!,
  };
}

function interpolateVertices(
  vertices: readonly Vec2[],
  triangle: readonly [number, number, number],
  barycentric: Barycentric,
): Vec2 {
  const [a, b, c] = triangle;
  const va = vertices[a]!;
  const vb = vertices[b]!;
  const vc = vertices[c]!;
  const wa = barycentric[0];
  const wb = barycentric[1];
  const wc = barycentric[2];
  return {
    x: wa * va.x + wb * vb.x + wc * vc.x,
    y: wa * va.y + wb * vb.y + wc * vc.y,
  };
}

export function resolveOutsideFallback(
  value: OutsideFallback | undefined,
): OutsideFallback {
  const outside = value ?? 'nearest';
  if (outside !== 'nearest' && outside !== 'mls') {
    throw new RangeError(
      `Deformation field outside fallback must be "nearest" or "mls", received "${String(outside)}".`,
    );
  }
  return outside;
}

/**
 * Build a deformation field from an immutable rest mesh and solved positions.
 *
 * Throws `RangeError` when `positions` does not have two values per rest vertex.
 * Non-finite positions are not rejected: the solver registry reports those, and
 * the field maps them through (they stay non-finite) rather than hiding the
 * solver problem.
 */
export function createDeformationField(
  restMesh: MeshData,
  positions: Float64Array,
  options: DeformationFieldOptions = {},
): DeformationField {
  const expectedLength = restMesh.vertices.length * 2;
  if (positions.length !== expectedLength) {
    throw new RangeError(
      `Deformation field positions must contain ${expectedLength} values (2 per rest vertex), received ${positions.length}.`,
    );
  }

  const outside = resolveOutsideFallback(options.outside);
  const solved = Float64Array.from(positions);
  const isIdentity = isIdentityPositions(restMesh, solved);
  const restGrid: TriangleGrid = options.restGrid ?? createTriangleGrid(restMesh);

  let mlsTransform: MlsPointTransform | null = null;
  if (outside === 'mls') {
    mlsTransform = createMlsPointTransform(
      options.mlsPins ?? [],
      restMesh.vertices.length,
    );
  }

  let deformedGrid: TriangleGrid | null = null;
  const getDeformedGrid = (): TriangleGrid => {
    if (deformedGrid === null) {
      const vertices: Vec2[] = new Array<Vec2>(restMesh.vertices.length);
      for (let vertex = 0; vertex < vertices.length; vertex += 1) {
        vertices[vertex] = {
          x: solved[vertex * 2]!,
          y: solved[vertex * 2 + 1]!,
        };
      }
      deformedGrid = createTriangleGrid({ vertices, triangles: restMesh.triangles });
    }
    return deformedGrid;
  };

  const mapPoint = (x: number, y: number): Vec2 => {
    if (isIdentity) return { x, y };
    if (!Number.isFinite(x) || !Number.isFinite(y)) return { x, y };

    const location = locateTriangleInGrid(restGrid, { x, y });
    if (location !== null) {
      const triangle = restGrid.mesh.triangles[location.triangleIndex]!;
      return interpolatePositions(solved, triangle, location.barycentric);
    }

    if (mlsTransform !== null) {
      const mapped = mlsTransform.transformPoint({ x, y });
      return mapped ?? { x, y };
    }

    const nearest = nearestTrianglePoint({ x, y }, restGrid.mesh, restGrid);
    if (nearest !== null) {
      const triangle = restGrid.mesh.triangles[nearest.triangleIndex]!;
      return interpolatePositions(solved, triangle, nearest.barycentric);
    }

    // Empty or fully degenerate mesh: the field is the identity for this point.
    return { x, y };
  };

  const transformPoint = (x: number, y: number): Vec2 => mapPoint(x, y);

  const transformPoints = (points: Float64Array): Float64Array => {
    if (!(points instanceof Float64Array)) {
      throw new TypeError('DeformationField.transformPoints expects a Float64Array.');
    }
    if (points.length % 2 !== 0) {
      throw new RangeError(
        `DeformationField.transformPoints expects x/y pairs, received ${points.length} values.`,
      );
    }
    if (isIdentity) return Float64Array.from(points);

    const result = new Float64Array(points.length);
    for (let index = 0; index < points.length; index += 2) {
      const mapped = mapPoint(points[index]!, points[index + 1]!);
      result[index] = mapped.x;
      result[index + 1] = mapped.y;
    }
    return result;
  };

  const inverseTransformPoint = (x: number, y: number): Vec2 | null => {
    if (isIdentity) return { x, y };
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;

    const grid = getDeformedGrid();
    const location = locateTriangleInGrid(grid, { x, y });
    if (location === null) return null;
    const triangle = restMesh.triangles[location.triangleIndex];
    if (triangle === undefined) return null;
    return interpolateVertices(restMesh.vertices, triangle, location.barycentric);
  };

  return {
    restMesh,
    positions: solved,
    outside,
    isIdentity,
    transformPoint,
    transformPoints,
    inverseTransformPoint,
  };
}
