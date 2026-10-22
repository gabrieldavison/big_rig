/**
 * Stateful rig session.
 *
 * A session holds the parsed source document, the immutable rest mesh, pins,
 * solver options, optional poses, and warnings. It owns the current deformation
 * field: `solve()` runs the configured solver registry from the immutable rest
 * mesh and returns a field, `getDeformationField()` returns the cached field
 * (solving on demand), and `addPinAtCurrent()` inverse-maps a posed click back to
 * rest space so a pin can be added while the artwork is posed. Export and rig
 * persistence are thin wrappers over `exportSvg` (task 16) and `serializeRig`
 * (task 18).
 *
 * Every state change replaces immutable values instead of mutating arrays held
 * by earlier snapshots. `snapshot()` deep-clones and freezes, and `restore()`
 * deep-clones the snapshot again, so the live session cannot corrupt history.
 *
 * Any pin or mesh edit invalidates the cached field. Position-only pin changes
 * keep the prepared ARAP system for interactive drag frames, while mesh, pin-set,
 * and solver-option changes drop it. Commit solves are never accumulated: they
 * always start from `session.mesh` (the rest mesh) and the pins'
 * `rest`/`position` values.
 */

import {
  generateMesh,
  resolveMeshOptions,
  type MeshData,
  type MeshOptions,
} from '../mesh/generate.js';
import { createTriangleGrid, type TriangleGrid } from '../mesh/pointLocation.js';
import { serializeRig as serializeRigDocument } from '../rig/serialize.js';
import type { RigDocument } from '../rig/schema.js';
import type { SerializeRigOptions } from '../rig/serialize.js';
import {
  DEFAULT_SOLVER_OPTIONS,
  resolveSolverOptions,
  type Pin,
  type PinInput,
  type PinPatch,
  type Pose,
  type ResolvedSolverOptions,
  type SessionSnapshot,
  type SolverOptions,
  type SourceMetadata,
} from '../rig/types.js';
import {
  applyArapFallback,
  createSolver,
  isPosedPin,
  prepareArap,
  resolveInfluenceRadius,
  solveArap,
  stepArap,
  type ArapPrepared,
  type SolveInput,
  type SolveResult,
} from '../solvers/index.js';
import { parseSvg } from '../svg/document.js';
import type { ParsedSvg } from '../svg/document.js';
import { exportSvg, type ExportOptions } from '../svg/export.js';
import type { Warning } from '../types.js';
import {
  cloneMeshData,
  clonePin,
  clonePose,
  cloneSnapshot,
  cloneSolverOptions,
  cloneSource,
  cloneWarning,
  deepFreeze,
} from './immutable.js';
import {
  createDeformationField,
  resolveOutsideFallback,
  type DeformationField,
  type DeformationFieldOptions,
  type OutsideFallback,
} from './field.js';
import { insertMeshVertex, PinInsertionError } from './pins.js';

/** Relative CG tolerance for one interactive ARAP step. */
export const INTERACTIVE_CG_TOLERANCE = 1e-3;

/**
 * Relative CG tolerance for one interactive step when the influence region is
 * active. The constrained region system is smaller but numerically stiffer at
 * its frozen boundary; the tighter solve keeps interactive frames on the same
 * solution branch as the commit instead of stopping at a coarse residual.
 */
export const INTERACTIVE_REGION_CG_TOLERANCE = 1e-5;

/** Stable failure codes for a rejected mesh rebuild. */
export type MeshRebuildErrorCode =
  | 'mesh-generation-failed'
  | 'pin-reinsertion-failed';

/**
 * Stable per-mesh identity for the prepared-solver key.
 *
 * Mesh objects are replaced on every mesh revision, so reference identity is the
 * cache revision. A WeakMap keeps the key deterministic without serialising the
 * mesh or retaining old revisions.
 */
const meshIdentities = new WeakMap<MeshData, number>();
let nextMeshIdentity = 1;

function meshIdentity(mesh: MeshData): number {
  let identity = meshIdentities.get(mesh);
  if (identity === undefined) {
    identity = nextMeshIdentity;
    nextMeshIdentity += 1;
    meshIdentities.set(mesh, identity);
  }
  return identity;
}

/**
 * Raised when a mesh rebuild cannot be applied safely.
 *
 * The session is left exactly as it was before the call (the previous mesh and
 * pins are kept); the only visible change is an actionable warning appended to
 * `session.warnings`.
 */
export class MeshRebuildError extends Error {
  readonly code: MeshRebuildErrorCode;
  /** Pin whose rest position could not be reinserted, when applicable. */
  readonly pinId: string | null;

  constructor(code: MeshRebuildErrorCode, message: string, pinId: string | null = null) {
    super(message);
    this.name = 'MeshRebuildError';
    this.code = code;
    this.pinId = pinId;
  }
}

/** Result of a successful mesh rebuild; pins keep their IDs and pose. */
export interface MeshRebuildResult {
  readonly mesh: MeshData;
  readonly pins: readonly Pin[];
  readonly warnings: readonly Warning[];
}

/** Options for {@link RigSession.solve}. */
export interface SolveOptions {
  /** One warm-started ARAP step for interactive drag frames. Defaults to a full solve. */
  interactive?: boolean;
}

/** Public session contract for editor/runtime consumers. */
export interface RigSession {
  /** Parsed source document; the session never mutates it. */
  readonly parsed: ParsedSvg;
  readonly source: SourceMetadata;
  readonly mesh: MeshData;
  readonly pins: readonly Pin[];
  readonly solver: Readonly<ResolvedSolverOptions>;
  /** Resolved influence radius in viewBox units for the current mesh and solver options. */
  readonly influenceRadius: number;
  readonly poses: readonly Pose[];
  readonly warnings: readonly Warning[];

  addPin(input: PinInput): Pin;
  updatePin(id: string, patch: PinPatch): void;
  deletePin(id: string): void;
  setPinFixed(id: string, fixed: boolean): void;
  setPinPosition(id: string, x: number, y: number): void;
  setPins(positions: Readonly<Record<string, readonly [number, number]>>): void;
  resetPose(): void;

  /**
   * Replace the rest mesh by regenerating it from the parsed source, then
   * reinsert every existing pin at its rest position in pin order.
   *
   * Pin IDs, names, rest positions, current positions, fixed flags, strength,
   * and order are preserved. The operation is atomic: if generation fails or
   * any pin cannot be reinserted, the previous mesh and pins stay active and the
   * method throws {@link MeshRebuildError} after appending a warning.
   */
  rebuildMesh(options?: MeshOptions): MeshRebuildResult;
  /** Update solver settings; omitted fields keep their current values. */
  setSolverOptions(options: Partial<SolverOptions>): void;

  snapshot(): SessionSnapshot;
  restore(snapshot: SessionSnapshot): void;

  /**
   * Run the configured solver (with its documented ARAP → MLS fallback) and
   * cache/return the field.
   *
   * A normal call performs a full solve from the immutable rest mesh. With
   * `interactive: true`, ARAP performs exactly one warm-started prepared step
   * for drag frames; MLS keeps its existing registry path.
   */
  solve(options?: SolveOptions): DeformationField;
  /** The current deformation field; solves on demand when the cached one is stale. */
  getDeformationField(): DeformationField;
  /** True when the current pose leaves every rest vertex exactly unchanged. */
  readonly isIdentity: boolean;
  /**
   * Add a pin from a click in the **current posed** coordinate space.
   *
   * The click is inverse-mapped to rest space through the current field, the pin
   * is inserted there, and the existing pose is preserved (the field keeps the
   * same mapping instead of re-solving). Throws `PinInsertionError` with code
   * `'outside-mesh'` when the click is outside the posed mesh.
   */
  addPinAtCurrent(x: number, y: number): Pin;
  /**
   * Export the current pose as structure-preserving vector SVG (task 16).
   * The identity pose returns the sanitized source unchanged.
   */
  exportSVG(options?: ExportOptions): string;
  /**
   * Serialize the current state as a versioned `big-rig` document (task 18).
   * Paired files by default; `embedSource` stores the canonical sanitized SVG.
   */
  serializeRig(options?: SerializeRigOptions): Promise<RigDocument>;
}

/** Options for `createSessionFromParsed`. */
export interface SessionInitOptions {
  /** Overrides for source metadata derived from the parsed document. */
  source?: Partial<SourceMetadata>;
  /** Prebuilt rest mesh. When omitted, `meshOptions` is used to generate one. */
  mesh?: MeshData;
  /** Mesh generator options used when `mesh` is omitted. */
  meshOptions?: MeshOptions;
  /** Pins to load (for example from a rig); IDs are kept as stored. */
  pins?: readonly Pin[];
  /**
   * Document used when regenerating the mesh. The editor may pass a copy whose
   * `viewBox` is a derived working space; when omitted, `parsed` is used.
   */
  meshSource?: ParsedSvg;
  /** Solver options; omitted fields use the plan defaults. */
  solver?: SolverOptions;
  /** Optional named poses carried with the state. */
  poses?: readonly Pose[];
  /** Additional warnings to append (for example from a loader). */
  warnings?: readonly Warning[];
  /**
   * Construction-time deformation-field behavior. `outside` selects the
   * outside-mesh fallback (default `'nearest'`); the MLS fallback always uses the
   * session's own pins, so `mlsPins` is ignored here. This is session
   * configuration, not rig state: it is not part of snapshots.
   */
  field?: DeformationFieldOptions;
}

/** Options for the async `createSession` convenience factory. */
export interface CreateSessionOptions {
  svg: string;
  source?: Partial<SourceMetadata>;
  mesh?: MeshOptions;
  solver?: SolverOptions;
  poses?: readonly Pose[];
}

function assertFiniteCoordinate(value: number, name: string): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Pin ${name} must be a finite number.`);
  }
}

function assertStrength(value: number): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError('Pin strength must be a finite number between 0 and 1.');
  }
}

function warningKey(warning: Warning): string {
  return `${warning.code}\u0000${warning.severity ?? 'warning'}\u0000${warning.message}`;
}

function mergeWarnings(...lists: readonly (readonly Warning[])[]): Warning[] {
  const seen = new Set<string>();
  const result: Warning[] = [];
  for (const list of lists) {
    for (const warning of list) {
      const key = warningKey(warning);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(cloneWarning(warning));
    }
  }
  return result;
}

function sourceFromParsed(
  parsed: ParsedSvg,
  overrides: Partial<SourceMetadata> | undefined,
): SourceMetadata {
  const viewBox = parsed.viewBox;
  const derivedViewBox: readonly [number, number, number, number] | null =
    viewBox === null ? null : [viewBox.x, viewBox.y, viewBox.width, viewBox.height];

  return {
    fileName: overrides?.fileName ?? null,
    sha256: overrides?.sha256 ?? null,
    viewBox: overrides?.viewBox !== undefined ? overrides.viewBox : derivedViewBox,
    embeddedSvg: overrides?.embeddedSvg ?? null,
  };
}

function nextPinNumber(pins: readonly Pin[]): number {
  let highest = 0;
  for (const pin of pins) {
    const match = /^pin-(\d+)$/.exec(pin.id);
    if (match === null) continue;
    const value = Number(match[1]);
    if (Number.isSafeInteger(value) && value > highest) highest = value;
  }
  return highest + 1;
}

class RigSessionImpl implements RigSession {
  readonly parsed: ParsedSvg;

  private _source: SourceMetadata;
  private _mesh: MeshData;
  /** Parsed document used for mesh regeneration (may carry a derived viewBox). */
  private readonly _meshSource: ParsedSvg;
  private _pins: readonly Pin[];
  private _solver: Readonly<ResolvedSolverOptions>;
  private _poses: readonly Pose[];
  private _warnings: readonly Warning[];
  /** Cached field for the current mesh/pins; `null` means "solve on demand". */
  private _field: DeformationField | null;
  /** Prepared ARAP system for the current mesh/options/pin set. */
  private _prepared: ArapPrepared | null;
  /** Deterministic key for `_prepared`; pin positions are deliberately excluded. */
  private _preparedKey: string | null;
  /** Previous solved positions used to warm-start interactive steps. */
  private _lastPositions: Float64Array | null;
  /** Rest-mesh point-location grid reused across fields for one mesh revision. */
  private _restGrid: { mesh: MeshData; grid: TriangleGrid } | null;
  /** Construction-time outside-mesh behavior; not part of rig state. */
  private readonly _outside: OutsideFallback;

  constructor(
    parsed: ParsedSvg,
    state: {
      source: SourceMetadata;
      mesh: MeshData;
      meshSource: ParsedSvg;
      pins: readonly Pin[];
      solver: Readonly<ResolvedSolverOptions>;
      poses: readonly Pose[];
      warnings: readonly Warning[];
      outside: OutsideFallback;
    },
  ) {
    this.parsed = parsed;
    this._source = deepFreeze(cloneSource(state.source));
    this._mesh = deepFreeze(cloneMeshData(state.mesh));
    this._meshSource = state.meshSource;
    this._pins = deepFreeze(state.pins.map(clonePin));
    this._solver = deepFreeze(cloneSolverOptions(state.solver));
    this._poses = deepFreeze(state.poses.map(clonePose));
    this._warnings = deepFreeze(state.warnings.map(cloneWarning));
    this._field = null;
    this._prepared = null;
    this._preparedKey = null;
    this._lastPositions = null;
    this._restGrid = null;
    this._outside = state.outside;
  }

  get source(): SourceMetadata {
    return this._source;
  }

  get mesh(): MeshData {
    return this._mesh;
  }

  get pins(): readonly Pin[] {
    return this._pins;
  }

  get solver(): Readonly<ResolvedSolverOptions> {
    return this._solver;
  }

  get influenceRadius(): number {
    return resolveInfluenceRadius(this._solver, this._mesh);
  }

  get poses(): readonly Pose[] {
    return this._poses;
  }

  get warnings(): readonly Warning[] {
    return this._warnings;
  }

  addPin(input: PinInput): Pin {
    assertFiniteCoordinate(input.x, 'x');
    assertFiniteCoordinate(input.y, 'y');

    const strength = input.strength ?? 1;
    assertStrength(strength);

    const number = nextPinNumber(this._pins);
    const id = `pin-${number}`;
    const name = input.name ?? `Pin ${number}`;

    let insertion;
    try {
      insertion = insertMeshVertex(this._mesh, { x: input.x, y: input.y });
    } catch (error) {
      if (error instanceof PinInsertionError) {
        this._warnings = deepFreeze([
          ...this._warnings,
          {
            code: error.code === 'outside-mesh' ? 'pin-outside-mesh' : 'pin-insertion-failed',
            message: error.message,
            severity: 'warning',
          },
        ]);
      }
      throw error;
    }

    const pin: Pin = {
      id,
      name,
      rest: { x: insertion.position.x, y: insertion.position.y },
      position: { x: insertion.position.x, y: insertion.position.y },
      fixed: input.fixed ?? false,
      strength,
      meshVertex: insertion.meshVertex,
    };

    this._mesh = deepFreeze(insertion.mesh);
    this._pins = deepFreeze([...this._pins, pin]);
    this._restGrid = null;
    this.invalidateSolveState();
    return this._pins[this._pins.length - 1]!;
  }

  updatePin(id: string, patch: PinPatch): void {
    const index = this.pinIndex(id);
    const pin = this._pins[index]!;

    if (patch.name !== undefined && typeof patch.name !== 'string') {
      throw new TypeError('Pin name must be a string.');
    }
    if (patch.strength !== undefined) assertStrength(patch.strength);

    const updated: Pin = {
      ...pin,
      rest: { ...pin.rest },
      position: { ...pin.position },
      name: patch.name ?? pin.name,
      strength: patch.strength ?? pin.strength,
    };
    this._pins = deepFreeze(this.replacePin(index, updated));
    this.invalidateSolveState();
  }

  deletePin(id: string): void {
    const index = this.pinIndex(id);
    const next = this._pins.filter((_, pinIndex) => pinIndex !== index);
    this._pins = deepFreeze(next.map(clonePin));
    this.invalidateSolveState();
  }

  setPinFixed(id: string, fixed: boolean): void {
    const index = this.pinIndex(id);
    const pin = this._pins[index]!;
    const updated: Pin = {
      ...pin,
      rest: { ...pin.rest },
      position: fixed ? { ...pin.rest } : { ...pin.position },
      fixed,
    };
    this._pins = deepFreeze(this.replacePin(index, updated));
    this.invalidateSolveState();
  }

  setPinPosition(id: string, x: number, y: number): void {
    assertFiniteCoordinate(x, 'x');
    assertFiniteCoordinate(y, 'y');

    const index = this.pinIndex(id);
    const pin = this._pins[index]!;
    if (pin.fixed) {
      this.addWarning({
        code: 'pin-fixed',
        message: `Pin "${pin.name}" (${pin.id}) is fixed and cannot be moved; its position stays at rest.`,
        severity: 'warning',
      });
      return;
    }

    const updated: Pin = {
      ...pin,
      rest: { ...pin.rest },
      position: { x, y },
    };
    const posednessChanged = isPosedPin(pin) !== isPosedPin(updated);
    this._pins = deepFreeze(this.replacePin(index, updated));
    if (posednessChanged) {
      // The region owner set changed; force exactly one re-prepare on the next
      // interactive step instead of reusing a system built for the old set.
      this.invalidatePrepared();
    }
    this.clearWarmStartWhenAtRest();
    this.invalidateFieldOnly();
  }

  setPins(positions: Readonly<Record<string, readonly [number, number]>>): void {
    const knownIds = new Set(this._pins.map((pin) => pin.id));
    const posedBefore = new Map(this._pins.map((pin) => [pin.id, isPosedPin(pin)]));
    const newWarnings: Warning[] = [];

    const nextPins = this._pins.map((pin): Pin => {
      if (!Object.prototype.hasOwnProperty.call(positions, pin.id)) return clonePin(pin);
      const position = positions[pin.id];
      if (position === undefined) return clonePin(pin);
      assertFiniteCoordinate(position[0], 'x');
      assertFiniteCoordinate(position[1], 'y');

      if (pin.fixed) {
        newWarnings.push({
          code: 'pin-fixed',
          message: `Pin "${pin.name}" (${pin.id}) is fixed and cannot be moved; its position stays at rest.`,
          severity: 'warning',
        });
        return clonePin(pin);
      }

      return {
        ...pin,
        rest: { ...pin.rest },
        position: { x: position[0], y: position[1] },
      };
    });

    for (const id of Object.keys(positions)) {
      if (knownIds.has(id)) continue;
      newWarnings.push({
        code: 'pin-not-found',
        message: `Ignored setPins entry for unknown pin "${id}".`,
        severity: 'warning',
      });
    }

    const posednessChanged = nextPins.some(
      (pin) => posedBefore.get(pin.id) !== isPosedPin(pin),
    );
    this._pins = deepFreeze(nextPins);
    if (posednessChanged) this.invalidatePrepared();
    this.clearWarmStartWhenAtRest();
    this.invalidateFieldOnly();
    if (newWarnings.length > 0) {
      this._warnings = deepFreeze([
        ...this._warnings,
        ...newWarnings.map(cloneWarning),
      ]);
    }
  }

  resetPose(): void {
    const reset = this._pins.map((pin): Pin => ({
      ...pin,
      rest: { ...pin.rest },
      position: { ...pin.rest },
    }));
    this._pins = deepFreeze(reset);
    this.clearWarmStartWhenAtRest();
    this.invalidateFieldOnly();
  }

  rebuildMesh(options: MeshOptions = {}): MeshRebuildResult {
    const resolved = resolveMeshOptions({
      ...this._mesh.generator.options,
      ...options,
    });

    let generated: MeshData;
    try {
      generated = generateMesh(this._meshSource, resolved);
    } catch (error) {
      const message = `Mesh change aborted: the mesh could not be regenerated (${error instanceof Error ? error.message : String(error)}). The previous mesh and pins were kept.`;
      this.addWarning({ code: 'mesh-rebuild-aborted', message, severity: 'warning' });
      throw new MeshRebuildError('mesh-generation-failed', message);
    }

    // Reinsert pins one by one into the growing new mesh. If any insertion fails,
    // the local mesh is discarded: the session's previous mesh/pins are untouched.
    let workingMesh = generated;
    const nextPins: Pin[] = [];
    for (const pin of this._pins) {
      try {
        const insertion = insertMeshVertex(workingMesh, pin.rest);
        workingMesh = insertion.mesh;
        nextPins.push({
          ...pin,
          rest: { ...pin.rest },
          position: { ...pin.position },
          meshVertex: insertion.meshVertex,
        });
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        const message =
          `Mesh change aborted: pin "${pin.name}" (${pin.id}) could not be reinserted at its rest position (${detail}). ` +
          'The previous mesh and pins were kept. Move the pin closer to the silhouette or reset the mesh settings and try again.';
        this.addWarning({ code: 'mesh-rebuild-aborted', message, severity: 'warning' });
        throw new MeshRebuildError('pin-reinsertion-failed', message, pin.id);
      }
    }

    this._mesh = deepFreeze(workingMesh);
    this._pins = deepFreeze(nextPins.map(clonePin));
    this._warnings = deepFreeze(mergeWarnings(generated.warnings));
    this._restGrid = null;
    this.invalidateSolveState();

    return {
      mesh: this._mesh,
      pins: this._pins,
      warnings: this._warnings,
    };
  }

  setSolverOptions(options: Partial<SolverOptions>): void {
    const resolved = resolveSolverOptions({ ...this._solver, ...options });
    this._solver = deepFreeze(resolved);
    this.invalidateSolveState();
  }

  snapshot(): SessionSnapshot {
    return cloneSnapshot({
      source: this._source,
      mesh: this._mesh,
      pins: this._pins,
      solver: this._solver,
      poses: this._poses,
      warnings: this._warnings,
    });
  }

  restore(snapshot: SessionSnapshot): void {
    const restored = cloneSnapshot(snapshot);
    this._source = restored.source;
    this._mesh = restored.mesh;
    this._pins = restored.pins;
    this._solver = restored.solver;
    this._poses = restored.poses ?? [];
    this._warnings = restored.warnings;
    this._restGrid = null;
    this.invalidateSolveState();
  }

  get isIdentity(): boolean {
    return this.getDeformationField().isIdentity;
  }

  solve(options: SolveOptions = {}): DeformationField {
    // Interactive is only an acceleration: when no pin is posed, use the full
    // rest solve so the result class (including exact identity) is preserved.
    const interactive = options.interactive === true && this.hasPosedPins();
    const input: SolveInput = {
      restMesh: this._mesh,
      pins: this._pins,
      options: this._solver,
    };

    let result: SolveResult;
    if (this._solver.type === 'arap') {
      if (interactive) {
        const prepared = this.ensurePrepared();
        result = stepArap(prepared, this._pins, this._solver, {
          previous: this._lastPositions ?? undefined,
          cgTolerance: prepared.region.active
            ? INTERACTIVE_REGION_CG_TOLERANCE
            : INTERACTIVE_CG_TOLERANCE,
        });
      } else {
        result = solveArap(input);
      }
      result = applyArapFallback(input, result, this._solver);
    } else {
      // MLS keeps the existing registry path and never builds a prepared ARAP
      // system. `interactive` only suppresses per-frame warning growth.
      const registry = createSolver(this._solver.type, this._solver);
      result = registry.solveWithFallback(input);
    }

    if (!interactive && result.warnings.length > 0) {
      this._warnings = deepFreeze(mergeWarnings(this._warnings, result.warnings));
    }

    this._lastPositions = result.positions;
    this._field = createDeformationField(this._mesh, result.positions, {
      outside: this._outside,
      mlsPins: this._pins,
      restGrid: this.getRestGrid(),
    });
    return this._field;
  }

  getDeformationField(): DeformationField {
    return this._field ?? this.solve();
  }

  addPinAtCurrent(x: number, y: number): Pin {
    assertFiniteCoordinate(x, 'x');
    assertFiniteCoordinate(y, 'y');

    // The current field is the authoritative rest → current mapping. Clicks are
    // posed coordinates, so they must be inverse-mapped before insertion; they
    // are never treated as rest coordinates.
    const previous = this.getDeformationField();
    const previousPositions = previous.positions;
    const previousVertexCount = this._mesh.vertices.length;

    let restX = x;
    let restY = y;
    if (!previous.isIdentity) {
      const rest = previous.inverseTransformPoint(x, y);
      if (rest === null) {
        const message = `Cannot add a pin at (${x}, ${y}) because the point is outside the posed mesh.`;
        this.addWarning({
          code: 'pin-outside-posed-mesh',
          message,
          severity: 'warning',
        });
        throw new PinInsertionError('outside-mesh', message);
      }
      restX = rest.x;
      restY = rest.y;
    }

    const pin = this.addPin({ x: restX, y: restY });
    // `addPin` leaves `position` at rest; restore the posed target so a later
    // solve keeps the pose instead of snapping the new pin back to rest.
    if (pin.position.x !== x || pin.position.y !== y) {
      this.setPinPosition(pin.id, x, y);
    }
    const inserted = this._pins[this._pins.length - 1]!;

    // Preserve the pose instead of re-solving: the new vertex lies on the
    // previous piecewise-linear mapping, so appending its forward image keeps
    // the field identical. When insertion reused an existing vertex there is
    // nothing to append.
    const appendCount = this._mesh.vertices.length - previousVertexCount;
    if (appendCount === 0) {
      this._lastPositions = previousPositions;
      this._field = createDeformationField(this._mesh, previousPositions, {
        outside: this._outside,
        mlsPins: this._pins,
        restGrid: this.getRestGrid(),
      });
      return inserted;
    }
    if (appendCount === 1) {
      const appended = previous.transformPoint(inserted.rest.x, inserted.rest.y);
      const extended = new Float64Array(previousPositions.length + 2);
      extended.set(previousPositions);
      extended[previousPositions.length] = appended.x;
      extended[previousPositions.length + 1] = appended.y;
      this._lastPositions = extended;
      this._field = createDeformationField(this._mesh, extended, {
        outside: this._outside,
        mlsPins: this._pins,
        restGrid: this.getRestGrid(),
      });
      return inserted;
    }

    // Unexpected topology change: leave the field stale so the next read solves
    // from rest rather than reusing positions for a different vertex count.
    this.invalidateSolveState();
    return inserted;
  }

  exportSVG(options?: ExportOptions): string {
    return exportSvg(this.parsed, this.getDeformationField(), options).svg;
  }

  serializeRig(options?: SerializeRigOptions): Promise<RigDocument> {
    return serializeRigDocument(this, options);
  }

  private pinIndex(id: string): number {
    const index = this._pins.findIndex((pin) => pin.id === id);
    if (index < 0) throw new Error(`Pin "${id}" does not exist in this session.`);
    return index;
  }

  private replacePin(index: number, pin: Pin): Pin[] {
    const next = this._pins.map(clonePin);
    next[index] = pin;
    return next;
  }

  private addWarning(warning: Warning): void {
    this._warnings = deepFreeze([...this._warnings, cloneWarning(warning)]);
  }

  private hasPosedPins(): boolean {
    return this._pins.some((pin) => isPosedPin(pin));
  }

  private preparedKey(): string {
    const pins = this._pins
      .map(
        (pin) =>
          `${pin.meshVertex}:${pin.fixed ? 1 : 0}:${pin.strength}:${isPosedPin(pin) ? 1 : 0}`,
      )
      .join(';');
    return `mesh:${meshIdentity(this._mesh)}|options:${JSON.stringify(this._solver)}|pins:${pins}`;
  }

  private ensurePrepared(): ArapPrepared {
    const key = this.preparedKey();
    if (this._prepared === null || this._preparedKey !== key) {
      this._prepared = prepareArap(this._mesh, this._pins, this._solver);
      this._preparedKey = key;
    }
    return this._prepared;
  }

  private getRestGrid(): TriangleGrid {
    if (this._restGrid === null || this._restGrid.mesh !== this._mesh) {
      this._restGrid = {
        mesh: this._mesh,
        grid: createTriangleGrid(this._mesh),
      };
    }
    return this._restGrid.grid;
  }

  private invalidateFieldOnly(): void {
    this._field = null;
  }

  /**
   * Drop a warm start that belongs to a previous pose once no pin remains
   * posed. Without this, reset → re-pose would feed the old solved positions
   * into the first interactive frame as a stale warm start.
   */
  private clearWarmStartWhenAtRest(): void {
    if (!this.hasPosedPins()) this._lastPositions = null;
  }

  /** Drop only the prepared region/system, keeping the warm-start positions. */
  private invalidatePrepared(): void {
    this._prepared = null;
    this._preparedKey = null;
  }

  private invalidateSolveState(): void {
    this._field = null;
    this._prepared = null;
    this._preparedKey = null;
    this._lastPositions = null;
  }
}

/**
 * Create a session from an already parsed document.
 *
 * Supplying `options.mesh` reuses an existing rest mesh (for example the one the
 * editor already generated); otherwise the mesh is generated now. Supplied pins
 * keep their stored IDs, so a later `addPin` continues from the highest `pin-N`.
 */
export function createSessionFromParsed(
  parsed: ParsedSvg,
  options: SessionInitOptions = {},
): RigSession {
  const mesh = options.mesh ?? generateMesh(parsed, options.meshOptions);
  const warnings = mergeWarnings(parsed.warnings, mesh.warnings, options.warnings ?? []);
  const solver = resolveSolverOptions(options.solver ?? DEFAULT_SOLVER_OPTIONS);

  const outside = resolveOutsideFallback(options.field?.outside);

  return new RigSessionImpl(parsed, {
    source: sourceFromParsed(parsed, options.source),
    mesh,
    meshSource: options.meshSource ?? parsed,
    pins: options.pins ?? [],
    solver,
    poses: options.poses ?? [],
    warnings,
    outside,
  });
}

/**
 * Parse an SVG string and create a session with a freshly generated rest mesh.
 *
 * Async to match the public API sketch in plan §5.1; this task performs no I/O
 * beyond parsing and mesh generation.
 */
export async function createSession(options: CreateSessionOptions): Promise<RigSession> {
  const parsed = parseSvg(options.svg);
  return createSessionFromParsed(parsed, {
    source: options.source,
    meshOptions: options.mesh,
    solver: options.solver,
    poses: options.poses,
  });
}
