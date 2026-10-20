/**
 * Deterministic 2D rigid moving-least-squares (MLS) solver.
 *
 * Rigid MLS builds a smooth field of proper rigid transforms from the pin
 * constraints. For a query point `p` it computes:
 *
 *   - a falloff weight per pin `i`:
 *
 *         w_i = strength_i / (||p - rest_i||² + epsilon²)
 *
 *     where `epsilon` is an absolute viewBox-unit softening constant; it keeps
 *     the weight finite at a pin location and makes the falloff decrease
 *     smoothly with distance. The falloff is the documented inverse-distance
 *     choice; no random or neighbourhood-based weights are used.
 *   - weighted rest/current centroids `p*` and `q*`;
 *   - one proper rotation from the weighted covariance of `(rest_i - p*)` and
 *     `(current_i - q*)`;
 *   - the mapped point `q* + R (p - p*)`.
 *
 * Fixed pins participate with `current = rest`; movable pins use `position`.
 * Pins with `strength = 0` do not contribute. With no contributing pins, or
 * when every contributing pin already targets its rest position, the solver is
 * the exact identity fast path for the rest pose.
 *
 * Unlike ARAP, MLS does not use mesh connectivity: it produces one position for
 * every mesh vertex directly, so it satisfies the same `Solver` contract and can
 * drive the same field/preview pipeline. The weighted sums are evaluated in pin
 * input order, so identical input produces byte-identical output.
 *
 * The result keeps the `SolveResult` shape used by ARAP: `iterations` is `0`
 * because MLS is a direct solve, `converged` reports whether every output
 * coordinate is finite, and collapsed/flipped triangles and non-finite output
 * are reported through `invertedTriangles`/`warnings` rather than thrown.
 */

import type { Vec2 } from '../geometry/point.js';
import type { MeshData } from '../mesh/generate.js';
import { triangleSignedArea, type Triangle } from '../mesh/quality.js';
import type { Pin } from '../rig/types.js';
import type { Warning } from '../types.js';
import type { SolveInput, SolveResult, Solver } from './types.js';

/** Stable solver identifier for the registry. */
export const MLS_SOLVER_NAME = 'mls';

/** Absolute falloff softening in viewBox units. */
export const MLS_FALLOFF_EPSILON = 1e-6;

/**
 * Absolute deformed-area epsilon (viewBox units²) below which a triangle is
 * treated as collapsed. Same scale as the ARAP solver's collapse threshold.
 */
export const MLS_AREA_EPSILON = 1e-12;

/** One pin reduced to the values MLS needs. */
interface ActivePin {
  readonly restX: number;
  readonly restY: number;
  readonly currentX: number;
  readonly currentY: number;
  readonly strength: number;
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
 * Inverse-distance falloff used by rigid MLS.
 *
 * `distance` is measured in viewBox units from the query point to a pin's rest
 * position. The value is finite at every finite distance, positive, and
 * strictly decreasing; at the pin itself it is `1 / epsilon²`, and it tends to
 * zero as the distance grows. A non-finite (infinite) distance contributes no
 * weight.
 */
export function mlsFalloffWeight(
  distance: number,
  epsilon: number = MLS_FALLOFF_EPSILON,
): number {
  if (!Number.isFinite(epsilon) || epsilon <= 0) {
    throw new RangeError('MLS falloff epsilon must be finite and positive.');
  }
  if (Number.isNaN(distance) || distance < 0) {
    throw new RangeError('MLS falloff distance must be a non-negative number.');
  }
  if (!Number.isFinite(distance)) return 0;

  return 1 / (distance * distance + epsilon * epsilon);
}

function collectPins(vertexCount: number | undefined, pins: readonly Pin[]): ActivePin[] {
  const active: ActivePin[] = [];

  for (let index = 0; index < pins.length; index += 1) {
    const pin = pins[index];
    if (pin === undefined) continue;

    if (vertexCount !== undefined) {
      if (
        !Number.isInteger(pin.meshVertex) ||
        pin.meshVertex < 0 ||
        pin.meshVertex >= vertexCount
      ) {
        throw new RangeError(`Pin "${pin.id}" references an invalid mesh vertex.`);
      }
    }
    assertFinitePoint(pin.rest, `Pin "${pin.id}" rest`);
    assertFinitePoint(pin.position, `Pin "${pin.id}" position`);
    if (!Number.isFinite(pin.strength) || pin.strength < 0 || pin.strength > 1) {
      throw new RangeError(`Pin "${pin.id}" strength must be finite and between 0 and 1.`);
    }
    if (pin.strength === 0) continue;

    const target = pin.fixed ? pin.rest : pin.position;
    active.push({
      restX: pin.rest.x,
      restY: pin.rest.y,
      currentX: target.x,
      currentY: target.y,
      strength: pin.strength,
    });
  }

  return active;
}

/**
 * Point-wise rigid MLS transform shared by {@link solveMls} and the
 * deformation field's outside-mesh MLS fallback.
 *
 * The returned `transformPoint` evaluates exactly the formula documented at the
 * top of this module for an arbitrary rest-space point. It returns `null` when
 * no pin contributes a finite weight at that point (only possible with extreme
 * coordinates); callers keep the point unchanged in that case. Points are never
 * clamped, so a field using this transform is smooth.
 *
 * This is an additive helper: `solveMls` uses it for every mesh vertex, so the
 * solver and the field cannot drift apart numerically.
 */
export interface MlsPointTransform {
  /** Number of pins with `strength > 0` (contributing pins). */
  readonly pinCount: number;
  /** True when the transform is the exact identity (no pins, or every pin at rest). */
  readonly isIdentity: boolean;
  /** Map one rest-space point, or `null` when it receives no finite weight. */
  transformPoint(point: Vec2): Vec2 | null;
}

/**
 * Build the rigid MLS point transform for `pins`.
 *
 * `vertexCount` optionally validates every pin's `meshVertex` against a mesh;
 * the deformation field passes its rest mesh vertex count.
 */
export function createMlsPointTransform(
  pins: readonly Pin[],
  vertexCount?: number,
): MlsPointTransform {
  const activePins = collectPins(vertexCount, pins);
  let allPinsAtRest = true;
  for (const pin of activePins) {
    if (pin.currentX !== pin.restX || pin.currentY !== pin.restY) {
      allPinsAtRest = false;
      break;
    }
  }
  const isIdentity = activePins.length === 0 || allPinsAtRest;

  return {
    pinCount: activePins.length,
    isIdentity,
    transformPoint(point: Vec2): Vec2 | null {
      if (isIdentity) return { x: point.x, y: point.y };

      let totalWeight = 0;
      let weightedRestX = 0;
      let weightedRestY = 0;
      let weightedCurrentX = 0;
      let weightedCurrentY = 0;

      for (let index = 0; index < activePins.length; index += 1) {
        const pin = activePins[index]!;
        const dx = point.x - pin.restX;
        const dy = point.y - pin.restY;
        const falloff = mlsFalloffWeight(Math.hypot(dx, dy));
        const weight = pin.strength * falloff;
        if (!(weight > 0) || !Number.isFinite(weight)) continue;

        totalWeight += weight;
        weightedRestX += weight * pin.restX;
        weightedRestY += weight * pin.restY;
        weightedCurrentX += weight * pin.currentX;
        weightedCurrentY += weight * pin.currentY;
      }

      if (!(totalWeight > 0) || !Number.isFinite(totalWeight)) return null;

      const restCentroidX = weightedRestX / totalWeight;
      const restCentroidY = weightedRestY / totalWeight;
      const currentCentroidX = weightedCurrentX / totalWeight;
      const currentCentroidY = weightedCurrentY / totalWeight;

      let dotProduct = 0;
      let crossProduct = 0;
      for (let index = 0; index < activePins.length; index += 1) {
        const pin = activePins[index]!;
        const dx = point.x - pin.restX;
        const dy = point.y - pin.restY;
        const falloff = mlsFalloffWeight(Math.hypot(dx, dy));
        const weight = pin.strength * falloff;
        if (!(weight > 0) || !Number.isFinite(weight)) continue;

        const restX = pin.restX - restCentroidX;
        const restY = pin.restY - restCentroidY;
        const currentX = pin.currentX - currentCentroidX;
        const currentY = pin.currentY - currentCentroidY;

        dotProduct += weight * (restX * currentX + restY * currentY);
        crossProduct += weight * (restX * currentY - restY * currentX);
      }

      let cos = 1;
      let sin = 0;
      if (Math.hypot(dotProduct, crossProduct) > 1e-24) {
        const angle = Math.atan2(crossProduct, dotProduct);
        cos = Math.cos(angle);
        sin = Math.sin(angle);
      }

      const restOffsetX = point.x - restCentroidX;
      const restOffsetY = point.y - restCentroidY;
      return {
        x: currentCentroidX + cos * restOffsetX - sin * restOffsetY,
        y: currentCentroidY + sin * restOffsetX + cos * restOffsetY,
      };
    },
  };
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

    const collapsed = Math.abs(deformedArea) <= MLS_AREA_EPSILON;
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
 * Solve a rigid MLS pose from an immutable rest mesh and the current pins.
 *
 * Throws `RangeError` for malformed topology or non-finite rest/pin coordinates;
 * a non-finite or inverted result is reported through `warnings`,
 * `invertedTriangles`, and `converged` instead of throwing.
 */
export function solveMls(input: SolveInput): SolveResult {
  const restMesh = input.restMesh;
  validateRestMesh(restMesh);

  const vertices = restMesh.vertices;
  const triangles = restMesh.triangles;
  const vertexCount = vertices.length;
  const warnings: Warning[] = [];

  const pointTransform = createMlsPointTransform(input.pins, vertexCount);

  const positions = new Float64Array(vertexCount * 2);
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const rest = vertices[vertex]!;
    positions[vertex * 2] = rest.x;
    positions[vertex * 2 + 1] = rest.y;
  }

  if (vertexCount === 0 || triangles.length === 0) {
    warnings.push(
      warning('mls-empty-mesh', 'The rest mesh has no vertices or triangles; the pose is empty.'),
    );
    return {
      positions,
      iterations: 0,
      converged: true,
      invertedTriangles: [],
      warnings,
    };
  }

  if (pointTransform.isIdentity) {
    // No contributing pins, or every contributing pin already targets rest.
    // Return the immutable rest coordinates bit-for-bit so reset/identity keeps
    // the source artwork unchanged instead of accumulating roundoff.
    return {
      positions,
      iterations: 0,
      converged: true,
      invertedTriangles: [],
      warnings,
    };
  }

  let pointsWithoutWeight = 0;

  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const mapped = pointTransform.transformPoint(vertices[vertex]!);
    if (mapped === null) {
      // No pin could contribute at this point (only possible with extreme
      // coordinates); keep the immutable rest coordinate rather than emit NaN.
      pointsWithoutWeight += 1;
      continue;
    }
    positions[vertex * 2] = mapped.x;
    positions[vertex * 2 + 1] = mapped.y;
  }

  if (pointsWithoutWeight > 0) {
    warnings.push(
      warning(
        'mls-zero-weight',
        `${pointsWithoutWeight} mesh vertex/vertices had no finite MLS contribution and kept their rest position.`,
        'info',
      ),
    );
  }

  const finite = positionsAreFinite(positions);
  if (!finite) {
    warnings.push(
      warning(
        'mls-non-finite',
        'The MLS solve produced non-finite vertex coordinates; the returned positions are not a valid pose.',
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
        'mls-inverted-triangles',
        `${invertedTriangles.length} triangle(s) collapsed or changed sign after the MLS solve (indices ${preview}${suffix}).`,
      ),
    );
  }

  return {
    positions,
    iterations: 0,
    converged: finite,
    invertedTriangles,
    warnings,
  };
}

/** MLS solver object used by the task-10 registry. */
export const mlsSolver: Solver = {
  solve: solveMls,
};
