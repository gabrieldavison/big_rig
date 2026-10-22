/**
 * Solver registry and explicit ARAP → MLS fallback selection.
 *
 * `createSolver(type, options?)` fixes the selected solver type and returns the
 * common `Solver` interface plus `solveWithFallback` and `solve` methods. The
 * optional constructor options act as defaults; values supplied on
 * `SolveInput.options` take precedence, while the selected solver type is always
 * the one passed to `createSolver`.
 *
 * `solveWithFallback` runs the selected solver once. When the selected solver is
 * ARAP, the effective `fallback` option is `'mls'`, and the result is unusable,
 * it recomputes the pose with rigid MLS and returns that result with a
 * `solver-fallback-mls` warning. "Unusable" means:
 *
 *   - non-finite positions, which always fall back while `fallback: 'mls'`
 *     because the ARAP pose cannot be rendered or consumed; or
 *   - inverted/collapsed triangles when `inversionPolicy: 'fallback'`. With
 *     `inversionPolicy: 'warn'` the finite ARAP result is returned unchanged
 *     with its inversion warning, so the policy selector has real semantics.
 *
 * It never switches solver types silently: with `fallback: 'none'` the ARAP
 * result (including its inversion/non-finite warnings) is returned unchanged.
 * Selecting MLS never falls back to ARAP.
 *
 * This module is only the selection/fallback policy. The deformation field and
 * point location remain task 11's responsibility.
 */

import {
  resolveSolverOptions,
  type ResolvedSolverOptions,
  type SolverOptions,
} from '../rig/types.js';
import type { Warning } from '../types.js';
import { arapSolver } from './arap.js';
import { mlsSolver } from './mls.js';
import type { SolveInput, SolveResult, Solver } from './types.js';

export * from './types.js';
export * from './sparse.js';
export * from './arap.js';
export * from './mls.js';
export * from './influence.js';

/** Solver types exposed by the registry. */
export type SolverType = 'arap' | 'mls';

/** Stable warning code emitted whenever ARAP is replaced by MLS. */
export const SOLVER_FALLBACK_WARNING_CODE = 'solver-fallback-mls';

/** Registry object returned by {@link createSolver}. */
export interface SolverRegistry extends Solver {
  /** The solver selected at construction time. */
  readonly type: SolverType;
  /** Fully resolved defaults stored by the registry. */
  readonly options: ResolvedSolverOptions;
  /** Run the selected solver once, without fallback. */
  solve(input: SolveInput): SolveResult;
  /** Run the selected solver and apply the documented ARAP → MLS fallback. */
  solveWithFallback(input: SolveInput): SolveResult;
}

function isSolverType(value: string): value is SolverType {
  return value === 'arap' || value === 'mls';
}

/**
 * Merge registry defaults with a call's options.
 *
 * Only fields explicitly supplied by the call override the registry defaults;
 * the selected type always wins so `createSolver('mls')` cannot accidentally run
 * ARAP.
 */
function resolveEffectiveOptions(
  defaults: ResolvedSolverOptions,
  inputOptions: SolverOptions | undefined,
  selectedType: SolverType,
): ResolvedSolverOptions {
  return resolveSolverOptions({
    type: selectedType,
    maxIterations: inputOptions?.maxIterations ?? defaults.maxIterations,
    tolerance: inputOptions?.tolerance ?? defaults.tolerance,
    weights: inputOptions?.weights ?? defaults.weights,
    fallback: inputOptions?.fallback ?? defaults.fallback,
    inversionPolicy: inputOptions?.inversionPolicy ?? defaults.inversionPolicy,
    // The ARAP prepared system consumes the resolved radius and influence mode.
    influenceRadius: inputOptions?.influenceRadius ?? defaults.influenceRadius,
    influence: inputOptions?.influence ?? defaults.influence,
  });
}

function positionsAreFinite(positions: Float64Array): boolean {
  for (const value of positions) {
    if (!Number.isFinite(value)) return false;
  }
  return true;
}

interface ArapFailure {
  readonly kind: 'non-finite' | 'inverted';
  readonly reason: string;
}

/**
 * Describe why an ARAP result is not acceptable for fallback purposes.
 *
 * Returns `null` when ARAP succeeded. Non-convergence alone is not a failure: it
 * is reported by ARAP and is not part of the fallback contract. A non-finite
 * result is always unusable; inversions are controlled by `inversionPolicy` at
 * the call site.
 */
function arapFailure(result: SolveResult): ArapFailure | null {
  if (!positionsAreFinite(result.positions)) {
    return {
      kind: 'non-finite',
      reason: 'produced non-finite vertex coordinates',
    };
  }
  if (result.invertedTriangles.length > 0) {
    const preview = result.invertedTriangles.slice(0, 10).join(', ');
    const suffix = result.invertedTriangles.length > 10 ? ', …' : '';
    return {
      kind: 'inverted',
      reason: `reported ${result.invertedTriangles.length} collapsed or inverted triangle(s) (indices ${preview}${suffix})`,
    };
  }
  return null;
}

function fallbackToMls(
  input: SolveInput,
  options: ResolvedSolverOptions,
  reason: string,
): SolveResult {
  const mlsResult = mlsSolver.solve({ ...input, options });
  const fallbackWarning: Warning = {
    code: SOLVER_FALLBACK_WARNING_CODE,
    message: `ARAP ${reason}; the pose was recomputed with rigid MLS.`,
    severity: 'warning',
  };

  return {
    ...mlsResult,
    warnings: [fallbackWarning, ...mlsResult.warnings],
  };
}

/**
 * Apply the documented ARAP → MLS fallback policy to an already-computed ARAP
 * result.
 *
 * This is the shared policy used by {@link createSolver}'s `solveWithFallback`
 * and by the prepared session. Non-finite positions always fall back when
 * `fallback: 'mls'`; inversions only when `inversionPolicy: 'fallback'`. The
 * warning code and message are unchanged.
 */
export function applyArapFallback(
  input: SolveInput,
  result: SolveResult,
  options: ResolvedSolverOptions,
): SolveResult {
  if (options.fallback !== 'mls') return result;

  const failure = arapFailure(result);
  if (failure === null) return result;
  if (failure.kind === 'inverted' && options.inversionPolicy !== 'fallback') {
    return result;
  }
  return fallbackToMls(input, options, failure.reason);
}

/**
 * Create a solver registry for `type`.
 *
 * Constructor options are resolved immediately so invalid configuration throws
 * at the call site. `solve` applies the same option merge but never falls back;
 * use `solveWithFallback` when the ARAP → MLS policy should be active.
 */
export function createSolver(
  type: SolverType,
  options: SolverOptions = { type },
): SolverRegistry {
  if (!isSolverType(type)) {
    throw new RangeError(`Solver type must be "arap" or "mls", received "${String(type)}".`);
  }

  const resolved = resolveSolverOptions({ ...options, type });
  const primary = type === 'arap' ? arapSolver : mlsSolver;

  const run = (input: SolveInput): { result: SolveResult; options: ResolvedSolverOptions } => {
    const effective = resolveEffectiveOptions(resolved, input.options, type);
    return { result: primary.solve({ ...input, options: effective }), options: effective };
  };

  return {
    type,
    options: resolved,
    solve(input: SolveInput): SolveResult {
      return run(input).result;
    },
    solveWithFallback(input: SolveInput): SolveResult {
      const { result, options: effective } = run(input);
      if (type !== 'arap') return result;
      return applyArapFallback(input, result, effective);
    },
  };
}

/**
 * Select the solver type from `input.options` and run it with the documented
 * ARAP → MLS fallback policy.
 *
 * This is a convenience wrapper around `createSolver(input.options.type)` for
 * callers that already carry a complete `SolveInput`.
 */
export function solveWithFallback(input: SolveInput): SolveResult {
  const type = resolveSolverOptions(input.options).type;
  return createSolver(type, input.options).solveWithFallback(input);
}
