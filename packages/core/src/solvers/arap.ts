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
 * Local/global iterations stop early when the maximum free-vertex coordinate
 * change is within the effective positional tolerance; otherwise they stop at
 * `options.maxIterations` and report `converged: false`. The effective tolerance
 * is `options.tolerance` for a global solve, but an active influence region that
 * actually freezes vertices also applies a scale-aware floor of
 * `1e-4 × rest-mesh bbox diagonal`: a frozen boundary makes the local/global
 * iteration converge slowly, and this floor is the deliberate practical bound
 * for the regional solve (~0.009 units on the review fixture). It keeps normal
 * drags converged without changing the global (region-inactive) contract. A
 * huge radius that leaves no frozen vertices keeps `options.tolerance` exactly.
 *
 * Triangles whose deformed signed area collapses below `ARAP_AREA_EPSILON` or
 * changes sign are reported by index and returned with the computed positions,
 * as warnings the caller can surface. A non-finite result is not returned at
 * all: the solve throws `SolveError` (`code: 'non-finite-solve'`) so NaN
 * geometry never reaches the field, the preview, or the exporter.
 */

import type { Vec2 } from '../geometry/point.js';
import type { MeshData } from '../mesh/generate.js';
import { triangleSignedArea, type Triangle } from '../mesh/quality.js';
import type { Pin, SolverOptions } from '../rig/types.js';
import { DEFAULT_SOLVER_OPTIONS, resolveSolverOptions } from '../rig/types.js';
import type { Warning } from '../types.js';
import { assertFiniteSolveResult } from './errors.js';
import {
  influenceBandInnerRadius,
  isPosedPin,
  resolveInfluenceRadius,
} from './influence.js';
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

/**
 * Practical positional-convergence floor for a region-active ARAP solve, as a
 * fraction of the rest-mesh bounding-box diagonal.
 *
 * With a frozen region boundary the local/global iteration approaches its fixed
 * point more slowly than a global solve (measured ~193–260 iterations to reach
 * an absolute `1e-6` even for a 0.5–3 unit drag). At 10 iterations the pose is
 * visually settled but the strict absolute tolerance is unreachable, so the
 * editor would warn on every drag. `1e-4 × diagonal` is scale-aware and is
 * ~0.0095 units on the review fixture: a deliberate practical tolerance, not a
 * claim of absolute convergence. It only applies when the influence region is
 * active **and actually freezes vertices** (`frozenVertexCount > 0`); global
 * solves, including an effectively-global huge radius, keep the caller's
 * `options.tolerance` unchanged.
 */
export const REGION_POSITION_TOLERANCE_BBOX_FRACTION = 1e-4;

/** Stable identifier for the single ARAP solver. */
export const ARAP_SOLVER_NAME = 'arap';

/**
 * Geometric influence region for the prepared pin set.
 *
 * Counts classify vertices by rest distance to the nearest posed pin before
 * pin precedence is applied, so they describe the region itself. Pin vertices
 * always keep their pin constraint even when a count places them in the band or
 * outside the radius.
 */
export interface ArapInfluenceRegion {
  readonly radius: number;
  readonly bandInnerRadius: number;
  /** Posed pin mesh vertices, input order. */
  readonly ownerVertices: readonly number[];
  readonly freeVertexCount: number;
  readonly bandVertexCount: number;
  readonly frozenVertexCount: number;
  readonly active: boolean;
}

/** Per-vertex band constraint merged into the per-step pin constraints. */
interface ArapBandConstraints {
  /** Soft strength toward rest per vertex (zero outside the band). */
  readonly strength: Float64Array;
  /** `strength * rest` per vertex coordinate. */
  readonly target: Float64Array;
}

const ARAP_BAND = Symbol('big-rig.arap-band');

interface ArapPreparedInternal extends ArapPrepared {
  readonly [ARAP_BAND]: ArapBandConstraints | null;
}

/**
 * Precomputed ARAP system for a fixed rest mesh and pin set.
 *
 * The object deliberately contains no pin positions: only the topology, the
 * frozen-component targets, the influence region, and the reduced Laplacian are
 * cached. Pin targets are supplied to {@link stepArap}, so moving a pin does not
 * require rebuilding this object; changing which pins are posed does.
 *
 * Prepared objects are otherwise opaque: the falloff-band arrays live behind a
 * non-exported symbol so they do not become public API.
 */
export interface ArapPrepared {
  readonly restMesh: MeshData;
  readonly edges: readonly UniformEdge[];
  readonly degrees: Int32Array;
  /** Hard vertices including pins, region, and frozen components. */
  readonly isHard: Uint8Array;
  /** Rest `x, y` for frozen vertices (zero for other vertices). */
  readonly frozenTarget: Float64Array;
  readonly freeIndex: Int32Array;
  readonly freeVertices: readonly number[];
  /** Reduced system, built once. */
  readonly matrix: SparseMatrix;
  /** Deterministic pin-set fingerprint (no pin positions, but posed-ness included). */
  readonly pinSetKey: string;
  /**
   * Region signature: resolved radius plus the ordered posed-pin mesh vertices
   * and their rest coordinates. Pin positions are excluded.
   */
  readonly regionKey: string;
  /** Resolved influence region and its geometric vertex counts. */
  readonly region: ArapInfluenceRegion;
}

/** Per-step options for {@link stepArap}. */
export interface ArapStepOptions {
  /** Previous solved positions (x,y per vertex). Omit to start from rest. */
  previous?: Float64Array;
  /** Relative CG tolerance for this step. Defaults to the existing solver tolerance. */
  cgTolerance?: number;
}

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

/**
 * Deterministic pin-set identity; deliberately excludes pin positions but
 * includes posed-ness so a drag past rest forces a re-prepare.
 */
function pinSetFingerprint(pins: readonly Pin[]): string {
  const parts: string[] = [];
  for (const pin of pins) {
    if (pin === undefined) continue;
    parts.push(
      `${pin.meshVertex}:${pin.fixed ? 1 : 0}:${pin.strength}:${isPosedPin(pin) ? 1 : 0}`,
    );
  }
  return parts.join(';');
}

/**
 * Region identity for a prepared system: influence mode, resolved radius,
 * ordered posed-pin vertices, and their rest coordinates (pin positions
 * excluded). Including the mode makes `stepArap` reject a local ↔ layer switch
 * without a re-prepare even though the radius may be identical.
 */
function regionFingerprint(
  restMesh: MeshData,
  pins: readonly Pin[],
  options: SolverOptions,
): string {
  const influence = options.influence ?? DEFAULT_SOLVER_OPTIONS.influence;
  const radius = resolveInfluenceRadius(options, restMesh);
  const owners = pins.filter((pin) => pin !== undefined && isPosedPin(pin));
  const parts = owners.map((pin) => {
    const rest = restMesh.vertices[pin.meshVertex];
    return (
      `${pin.meshVertex}:${rest?.x ?? Number.NaN},${rest?.y ?? Number.NaN}` +
      `:${pin.rest.x},${pin.rest.y}`
    );
  });
  return `influence:${influence}|radius:${radius}|owners:${parts.join(';')}`;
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

interface InfluenceRegionResult {
  readonly region: ArapInfluenceRegion;
  readonly band: ArapBandConstraints | null;
}

function emptyInfluenceRegion(radius: number, bandInnerRadius: number): ArapInfluenceRegion {
  return Object.freeze({
    radius,
    bandInnerRadius,
    ownerVertices: Object.freeze([]) as readonly number[],
    freeVertexCount: 0,
    bandVertexCount: 0,
    frozenVertexCount: 0,
    active: false,
  });
}

/**
 * Apply the union of posed-pin influence balls to the constraints before the
 * unconstrained-component pass.
 *
 * `influence: 'layer'` deliberately bypasses the region entirely: it returns
 * the inactive-region shape (radius recorded for diagnostics, no owners, no
 * band, no freeze), so the prepared system is the pre-region global ARAP solve.
 * `influence: 'local'` (the opt-in region mode) is unchanged.
 *
 * The local classification is deterministic and depends only on rest geometry
 * and posed-ness. Pin constraints win: hard pins keep their target, and a soft
 * pin vertex is not given an additional band strength. The returned counts are
 * geometric (per rest distance) even for those pin vertices.
 */
function applyInfluenceRegion(
  restMesh: MeshData,
  pins: readonly Pin[],
  options: SolverOptions,
  constraints: Constraints,
): InfluenceRegionResult {
  const radius = resolveInfluenceRadius(options, restMesh);
  const bandInnerRadius = influenceBandInnerRadius(radius);
  const owners = pins.filter((pin) => pin !== undefined && isPosedPin(pin));

  const influence = options.influence ?? DEFAULT_SOLVER_OPTIONS.influence;
  if (influence === 'layer' || owners.length === 0) {
    return { region: emptyInfluenceRegion(radius, bandInnerRadius), band: null };
  }

  const vertices = restMesh.vertices;
  const bandStrength = new Float64Array(vertices.length);
  const bandTarget = new Float64Array(vertices.length * 2);
  let freeVertexCount = 0;
  let bandVertexCount = 0;
  let frozenVertexCount = 0;

  for (let vertex = 0; vertex < vertices.length; vertex += 1) {
    const rest = vertices[vertex]!;
    let distance = Number.POSITIVE_INFINITY;
    for (const owner of owners) {
      const deltaX = rest.x - owner.rest.x;
      const deltaY = rest.y - owner.rest.y;
      const ownerDistance = Math.hypot(deltaX, deltaY);
      if (ownerDistance < distance) distance = ownerDistance;
    }

    if (distance > radius) {
      frozenVertexCount += 1;
      if (constraints.isHard[vertex] === 1 || constraints.softStrength[vertex]! > 0) {
        continue;
      }
      constraints.isHard[vertex] = 1;
      constraints.hardTarget[vertex * 2] = rest.x;
      constraints.hardTarget[vertex * 2 + 1] = rest.y;
      continue;
    }

    if (distance > bandInnerRadius) {
      bandVertexCount += 1;
      if (constraints.isHard[vertex] === 1 || constraints.softStrength[vertex]! > 0) {
        continue;
      }
      const t = (distance - bandInnerRadius) / (radius - bandInnerRadius);
      const strength = t * t * (3 - 2 * t);
      bandStrength[vertex] = strength;
      bandTarget[vertex * 2] = rest.x * strength;
      bandTarget[vertex * 2 + 1] = rest.y * strength;
      constraints.softStrength[vertex] = strength;
      constraints.softTarget[vertex * 2] = rest.x * strength;
      constraints.softTarget[vertex * 2 + 1] = rest.y * strength;
      continue;
    }

    freeVertexCount += 1;
  }

  const region = Object.freeze({
    radius,
    bandInnerRadius,
    ownerVertices: Object.freeze(owners.map((owner) => owner.meshVertex)),
    freeVertexCount,
    bandVertexCount,
    frozenVertexCount,
    active: true,
  });

  return {
    region,
    band: Object.freeze({ strength: bandStrength, target: bandTarget }),
  };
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

/**
 * Build the per-mesh, per-pin-set ARAP system once.
 *
 * The returned object holds the unique edge list, degrees, reduced Laplacian,
 * free-index mapping, and frozen-component targets; it contains no pin
 * positions. Hard and soft pin targets are rebuilt per {@link stepArap} call so
 * a position-only pin move can reuse the system. Rebuild when the pin set
 * (`meshVertex`, `fixed`, `strength`), posed-ness, or the resolved influence
 * region (radius and posed-pin rest identity) changes, because the reduced
 * matrix already includes the soft-constraint diagonal and the frozen/band
 * partition. The stored `pinSetKey`/`regionKey` let `stepArap` reject a
 * mismatched pin set or region.
 *
 * `prepareArap` consumes `options.influence` and `options.influenceRadius` to
 * resolve the region and band (`'layer'` produces an inactive region and no
 * band, i.e. the pre-region global solve); iteration/tolerance settings are read
 * by `stepArap`/`solveArap`.
 */
export function prepareArap(
  restMesh: MeshData,
  pins: readonly Pin[],
  options: SolverOptions,
): ArapPrepared {
  validateRestMesh(restMesh);

  const vertices = restMesh.vertices;
  const triangles = restMesh.triangles;
  const vertexCount = vertices.length;

  const constraints = buildConstraints(vertexCount, pins);
  // Freezing depends on the pin set, not on pin positions. Keep the pin-only
  // hard flags so the frozen targets can be separated from pin targets.
  const pinIsHard = new Uint8Array(constraints.isHard);
  // Apply the influence region after the pin-is-hard snapshot and before the
  // component pass, so region-frozen vertices get rest targets through the same
  // frozen-target path and the component logic sees the new constraints.
  const { region, band } = applyInfluenceRegion(restMesh, pins, options, constraints);
  const edges = buildUniformEdgeList(vertexCount, triangles);
  const adjacency = buildAdjacency(vertexCount, edges);
  freezeUnconstrainedComponents(vertices, adjacency, constraints);
  const degrees = computeDegrees(vertexCount, edges);
  const { freeIndex, freeVertices } = buildFreeIndex(vertexCount, constraints.isHard);
  const matrix = buildReducedMatrix(
    vertexCount,
    edges,
    freeIndex,
    freeVertices.length,
    constraints.softStrength,
    degrees,
  );

  const frozenTarget = new Float64Array(vertexCount * 2);
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    if (constraints.isHard[vertex] !== 1 || pinIsHard[vertex] === 1) continue;
    const rest = vertices[vertex]!;
    frozenTarget[vertex * 2] = rest.x;
    frozenTarget[vertex * 2 + 1] = rest.y;
  }

  return Object.freeze({
    restMesh,
    edges,
    degrees,
    isHard: constraints.isHard,
    frozenTarget,
    freeIndex,
    freeVertices,
    matrix,
    pinSetKey: pinSetFingerprint(pins),
    regionKey: regionFingerprint(restMesh, pins, options),
    region,
    [ARAP_BAND]: band,
  });
}

/** Rest-mesh bounding-box diagonal in viewBox units. */
function restMeshDiagonal(restMesh: MeshData): number {
  const bbox = restMesh.stats.bbox;
  return Math.hypot(bbox.maxX - bbox.minX, bbox.maxY - bbox.minY);
}

/**
 * Effective positional convergence tolerance for one solve.
 *
 * A region-active solve that freezes vertices uses
 * `max(options.tolerance, 1e-4 × bbox diagonal)` so the practical floor is
 * scale-aware; a global solve (including a huge radius with no frozen vertices)
 * keeps the requested absolute tolerance exactly.
 */
function effectivePositionTolerance(
  prepared: ArapPrepared,
  requestedTolerance: number,
): number {
  if (!prepared.region.active || prepared.region.frozenVertexCount === 0) {
    return requestedTolerance;
  }
  return Math.max(
    requestedTolerance,
    REGION_POSITION_TOLERANCE_BBOX_FRACTION * restMeshDiagonal(prepared.restMesh),
  );
}

interface ArapStepOutcome {
  readonly result: SolveResult;
  readonly linearConverged: boolean;
  readonly linearResidual: number;
  readonly nonFinite: boolean;
  readonly positionalConverged: boolean;
}

/**
 * One local/global iteration against a prepared system.
 *
 * This is the shared primitive behind both {@link stepArap} and
 * {@link solveArap}. It also returns the CG diagnostics that `solveArap` needs
 * to aggregate its warnings across iterations.
 */
function runArapStep(
  prepared: ArapPrepared,
  pins: readonly Pin[],
  options: SolverOptions,
  step?: ArapStepOptions,
): ArapStepOutcome {
  if (pinSetFingerprint(pins) !== prepared.pinSetKey) {
    throw new RangeError(
      'The pin set does not match the prepared ARAP system. Rebuild with prepareArap after adding/removing pins, changing a pin fixed flag or strength, or moving a pin between rest and a posed position.',
    );
  }
  if (regionFingerprint(prepared.restMesh, pins, options) !== prepared.regionKey) {
    throw new RangeError(
      'The influence region does not match the prepared ARAP system. Rebuild with prepareArap after changing the influence mode, the resolved influence radius, or a posed pin rest position.',
    );
  }

  const restMesh = prepared.restMesh;
  const vertices = restMesh.vertices;
  const triangles = restMesh.triangles;
  const vertexCount = vertices.length;
  const resolved = resolveSolverOptions(options);

  const constraints = buildConstraints(vertexCount, pins);
  // Restore the frozen-component constraints computed by prepare. Pin hard
  // targets always arrive from buildConstraints and take precedence.
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    if (prepared.isHard[vertex] !== 1 || constraints.isHard[vertex] === 1) continue;
    constraints.isHard[vertex] = 1;
    constraints.hardTarget[vertex * 2] = prepared.frozenTarget[vertex * 2]!;
    constraints.hardTarget[vertex * 2 + 1] = prepared.frozenTarget[vertex * 2 + 1]!;
  }

  // Restore the falloff-band soft constraints computed by prepare. Pin
  // constraints (hard or soft) take precedence, so a band vertex that is also a
  // pin keeps its pin target and is not given a second strength.
  const band = (prepared as ArapPreparedInternal)[ARAP_BAND];
  if (band !== null) {
    for (let vertex = 0; vertex < vertexCount; vertex += 1) {
      if (constraints.isHard[vertex] === 1 || constraints.softStrength[vertex]! > 0) continue;
      const strength = band.strength[vertex]!;
      if (strength <= 0) continue;
      constraints.softStrength[vertex] = strength;
      constraints.softTarget[vertex * 2] = band.target[vertex * 2]!;
      constraints.softTarget[vertex * 2 + 1] = band.target[vertex * 2 + 1]!;
    }
  }

  const positions = new Float64Array(vertexCount * 2);
  if (step?.previous !== undefined) {
    if (step.previous.length !== positions.length) {
      throw new RangeError('ARAP warm-start positions must match the rest mesh vertex count.');
    }
    positions.set(step.previous);
  } else {
    for (let vertex = 0; vertex < vertexCount; vertex += 1) {
      const rest = vertices[vertex]!;
      positions[vertex * 2] = rest.x;
      positions[vertex * 2 + 1] = rest.y;
    }
  }

  const freeVertices = prepared.freeVertices;
  const freeCount = freeVertices.length;
  let maxChange = 0;
  let nonFinite = false;
  let linearConverged = true;
  let lastLinearResidual = 0;

  if (freeCount > 0) {
    const rotations = computeTriangleRotations(vertices, triangles, positions);
    const targets = computeEdgeTargets(vertices, prepared.edges, rotations);
    const rightHandSide = new Float64Array(freeCount * 2);
    assembleRightHandSide(
      prepared.edges,
      targets,
      prepared.freeIndex,
      constraints.hardTarget,
      constraints.softStrength,
      constraints.softTarget,
      prepared.degrees,
      rightHandSide,
    );

    const initial = extractFreeInitial(positions, freeVertices);
    const linear = conjugateGradient(prepared.matrix, rightHandSide, {
      initial,
      tolerance: step?.cgTolerance,
    });
    linearConverged = linear.converged;
    lastLinearResidual = linear.relativeResidual;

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
  }

  // Write hard targets after the global solve so the returned positions are a
  // valid pose and can seed the next warm-started step.
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    if (constraints.isHard[vertex] !== 1) continue;
    positions[vertex * 2] = constraints.hardTarget[vertex * 2]!;
    positions[vertex * 2 + 1] = constraints.hardTarget[vertex * 2 + 1]!;
  }

  // A non-finite pose is never returned: reject it here, before inversion
  // detection, so no caller can observe NaN geometry.
  assertFiniteSolveResult(positions, 'arap');

  const positionTolerance = effectivePositionTolerance(prepared, resolved.tolerance);
  const positionalConverged =
    freeCount === 0 ? true : !nonFinite && maxChange <= positionTolerance;
  const converged = positionalConverged && linearConverged;
  const invertedTriangles = detectInvertedTriangles(vertices, triangles, positions);
  const warnings: Warning[] = [...constraints.warnings];

  if (!linearConverged) {
    warnings.push(
      warning(
        'arap-linear-solve',
        `The sparse Laplacian solve did not reach its fixed tolerance (last relative residual ${lastLinearResidual.toExponential(3)}).`,
      ),
    );
  }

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

  return {
    result: { positions, iterations: 1, converged, invertedTriangles, warnings },
    linearConverged,
    linearResidual: lastLinearResidual,
    nonFinite,
    positionalConverged,
  };
}

/**
 * Run exactly one ARAP local/global iteration against a prepared system.
 *
 * With no `step.previous`, the local step starts from the rest pose and does
 * not pre-write hard targets; this preserves the exact-translation property of
 * the first iteration. A caller that supplies `previous` must keep the pin set
 * unchanged, because the reduced matrix was built for that pin set.
 *
 * Throws `RangeError` when the supplied pins do not match the prepared pin set
 * (`meshVertex`, `fixed`, `strength` in input order); a position-only pin move
 * is allowed. Throws `SolveError` (`code: 'non-finite-solve'`) when the step's
 * positions contain a non-finite value. The result reports `iterations: 1` and
 * never emits the `solveArap` iteration cap warning.
 */
export function stepArap(
  prepared: ArapPrepared,
  pins: readonly Pin[],
  options: SolverOptions,
  step?: ArapStepOptions,
): SolveResult {
  return runArapStep(prepared, pins, options, step).result;
}

/**
 * Solve a 2D ARAP pose from an immutable rest mesh and the current pins.
 *
 * This is the commit/export entry point: it prepares the system once and then
 * runs one local/global iteration per step (warm-starting from the previous
 * result) until convergence or `options.maxIterations`. It throws `RangeError`
 * for malformed topology or non-finite rest/pin coordinates, and `SolveError`
 * (`code: 'non-finite-solve'`) when the solved positions are non-finite; other
 * geometric failures after the solve (inverted triangles, non-convergence, a
 * linear-solve residual) are still reported through `warnings`,
 * `invertedTriangles`, and `converged` instead of throwing.
 */
export function solveArap(input: SolveInput): SolveResult {
  const restMesh = input.restMesh;
  validateRestMesh(restMesh);
  const vertexCount = restMesh.vertices.length;
  const constraints = buildConstraints(vertexCount, input.pins);

  if (vertexCount === 0 || restMesh.triangles.length === 0) {
    return {
      positions: new Float64Array(vertexCount * 2),
      iterations: 0,
      converged: true,
      invertedTriangles: [],
      warnings: [
        ...constraints.warnings,
        warning(
          'arap-empty-mesh',
          'The rest mesh has no vertices or triangles; the pose is empty.',
        ),
      ],
    };
  }

  const prepared = prepareArap(restMesh, input.pins, input.options);
  const resolved = resolveSolverOptions(input.options);

  if (prepared.freeVertices.length === 0) {
    const outcome = runArapStep(prepared, input.pins, resolved);
    return { ...outcome.result, iterations: 0 };
  }

  const maxIterations = resolved.maxIterations;
  const positionTolerance = effectivePositionTolerance(prepared, resolved.tolerance);
  let previous: Float64Array | undefined;
  let positions: Float64Array = new Float64Array(vertexCount * 2);
  let iterations = 0;
  let linearConverged = true;
  let lastLinearResidual = 0;
  let positionalConverged = false;
  let nonFinite = false;
  const constraintsWarnings = constraints.warnings;
  let invertedTriangles: number[] = [];

  for (let iteration = 1; iteration <= maxIterations; iteration += 1) {
    const outcome = runArapStep(
      prepared,
      input.pins,
      resolved,
      previous === undefined ? undefined : { previous },
    );

    positions = outcome.result.positions;
    iterations = iteration;
    linearConverged = linearConverged && outcome.linearConverged;
    lastLinearResidual = outcome.linearResidual;
    nonFinite = outcome.nonFinite;
    positionalConverged = outcome.positionalConverged;
    invertedTriangles = outcome.result.invertedTriangles;
    previous = positions;

    if (nonFinite) break;
    if (positionalConverged) break;
  }

  // Unreachable in practice — every `runArapStep` above throws on a non-finite
  // pose — but it keeps the exported `solveArap` contract local and explicit.
  assertFiniteSolveResult(positions, 'arap');

  const converged = positionalConverged && linearConverged;
  const warnings: Warning[] = [...constraintsWarnings];

  if (!linearConverged) {
    warnings.push(
      warning(
        'arap-linear-solve',
        `The sparse Laplacian solve did not reach its fixed tolerance (last relative residual ${lastLinearResidual.toExponential(3)}).`,
      ),
    );
  }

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

  if (!converged && invertedTriangles.length === 0) {
    warnings.push(
      warning(
        'arap-not-converged',
        `ARAP reached the ${maxIterations}-iteration cap without meeting the effective ${positionTolerance.toExponential(3)} position tolerance (requested ${resolved.tolerance.toExponential(3)}).`,
      ),
    );
  }

  return { positions, iterations, converged, invertedTriangles, warnings };
}

/** ARAP solver object used by the session and benchmarks. */
export const arapSolver: Solver = {
  solve: solveArap,
};
