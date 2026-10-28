/**
 * Mesh option types, absolute defaults, and resolution helpers.
 *
 * `resolveMeshOptions` is the pure absolute-floor resolver used by explicit
 * callers and by `RigSessionImpl.rebuildMesh`. `resolveMeshOptionsForDocument`
 * layers document-aware calibration on top of it: explicit caller values always
 * win, and omitted density fields derive from the document's viewBox scale and
 * raster pixel size (plan §3.1). Guard arithmetic for the vertex budget lives
 * here too; `generateMesh` applies it (plan §3.3).
 *
 * The module is DOM- and Node-free. Calibration is a pure function of the parsed
 * document and the requested options: identical inputs resolve identical
 * options.
 */

import { normalizeResolution } from '../raster/index.js';
import type { ParsedSvg } from '../svg/document.js';
import type { Warning } from '../types.js';

/** Working mesh options from the plan; tune only with measured evidence. */
export interface MeshOptions {
  /** Longest-side raster resolution in pixels; default 2048 (capped at 4096). */
  rasterResolution?: number;
  /** Silhouette expansion in viewBox units; default 0.5. Zero is a no-op. */
  dilation?: number;
  /** RDP tolerance in viewBox units; default 0.08. */
  simplifyTolerance?: number;
  /**
   * Interior refinement target edge length in viewBox units. Defaults to 3.0
   * for `'outer'` and 1.0 for `'ink'`; explicit values always win.
   */
  targetEdgeLength?: number;
  /** Holes below this absolute area (viewBox units²) are removed; `'ink'` only. */
  minHoleArea?: number;
  /** Safety limit on silhouette components; default 128. */
  maxComponents?: number;
  /** Cage construction. `outer` ignores holes; `ink` keeps the legacy hole-aware mesh. */
  cage?: 'ink' | 'outer';
}

/** Legacy hole-aware cage density; only used when `cage` is `'ink'`. */
export const INK_CAGE_TARGET_EDGE_LENGTH = 1.0;

/** Safety limit for disconnected silhouette components at default settings. */
export const DEFAULT_MAX_COMPONENTS = 128;

/** Working public defaults; all values are recorded in `MeshData.generator`. */
export const DEFAULT_MESH_OPTIONS: Readonly<Required<MeshOptions>> = Object.freeze({
  rasterResolution: 2048,
  dilation: 0.5,
  simplifyTolerance: 0.08,
  targetEdgeLength: 3.0,
  minHoleArea: 0.02,
  maxComponents: DEFAULT_MAX_COMPONENTS,
  cage: 'outer',
});

/** Dilation target in raster pixels, before the absolute 0.5-unit floor. */
const AUTO_DILATION_PIXELS = 6;
/** Simplify target in raster pixels, before the absolute 0.08-unit floor. */
const AUTO_SIMPLIFY_PIXELS = 2;
/** Target-edge divisor for the document short side, before the mode floor. */
const AUTO_TARGET_EDGE_DIVISOR = 60;

/** Conservative post-generation vertex budget for auto-resolved options. */
export const AUTO_MESH_VERTEX_BUDGET = 12_000;
/** Initial generation plus up to three coarsening regenerations. */
export const AUTO_COARSEN_RETRY_LIMIT = 3;

/** Target-edge multiplier applied per coarsening retry. */
const COARSEN_TARGET_EDGE_FACTOR = 1.5;
/** Dilation multiplier applied per coarsening retry. */
const COARSEN_DILATION_FACTOR = 1.25;
/** Simplify multiplier applied per coarsening retry. */
const COARSEN_SIMPLIFY_FACTOR = 1.25;

function assertFiniteNonNegative(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite, non-negative number.`);
  }
}

function assertFinitePositive(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a finite, positive number.`);
  }
}

/** Decimal rounding to three places; auto-derived values only. */
function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function modeTargetEdgeFloor(cage: 'ink' | 'outer'): number {
  return cage === 'ink' ? INK_CAGE_TARGET_EDGE_LENGTH : DEFAULT_MESH_OPTIONS.targetEdgeLength;
}

/**
 * Resolve user options against the plan defaults.
 *
 * Invalid numeric options throw `RangeError`; omitted values use the documented
 * defaults. `targetEdgeLength` defaults per cage mode (`'outer'` 3.0,
 * `'ink'` 1.0); explicit caller values always win. The effective raster
 * resolution is clamped by the raster module's safety cap and the recorded
 * options reflect the value actually used.
 */
export function resolveMeshOptions(options: MeshOptions = {}): Required<MeshOptions> {
  const cage = options.cage ?? DEFAULT_MESH_OPTIONS.cage;
  if (cage !== 'ink' && cage !== 'outer') {
    throw new RangeError(`cage must be "ink" or "outer", received "${String(cage)}".`);
  }

  const rasterResolution = normalizeResolution(
    options.rasterResolution ?? DEFAULT_MESH_OPTIONS.rasterResolution,
  );
  const dilation = options.dilation ?? DEFAULT_MESH_OPTIONS.dilation;
  const simplifyTolerance = options.simplifyTolerance ?? DEFAULT_MESH_OPTIONS.simplifyTolerance;
  const targetEdgeLength =
    options.targetEdgeLength ??
    (cage === 'ink' ? INK_CAGE_TARGET_EDGE_LENGTH : DEFAULT_MESH_OPTIONS.targetEdgeLength);
  const minHoleArea = options.minHoleArea ?? DEFAULT_MESH_OPTIONS.minHoleArea;
  const maxComponentsRaw = options.maxComponents ?? DEFAULT_MESH_OPTIONS.maxComponents;

  assertFiniteNonNegative(dilation, 'dilation');
  assertFiniteNonNegative(simplifyTolerance, 'simplifyTolerance');
  assertFinitePositive(targetEdgeLength, 'targetEdgeLength');
  assertFiniteNonNegative(minHoleArea, 'minHoleArea');
  if (!Number.isFinite(maxComponentsRaw) || maxComponentsRaw < 1) {
    throw new RangeError('maxComponents must be a finite number of at least 1.');
  }

  return {
    rasterResolution,
    dilation,
    simplifyTolerance,
    targetEdgeLength,
    minHoleArea,
    maxComponents: Math.floor(maxComponentsRaw),
    cage,
  };
}

/** Which numeric density fields were omitted by the caller (and are therefore auto). */
export interface AutoDerivedFields {
  readonly dilation: boolean;
  readonly simplifyTolerance: boolean;
  readonly targetEdgeLength: boolean;
}

/**
 * Report which density fields the caller omitted.
 *
 * A field is auto exactly when the caller's value is `undefined`. `null` is not
 * a valid `MeshOptions` value (TypeScript rejects it) and is not supported: at
 * runtime the resolver treats it as omitted via `??`, while these flags report
 * `false`, so callers must never pass `null`.
 * `rasterResolution`, `minHoleArea`, `maxComponents`, and `cage` are not tracked.
 */
export function autoDerivedFields(options: MeshOptions): AutoDerivedFields {
  return {
    dilation: options.dilation === undefined,
    simplifyTolerance: options.simplifyTolerance === undefined,
    targetEdgeLength: options.targetEdgeLength === undefined,
  };
}

/** Document width/height used for calibration, or `null` when unavailable. */
function calibrationSize(parsed: ParsedSvg): { width: number; height: number } | null {
  if (parsed.viewBox !== null) {
    return { width: parsed.viewBox.width, height: parsed.viewBox.height };
  }
  const { width, height } = parsed;
  if (
    width !== null &&
    height !== null &&
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width > 0 &&
    height > 0
  ) {
    return { width, height };
  }
  return null;
}

/**
 * Resolve mesh options for a document. Explicit fields always win; omitted
 * density fields are derived from the document's viewBox scale and raster pixel
 * size.
 *
 * Calibration uses the root viewBox when valid, else finite positive root
 * `width`/`height`, else the absolute floors (plan §9B). Auto values are
 * rounded to three decimals; explicit values are never rounded. Validation and
 * raster clamping are delegated to `resolveMeshOptions`.
 */
export function resolveMeshOptionsForDocument(
  parsed: ParsedSvg,
  options: MeshOptions = {},
): Required<MeshOptions> {
  const rasterResolution = normalizeResolution(
    options.rasterResolution ?? DEFAULT_MESH_OPTIONS.rasterResolution,
  );
  const cage = options.cage ?? DEFAULT_MESH_OPTIONS.cage;
  const modeFloor = modeTargetEdgeFloor(cage);
  const size = calibrationSize(parsed);

  let autoDilation = DEFAULT_MESH_OPTIONS.dilation;
  let autoSimplifyTolerance = DEFAULT_MESH_OPTIONS.simplifyTolerance;
  let autoTargetEdgeLength = modeFloor;
  if (size !== null) {
    const pixel = Math.max(size.width, size.height) / rasterResolution;
    const shortSide = Math.min(size.width, size.height);
    autoDilation = round3(Math.max(DEFAULT_MESH_OPTIONS.dilation, AUTO_DILATION_PIXELS * pixel));
    autoSimplifyTolerance = round3(
      Math.max(DEFAULT_MESH_OPTIONS.simplifyTolerance, AUTO_SIMPLIFY_PIXELS * pixel),
    );
    autoTargetEdgeLength = round3(
      Math.max(modeFloor, shortSide / AUTO_TARGET_EDGE_DIVISOR),
    );
  }

  return resolveMeshOptions({
    rasterResolution,
    dilation: options.dilation ?? autoDilation,
    simplifyTolerance: options.simplifyTolerance ?? autoSimplifyTolerance,
    targetEdgeLength: options.targetEdgeLength ?? autoTargetEdgeLength,
    minHoleArea: options.minHoleArea,
    maxComponents: options.maxComponents,
    cage,
  });
}

/**
 * Return a new resolved option object with exactly the auto-derived density
 * fields coarsened by one step: target edge ×1.5, dilation ×1.25,
 * simplify ×1.25. Explicit fields are copied unchanged. Each changed auto
 * field is re-rounded to three decimals. Does not mutate the input.
 */
export function coarsenAutoMeshOptions(
  resolved: Required<MeshOptions>,
  auto: AutoDerivedFields,
): Required<MeshOptions> {
  return resolveMeshOptions({
    rasterResolution: resolved.rasterResolution,
    dilation: auto.dilation
      ? round3(resolved.dilation * COARSEN_DILATION_FACTOR)
      : resolved.dilation,
    simplifyTolerance: auto.simplifyTolerance
      ? round3(resolved.simplifyTolerance * COARSEN_SIMPLIFY_FACTOR)
      : resolved.simplifyTolerance,
    targetEdgeLength: auto.targetEdgeLength
      ? round3(resolved.targetEdgeLength * COARSEN_TARGET_EDGE_FACTOR)
      : resolved.targetEdgeLength,
    minHoleArea: resolved.minHoleArea,
    maxComponents: resolved.maxComponents,
    cage: resolved.cage,
  });
}

/**
 * Build the single `mesh-auto-coarsened` warning for the returned mesh.
 * `retries` is the number of coarsening regenerations actually performed.
 */
export function autoCoarsenWarning(
  resolved: Required<MeshOptions>,
  vertexCount: number,
  retries: number,
): Warning {
  const values =
    `dilation ${resolved.dilation}, simplify ${resolved.simplifyTolerance}, ` +
    `target edge ${resolved.targetEdgeLength}.`;
  const outcome =
    vertexCount <= AUTO_MESH_VERTEX_BUDGET
      ? `Final mesh has ${vertexCount} vertices (budget ${AUTO_MESH_VERTEX_BUDGET}).`
      : `Final mesh has ${vertexCount} vertices, above the ${AUTO_MESH_VERTEX_BUDGET}-vertex budget after ${retries} coarsen retries; the solver may reject this mesh.`;
  return {
    code: 'mesh-auto-coarsened',
    message: `Mesh defaults were coarsened to fit the solver budget: ${values} ${outcome}`,
    severity: 'warning',
  };
}
