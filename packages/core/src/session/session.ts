/**
 * Stateful rig session.
 *
 * A session holds the parsed source document, the immutable rest mesh, pins,
 * solver options, optional poses, and warnings. It owns the current deformation
 * field: `solve()` runs the ARAP solver and returns a field. A normal commit
 * continues the preview trajectory from the current pose with a deliberately
 * small iteration budget when a valid warm start exists, so pointer-up barely
 * moves the artwork; with no warm start (a fresh rig load, reset, or a mesh
 * change) it runs the full convergence solve from rest exactly as before. A
 * caller that always needs full convergence requests `solve({ converge: true
 * })`, which runs the full budget to the configured tolerance, starting from
 * the current pose when one exists. `getDeformationField()` returns the cached
 * field (solving on demand), and `addPinAtCurrent()` inverse-maps a posed click
 * back to rest space so a pin can be added while the artwork is posed. Export
 * is WYSIWYG: it serializes the current field without changing the visible pose
 * or warnings. Rig persistence is project-scoped (`serializeProject`); a session
 * never serializes itself.
 *
 * Every state change replaces immutable values instead of mutating arrays held
 * by earlier snapshots. `snapshot()` deep-clones and freezes, and `restore()`
 * deep-clones the snapshot again, so the live session cannot corrupt history.
 *
 * Any pin or mesh edit invalidates the cached field. Position-only pin changes
 * keep the prepared ARAP system for interactive drag frames. Pin-set and
 * solver-option changes drop the prepared system but keep the warm-start pose:
 * the pose is just `x, y` per vertex, so it remains valid while the mesh
 * topology is unchanged. Only a mesh change, reset, or a restore whose mesh
 * differs discards the warm start. A bounded commit is only used when a warm
 * start exists: a drag frame is one prepared step, and pointer-up continues
 * from that same pose by {@link SOLVE_COMMIT_CONTINUATION_STEPS} further steps.
 * Without a warm start, a commit is cold-from-rest full convergence.
 * `solve({ converge: true })` still runs to the configured tolerance; starting
 * from the current pose only changes the path, not the deterministic result
 * for a fixed edit sequence.
 */

import {
  generateMesh,
  resolveMeshOptions,
  type MeshData,
  type MeshOptions,
} from '../mesh/generate.js';
import { createTriangleGrid, type TriangleGrid } from '../mesh/pointLocation.js';
import {
  DEFAULT_SOLVER_OPTIONS,
  resolveSolverOptions,
  type Pin,
  type PinGroup,
  type PinInput,
  type PinPatch,
  type Pose,
  type ResolvedSolverOptions,
  type SessionSnapshot,
  type SolverOptions,
  type SourceMetadata,
} from '../rig/types.js';
import {
  arapSolver,
  combineArapSteps,
  isPosedPin,
  prepareArap,
  resolveInfluenceRadius,
  stepArap,
  type ArapPrepared,
  type SolveResult,
} from '../solvers/index.js';
import { parseSvg } from '../svg/document.js';
import type { ParsedSvg } from '../svg/document.js';
import { exportSvg, type ExportOptions } from '../svg/export.js';
import type { Warning } from '../types.js';
import {
  cloneGroup,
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
  type DeformationField,
} from './field.js';
import {
  assertNameAvailable,
  assertValidName,
  InvalidNameError,
} from './names.js';
import {
  GroupMemberNotFoundError,
  GroupNotFoundError,
  nextGroupNumber,
  removePinIdsFromGroups,
  resolvePinNames,
} from './groups.js';
import { insertMeshVertex, PinInsertionError } from './pins.js';

/**
 * Local/global continuation steps performed by a normal commit that has a valid
 * warm start.
 *
 * ARAP's local/global iteration converges at roughly 0.95 per iteration, so a
 * single frame is never a full convergence (even a small drag needs dozens of
 * steps to reach the scale-relative default tolerance). A pointer-up commit
 * therefore deliberately performs a bounded continuation from the preview
 * instead of running the full budget and popping the artwork to a far-away
 * "converged" pose. A commit with no warm start does not use this budget: it
 * runs the full convergence solve from rest, exactly as before the continuation
 * optimisation. The exact value
 * is chosen from measurement: it keeps the preview-to-commit movement on the
 * 20-pointermove acceptance drag below 0.25 viewBox units. Callers that always
 * need the fully converged pose request `solve({ converge: true })`.
 */
export const SOLVE_COMMIT_CONTINUATION_STEPS = 2;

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
 * Whether a restored mesh has the same vertex/triangle topology and rest
 * coordinates as the active one. Snapshots deep-clone their mesh, so reference
 * identity cannot answer this for `restore()`.
 */
function sameMeshData(a: MeshData, b: MeshData): boolean {
  if (a === b) return true;
  if (a.vertices.length !== b.vertices.length) return false;
  if (a.triangles.length !== b.triangles.length) return false;
  for (let index = 0; index < a.vertices.length; index += 1) {
    const left = a.vertices[index]!;
    const right = b.vertices[index]!;
    if (left.x !== right.x || left.y !== right.y) return false;
  }
  for (let index = 0; index < a.triangles.length; index += 1) {
    const left = a.triangles[index]!;
    const right = b.triangles[index]!;
    if (left[0] !== right[0] || left[1] !== right[1] || left[2] !== right[2]) {
      return false;
    }
  }
  return true;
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
  /**
   * One warm-started ARAP step for interactive drag frames. Ignored when
   * `converge` is true; a request with no posed pin still uses the rest solve.
   */
  interactive?: boolean;
  /**
   * Force the full-convergence solve using the session's configured iteration
   * budget. It starts from the current pose when one is available and still
   * runs to the configured tolerance; a bare solver call with no `previous`
   * remains cold from rest. Omit it for the normal commit: that continues the
   * current pose only when a valid warm start exists, and otherwise runs the
   * same full solve cold from rest.
   */
  converge?: boolean;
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
  /** Named pin groups carried with the session. */
  readonly groups: readonly PinGroup[];
  readonly warnings: readonly Warning[];

  /** Look up a pin by its unique name. */
  pinByName(name: string): Pin | undefined;
  /** Look up a group by its unique name. */
  getGroup(name: string): PinGroup | undefined;
  /** Resolve a group's pins in membership order. Throws GroupNotFoundError. */
  pinsInGroup(name: string): readonly Pin[];

  /**
   * Create a group. Member names must exist and are stored as pin IDs.
   * An empty member list is allowed in core.
   */
  createGroup(name: string, pinNames?: readonly string[]): PinGroup;
  /** Rename a group by its current name. */
  renameGroup(name: string, newName: string): void;
  /** Add pins by name; already-present members are ignored. */
  addPinsToGroup(name: string, pinNames: readonly string[]): void;
  /** Remove pins by name; existing pins that are not members are ignored. */
  removePinsFromGroup(name: string, pinNames: readonly string[]): void;
  /**
   * Delete a group. With deletePins false, pins and other groups are untouched.
   * With deletePins true, every member pin is deleted, including pins shared with
   * other groups; those groups lose the deleted members.
   */
  deleteGroup(name: string, options?: { deletePins?: boolean }): void;
  /**
   * Rest-relative translation: every movable member's position becomes
   * rest + (dx, dy). Fixed members are skipped. Repeated calls do not accumulate.
   * Uses the same bulk pin update path as setPins.
   */
  translateGroup(name: string, dx: number, dy: number): void;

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
   * Run ARAP and cache/return the field.
   *
   * A normal call is the pointer-up commit. When a warm start that belongs to
   * the current system exists it continues from that pose by
   * {@link SOLVE_COMMIT_CONTINUATION_STEPS} steps, staying on the preview
   * trajectory instead of jumping to a full solve. Otherwise (fresh load,
   * reset, or a mesh change) it behaves exactly as before the continuation
   * optimisation: a full convergence solve cold from rest. With `interactive:
   * true`, ARAP performs exactly one warm-started prepared step for drag
   * frames. With `converge: true`, it performs the configured full solve from
   * the current pose when one exists, still stopping only at the configured
   * tolerance.
   */
  solve(options?: SolveOptions): DeformationField;
  /** The current deformation field; solves on demand when the cached one is stale. */
  getDeformationField(): DeformationField;
  /**
   * Install an already-solved deformation field without running ARAP.
   *
   * Intended for deterministic render caches: the caller solves a pose once,
   * then reinstalls the exact field on later visits. The caller is responsible
   * for matching the pin pose to the field; the field's positions are treated
   * as immutable and are also adopted as the warm start for the next solve.
   * Throws when the field was built for a different rest mesh or has the wrong
   * number of positions.
   */
  adoptDeformationField(field: DeformationField): void;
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
  /** Named pin groups carried with the state (validated by later tasks). */
  groups?: readonly PinGroup[];
  /** Additional warnings to append (for example from a loader). */
  warnings?: readonly Warning[];
}

/** Options for the async `createSession` convenience factory. */
export interface CreateSessionOptions {
  svg: string;
  source?: Partial<SourceMetadata>;
  mesh?: MeshOptions;
  solver?: SolverOptions;
  poses?: readonly Pose[];
  groups?: readonly PinGroup[];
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
  private _groups: readonly PinGroup[];
  private _warnings: readonly Warning[];
  /** Cached field for the current mesh/pins; `null` means "solve on demand". */
  private _field: DeformationField | null;
  /** Prepared ARAP system for the current mesh/options/pin set. */
  private _prepared: ArapPrepared | null;
  /** Deterministic key for `_prepared`; pin positions are deliberately excluded. */
  private _preparedKey: string | null;
  /**
   * Previous solved positions used to warm-start interactive, commit, and
   * full-convergence solves. Valid across pin-set/option changes because it is
   * an `x, y` pose over an unchanged mesh topology; cleared on mesh changes.
   */
  private _lastPositions: Float64Array | null;
  /** True when `_field` is the result of a completed non-interactive solve. */
  private _fieldIsCommitted: boolean;
  /** Rest-mesh point-location grid reused across fields for one mesh revision. */
  private _restGrid: { mesh: MeshData; grid: TriangleGrid } | null;

  constructor(
    parsed: ParsedSvg,
    state: {
      source: SourceMetadata;
      mesh: MeshData;
      meshSource: ParsedSvg;
      pins: readonly Pin[];
      solver: Readonly<ResolvedSolverOptions>;
      poses: readonly Pose[];
      groups: readonly PinGroup[];
      warnings: readonly Warning[];
    },
  ) {
    this.parsed = parsed;
    this._source = deepFreeze(cloneSource(state.source));
    this._mesh = deepFreeze(cloneMeshData(state.mesh));
    this._meshSource = state.meshSource;
    this._pins = deepFreeze(state.pins.map(clonePin));
    this._solver = deepFreeze(cloneSolverOptions(state.solver));
    this._poses = deepFreeze(state.poses.map(clonePose));
    this._groups = deepFreeze(state.groups.map(cloneGroup));
    this._warnings = deepFreeze(state.warnings.map(cloneWarning));
    this._field = null;
    this._prepared = null;
    this._preparedKey = null;
    this._lastPositions = null;
    this._fieldIsCommitted = false;
    this._restGrid = null;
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

  get groups(): readonly PinGroup[] {
    return this._groups;
  }

  get warnings(): readonly Warning[] {
    return this._warnings;
  }

  pinByName(name: string): Pin | undefined {
    return this._pins.find((pin) => pin.name === name);
  }

  getGroup(name: string): PinGroup | undefined {
    return this._groups.find((group) => group.name === name);
  }

  pinsInGroup(name: string): readonly Pin[] {
    const group = this.getGroup(name);
    if (group === undefined) throw new GroupNotFoundError(name);
    const pinsById = new Map(this._pins.map((pin) => [pin.id, pin]));
    const pins: Pin[] = [];
    for (const pinId of group.pinIds) {
      const pin = pinsById.get(pinId);
      if (pin !== undefined) pins.push(pin);
    }
    return pins;
  }

  createGroup(name: string, pinNames: readonly string[] = []): PinGroup {
    const trimmed = assertValidName(name, 'group');
    assertNameAvailable(trimmed, this._groups.map((group) => group.name), 'group');
    const pinIds = resolvePinNames(this._pins, trimmed, pinNames);
    const group: PinGroup = {
      id: `group-${nextGroupNumber(this._groups)}`,
      name: trimmed,
      pinIds,
    };
    this._groups = deepFreeze([...this._groups, group]);
    return this._groups[this._groups.length - 1]!;
  }

  renameGroup(name: string, newName: string): void {
    const index = this.groupIndex(name);
    const group = this._groups[index]!;
    const trimmed = assertValidName(newName, 'group');
    if (trimmed === group.name) return;
    assertNameAvailable(
      trimmed,
      this._groups.filter((_, groupIndex) => groupIndex !== index).map((candidate) => candidate.name),
      'group',
    );
    this._groups = deepFreeze(
      this._groups.map((candidate, groupIndex) =>
        groupIndex === index ? { ...candidate, name: trimmed } : candidate,
      ),
    );
  }

  addPinsToGroup(name: string, pinNames: readonly string[]): void {
    const index = this.groupIndex(name);
    const group = this._groups[index]!;
    const resolved = resolvePinNames(this._pins, group.name, pinNames);
    const existing = new Set(group.pinIds);
    const added = resolved.filter((pinId) => !existing.has(pinId));
    if (added.length === 0) return;

    this._groups = deepFreeze(
      this._groups.map((candidate, groupIndex) =>
        groupIndex === index
          ? { ...candidate, pinIds: [...candidate.pinIds, ...added] }
          : candidate,
      ),
    );
  }

  removePinsFromGroup(name: string, pinNames: readonly string[]): void {
    const index = this.groupIndex(name);
    const group = this._groups[index]!;
    const resolved = resolvePinNames(this._pins, group.name, pinNames);
    const removed = new Set(resolved);
    const pinIds = group.pinIds.filter((pinId) => !removed.has(pinId));
    if (pinIds.length === group.pinIds.length) return;

    this._groups = deepFreeze(
      this._groups.map((candidate, groupIndex) =>
        groupIndex === index ? { ...candidate, pinIds } : candidate,
      ),
    );
  }

  deleteGroup(name: string, options: { deletePins?: boolean } = {}): void {
    const index = this.groupIndex(name);
    const group = this._groups[index]!;
    const deletePins = options.deletePins === true;

    const remainingGroups = this._groups.filter((_, groupIndex) => groupIndex !== index);
    if (!deletePins) {
      this._groups = deepFreeze(remainingGroups);
      return;
    }

    const memberIds = new Set(group.pinIds);
    const nextPins = this._pins.filter((pin) => !memberIds.has(pin.id));
    const removedPins = nextPins.length !== this._pins.length;
    this._pins = deepFreeze(nextPins.map(clonePin));
    this._groups = deepFreeze(removePinIdsFromGroups(remainingGroups, memberIds));
    if (removedPins) this.invalidateSolveState();
  }

  translateGroup(name: string, dx: number, dy: number): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
      throw new RangeError('Group translation deltas must be finite numbers.');
    }

    const group = this.getGroup(name);
    if (group === undefined) throw new GroupNotFoundError(name);

    const pinsById = new Map(this._pins.map((pin) => [pin.id, pin]));
    // A null prototype keeps arbitrary loaded pin IDs (for example `__proto__`)
    // as ordinary own keys instead of mutating the object prototype.
    const positions = Object.create(null) as Record<
      string,
      readonly [number, number]
    >;
    for (const pinId of group.pinIds) {
      const pin = pinsById.get(pinId);
      if (pin === undefined || pin.fixed) continue;
      positions[pinId] = [pin.rest.x + dx, pin.rest.y + dy];
    }
    if (Object.keys(positions).length === 0) return;

    this.setPins(positions);
  }

  addPin(input: PinInput): Pin {
    assertFiniteCoordinate(input.x, 'x');
    assertFiniteCoordinate(input.y, 'y');

    const strength = input.strength ?? 1;
    assertStrength(strength);

    if (input.name !== undefined && typeof input.name !== 'string') {
      throw new TypeError('Pin name must be a string.');
    }

    const number = nextPinNumber(this._pins);
    const id = `pin-${number}`;
    const usedNames = new Set(this._pins.map((pin) => pin.name));
    let name: string;
    if (input.name !== undefined) {
      name = assertValidName(input.name, 'pin');
      assertNameAvailable(name, usedNames, 'pin');
    } else {
      let candidate = number;
      while (usedNames.has(`Pin ${candidate}`)) candidate += 1;
      name = `Pin ${candidate}`;
    }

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

    const meshChanged = !sameMeshData(this._mesh, insertion.mesh);
    this._mesh = deepFreeze(insertion.mesh);
    this._pins = deepFreeze([...this._pins, pin]);
    this._restGrid = null;
    this.invalidateSolveState();
    if (meshChanged) this._lastPositions = null;
    return this._pins[this._pins.length - 1]!;
  }

  updatePin(id: string, patch: PinPatch): void {
    const index = this.pinIndex(id);
    const pin = this._pins[index]!;

    let name = pin.name;
    if (patch.name !== undefined) {
      if (typeof patch.name !== 'string') {
        throw new TypeError('Pin name must be a string.');
      }
      name = assertValidName(patch.name, 'pin');
      if (name !== pin.name) {
        assertNameAvailable(
          name,
          this._pins.filter((candidate) => candidate.id !== pin.id).map((candidate) => candidate.name),
          'pin',
        );
      }
    }
    if (patch.strength !== undefined) assertStrength(patch.strength);

    const updated: Pin = {
      ...pin,
      rest: { ...pin.rest },
      position: { ...pin.position },
      name,
      strength: patch.strength ?? pin.strength,
    };
    this._pins = deepFreeze(this.replacePin(index, updated));
    this.invalidateSolveState();
  }

  deletePin(id: string): void {
    const index = this.pinIndex(id);
    const next = this._pins.filter((_, pinIndex) => pinIndex !== index);
    this._pins = deepFreeze(next.map(clonePin));
    this._groups = deepFreeze(
      removePinIdsFromGroups(this._groups, new Set([id])),
    );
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
    this._lastPositions = null;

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
      groups: this._groups,
      warnings: this._warnings,
    });
  }

  restore(snapshot: SessionSnapshot): void {
    const restored = cloneSnapshot(snapshot);
    const meshChanged = !sameMeshData(this._mesh, restored.mesh);
    this._source = restored.source;
    this._mesh = restored.mesh;
    this._pins = restored.pins;
    this._solver = restored.solver;
    this._poses = restored.poses ?? [];
    this._groups = restored.groups ?? [];
    this._warnings = restored.warnings;
    this._restGrid = null;
    this.invalidateSolveState();
    if (meshChanged) this._lastPositions = null;
  }

  get isIdentity(): boolean {
    return this.getDeformationField().isIdentity;
  }

  solve(options: SolveOptions = {}): DeformationField {
    const converge = options.converge === true;
    // Interactive is only an acceleration: when no pin is posed, use the rest
    // solve so the result class (including exact identity) is preserved.
    const interactive =
      !converge && options.interactive === true && this.hasPosedPins();
    // Repeating a commit with no pin/mesh/solver change returns the same field:
    // the bounded continuation must not keep creeping toward the fixed point.
    if (!interactive && !converge && this._field !== null && this._fieldIsCommitted) {
      return this._field;
    }

    // `_lastPositions` survives pin-set and solver-option changes because it is
    // just an x, y pose over an unchanged mesh topology; only a mesh change,
    // reset, or a differing restore clears it. A normal commit may use the
    // small continuation budget with that source. Full convergence still runs
    // to the configured tolerance, so starting from the current pose is safe:
    // it reaches the same convergence target with fewer passes.
    const warmStart = this._lastPositions ?? undefined;
    const boundedCommit = !interactive && !converge && warmStart !== undefined;

    let result: SolveResult;
    if (interactive) {
      const prepared = this.ensurePrepared();
      result = stepArap(prepared, this._pins, this._solver, {
        previous: warmStart,
      });
    } else if (boundedCommit) {
      // Pin positions do not change the reduced matrix, so reuse the cached
      // prepared system instead of rebuilding and re-factorizing it on every
      // commit. Run the fixed continuation budget exactly as the interactive
      // branch does, then report the whole chain: the commit policy's step
      // count with the final step's convergence, inversions, and warnings.
      const prepared = this.ensurePrepared();
      const steps: SolveResult[] = [];
      let previous: Float64Array | undefined = warmStart;
      for (let step = 0; step < SOLVE_COMMIT_CONTINUATION_STEPS; step += 1) {
        const outcome = stepArap(prepared, this._pins, this._solver, { previous });
        steps.push(outcome);
        previous = outcome.positions;
      }
      result = combineArapSteps(steps);
    } else {
      // Full convergence is the only path that needs its own prepare. It uses
      // the same warm start as the bounded commit when one exists; the solve
      // still runs to the configured tolerance, so this only shortens the path
      // to the same convergence target. With no warm start it remains cold from
      // rest.
      result = arapSolver.solve({
        restMesh: this._mesh,
        pins: this._pins,
        options: this._solver,
        converge: true,
        ...(warmStart === undefined ? {} : { previous: warmStart }),
      });
    }

    if (!interactive) {
      // Solver warnings describe the latest committed pose; replace the previous
      // ARAP diagnostics instead of accumulating near-duplicates across preview,
      // commit, and full solves. Other warnings (for example repeated fixed-pin
      // notices) are preserved exactly, duplicates included.
      const hasArapWarnings = this._warnings.some((warning) =>
        warning.code.startsWith('arap-'),
      );
      if (result.warnings.length > 0 || hasArapWarnings) {
        const retained = this._warnings.filter(
          (warning) => !warning.code.startsWith('arap-'),
        );
        const seen = new Set(retained.map(warningKey));
        for (const warning of result.warnings) {
          const key = warningKey(warning);
          if (seen.has(key)) continue;
          seen.add(key);
          retained.push(cloneWarning(warning));
        }
        this._warnings = deepFreeze(retained);
      }
    }

    this._lastPositions = result.positions;
    this._field = createDeformationField(this._mesh, result.positions, {
      restGrid: this.getRestGrid(),
    });
    this._fieldIsCommitted = !interactive;
    return this._field;
  }

  getDeformationField(): DeformationField {
    return this._field ?? this.solve();
  }

  adoptDeformationField(field: DeformationField): void {
    if (field.restMesh !== this._mesh && !sameMeshData(field.restMesh, this._mesh)) {
      throw new RangeError(
        'Cannot adopt a deformation field built for a different rest mesh.',
      );
    }
    const expectedLength = this._mesh.vertices.length * 2;
    if (field.positions.length !== expectedLength) {
      throw new RangeError(
        `Cannot adopt a deformation field with ${field.positions.length} positions; expected ${expectedLength} (2 per rest vertex).`,
      );
    }

    // The caller owns field construction and guarantees the pin pose matches.
    // Treat its positions as immutable: no clone, no mutation.
    this._field = field;
    this._lastPositions = field.positions;
    this._fieldIsCommitted = true;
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
        restGrid: this.getRestGrid(),
      });
      this._fieldIsCommitted = false;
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
        restGrid: this.getRestGrid(),
      });
      this._fieldIsCommitted = false;
      return inserted;
    }

    // Unexpected topology change: leave the field stale so the next read solves
    // from rest rather than reusing positions for a different vertex count.
    this.invalidateSolveState();
    this._lastPositions = null;
    return inserted;
  }

  exportSVG(options?: ExportOptions): string {
    // WYSIWYG: export exactly the visible field. When no field exists yet,
    // `getDeformationField()` solves (cold from rest) and caches the same field
    // a render would show. No converged re-solve replaces the on-screen pose or
    // rewrites warnings behind the caller's back.
    return exportSvg(this.parsed, this.getDeformationField(), options).svg;
  }

  private pinIndex(id: string): number {
    const index = this._pins.findIndex((pin) => pin.id === id);
    if (index < 0) throw new Error(`Pin "${id}" does not exist in this session.`);
    return index;
  }

  private groupIndex(name: string): number {
    const index = this._groups.findIndex((group) => group.name === name);
    if (index < 0) throw new GroupNotFoundError(name);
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
    this._fieldIsCommitted = false;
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
    this._fieldIsCommitted = false;
    this._prepared = null;
    this._preparedKey = null;
  }
}

/**
 * Validate names supplied to `createSessionFromParsed` without rewriting them.
 *
 * Names are stored verbatim: callers must supply already-trimmed, non-empty,
 * unique names. Load-time normalization is the loader's concern, not the
 * session's, so a directly constructed session reports an error instead of
 * silently changing the caller's data.
 */
function assertInitialPinNames(pins: readonly Pin[]): void {
  const used = new Set<string>();
  for (const pin of pins) {
    const trimmed = pin.name.trim();
    if (trimmed === '') {
      throw new InvalidNameError('pin', 'A pin name cannot be empty.');
    }
    if (trimmed !== pin.name) {
      throw new InvalidNameError(
        'pin',
        `Pin name “${pin.name}” must not have leading or trailing whitespace.`,
      );
    }
    assertNameAvailable(pin.name, used, 'pin');
    used.add(pin.name);
  }
}

/** Validate initial groups before any session state is constructed. */
function assertInitialGroups(pins: readonly Pin[], groups: readonly PinGroup[]): void {
  const pinIds = new Set(pins.map((pin) => pin.id));
  const groupIds = new Set<string>();
  const groupNames = new Set<string>();

  for (const group of groups) {
    if (group.id.trim() === '') {
      throw new RangeError('Group IDs must be non-empty strings.');
    }
    if (groupIds.has(group.id)) {
      throw new RangeError(
        `Duplicate group ID "${group.id}". Group IDs must be unique within a session.`,
      );
    }
    groupIds.add(group.id);

    const trimmed = group.name.trim();
    if (trimmed === '') {
      throw new InvalidNameError('group', 'A group name cannot be empty.');
    }
    if (trimmed !== group.name) {
      throw new InvalidNameError(
        'group',
        `Group name “${group.name}” must not have leading or trailing whitespace.`,
      );
    }
    assertNameAvailable(group.name, groupNames, 'group');
    groupNames.add(group.name);

    const members = new Set<string>();
    for (const pinId of group.pinIds) {
      if (!pinIds.has(pinId)) {
        throw new GroupMemberNotFoundError(group.name, pinId);
      }
      if (members.has(pinId)) {
        throw new RangeError(
          `Group “${group.name}” lists pin “${pinId}” more than once.`,
        );
      }
      members.add(pinId);
    }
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
  const pins = options.pins ?? [];
  assertInitialPinNames(pins);
  const groups = options.groups ?? [];
  assertInitialGroups(pins, groups);
  const mesh = options.mesh ?? generateMesh(parsed, options.meshOptions);
  const warnings = mergeWarnings(parsed.warnings, mesh.warnings, options.warnings ?? []);
  const solver = resolveSolverOptions(options.solver ?? DEFAULT_SOLVER_OPTIONS);

  return new RigSessionImpl(parsed, {
    source: sourceFromParsed(parsed, options.source),
    mesh,
    meshSource: options.meshSource ?? parsed,
    pins,
    solver,
    poses: options.poses ?? [],
    groups,
    warnings,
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
    groups: options.groups,
  });
}
