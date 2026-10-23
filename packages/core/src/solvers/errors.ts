/**
 * Solver failure types.
 *
 * A solver result that cannot be rendered or consumed is a hard failure, not a
 * warning: the pose is rejected before it reaches the field, the preview, or the
 * exporter. Geometric diagnostics that still produce usable geometry (inverted
 * triangles, non-convergence) stay warnings on `SolveResult`. A linear system the
 * solver cannot factor (:too large for its documented memory budget, or not
 * positive definite) is likewise a hard failure, because the direct solve has no
 * fallback.
 *
 * This module deliberately depends on nothing else in `solvers/` so the guard
 * can be unit-tested in isolation.
 */

/** Stable machine-readable solver failure categories. */
export type SolveErrorCode =
  | 'non-finite-solve'
  | 'linear-system-too-large'
  | 'linear-system-not-positive-definite';

/** Details carried by a {@link SolveError}. */
export interface SolveErrorOptions {
  readonly solver: 'arap';
  /** Defaults to `'non-finite-solve'` for the finite-result guard. */
  readonly code?: SolveErrorCode;
  /** Number of mesh vertices the solve operated on. */
  readonly vertexCount: number;
  /** Reduced linear-system size in unknowns, when a linear system failed. */
  readonly systemSize?: number;
}

/**
 * Raised when a solver cannot produce a pose that can be rendered or consumed.
 *
 * `vertexCount` is the mesh vertex count (meaningful for every failure), and
 * `systemSize` is the reduced linear-system size when the failure came from
 * factorization (`linear-system-*`).
 */
export class SolveError extends Error {
  readonly code: SolveErrorCode;
  readonly solver: 'arap';
  readonly vertexCount: number;
  readonly systemSize: number | undefined;

  constructor(message: string, options: SolveErrorOptions) {
    super(message);
    this.name = 'SolveError';
    this.code = options.code ?? 'non-finite-solve';
    this.solver = options.solver;
    this.vertexCount = options.vertexCount;
    this.systemSize = options.systemSize;
  }
}

/**
 * Throw {@link SolveError} unless every value is finite. Returns the input array.
 *
 * The returned array is the same reference (no copy, no mutation), so the guard
 * can wrap an expression: `assertFiniteSolveResult(positions, 'arap')`.
 * `vertexCount` is `positions.length / 2` because positions are `x, y` pairs.
 * The array must have even length; an odd length raises a `RangeError`.
 */
export function assertFiniteSolveResult(
  positions: Float64Array,
  solver: 'arap' = 'arap',
): Float64Array {
  if (positions.length % 2 !== 0) {
    throw new RangeError(
      `Solve positions must be x, y pairs (even length); received ${positions.length}.`,
    );
  }
  for (const value of positions) {
    if (Number.isFinite(value)) continue;
    throw new SolveError(
      'The ARAP solve produced non-finite vertex coordinates; the pose was rejected.',
      { solver, vertexCount: positions.length / 2 },
    );
  }
  return positions;
}
