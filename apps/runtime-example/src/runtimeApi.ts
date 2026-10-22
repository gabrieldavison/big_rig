/**
 * Portable runtime wrapper around `@big-rig/core` and the public
 * `window.bigRig` programmatic API.
 *
 * The runtime example is intentionally thin: `loadRig` restores the saved rig
 * and pose, then the app applies the editor's fresh-import mesh and solver
 * defaults; `setPin`/`setPins`/`reset` forward to the core `RigSession`; and
 * `exportSVG` calls the same core export used by the editor. There is no editor
 * state, no React, and no second solver/mesh/export implementation in this
 * package.
 *
 * Coordinates accepted and returned by this API are source-SVG **viewBox user
 * units** (`y` down), exactly like the rig format (plan §6.1).
 */

import {
  CORE_VERSION,
  DEFAULT_MESH_OPTIONS,
  DEFAULT_SOLVER_OPTIONS,
  hashCanonicalSource,
  loadRig,
  RigError,
  type ExportOptions,
  type RigSession,
  type Warning,
} from '@big-rig/core';

/** Read-only rest/current position for one pin, in viewBox units. */
export interface RuntimePinPosition {
  readonly x: number;
  readonly y: number;
}

/** Read-only pin metadata exposed through `window.bigRig.pins`. */
export interface RuntimePinMetadata {
  readonly id: string;
  readonly name: string;
  readonly fixed: boolean;
  readonly strength: number;
  readonly meshVertex: number;
  readonly rest: RuntimePinPosition;
  readonly position: RuntimePinPosition;
}

/** Read-only mesh metadata exposed through `window.bigRig.mesh`. */
export interface RuntimeMeshMetadata {
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly componentCount: number;
  readonly generator: {
    readonly name: string;
    readonly version: number;
  };
  readonly bbox: {
    readonly minX: number;
    readonly minY: number;
    readonly maxX: number;
    readonly maxY: number;
  };
}

/** Read-only source identity exposed through `window.bigRig.source`. */
export interface RuntimeSourceMetadata {
  /** File name recorded in the rig (or the loaded fixture name). */
  readonly fileName: string | null;
  /** SHA-256 of the canonical sanitized source actually rendered. */
  readonly sha256: string;
  /** SHA-256 recorded in the rig file. */
  readonly recordedSha256: string | null;
  readonly hashStatus: 'match' | 'mismatch';
  /** Source viewBox `[x, y, width, height]`, when the source has one. */
  readonly viewBox: readonly [number, number, number, number] | null;
}

/** Read-only solver settings currently used by the runtime. */
export interface RuntimeSolverMetadata {
  readonly type: 'arap' | 'mls';
  readonly maxIterations: number;
  readonly tolerance: number;
  readonly fallback: 'mls' | 'none';
  readonly inversionPolicy: 'warn' | 'fallback';
}

/** Read-only rig identity exposed through `window.bigRig.rig`. */
export interface RuntimeRigMetadata {
  readonly fileName: string;
  readonly mode: 'paired' | 'embedded';
  readonly format: string;
  readonly version: number;
  readonly createdAt: string | null;
  readonly appVersion: string | null;
  readonly sourceHashStatus: 'match' | 'mismatch';
}

/** A single immutable view of the runtime state (used by the UI). */
export interface RuntimeSnapshot {
  readonly version: string;
  readonly source: RuntimeSourceMetadata;
  readonly rig: RuntimeRigMetadata;
  readonly pins: readonly RuntimePinMetadata[];
  readonly mesh: RuntimeMeshMetadata;
  readonly solver: RuntimeSolverMetadata;
  readonly posed: boolean;
  readonly warnings: readonly Warning[];
}

/**
 * Programmatic API published as `window.bigRig` after the fixtures load.
 *
 * All mutations run through the core `RigSession` and update the mounted
 * artwork synchronously before the call returns, so a caller can immediately
 * read geometry with `exportSVG()`.
 *
 * ```ts
 * window.bigRig.setPin('pin-3', 61.5, 7.5); // movable right hand
 * const svg = window.bigRig.exportSVG();    // deformed vector document
 * window.bigRig.reset();                    // every pin back to rest
 * ```
 */
export interface BigRigRuntimeApi {
  /** Core package version used by this page. */
  readonly version: string;
  readonly source: RuntimeSourceMetadata;
  readonly rig: RuntimeRigMetadata;
  /** Read-only pin metadata; entries and nested positions are frozen. */
  readonly pins: readonly RuntimePinMetadata[];
  /** Read-only rest-mesh metadata. */
  readonly mesh: RuntimeMeshMetadata;
  /** Read-only solver settings currently used by the runtime. */
  readonly solver: RuntimeSolverMetadata;
  /** True when at least one pin position differs from its rest position. */
  readonly posed: boolean;
  readonly warnings: readonly Warning[];

  /**
   * Move one movable pin to `(x, y)` in viewBox units.
   *
   * Fixed pins cannot move: core records a `pin-fixed` warning and leaves the
   * position at rest. Unknown IDs throw (the core session's error).
   */
  setPin(id: string, x: number, y: number): void;
  /** Move several pins at once; unknown IDs add a `pin-not-found` warning. */
  setPins(positions: Readonly<Record<string, readonly [number, number]>>): void;
  /** Restore every pin (including fixed pins) to its immutable rest position. */
  reset(): void;
  /** Export the current pose with the core structure-preserving exporter. */
  exportSVG(options?: ExportOptions): string;
  /** Immutable snapshot for the UI; equivalent to reading the getters above. */
  readonly snapshot: RuntimeSnapshot;
}

/**
 * Test-only failure injection selected by the `rig` query parameter.
 *
 * Production URLs have no parameter and always load the repository fixtures.
 * `?rig=missing` simulates an unavailable rig file; `?rig=mismatch` corrupts the
 * rig's recorded SHA-256 before a strict (`allowSourceMismatch: false`) load.
 * Both paths exercise the same user-facing error banner as a real failure.
 */
export type RigFailureMode = 'missing' | 'mismatch';

/** Read the documented test-only failure mode, ignoring unknown values. */
export function readRigFailureMode(search: string): RigFailureMode | null {
  const value = new URLSearchParams(search).get('rig');
  return value === 'missing' || value === 'mismatch' ? value : null;
}

/** Return a copy of the rig JSON whose recorded source hash cannot match. */
export function tamperRigSourceHash(rigText: string): string {
  const raw: unknown = JSON.parse(rigText);
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('The example rig JSON is not an object.');
  }
  const record = raw as Record<string, unknown>;
  const source = record['source'];
  if (source === null || typeof source !== 'object' || Array.isArray(source)) {
    throw new Error('The example rig JSON has no source object.');
  }
  (source as Record<string, unknown>)['sha256'] = '0'.repeat(64);
  return JSON.stringify(record);
}

/** Error raised by the documented `?rig=missing` test-only failure injection. */
export function missingRigInjectionError(): RigError {
  return new RigError(
    'missing-source',
    'The example rig fixture could not be loaded: fixtures/ink-gesture.rig.json is unavailable ' +
      '(test-only failure injection ?rig=missing). The page renders this actionable error instead of blank artwork.',
  );
}

export interface RuntimeFailure {
  /** Stable core error code (`source-hash-mismatch`, `missing-source`, …). */
  readonly code: string | null;
  readonly message: string;
}

/** Convert any thrown value into a user-facing message for the error banner. */
export function describeRuntimeFailure(error: unknown): RuntimeFailure {
  if (error instanceof RigError) {
    return { code: error.code, message: error.message };
  }
  return {
    code: null,
    message: error instanceof Error ? error.message : String(error),
  };
}

function freezePin(pin: RigSession['pins'][number]): RuntimePinMetadata {
  return Object.freeze({
    id: pin.id,
    name: pin.name,
    fixed: pin.fixed,
    strength: pin.strength,
    meshVertex: pin.meshVertex,
    rest: Object.freeze({ x: pin.rest.x, y: pin.rest.y }),
    position: Object.freeze({ x: pin.position.x, y: pin.position.y }),
  });
}

function pinIsPosed(pin: RigSession['pins'][number]): boolean {
  return pin.position.x !== pin.rest.x || pin.position.y !== pin.rest.y;
}

function readRigMetadata(
  rigText: string,
  fileName: string,
  hashStatus: 'match' | 'mismatch',
  mode: 'paired' | 'embedded',
): RuntimeRigMetadata {
  let format = 'big-rig';
  let version = 1;
  let createdAt: string | null = null;
  let appVersion: string | null = null;

  try {
    const raw: unknown = JSON.parse(rigText);
    if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
      const record = raw as Record<string, unknown>;
      if (typeof record['format'] === 'string') format = record['format'];
      if (typeof record['version'] === 'number') version = record['version'];
      const meta = record['meta'];
      if (meta !== null && typeof meta === 'object' && !Array.isArray(meta)) {
        const metaRecord = meta as Record<string, unknown>;
        if (typeof metaRecord['createdAt'] === 'string') createdAt = metaRecord['createdAt'];
        if (typeof metaRecord['appVersion'] === 'string') appVersion = metaRecord['appVersion'];
      }
    }
  } catch {
    // Core already validated this document; the fallbacks are display-only.
  }

  return Object.freeze({
    fileName,
    mode,
    format,
    version,
    createdAt,
    appVersion,
    sourceHashStatus: hashStatus,
  });
}

/** Options for {@link RuntimeRig.create}. */
export interface CreateRuntimeRigOptions {
  session: RigSession;
  /** The rig JSON text that was loaded (used for rig identity display). */
  rigText: string;
  sourceFileName: string;
  rigFileName: string;
}

/**
 * Loaded runtime state plus the `window.bigRig` API implementation.
 *
 * App code keeps this class internal; the public surface is the
 * {@link BigRigRuntimeApi} interface assigned to `window.bigRig`.
 */
export class RuntimeRig implements BigRigRuntimeApi {
  private readonly listeners = new Set<() => void>();
  private readonly actualSourceHash: string;
  private readonly rigMetadata: RuntimeRigMetadata;
  private readonly sourceFileName: string;

  private constructor(
    readonly session: RigSession,
    actualSourceHash: string,
    rigMetadata: RuntimeRigMetadata,
    sourceFileName: string,
  ) {
    this.actualSourceHash = actualSourceHash;
    this.rigMetadata = rigMetadata;
    this.sourceFileName = sourceFileName;
  }

  /**
   * Build the runtime wrapper and verify the loaded source hash one more time.
   *
   * `loadRig` is always called with `allowSourceMismatch: false` in the app, so
   * a mismatch throws before this point; the explicit comparison keeps the API
   * honest if a caller ever changes that policy.
   */
  static async create(options: CreateRuntimeRigOptions): Promise<RuntimeRig> {
    const actualHash = await hashCanonicalSource(options.session.parsed.svgText);
    const recordedHash = options.session.source.sha256;
    if (recordedHash !== null && recordedHash !== actualHash) {
      throw new RigError(
        'source-hash-mismatch',
        `The rig records SHA-256 ${recordedHash}, but the loaded source hashes to ${actualHash}. ` +
          'The runtime example refuses to apply a rig to different artwork.',
      );
    }
    const hashStatus = recordedHash === actualHash ? 'match' : 'mismatch';
    const mode: 'paired' | 'embedded' =
      options.session.source.embeddedSvg === null ? 'paired' : 'embedded';
    const metadata = readRigMetadata(
      options.rigText,
      options.rigFileName,
      hashStatus,
      mode,
    );
    return new RuntimeRig(options.session, actualHash, metadata, options.sourceFileName);
  }

  get version(): string {
    return CORE_VERSION;
  }

  get source(): RuntimeSourceMetadata {
    const source = this.session.source;
    const recordedSha256 = source.sha256;
    const hashStatus: 'match' | 'mismatch' =
      recordedSha256 === this.actualSourceHash ? 'match' : 'mismatch';
    const viewBox = source.viewBox;
    return Object.freeze({
      fileName: source.fileName ?? this.sourceFileName,
      sha256: this.actualSourceHash,
      recordedSha256,
      hashStatus,
      viewBox:
        viewBox === null
          ? null
          : Object.freeze([viewBox[0], viewBox[1], viewBox[2], viewBox[3]] as const),
    });
  }

  get rig(): RuntimeRigMetadata {
    return this.rigMetadata;
  }

  get pins(): readonly RuntimePinMetadata[] {
    return Object.freeze(this.session.pins.map(freezePin));
  }

  get mesh(): RuntimeMeshMetadata {
    const stats = this.session.mesh.stats;
    const generator = this.session.mesh.generator;
    return Object.freeze({
      vertexCount: stats.vertexCount,
      triangleCount: stats.triangleCount,
      componentCount: stats.components,
      generator: Object.freeze({ name: generator.name, version: generator.version }),
      bbox: Object.freeze({
        minX: stats.bbox.minX,
        minY: stats.bbox.minY,
        maxX: stats.bbox.maxX,
        maxY: stats.bbox.maxY,
      }),
    });
  }

  get solver(): RuntimeSolverMetadata {
    const solver = this.session.solver;
    return Object.freeze({
      type: solver.type,
      maxIterations: solver.maxIterations,
      tolerance: solver.tolerance,
      fallback: solver.fallback,
      inversionPolicy: solver.inversionPolicy,
    });
  }

  get posed(): boolean {
    return this.session.pins.some(pinIsPosed);
  }

  get warnings(): readonly Warning[] {
    return Object.freeze(
      this.session.warnings.map((warning) =>
        Object.freeze({
          code: warning.code,
          message: warning.message,
          severity: warning.severity ?? 'warning',
        }),
      ),
    );
  }

  get snapshot(): RuntimeSnapshot {
    return Object.freeze({
      version: this.version,
      source: this.source,
      rig: this.rig,
      pins: this.pins,
      mesh: this.mesh,
      solver: this.solver,
      posed: this.posed,
      warnings: this.warnings,
    });
  }

  setPin(id: string, x: number, y: number): void {
    this.session.setPinPosition(id, x, y);
    this.emit();
  }

  setPins(positions: Readonly<Record<string, readonly [number, number]>>): void {
    this.session.setPins(positions);
    this.emit();
  }

  reset(): void {
    this.session.resetPose();
    this.emit();
  }

  exportSVG(options?: ExportOptions): string {
    return this.session.exportSVG(options);
  }

  /** Subscribe to pose/warning changes; returns an unsubscribe function. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

/**
 * Load the canonical paired fixtures with a strict source-hash check.
 *
 * This is the exact code path a consumer would use: core sanitizes the paired
 * SVG before hashing, `loadRig` restores the saved rig, and
 * `allowSourceMismatch: false` rejects visibly different artwork.
 *
 * The demos intentionally use the editor's fresh-import defaults rather than
 * the rig's stored mesh and solver, so they exercise the same pipeline as a
 * newly imported SVG. `rebuildMesh` keeps the stored pins and pose; failures
 * propagate to the existing bootstrap error banner.
 */
export async function loadRuntimeRig(options: {
  svgText: string;
  rigText: string;
  sourceFileName: string;
  rigFileName: string;
}): Promise<RuntimeRig> {
  const session = await loadRig({
    svg: options.svgText,
    rig: options.rigText,
    allowSourceMismatch: false,
  });
  session.rebuildMesh(DEFAULT_MESH_OPTIONS);
  session.setSolverOptions(DEFAULT_SOLVER_OPTIONS);
  return RuntimeRig.create({
    session,
    rigText: options.rigText,
    sourceFileName: options.sourceFileName,
    rigFileName: options.rigFileName,
  });
}

declare global {
  interface Window {
    /**
     * Programmatic pose API, available after the runtime example loads.
     *
     * `undefined` while loading and when the fixture rig cannot be loaded; the
     * page then shows `data-testid="runtime-error"` instead.
     */
    bigRig?: BigRigRuntimeApi;
  }
}
