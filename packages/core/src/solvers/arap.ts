/**
 * Deterministic 2D as-rigid-as-possible (ARAP) solver.
 *
 * The solver starts from the immutable rest mesh on every call. Each local step
 * finds the optimal proper 2D rotation per triangle from the rest and current
 * edge vectors. The global step solves a sparse uniform-weight graph Laplacian
 * for the free vertices:
 *
 *   - `strength === 1` pins are hard Dirichlet constraints and are eliminated
 *     from the reduced system; fixed pins target `pin.rest`, movable pins target
 *     `pin.position`.
 *   - `0 < strength < 1` pins add a diagonal penalty `strength * degree` and a
 *     matching right-hand-side term `strength * degree * target`. In other words
 *     the penalty is comparable to the local Laplacian scale, so a soft pin is
 *     pulled toward its target but is not forced onto it.
 *   - `strength === 0` contributes no constraint.
 *
 * Edge weights are uniform (`1` per unique mesh edge). The global system is
 * solved with the fixed-tolerance conjugate-gradient helper in `sparse.ts`.
 * Local/global iterations stop early only when the maximum free-vertex
 * coordinate change is at most `options.tolerance`; otherwise they stop at
 * `options.maxIterations` and report `converged: false`.
 *
 * Triangles whose deformed signed area collapses below `ARAP_AREA_EPSILON` or
 * changes sign are reported by index. A non-finite result is also warned about.
 * Both are returned with the computed positions so the caller can decide whether
 * to discard the pose, retry, or fall back (task 10 owns fallback selection).
 */

import type { Vec2 } from '../geometry/point.js';
import type { MeshData } from '../mesh/generate.js';
import { triangleSignedArea, type Triangle } from '../mesh/quality.js';
import type { Pin } from '../rig/types.js';
import { resolveSolverOptions } from '../rig/types.js';
import type { Warning } from '../types.js';
import {
  buildSparseMatrix,
  buildUniformEdgeList,
  conjugateGradient,
  type SparseEntry,
  type SparseMatrix,
  type UniformEdge,
} from './sparse.js';
import type { SolveInput, SolveResult, Solver } from './types.js';

/**
 * Absolute deformed-area epsilon (viewBox units²) below which a triangle is
 * treated as collapsed. Generated meshes have minimum areas around 1e-4, so this
 * only catches genuine collapse rather than ordinary thin-triangle scale.
 */
export const ARAP_AREA_EPSILON = 1e-12;

/** Stable solver identifier for later registry/fallback tasks. */
export const ARAP_SOLVER_NAME = 'arap';

interface TriangleRotation {
  cos: number;
  sin: number;
}

interface Constraints {
  isHard: Uint8Array;
  hardTarget: Float64Array;
  /** Sum of soft strengths per vertex. */
  softStrength: Float64Array;
  /** Sum of `strength * target` per vertex. */
  softTarget: Float64Array;
  warnings: Warning[];
}

function warning(code: string, message: string, severity: Warning['severity'] = 'warning'): Warning {
  return { code, message, severity };
}

function assertFinitePoint(point: Vec2, label: string): void {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new RangeError(`${label} must have finite coordinates.`);
  }
}

function validateRestMesh(restMesh: MeshData): void {
  for (let index = 0; index < restMesh.vertices.length; index += 1) {
    const vertex = restMesh.vertices[index];
    if (vertex === undefined) {
      throw new RangeError(`restMesh vertex ${index} is missing.`);
    }
    assertFinitePoint(vertex, `restMesh vertex ${index}`);
  }

  for (let index = 0; index < restMesh.triangles.length; index += 1) {
    const triangle = restMesh.triangles[index];
    if (triangle === undefined) {
      throw new RangeError(`restMesh triangle ${index} is missing.`);
    }
    const [a, b, c] = triangle;
    for (const vertexIndex of [a, b, c]) {
      if (
        !Number.isInteger(vertexIndex) ||
        vertexIndex < 0 ||
        vertexIndex >= restMesh.vertices.length
      ) {
        throw new RangeError(`restMesh triangle ${index} references an invalid vertex index.`);
      }
    }
    if (a === b || b === c || c === a) {
      throw new RangeError(`restMesh triangle ${index} repeats a vertex.`);
    }
  }
}

function buildConstraints(vertexCount: number, pins: readonly Pin[]): Constraints {
  const isHard = new Uint8Array(vertexCount);
  const hardTarget = new Float64Array(vertexCount * 2);
  const softStrength = new Float64Array(vertexCount);
  const softTarget = new Float64Array(vertexCount * 2);
  const hardTargetSet = new Uint8Array(vertexCount);
  const warnings: Warning[] = [];

  for (let index = 0; index < pins.length; index += 1) {
    const pin = pins[index];
    if (pin === undefined) continue;

    if (
      !Number.isInteger(pin.meshVertex) ||
      pin.meshVertex < 0 ||
      pin.meshVertex >= vertexCount
    ) {
      throw new RangeError(`Pin "${pin.id}" references an invalid mesh vertex.`);
    }
    assertFinitePoint(pin.rest, `Pin "${pin.id}" rest`);
    assertFinitePoint(pin.position, `Pin "${pin.id}" position`);
    if (!Number.isFinite(pin.strength) || pin.strength < 0 || pin.strength > 1) {
      throw new RangeError(`Pin "${pin.id}" strength must be finite and between 0 and 1.`);
    }

    const vertex = pin.meshVertex;
    const target = pin.fixed ? pin.rest : pin.position;

    if (pin.strength === 1) {
      if (isHard[vertex] === 1) {
        if (hardTargetSet[vertex] === 1) {
          const existingX = hardTarget[vertex * 2]!;
          const existingY = hardTarget[vertex * 2 + 1]!;
          if (existingX !== target.x || existingY !== target.y) {
            warnings.push(
              warning(
                'arap-conflicting-hard-pins',
                `Multiple hard pins target mesh vertex ${vertex} with different positions; the first pin in input order wins.`,
              ),
            );
          }
        }
        continue;
      }

      isHard[vertex] = 1;
      hardTarget[vertex * 2] = target.x;
      hardTarget[vertex * 2 + 1] = target.y;
      hardTargetSet[vertex] = 1;
      // A hard constraint overrides any earlier soft contribution.
      softStrength[vertex] = 0;
      softTarget[vertex * 2] = 0;
      softTarget[vertex * 2 + 1] = 0;
      continue;
    }

    if (pin.strength > 0 && isHard[vertex] === 0) {
      softStrength[vertex] = softStrength[vertex]! + pin.strength;
      softTarget[vertex * 2] = softTarget[vertex * 2]! + pin.strength * target.x;
      softTarget[vertex * 2 + 1] = softTarget[vertex * 2 + 1]! + pin.strength * target.y;
    }
  }

  return { isHard, hardTarget, softStrength, softTarget, warnings };
}

function buildAdjacency(vertexCount: number, edges: readonly UniformEdge[]): number[][] {
  const adjacency: number[][] = new Array(vertexCount);
  for (let index = 0; index < vertexCount; index += 1) adjacency[index] = [];
  for (const edge of edges) {
    adjacency[edge.a]!.push(edge.b);
    adjacency[edge.b]!.push(edge.a);
  }
  // Edges are already sorted by (a, b); sorting each list keeps traversal order
  // independent of triangle input order for callers that hand-build a mesh.
  for (const neighbors of adjacency) neighbors.sort((left, right) => left - right);
  return adjacency;
}

/**
 * Anchor every connected component without a hard or soft constraint to its rest
 * position. Such a component has no reason to move; treating it as Dirichlet
 * keeps the reduced Laplacian positive definite instead of introducing a
 * translation nullspace.
 */
function freezeUnconstrainedComponents(
  vertices: readonly Vec2[],
  adjacency: readonly number[][],
  constraints: Constraints,
): void {
  const { isHard, hardTarget, softStrength } = constraints;
  const visited = new Uint8Array(vertices.length);

  for (let start = 0; start < vertices.length; start += 1) {
    if (visited[start] === 1) continue;

    const component: number[] = [];
    const queue: number[] = [start];
    visited[start] = 1;
    let constrained = false;

    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const vertex = queue[cursor]!;
      component.push(vertex);
      if (isHard[vertex] === 1 || softStrength[vertex]! > 0) constrained = true;

      const neighbors = adjacency[vertex] ?? [];
      for (const neighbor of neighbors) {
        if (visited[neighbor] === 1) continue;
        visited[neighbor] = 1;
        queue.push(neighbor);
      }
    }

    if (constrained) continue;
    for (const vertex of component) {
      const rest = vertices[vertex];
      if (rest === undefined) continue;
      isHard[vertex] = 1;
      hardTarget[vertex * 2] = rest.x;
      hardTarget[vertex * 2 + 1] = rest.y;
    }
  }
}

function computeDegrees(vertexCount: number, edges: readonly UniformEdge[]): Int32Array {
  const degrees = new Int32Array(vertexCount);
  for (const edge of edges) {
    degrees[edge.a] = degrees[edge.a]! + 1;
    degrees[edge.b] = degrees[edge.b]! + 1;
  }
  return degrees;
}

function computeTriangleRotations(
  vertices: readonly Vec2[],
  triangles: readonly Triangle[],
  positions: Float64Array,
): TriangleRotation[] {
  const rotations: TriangleRotation[] = new Array(triangles.length);

  for (let triangleIndex = 0; triangleIndex < triangles.length; triangleIndex += 1) {
    const triangle = triangles[triangleIndex];
    if (triangle === undefined) {
      rotations[triangleIndex] = { cos: 1, sin: 0 };
      continue;
    }

    let dotProduct = 0;
    let crossProduct = 0;
    for (let corner = 0; corner < 3; corner += 1) {
      const first = triangle[corner]!;
      const second = triangle[(corner + 1) % 3]!;
      const restFirst = vertices[first]!;
      const restSecond = vertices[second]!;
      const restX = restSecond.x - restFirst.x;
      const restY = restSecond.y - restFirst.y;
      const currentX = positions[second * 2]! - positions[first * 2]!;
      const currentY = positions[second * 2 + 1]! - positions[first * 2 + 1]!;

      dotProduct += restX * currentX + restY * currentY;
      crossProduct += restX * currentY - restY * currentX;
    }

    if (Math.hypot(dotProduct, crossProduct) <= 1e-24) {
      rotations[triangleIndex] = { cos: 1, sin: 0 };
    } else {
      const angle = Math.atan2(crossProduct, dotProduct);
      rotations[triangleIndex] = { cos: Math.cos(angle), sin: Math.sin(angle) };
    }
  }

  return rotations;
}

/**
 * Combine the per-triangle rotations on each unique edge.
 *
 * An edge shared by two triangles uses the arithmetic mean of the two rotations
 * applied to its rest vector. This is the least-squares common target for the
 * adjacent triangle terms and keeps the global system on the uniform edge graph
 * while the local step remains per-triangle.
 */
function computeEdgeTargets(
  vertices: readonly Vec2[],
  edges: readonly UniformEdge[],
  rotations: readonly TriangleRotation[],
): Float64Array {
  const targets = new Float64Array(edges.length * 2);

  for (let edgeIndex = 0; edgeIndex < edges.length; edgeIndex += 1) {
    const edge = edges[edgeIndex];
    if (edge === undefined) continue;

    const start = vertices[edge.a]!;
    const end = vertices[edge.b]!;
    const restX = end.x - start.x;
    const restY = end.y - start.y;

    let targetX = 0;
    let targetY = 0;
    let count = 0;
    for (const triangleIndex of edge.triangles) {
      const rotation = rotations[triangleIndex];
      if (rotation === undefined) continue;
      targetX += rotation.cos * restX - rotation.sin * restY;
      targetY += rotation.sin * restX + rotation.cos * restY;
      count += 1;
    }

    if (count === 0) {
      targets[edgeIndex * 2] = restX;
      targets[edgeIndex * 2 + 1] = restY;
    } else {
      targets[edgeIndex * 2] = targetX / count;
      targets[edgeIndex * 2 + 1] = targetY / count;
    }
  }

  return targets;
}

function buildFreeIndex(vertexCount: number, isHard: Uint8Array): {
  freeIndex: Int32Array;
  freeVertices: number[];
} {
  const freeIndex = new Int32Array(vertexCount);
  freeIndex.fill(-1);
  const freeVertices: number[] = [];

  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    if (isHard[vertex] === 1) continue;
    freeIndex[vertex] = freeVertices.length;
    freeVertices.push(vertex);
  }

  return { freeIndex, freeVertices };
}

function buildReducedMatrix(
  vertexCount: number,
  edges: readonly UniformEdge[],
  freeIndex: Int32Array,
  freeCount: number,
  softStrength: Float64Array,
  degrees: Int32Array,
): SparseMatrix {
  const entries: SparseEntry[] = [];
  const addBothCoordinates = (row: number, column: number, value: number): void => {
    entries.push({ row: row * 2, column: column * 2, value });
    entries.push({ row: row * 2 + 1, column: column * 2 + 1, value });
  };

  for (const edge of edges) {
    const freeA = freeIndex[edge.a]!;
    const freeB = freeIndex[edge.b]!;

    if (freeA >= 0) addBothCoordinates(freeA, freeA, edge.weight);
    if (freeB >= 0) addBothCoordinates(freeB, freeB, edge.weight);
    if (freeA >= 0 && freeB >= 0) {
      addBothCoordinates(freeA, freeB, -edge.weight);
      addBothCoordinates(freeB, freeA, -edge.weight);
    }
  }

  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const free = freeIndex[vertex]!;
    if (free < 0) continue;
    const strength = softStrength[vertex]!;
    if (strength <= 0) continue;
    const scale = Math.max(1, degrees[vertex]!);
    addBothCoordinates(free, free, strength * scale);
  }

  return buildSparseMatrix(freeCount * 2, entries);
}

function assembleRightHandSide(
  edges: readonly UniformEdge[],
  targets: Float64Array,
  freeIndex: Int32Array,
  hardTarget: Float64Array,
  softStrength: Float64Array,
  softTarget: Float64Array,
  degrees: Int32Array,
  rightHandSide: Float64Array,
): void {
  rightHandSide.fill(0);

  for (let edgeIndex = 0; edgeIndex < edges.length; edgeIndex += 1) {
    const edge = edges[edgeIndex];
    if (edge === undefined) continue;

    const targetX = targets[edgeIndex * 2]!;
    const targetY = targets[edgeIndex * 2 + 1]!;
    const freeA = freeIndex[edge.a]!;
    const freeB = freeIndex[edge.b]!;

    if (freeA >= 0) {
      rightHandSide[freeA * 2] = rightHandSide[freeA * 2]! - edge.weight * targetX;
      rightHandSide[freeA * 2 + 1] = rightHandSide[freeA * 2 + 1]! - edge.weight * targetY;
      if (freeB < 0) {
        rightHandSide[freeA * 2] = rightHandSide[freeA * 2]! + edge.weight * hardTarget[edge.b * 2]!;
        rightHandSide[freeA * 2 + 1] =
          rightHandSide[freeA * 2 + 1]! + edge.weight * hardTarget[edge.b * 2 + 1]!;
      }
    }

    if (freeB >= 0) {
      rightHandSide[freeB * 2] = rightHandSide[freeB * 2]! + edge.weight * targetX;
      rightHandSide[freeB * 2 + 1] = rightHandSide[freeB * 2 + 1]! + edge.weight * targetY;
      if (freeA < 0) {
        rightHandSide[freeB * 2] = rightHandSide[freeB * 2]! + edge.weight * hardTarget[edge.a * 2]!;
        rightHandSide[freeB * 2 + 1] =
          rightHandSide[freeB * 2 + 1]! + edge.weight * hardTarget[edge.a * 2 + 1]!;
      }
    }
  }

  for (let vertex = 0; vertex < freeIndex.length; vertex += 1) {
    const free = freeIndex[vertex]!;
    if (free < 0) continue;
    const strength = softStrength[vertex]!;
    if (strength <= 0) continue;
    const scale = Math.max(1, degrees[vertex]!);
    rightHandSide[free * 2] = rightHandSide[free * 2]! + softTarget[vertex * 2]! * scale;
    rightHandSide[free * 2 + 1] =
      rightHandSide[free * 2 + 1]! + softTarget[vertex * 2 + 1]! * scale;
  }

}

function extractFreeInitial(
  positions: Float64Array,
  freeVertices: readonly number[],
): Float64Array {
  const initial = new Float64Array(freeVertices.length * 2);
  for (let free = 0; free < freeVertices.length; free += 1) {
    const vertex = freeVertices[free]!;
    initial[free * 2] = positions[vertex * 2]!;
    initial[free * 2 + 1] = positions[vertex * 2 + 1]!;
  }
  return initial;
}

function detectInvertedTriangles(
  vertices: readonly Vec2[],
  triangles: readonly Triangle[],
  positions: Float64Array,
): number[] {
  const inverted: number[] = [];

  for (let triangleIndex = 0; triangleIndex < triangles.length; triangleIndex += 1) {
    const triangle = triangles[triangleIndex];
    if (triangle === undefined) continue;

    const [a, b, c] = triangle;
    const ax = positions[a * 2]!;
    const ay = positions[a * 2 + 1]!;
    const bx = positions[b * 2]!;
    const by = positions[b * 2 + 1]!;
    const cx = positions[c * 2]!;
    const cy = positions[c * 2 + 1]!;

    if (
      !Number.isFinite(ax) ||
      !Number.isFinite(ay) ||
      !Number.isFinite(bx) ||
      !Number.isFinite(by) ||
      !Number.isFinite(cx) ||
      !Number.isFinite(cy)
    ) {
      inverted.push(triangleIndex);
      continue;
    }

    const deformedArea = ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / 2;
    const restArea = triangleSignedArea(vertices[a]!, vertices[b]!, vertices[c]!);

    const collapsed = Math.abs(deformedArea) <= ARAP_AREA_EPSILON;
    const flipped =
      (restArea > 0 && deformedArea < 0) || (restArea < 0 && deformedArea > 0);
    if (collapsed || flipped) inverted.push(triangleIndex);
  }

  return inverted;
}

function positionsAreFinite(positions: Float64Array): boolean {
  for (const value of positions) {
    if (!Number.isFinite(value)) return false;
  }
  return true;
}

/**
 * Solve a 2D ARAP pose from an immutable rest mesh and the current pins.
 *
 * Throws `RangeError` for malformed topology or non-finite rest/pin coordinates;
 * geometric failures after the solve are reported through `warnings`,
 * `invertedTriangles`, and `converged` instead of throwing.
 */
export function solveArap(input: SolveInput): SolveResult {
  const restMesh = input.restMesh;
  validateRestMesh(restMesh);

  const vertices = restMesh.vertices;
  const triangles = restMesh.triangles;
  const vertexCount = vertices.length;
  const warnings: Warning[] = [];

  const constraints = buildConstraints(vertexCount, input.pins);
  warnings.push(...constraints.warnings);

  if (vertexCount === 0 || triangles.length === 0) {
    warnings.push(
      warning('arap-empty-mesh', 'The rest mesh has no vertices or triangles; the pose is empty.'),
    );
    return {
      positions: new Float64Array(vertexCount * 2),
      iterations: 0,
      converged: true,
      invertedTriangles: [],
      warnings,
    };
  }

  const edges = buildUniformEdgeList(vertexCount, triangles);
  const adjacency = buildAdjacency(vertexCount, edges);
  freezeUnconstrainedComponents(vertices, adjacency, constraints);
  const degrees = computeDegrees(vertexCount, edges);

  const { freeIndex, freeVertices } = buildFreeIndex(vertexCount, constraints.isHard);
  const freeCount = freeVertices.length;

  const positions = new Float64Array(vertexCount * 2);
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const rest = vertices[vertex]!;
    positions[vertex * 2] = rest.x;
    positions[vertex * 2 + 1] = rest.y;
  }
  const resolved = resolveSolverOptions(input.options);
  const tolerance = resolved.tolerance;
  const maxIterations = resolved.maxIterations;

  let iterations = 0;
  let converged = freeCount === 0;
  let linearConverged = true;
  let lastLinearResidual = 0;

  if (freeCount > 0) {
    const matrix = buildReducedMatrix(
      vertexCount,
      edges,
      freeIndex,
      freeCount,
      constraints.softStrength,
      degrees,
    );
    const rightHandSide = new Float64Array(freeCount * 2);

    for (let iteration = 1; iteration <= maxIterations; iteration += 1) {
      const rotations = computeTriangleRotations(vertices, triangles, positions);
      const targets = computeEdgeTargets(vertices, edges, rotations);
      assembleRightHandSide(
        edges,
        targets,
        freeIndex,
        constraints.hardTarget,
        constraints.softStrength,
        constraints.softTarget,
        degrees,
        rightHandSide,
      );

      const initial = extractFreeInitial(positions, freeVertices);
      const linear = conjugateGradient(matrix, rightHandSide, { initial });
      linearConverged = linearConverged && linear.converged;
      lastLinearResidual = linear.relativeResidual;

      let maxChange = 0;
      let nonFinite = false;
      for (let free = 0; free < freeCount; free += 1) {
        const vertex = freeVertices[free]!;
        const nextX = linear.x[free * 2]!;
        const nextY = linear.x[free * 2 + 1]!;
        const changeX = Math.abs(nextX - positions[vertex * 2]!);
        const changeY = Math.abs(nextY - positions[vertex * 2 + 1]!);
        if (changeX > maxChange) maxChange = changeX;
        if (changeY > maxChange) maxChange = changeY;

        positions[vertex * 2] = nextX;
        positions[vertex * 2 + 1] = nextY;
        if (!Number.isFinite(nextX) || !Number.isFinite(nextY)) nonFinite = true;
      }

      // The local step of the next iteration must see the hard pins at their
      // targets. They are set after the first global solve so the first local
      // step compares the rest pose against itself (identity rotations), which
      // is what makes a uniform pin translation exact.
      for (let vertex = 0; vertex < vertexCount; vertex += 1) {
        if (constraints.isHard[vertex] !== 1) continue;
        positions[vertex * 2] = constraints.hardTarget[vertex * 2]!;
        positions[vertex * 2 + 1] = constraints.hardTarget[vertex * 2 + 1]!;
      }

      iterations = iteration;
      if (nonFinite) {
        converged = false;
        break;
      }
      if (maxChange <= tolerance) {
        converged = true;
        break;
      }
    }

    converged = converged && linearConverged;
  } else {
    for (let vertex = 0; vertex < vertexCount; vertex += 1) {
      if (constraints.isHard[vertex] !== 1) continue;
      positions[vertex * 2] = constraints.hardTarget[vertex * 2]!;
      positions[vertex * 2 + 1] = constraints.hardTarget[vertex * 2 + 1]!;
    }
  }

  if (!linearConverged) {
    warnings.push(
      warning(
        'arap-linear-solve',
        `The sparse Laplacian solve did not reach its fixed tolerance (last relative residual ${lastLinearResidual.toExponential(3)}).`,
      ),
    );
  }

  const finite = positionsAreFinite(positions);
  if (!finite) {
    warnings.push(
      warning(
        'arap-non-finite',
        'The ARAP solve produced non-finite vertex coordinates; the returned positions are not a valid pose.',
        'error',
      ),
    );
  }

  const invertedTriangles = detectInvertedTriangles(vertices, triangles, positions);
  if (invertedTriangles.length > 0) {
    const preview = invertedTriangles.slice(0, 10).join(', ');
    const suffix = invertedTriangles.length > 10 ? ', …' : '';
    warnings.push(
      warning(
        'arap-inverted-triangles',
        `${invertedTriangles.length} triangle(s) collapsed or changed sign after the ARAP solve (indices ${preview}${suffix}).`,
      ),
    );
  }

  if (!converged && finite && invertedTriangles.length === 0) {
    warnings.push(
      warning(
        'arap-not-converged',
        `ARAP reached the ${maxIterations}-iteration cap without meeting the ${tolerance} position tolerance.`,
      ),
    );
  }

  return { positions, iterations, converged, invertedTriangles, warnings };
}

/** ARAP solver object used by the task-10 registry. */
export const arapSolver: Solver = {
  solve: solveArap,
};
