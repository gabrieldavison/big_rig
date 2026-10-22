/**
 * Solver failure types.
 *
 * A solver result that cannot be rendered or consumed is a hard failure, not a
 * warning: the pose is rejected before it reaches the field, the preview, or the
 * exporter. Geometric diagnostics that still produce usable geometry (inverted
 * triangles, non-convergence, a linear-solve residual) stay warnings on
 * `SolveResult`.
 *
 * This module deliberately depends on nothing else in `solvers/` so the guard
 * can be unit-tested in isolation.
 */

/** Stable machine-readable solver failure categories. */
export type SolveErrorCode = 'non-finite-solve';

/** Raised when a solver returns positions that cannot be rendered or consumed. */
export class SolveError extends Error {
  readonly code: SolveErrorCode;
  readonly solver: 'arap';
  readonly vertexCount: number;

  constructor(message: string, options: { solver: 'arap'; vertexCount: number }) {
    super(message);
    this.name = 'SolveError';
    this.code = 'non-finite-solve';
    this.solver = options.solver;
    this.vertexCount = options.vertexCount;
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
