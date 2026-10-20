/**
 * Mesh quality measurement and validation.
 *
 * The editor and rig persist mesh vertex/triangle arrays, so malformed data must
 * be detected before it reaches a solver. These helpers are pure and do not
 * mutate their input. Triangle orientation follows the contour convention:
 * positive signed area is a `cw` loop in y-down viewBox space. Generated meshes
 * are normalized to positive area by {@link import('./generate.js').generateMesh}.
 *
 * Angles are reported in degrees. Empty meshes produce zeroed statistics rather
 * than `NaN`, so callers can serialize them without special cases.
 */

import type { Bounds } from '../geometry/bezier.js';
import type { Vec2 } from '../geometry/point.js';

/** Axis-aligned mesh bounds in viewBox user units. */
export type BBox = Bounds;

/** A triangle triple of vertex indices. */
export type Triangle = [number, number, number];

/** Aggregate geometric quality of a mesh. */
export interface MeshQuality {
  vertexCount: number;
  triangleCount: number;
  /** Triangles with a non-finite or non-positive signed area. */
  degenerateTriangleCount: number;
  /** Repeated vertex coordinate pairs. */
  duplicateVertexCount: number;
  /** Repeated triangles that use the same vertex set. */
  duplicateTriangleCount: number;
  minTriangleArea: number;
  maxTriangleArea: number;
  minAngleDegrees: number;
  maxAngleDegrees: number;
  /** Number of triangle corners below `sliverAngleDegrees`. */
  sliverTriangleCount: number;
  /** Angle threshold used for `sliverTriangleCount` (default 5 degrees). */
  sliverAngleDegrees: number;
  medianEdgeLength: number;
  p90EdgeLength: number;
  maxEdgeLength: number;
}

export interface MeshValidationIssue {
  /** Stable machine-readable identifier, e.g. `invalid-index`. */
  code: string;
  message: string;
}

export interface MeshValidation {
  valid: boolean;
  issues: MeshValidationIssue[];
  quality: MeshQuality;
}

/** Corner angle below which a triangle is counted as a sliver. */
export const DEFAULT_SLIVER_ANGLE_DEGREES = 5;

/** Signed area of the triangle `a`, `b`, `c` (positive when `cw` in y-down). */
export function triangleSignedArea(a: Vec2, b: Vec2, c: Vec2): number {
  return ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
}

/** Absolute area of the triangle `a`, `b`, `c`. */
export function triangleArea(a: Vec2, b: Vec2, c: Vec2): number {
  return Math.abs(triangleSignedArea(a, b, c));
}

function cornerAngleDegrees(a: Vec2, b: Vec2, c: Vec2): number {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const vx = c.x - a.x;
  const vy = c.y - a.y;
  const cross = ux * vy - uy * vx;
  const dot = ux * vx + uy * vy;
  return (Math.abs(Math.atan2(cross, dot)) * 180) / Math.PI;
}

function vertexKey(point: Vec2): string {
  return `${point.x},${point.y}`;
}

/** Axis-aligned bounds of a vertex list; zeroed for an empty list. */
export function meshBounds(vertices: readonly Vec2[]): BBox {
  if (vertices.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const vertex of vertices) {
    if (!Number.isFinite(vertex.x) || !Number.isFinite(vertex.y)) continue;
    if (vertex.x < minX) minX = vertex.x;
    if (vertex.y < minY) minY = vertex.y;
    if (vertex.x > maxX) maxX = vertex.x;
    if (vertex.y > maxY) maxY = vertex.y;
  }

  if (!(minX <= maxX) || !(minY <= maxY)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Measure triangle/edge quality of a mesh.
 *
 * The function tolerates malformed input (out-of-range indices and non-finite
 * coordinates are skipped) so it can be used to describe a failed mesh before
 * validation rejects it. For a well-formed mesh every triangle contributes.
 */
export function analyzeMeshQuality(
  vertices: readonly Vec2[],
  triangles: readonly (readonly [number, number, number])[],
  sliverAngleDegrees: number = DEFAULT_SLIVER_ANGLE_DEGREES,
): MeshQuality {
  const vertexKeys = new Map<string, number>();
  let duplicateVertexCount = 0;
  for (const vertex of vertices) {
    const key = vertexKey(vertex);
    if (vertexKeys.has(key)) duplicateVertexCount += 1;
    else vertexKeys.set(key, 1);
  }

  const triangleKeys = new Set<string>();
  let duplicateTriangleCount = 0;
  let degenerateTriangleCount = 0;
  let minTriangleArea = Number.POSITIVE_INFINITY;
  let maxTriangleArea = 0;
  let minAngle = Number.POSITIVE_INFINITY;
  let maxAngle = 0;
  let sliverTriangleCount = 0;
  const edgeLengths: number[] = [];

  for (const triangle of triangles) {
    const [ia, ib, ic] = triangle;
    if (!Number.isInteger(ia) || !Number.isInteger(ib) || !Number.isInteger(ic)) {
      degenerateTriangleCount += 1;
      continue;
    }
    const a = vertices[ia];
    const b = vertices[ib];
    const c = vertices[ic];
    if (a === undefined || b === undefined || c === undefined) {
      degenerateTriangleCount += 1;
      continue;
    }
    if (
      !Number.isFinite(a.x) ||
      !Number.isFinite(a.y) ||
      !Number.isFinite(b.x) ||
      !Number.isFinite(b.y) ||
      !Number.isFinite(c.x) ||
      !Number.isFinite(c.y)
    ) {
      degenerateTriangleCount += 1;
      continue;
    }

    const sorted = [ia, ib, ic].sort((first, second) => first - second);
    const key = `${sorted[0]},${sorted[1]},${sorted[2]}`;
    if (triangleKeys.has(key)) duplicateTriangleCount += 1;
    else triangleKeys.add(key);

    const signedArea = triangleSignedArea(a, b, c);
    const area = Math.abs(signedArea);
    if (!(area > 0) || !Number.isFinite(area)) {
      degenerateTriangleCount += 1;
      continue;
    }

    if (area < minTriangleArea) minTriangleArea = area;
    if (area > maxTriangleArea) maxTriangleArea = area;

    const angles = [
      cornerAngleDegrees(a, b, c),
      cornerAngleDegrees(b, c, a),
      cornerAngleDegrees(c, a, b),
    ];
    const triangleMinAngle = Math.min(...angles);
    const triangleMaxAngle = Math.max(...angles);
    if (triangleMinAngle < minAngle) minAngle = triangleMinAngle;
    if (triangleMaxAngle > maxAngle) maxAngle = triangleMaxAngle;
    if (triangleMinAngle < sliverAngleDegrees) sliverTriangleCount += 1;

    edgeLengths.push(
      Math.hypot(b.x - a.x, b.y - a.y),
      Math.hypot(c.x - b.x, c.y - b.y),
      Math.hypot(a.x - c.x, a.y - c.y),
    );
  }

  edgeLengths.sort((first, second) => first - second);
  const edgeCount = edgeLengths.length;

  return {
    vertexCount: vertices.length,
    triangleCount: triangles.length,
    degenerateTriangleCount,
    duplicateVertexCount,
    duplicateTriangleCount,
    minTriangleArea: Number.isFinite(minTriangleArea) ? minTriangleArea : 0,
    maxTriangleArea,
    minAngleDegrees: Number.isFinite(minAngle) ? minAngle : 0,
    maxAngleDegrees: maxAngle,
    sliverTriangleCount,
    sliverAngleDegrees,
    medianEdgeLength:
      edgeCount === 0 ? 0 : (edgeLengths[Math.floor((edgeCount - 1) / 2)] ?? 0),
    p90EdgeLength:
      edgeCount === 0 ? 0 : (edgeLengths[Math.floor((edgeCount - 1) * 0.9)] ?? 0),
    maxEdgeLength: edgeCount === 0 ? 0 : (edgeLengths[edgeCount - 1] ?? 0),
  };
}

/**
 * Validate vertex/triangle arrays and return quality statistics.
 *
 * A valid mesh has finite vertices, integer in-range triangle indices, three
 * distinct vertices per triangle, a positive (non-zero) signed area with the
 * standard `cw`/positive orientation, and no duplicate vertices or triangles.
 */
export function validateMesh(
  vertices: readonly Vec2[],
  triangles: readonly (readonly [number, number, number])[],
  maxIssues = 100,
): MeshValidation {
  const issues: MeshValidationIssue[] = [];
  const addIssue = (code: string, message: string): void => {
    if (issues.length < maxIssues) issues.push({ code, message });
  };

  const seenVertices = new Set<string>();
  for (let index = 0; index < vertices.length; index += 1) {
    const vertex = vertices[index];
    if (vertex === undefined) {
      addIssue('missing-vertex', `Vertex ${index} is missing.`);
      continue;
    }
    if (!Number.isFinite(vertex.x) || !Number.isFinite(vertex.y)) {
      addIssue('non-finite-vertex', `Vertex ${index} has non-finite coordinates.`);
    }
    const key = vertexKey(vertex);
    if (seenVertices.has(key)) {
      addIssue('duplicate-vertex', `Vertex ${index} duplicates an earlier coordinate.`);
    } else {
      seenVertices.add(key);
    }
  }

  const seenTriangles = new Set<string>();
  for (let index = 0; index < triangles.length; index += 1) {
    const triangle = triangles[index];
    if (triangle === undefined) {
      addIssue('missing-triangle', `Triangle ${index} is missing.`);
      continue;
    }
    const [ia, ib, ic] = triangle;
    if (
      !Number.isInteger(ia) ||
      !Number.isInteger(ib) ||
      !Number.isInteger(ic) ||
      ia < 0 ||
      ib < 0 ||
      ic < 0 ||
      ia >= vertices.length ||
      ib >= vertices.length ||
      ic >= vertices.length
    ) {
      addIssue('invalid-index', `Triangle ${index} references a vertex outside the vertex array.`);
      continue;
    }
    if (ia === ib || ib === ic || ia === ic) {
      addIssue('repeated-index', `Triangle ${index} uses the same vertex more than once.`);
      continue;
    }

    const sorted = [ia, ib, ic].sort((first, second) => first - second);
    const key = `${sorted[0]},${sorted[1]},${sorted[2]}`;
    if (seenTriangles.has(key)) {
      addIssue('duplicate-triangle', `Triangle ${index} repeats an earlier triangle.`);
    } else {
      seenTriangles.add(key);
    }

    const a = vertices[ia];
    const b = vertices[ib];
    const c = vertices[ic];
    if (a === undefined || b === undefined || c === undefined) {
      addIssue('missing-vertex', `Triangle ${index} references a missing vertex.`);
      continue;
    }
    const area = triangleSignedArea(a, b, c);
    if (!Number.isFinite(area) || area === 0) {
      addIssue('degenerate-triangle', `Triangle ${index} has zero or non-finite area.`);
    } else if (area < 0) {
      addIssue('inverted-triangle', `Triangle ${index} has negative (inverted) orientation.`);
    }
  }

  const quality = analyzeMeshQuality(vertices, triangles);
  if (issues.length === 0) {
    // analyzeMeshQuality is tolerant, so duplicate/degenerate counts are also
    // treated as validation failures when the explicit checks above missed them.
    if (quality.duplicateVertexCount > 0) {
      addIssue('duplicate-vertex', 'The vertex array contains duplicate coordinates.');
    }
    if (quality.duplicateTriangleCount > 0) {
      addIssue('duplicate-triangle', 'The triangle array contains duplicate triangles.');
    }
    if (quality.degenerateTriangleCount > 0) {
      addIssue('degenerate-triangle', 'The mesh contains degenerate triangles.');
    }
  }

  return { valid: issues.length === 0, issues, quality };
}

/** A compact `min-angle / median-edge` description for logs and reports. */
export function formatMeshQuality(quality: MeshQuality): string {
  return [
    `${quality.vertexCount} vertices`,
    `${quality.triangleCount} triangles`,
    `min angle ${quality.minAngleDegrees.toFixed(2)}°`,
    `median edge ${quality.medianEdgeLength.toFixed(3)}`,
    `slivers ${quality.sliverTriangleCount}`,
  ].join(', ');
}
