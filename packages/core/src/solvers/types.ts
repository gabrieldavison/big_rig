/**
 * Shared solver contract.
 *
 * Task 09 implements the 2D ARAP solver behind this interface; task 10 adds the
 * MLS solver and the registry/fallback selection. Keeping the input/output
 * shape here lets later tasks depend on the interface without importing a
 * particular solver implementation.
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
  /** Non-fatal solve diagnostics (linear-solve failure, inversion, non-finite output). */
  warnings: Warning[];
}

/** Common interface for ARAP, MLS, and the registry. */
export interface Solver {
  solve(input: SolveInput): SolveResult;
}
