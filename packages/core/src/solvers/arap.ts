/**
 * Deterministic 2D as-rigid-as-possible (ARAP) solver.
 *
 * The solver starts from the immutable rest mesh on every call unless the
 * caller supplies a warm start (`SolveInput.previous` or `ArapStepOptions`
 * `previous`); a solve is deterministic for a given rest mesh, pin set,
 * options, and starting pose, and an omitted warm start keeps the original
 * cold-from-rest behaviour. Each local step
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
 * Edge weights are uniform (`1` per unique mesh edge). The reduced matrix is
 * constant for a prepared system, so `prepareArap` factors it once with a
 * deterministic banded Cholesky factorization and validates that factor with one
 * probe solve/residual. The direct solve is the only linear solver: there is no
 * iterative fallback. If the factor would exceed the documented band-memory
 * budget or is not positive definite, `prepareArap` throws `SolveError`
 * (`linear-system-too-large` / `linear-system-not-positive-definite`) with an
 * actionable message.
 * Local/global iterations stop early when the maximum free-vertex coordinate
 * change is within the effective positional tolerance; otherwise they stop at
 * the iteration budget (the per-call `SolveInput.maxIterations` override, else
 * `options.maxIterations`) and report `converged: false`. The effective
 * tolerance is always scale-relative: `options.tolerance × rest-mesh bbox
 * diagonal`. The iteration shrinks the maximum coordinate change by roughly
 * 5–7% per pass, so an absolute tolerance is unreachable in a frame; a relative
 * tolerance keeps the convergence target meaningful across mesh scales and
 * influence modes, and makes `converged: true` an honest statement that the
 * configured target was reached. The default budget is chosen so the in-repo
 * reference poses do reach it (see `DEFAULT_SOLVER_OPTIONS`).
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
import { assertFiniteSolveResult, SolveError } from './errors.js';
import {
  influenceBandInnerRadius,
  isPosedPin,
  resolveInfluenceRadius,
} from './influence.js';
import {
  buildSparseMatrix,
  buildUniformEdgeList,
  factorizeSparseCholesky,
  multiplySparseMatrix,
  SPARSE_CHOLESKY_MAX_BAND_VALUES,
  type SparseCholeskyFactorization,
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
  /**
   * Cholesky factor of {@link ArapPrepared.matrix}, built once. Each
   * local/global iteration is an exact back-substitution; preparation throws
   * `SolveError` if the factor cannot be built.
   */
  readonly linearSolve: SparseCholeskyFactorization;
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

function validateWarmStart(previous: Float64Array, vertexCount: number): void {
  if (previous.length !== vertexCount * 2) {
    throw new RangeError('ARAP warm-start positions must match the rest mesh vertex count.');
  }
  for (let index = 0; index < previous.length; index += 1) {
    if (!Number.isFinite(previous[index])) {
      throw new RangeError('ARAP warm-start positions must be finite.');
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

/**
 * True when every active constraint targets the rest position, so the rest pose
 * itself is the solution. The direct solve is mathematically exact but can
 * introduce round-off from a non-zero residual around a rest equilibrium;
 * preserving the exact rest pose here keeps the session's bit-for-bit identity
 * fast path (reset, no posed pins) intact.
 *
 * Soft targets are accumulated (`sum(strength * target)`), so several soft pins
 * sharing one vertex do not necessarily round-trip through `strength * rest`
 * exactly (e.g. 0.1 + 0.7 versus 0.8). Compare with a relative epsilon instead
 * of `!==`; the caller then snaps the solution to exact rest values.
 */
function isRestEquilibrium(
  vertices: readonly Vec2[],
  constraints: Constraints,
): boolean {
  const REST_EPSILON = 1e-12;
  for (let vertex = 0; vertex < vertices.length; vertex += 1) {
    const rest = vertices[vertex]!;
    if (constraints.isHard[vertex] === 1) {
      if (
        constraints.hardTarget[vertex * 2] !== rest.x ||
        constraints.hardTarget[vertex * 2 + 1] !== rest.y
      ) {
        return false;
      }
    }

    const strength = constraints.softStrength[vertex]!;
    if (strength <= 0) continue;
    const targetX = constraints.softTarget[vertex * 2]!;
    const targetY = constraints.softTarget[vertex * 2 + 1]!;
    const expectedX = strength * rest.x;
    const expectedY = strength * rest.y;
    const scaleX = Math.max(1, Math.abs(targetX), Math.abs(expectedX));
    const scaleY = Math.max(1, Math.abs(targetY), Math.abs(expectedY));
    if (
      Math.abs(targetX - expectedX) > REST_EPSILON * scaleX ||
      Math.abs(targetY - expectedY) > REST_EPSILON * scaleY
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Relative residual ceiling for the one-time factor probe. A correct factor
 * reduces a deterministic probe vector to `A x ≈ b` well below this; a mapping
 * bug in the band copy would fail it instead of silently claiming convergence.
 * The probe is the only check keeping the direct solve honest, so a failure is
 * a hard `SolveError` rather than a warning.
 */
const SPARSE_CHOLESKY_PROBE_TOLERANCE = 1e-8;

/** Validate a factor once with one solve and one sparse residual. */
function validateFactorization(
  matrix: SparseMatrix,
  factor: SparseCholeskyFactorization,
): boolean {
  const size = matrix.size;
  if (size === 0) return true;

  const probe = new Float64Array(size);
  let probeSquared = 0;
  for (let index = 0; index < size; index += 1) {
    // Deterministic, non-zero, and not aligned with a constant vector.
    const value = ((index * 37) % 101) / 101 + 0.1;
    probe[index] = value;
    probeSquared += value * value;
  }

  const solution = factor.solve(probe);
  const product = multiplySparseMatrix(matrix, solution);
  let residualSquared = 0;
  for (let index = 0; index < size; index += 1) {
    const difference = product[index]! - probe[index]!;
    residualSquared += difference * difference;
  }
  const relativeResidual =
    Math.sqrt(residualSquared) / Math.max(1, Math.sqrt(probeSquared));
  return (
    Number.isFinite(relativeResidual) &&
    relativeResidual <= SPARSE_CHOLESKY_PROBE_TOLERANCE
  );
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
 * the precomputed (and probe-validated) Cholesky factorization, free-index
 * mapping, and frozen-component targets; it contains no pin positions. Hard and
 * soft pin targets are rebuilt per {@link stepArap} call so a position-only pin
 * move can reuse the system. Rebuild when the pin set
 * (`meshVertex`, `fixed`, `strength`), posed-ness, or the resolved influence
 * region (radius and posed-pin rest identity) changes, because the reduced
 * matrix already includes the soft-constraint diagonal and the frozen/band
 * partition. The stored `pinSetKey`/`regionKey` let `stepArap` reject a
 * mismatched pin set or region.
 *
 * `prepareArap` consumes `options.influence` and `options.influenceRadius` to
 * resolve the region and band (`'layer'` produces an inactive region and no
 * band, i.e. the pre-region global solve); iteration/tolerance settings are read
 * by `stepArap`/`solveArap`. Factorization makes prepare slower one-time work
 * (measured ~0.7 ms on the 363-vertex review fixture, a 714×714 reduced matrix)
 * in exchange for a much cheaper exact solve on every local/global iteration.
 *
 * Throws `SolveError` when the reduced system cannot be factored: `code:
 * 'linear-system-too-large'` if the banded factor would exceed
 * {@link SPARSE_CHOLESKY_MAX_BAND_VALUES}, or `code:
 * 'linear-system-not-positive-definite'` if the factor has a bad pivot or fails
 * its residual probe. The messages are actionable (rebuild coarser / check the
 * mesh) because there is no iterative fallback.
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
  // The reduced matrix is constant for a prepared system, so factor it once
  // here and use back-substitution per local/global iteration. This makes
  // `prepareArap` slower (measured ~0.7 ms on the 363-vertex review fixture) while
  // removing the iterative solve from every iteration.
  const factorization = factorizeSparseCholesky(matrix);
  if (!factorization.ok) {
    if (factorization.reason === 'band-budget-exceeded') {
      throw new SolveError(
        `The ARAP rest mesh needs a ${matrix.size}-unknown linear system whose banded factor would exceed the solver's memory budget (${SPARSE_CHOLESKY_MAX_BAND_VALUES} values). Rebuild the mesh at a coarser Target edge length, or lower the mesh density, so the solver can factor it.`,
        {
          code: 'linear-system-too-large',
          solver: ARAP_SOLVER_NAME,
          vertexCount,
          systemSize: matrix.size,
        },
      );
    }
    throw new SolveError(
      `The ARAP linear system for this rest mesh is not positive definite, so the pose was rejected. Check the mesh for degenerate or collapsed triangles, or rebuild it at a coarser Target edge length.`,
      {
        code: 'linear-system-not-positive-definite',
        solver: ARAP_SOLVER_NAME,
        vertexCount,
        systemSize: matrix.size,
      },
    );
  }

  const factor = factorization.factor;
  if (!validateFactorization(matrix, factor)) {
    throw new SolveError(
      `The ARAP linear-system factor failed its residual probe, so the direct solve is not trustworthy and the pose was rejected. Check the rest mesh for degenerate triangles, or rebuild it at a coarser Target edge length.`,
      {
        code: 'linear-system-not-positive-definite',
        solver: ARAP_SOLVER_NAME,
        vertexCount,
        systemSize: matrix.size,
      },
    );
  }
  const linearSolve = factor;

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
    linearSolve,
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
 * The configured tolerance is relative to the rest-mesh bounding-box diagonal,
 * so the same option value means the same fraction of the artwork regardless of
 * mesh scale or influence mode. This is the only convergence criterion: there
 * is no absolute floor, and an influence-mode change cannot silently loosen or
 * tighten it.
 */
function effectivePositionTolerance(
  prepared: ArapPrepared,
  requestedTolerance: number,
): number {
  return requestedTolerance * restMeshDiagonal(prepared.restMesh);
}

interface ArapStepOutcome {
  readonly result: SolveResult;
  readonly nonFinite: boolean;
  readonly positionalConverged: boolean;
}

/**
 * One local/global iteration against a prepared system.
 *
 * This is the shared primitive behind both {@link stepArap} and
 * {@link solveArap}. The global step is an exact back-substitution of the
 * prepared Cholesky factor; there is no iterative fallback.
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
    validateWarmStart(step.previous, vertexCount);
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

    let linearX: Float64Array;
    if (isRestEquilibrium(vertices, constraints)) {
      // Exact rest pose, including the session's bit-for-bit identity path.
      linearX = new Float64Array(freeCount * 2);
      for (let free = 0; free < freeCount; free += 1) {
        const rest = vertices[freeVertices[free]!]!;
        linearX[free * 2] = rest.x;
        linearX[free * 2 + 1] = rest.y;
      }
    } else {
      // Exact direct solve; no initial guess is needed and the residual is zero
      // by construction (up to floating-point round-off).
      linearX = prepared.linearSolve.solve(rightHandSide);
    }

    for (let free = 0; free < freeCount; free += 1) {
      const vertex = freeVertices[free]!;
      const nextX = linearX[free * 2]!;
      const nextY = linearX[free * 2 + 1]!;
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
  const converged = positionalConverged;
  const invertedTriangles = detectInvertedTriangles(vertices, triangles, positions);
  const warnings: Warning[] = [...constraints.warnings];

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
 * Combine the results of a chain of {@link stepArap} calls into one result.
 *
 * {@link stepArap} deliberately reports `iterations: 1` for each single step.
 * A caller that runs a fixed multi-step continuation against one prepared
 * system (the session's bounded commit) needs one honest result for the whole
 * chain: the total number of steps performed, and the final step's positions,
 * convergence, inversions, and warnings. Aggregating here keeps `stepArap`
 * consumers from re-deriving that shape differently.
 *
 * Throws `RangeError` when no step was supplied, because there is no pose to
 * report.
 */
export function combineArapSteps(steps: readonly SolveResult[]): SolveResult {
  const final = steps[steps.length - 1];
  if (final === undefined) {
    throw new RangeError('At least one ARAP step is required to combine a result.');
  }
  return {
    positions: final.positions,
    iterations: steps.length,
    converged: final.converged,
    invertedTriangles: final.invertedTriangles,
    warnings: final.warnings,
  };
}

/**
 * Solve a 2D ARAP pose from an immutable rest mesh and the current pins.
 *
 * This is the full-solve entry point: it prepares the system once and then runs
 * one local/global iteration per step (warm-starting from the previous result)
 * until convergence or the iteration budget. The budget is `input.maxIterations`
 * when supplied, otherwise `options.maxIterations`. `SolveResult.iterations`
 * reports the number of steps actually performed: a budget of `N` performs
 * `min(N, steps-until-convergence)` steps, including a single step when the
 * supplied warm start is already within the position tolerance.
 *
 * The solve is deterministic for a given rest mesh, pin set, options, and
 * starting pose. When `input.previous` is supplied the first local/global
 * iteration starts from that pose and the loop chains warm starts from there;
 * otherwise it starts from the rest mesh exactly as before, so a fresh
 * full-convergence solve remains cold-from-rest and unchanged. The caller is
 * responsible for only supplying a previous pose that belongs to the same rest
 * mesh and pin set (the session clears its warm start on any such change).
 *
 * A caller may deliberately run a bounded continuation by supplying a small
 * `maxIterations` and `converge: false`. That still reports the honest
 * `iterations`/`converged` values but suppresses the `arap-not-converged`
 * warning, because the local/global iteration is known not to reach the
 * configured tolerance in two passes. A full-convergence attempt (the default,
 * or `converge: true`) keeps the warning when it misses.
 *
 * It throws `RangeError` for malformed topology, non-finite rest/pin
 * coordinates, or a warm start with the wrong length or a non-finite value, and
 * `SolveError` (`code: 'non-finite-solve'`) when the solved positions are
 * non-finite, and from {@link prepareArap} (`linear-system-too-large` /
 * `linear-system-not-positive-definite`) when the direct linear system cannot
 * be factored; other geometric failures after the solve (inverted triangles,
 * non-convergence) are still reported through `warnings`, `invertedTriangles`,
 * and `converged` instead of throwing.
 */
export function solveArap(input: SolveInput): SolveResult {
  const restMesh = input.restMesh;
  validateRestMesh(restMesh);
  const vertexCount = restMesh.vertices.length;
  if (input.previous !== undefined) validateWarmStart(input.previous, vertexCount);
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
    const outcome = runArapStep(
      prepared,
      input.pins,
      resolved,
      input.previous === undefined ? undefined : { previous: input.previous },
    );
    return { ...outcome.result, iterations: 0 };
  }

  const maxIterations = input.maxIterations ?? resolved.maxIterations;
  if (!Number.isInteger(maxIterations) || maxIterations < 1) {
    throw new RangeError('Solve maxIterations must be a positive integer.');
  }
  const positionTolerance = effectivePositionTolerance(prepared, resolved.tolerance);
  let previous: Float64Array | undefined = input.previous;
  let positions: Float64Array = new Float64Array(vertexCount * 2);
  let iterations = 0;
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

  const converged = positionalConverged;
  const warnings: Warning[] = [...constraintsWarnings];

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

  // A bounded continuation (e.g. pointer-up after a drag) deliberately uses a
  // small budget and must not spam the editor with a not-converged warning. A
  // full-convergence attempt still warns when it misses the tolerance.
  if (!converged && invertedTriangles.length === 0 && input.converge !== false) {
    warnings.push(
      warning(
        'arap-not-converged',
        `ARAP reached the ${maxIterations}-iteration cap without meeting the effective ${positionTolerance.toExponential(3)} position tolerance (relative tolerance ${resolved.tolerance.toExponential(3)}).`,
      ),
    );
  }

  return { positions, iterations, converged, invertedTriangles, warnings };
}

/** ARAP solver object used by the session and benchmarks. */
export const arapSolver: Solver = {
  solve: solveArap,
};
