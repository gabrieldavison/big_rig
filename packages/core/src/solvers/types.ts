/**
 * Shared solver contract.
 *
 * The 2D ARAP solver implements this interface. Keeping the input/output shape
 * here lets callers depend on the interface without importing a particular
 * solver implementation.
 *
 * `SolverOptions` is deliberately **not** redefined here. The single owner is
 * `rig/types.ts` (task 08), so the editor, session, rig schema, and every solver
 * share one option shape.
 */

import type { MeshData } from '../mesh/generate.js';
import type { Pin, SolverOptions } from '../rig/types.js';
import type { Warning } from '../types.js';

/** Immutable rest mesh plus the current pin constraints. */
export interface SolveInput {
  restMesh: MeshData;
  pins: readonly Pin[];
  options: SolverOptions;
  /**
   * Optional warm start: `x, y` pairs per vertex. When present, the first
   * local/global iteration starts from this pose instead of the rest mesh.
   * Omit it (the default) to keep the cold-from-rest, deterministic solve.
   */
  previous?: Float64Array;
  /**
   * Per-call local/global iteration budget. Takes precedence over
   * `options.maxIterations` for this call only; `SolveResult.iterations` and
   * `converged` still report what actually happened.
   */
  maxIterations?: number;
  /**
   * Whether this is a full-convergence attempt. Defaults to `true`.
   *
   * Set to `false` for an intentional bounded continuation (for example the
   * session's pointer-up commit): the solve still stops at the iteration
   * budget and reports `converged` honestly, but it suppresses the
   * `arap-not-converged` warning because missing the tight tolerance after a
   * few steps is expected. A full-convergence attempt keeps warning when it
   * hits the cap without meeting the tolerance.
   */
  converge?: boolean;
}

/** Solver output in the same coordinate space as `restMesh.vertices`. */
export interface SolveResult {
  /** `x, y` pairs for every mesh vertex, in vertex-index order. */
  positions: Float64Array;
  /** Number of local/global ARAP iterations performed. */
  iterations: number;
  /** Whether the iteration met the documented position tolerance. */
  converged: boolean;
  /** Triangle indices whose signed area collapsed or changed sign. */
  invertedTriangles: number[];
  /** Non-fatal solve diagnostics (inversion, non-convergence). */
  warnings: Warning[];
}

/** Common interface for the ARAP solver. */
export interface Solver {
  solve(input: SolveInput): SolveResult;
}
