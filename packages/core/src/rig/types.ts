/**
 * In-memory rig and session types.
 *
 * This module is deliberately **not** the versioned rig JSON schema: the
 * serialized `big-rig` v1 shape lives in `schema.ts` (Zod) with
 * `serialize.ts`/`load.ts`/`migrate.ts` alongside it. The types here describe
 * the state a `RigSession` carries while the editor is running.
 *
 * Coordinates are source-SVG viewBox user units (`y` down). No screen pixels
 * are stored in a rig state.
 */

import type { Vec2 } from '../geometry/point.js';
import type { MeshData } from '../mesh/generate.js';
import type { Warning } from '../types.js';

/** A deformation control inserted into the rest mesh. */
export interface Pin {
  /** Stable deterministic ID (`pin-1`, `pin-2`, …) unless loaded from a rig. */
  readonly id: string;
  /** Human-readable label shown by the editor. */
  readonly name: string;
  /** Reference position in viewBox coordinates, immutable for the pin's lifetime. */
  readonly rest: Vec2;
  /** Current target position in viewBox coordinates. */
  readonly position: Vec2;
  /** Fixed pins are constrained to `rest` and cannot be moved. */
  readonly fixed: boolean;
  /** Soft-constraint weight in `[0, 1]`; `1` is a hard constraint. */
  readonly strength: number;
  /** Index into the rest mesh `vertices` array. */
  readonly meshVertex: number;
}

/** Input accepted by `RigSession.addPin`. */
export interface PinInput {
  x: number;
  y: number;
  name?: string;
  fixed?: boolean;
  strength?: number;
}

/** Mutable pin properties exposed by the editor inspector. */
export interface PinPatch {
  name?: string;
  strength?: number;
}

/** How a pin was attached to the rest mesh. */
export type PinLocation = 'vertex' | 'edge' | 'triangle';

/**
 * Source metadata kept alongside the in-memory mesh/pins.
 *
 * It mirrors the plan §6.2 `source` shape. `embeddedSvg` is optional in the rig
 * file, but is always represented here (as `null` when the source is paired).
 */
export interface SourceMetadata {
  readonly fileName: string | null;
  readonly sha256: string | null;
  readonly viewBox: readonly [number, number, number, number] | null;
  readonly embeddedSvg: string | null;
}

/** Named saved pin positions. Editor UI for poses is optional in v1. */
export interface Pose {
  readonly id: string;
  readonly name: string;
  readonly positions: Readonly<Record<string, readonly [number, number]>>;
}

/**
 * The v1 solver option shape from plan §5.1.
 *
 * **Ownership decision:** this is the single definition of `SolverOptions`.
 * Tasks 09 (ARAP) and 10 (MLS/registry) must import it from here rather than
 * redefining an equivalent shape. `resolveSolverOptions` fills the documented
 * defaults and validates values; task 09 should consume the resolved form.
 */
export interface SolverOptions {
  type: 'arap' | 'mls';
  maxIterations?: number;
  tolerance?: number;
  weights?: 'uniform';
  fallback?: 'mls' | 'none';
  inversionPolicy?: 'warn' | 'fallback';
  /**
   * Influence radius in viewBox units, or `'auto'` to derive it from the rest
   * mesh cage density. Resolve it with `resolveInfluenceRadius` (solvers module);
   * ARAP uses it when preparing its region-restricted solve.
   */
  influenceRadius?: number | 'auto';
  /**
   * ARAP influence mode. `'layer'` (default) solves the whole layer mesh
   * globally, like Photopea, with no region freeze. `'local'` is the opt-in
   * mode that restricts the solve to the posed pins' radius/band region and
   * freezes the rest of the mesh at rest. MLS is always global and ignores
   * this option.
   */
  influence?: 'local' | 'layer';
}

/** `SolverOptions` with every optional field resolved to a concrete value. */
export type ResolvedSolverOptions = Required<SolverOptions>;

/**
 * Defaults for the v1 solver. Frozen so callers cannot mutate shared state.
 *
 * ARAP is the stored default for new rigs; MLS remains fully selectable through
 * the same option shape. Old rigs keep their persisted `solver.type`; a rig
 * written without `influence` adopts the whole-layer default below. Iteration/
 * tolerance values are kept even though MLS solves directly so the public shape
 * and snapshots stay stable.
 *
 * `inversionPolicy: 'warn'` keeps a finite inverted ARAP result and surfaces its
 * `arap-inverted-triangles` warning. `fallback: 'mls'` still covers non-finite
 * output; an explicit `inversionPolicy: 'fallback'` opt-in restores the old
 * finite-inversion substitution.
 *
 * `influenceRadius: 'auto'` derives the radius from the rest mesh cage density
 * (`resolveInfluenceRadius`), so rigs stored without the field keep working.
 *
 * `influence: 'layer'` is the whole-layer global ARAP default. The opt-in
 * `'local'` mode keeps the feature-004 region-restricted behaviour. Rigs stored
 * without the field load as `'layer'`.
 */
export const DEFAULT_SOLVER_OPTIONS: Readonly<ResolvedSolverOptions> = Object.freeze({
  type: 'arap',
  maxIterations: 64,
  tolerance: 1e-6,
  weights: 'uniform',
  fallback: 'mls',
  inversionPolicy: 'warn',
  influenceRadius: 'auto',
  influence: 'layer',
});

/**
 * Fill solver defaults and validate the option values.
 *
 * This is intentionally only option resolution: no solver, linear algebra, or
 * deformation behavior lives in task 08.
 */
export function resolveSolverOptions(
  options: Partial<SolverOptions> = {},
): ResolvedSolverOptions {
  const type = options.type ?? DEFAULT_SOLVER_OPTIONS.type;
  if (type !== 'arap' && type !== 'mls') {
    throw new RangeError(`Solver type must be "arap" or "mls", received "${String(type)}".`);
  }

  const maxIterations = options.maxIterations ?? DEFAULT_SOLVER_OPTIONS.maxIterations;
  if (!Number.isInteger(maxIterations) || maxIterations < 1) {
    throw new RangeError('Solver maxIterations must be a positive integer.');
  }

  const tolerance = options.tolerance ?? DEFAULT_SOLVER_OPTIONS.tolerance;
  if (!Number.isFinite(tolerance) || tolerance <= 0) {
    throw new RangeError('Solver tolerance must be a finite, positive number.');
  }

  const weights = options.weights ?? DEFAULT_SOLVER_OPTIONS.weights;
  if (weights !== 'uniform') {
    throw new RangeError(`Solver weights must be "uniform", received "${String(weights)}".`);
  }

  const fallback = options.fallback ?? DEFAULT_SOLVER_OPTIONS.fallback;
  if (fallback !== 'mls' && fallback !== 'none') {
    throw new RangeError(`Solver fallback must be "mls" or "none", received "${String(fallback)}".`);
  }

  const inversionPolicy = options.inversionPolicy ?? DEFAULT_SOLVER_OPTIONS.inversionPolicy;
  if (inversionPolicy !== 'warn' && inversionPolicy !== 'fallback') {
    throw new RangeError(
      `Solver inversionPolicy must be "warn" or "fallback", received "${String(inversionPolicy)}".`,
    );
  }

  const influenceRadius = options.influenceRadius ?? DEFAULT_SOLVER_OPTIONS.influenceRadius;
  if (
    influenceRadius !== 'auto' &&
    (!Number.isFinite(influenceRadius) || influenceRadius <= 0)
  ) {
    throw new RangeError(
      `Solver influenceRadius must be "auto" or a finite, positive number, received "${String(
        influenceRadius,
      )}".`,
    );
  }

  const influence = options.influence ?? DEFAULT_SOLVER_OPTIONS.influence;
  if (influence !== 'local' && influence !== 'layer') {
    throw new RangeError(
      `Solver influence must be "local" or "layer", received "${String(influence)}".`,
    );
  }

  return {
    type,
    maxIterations,
    tolerance,
    weights,
    fallback,
    inversionPolicy,
    influenceRadius,
    influence,
  };
}

/**
 * Complete in-memory rig state.
 *
 * Snapshots are deep-cloned and frozen by `RigSession`, so a snapshot never
 * changes when the live session is edited.
 */
export interface RigState {
  readonly source: SourceMetadata;
  readonly mesh: MeshData;
  readonly pins: readonly Pin[];
  readonly solver: Readonly<ResolvedSolverOptions>;
  /** Named poses are optional in the in-memory state and rig format. */
  readonly poses?: readonly Pose[];
  readonly warnings: readonly Warning[];
}

/** Public snapshot alias used by `RigSession.snapshot`/`restore`. */
export type SessionSnapshot = RigState;
