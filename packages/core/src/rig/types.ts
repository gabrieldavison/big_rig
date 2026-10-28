/**
 * In-memory rig and session types.
 *
 * This module is deliberately **not** the versioned rig JSON schema: the
 * serialized `big-rig` v3 project shape lives in `schema.ts` (Zod) with
 * `serialize.ts`/`load.ts` alongside it. The types here describe the state a
 * `RigSession` carries while the editor is running.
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
 * It mirrors the plan §6.2 `source` shape. `embeddedSvg` is required in a v3
 * project document, but is nullable in memory because an imported session may
 * not have a canonical source yet.
 */
export interface SourceMetadata {
  readonly fileName: string | null;
  readonly sha256: string | null;
  readonly viewBox: readonly [number, number, number, number] | null;
  readonly embeddedSvg: string | null;
}

/**
 * A named, many-to-many set of pins. `name` is the programmatic address.
 */
export interface PinGroup {
  /** Stable internal ID (`group-1`, `group-2`, …); serialized for reference. */
  readonly id: string;
  /** Unique, non-empty, human-readable group name; the programmatic address. */
  readonly name: string;
  /** Member pins by stable pin ID, in membership order. */
  readonly pinIds: readonly string[];
}

/** Named saved pin positions. Editor UI for poses is optional. */
export interface Pose {
  readonly id: string;
  readonly name: string;
  readonly positions: Readonly<Record<string, readonly [number, number]>>;
}

/**
 * The solver option shape from plan §5.1.
 *
 * **Ownership decision:** this is the single definition of `SolverOptions`.
 * The ARAP solver, the session, the rig schema, and the editor must import it
 * from here rather than redefining an equivalent shape. `resolveSolverOptions` fills the documented
 * defaults and validates values; task 09 should consume the resolved form.
 */
export interface SolverOptions {
  /** Local/global iterations for the ARAP solve. Default 400. */
  maxIterations?: number;
  /**
   * Position convergence tolerance as a fraction of the rest-mesh bounding-box
   * diagonal. Default 1e-4. The effective bound in viewBox units is
   * `tolerance × diagonal`; it applies to every influence mode.
   */
  tolerance?: number;
  /** Only `'uniform'` is supported. */
  weights?: 'uniform';
  /**
   * Influence radius in viewBox units, or `'auto'` to derive it from the rest
   * mesh cage density. Resolve it with `resolveInfluenceRadius` (solvers module);
   * ARAP uses it when preparing its region-restricted solve.
   */
  influenceRadius?: 'auto' | number;
  /**
   * ARAP influence mode. `'layer'` (default) solves the whole layer mesh
   * globally, like Photopea, with no region freeze. `'local'` is the opt-in
   * mode that restricts the solve to the posed pins' radius/band region and
   * freezes the rest of the mesh at rest.
   */
  influence?: 'local' | 'layer';
}

/** `SolverOptions` with every optional field resolved to a concrete value. */
export type ResolvedSolverOptions = Required<SolverOptions>;

/**
 * Defaults for the current solver. Frozen so callers cannot mutate shared state.
 *
 * `influenceRadius: 'auto'` derives the radius from the rest mesh cage density
 * (`resolveInfluenceRadius`), so rigs stored without the field keep working.
 *
 * `influence: 'layer'` is the whole-layer global ARAP default. The opt-in
 * `'local'` mode keeps the feature-004 region-restricted behaviour. Rigs stored
 * without the field load as `'layer'`.
 */
export const DEFAULT_SOLVER_OPTIONS: Readonly<ResolvedSolverOptions> = Object.freeze({
  maxIterations: 400,
  tolerance: 1e-4,
  weights: 'uniform',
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
    maxIterations,
    tolerance,
    weights,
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
  /** Named pin groups; omitted/empty when the rig has none. */
  readonly groups?: readonly PinGroup[];
  readonly warnings: readonly Warning[];
}

/** Public snapshot alias used by `RigSession.snapshot`/`restore`. */
export type SessionSnapshot = RigState;
