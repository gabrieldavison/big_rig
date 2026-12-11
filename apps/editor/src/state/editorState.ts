import {
  createRigProject,
  createSessionFromParsed,
  exportProjectSVG,
  GroupNotFoundError,
  InvalidNameError,
  NameConflictError,
  loadProject as loadCoreProject,
  serializeProject,
  type DeformationField,
  type MeshData,
  type MeshOptions,
  type ParsedSvg,
  type PathElementRecord,
  type Pin,
  type PinGroup,
  type RigPlacement as Placement,
  type RigProject,
  type RigSession,
  type SessionSnapshot,
  type SolverOptions,
  type ViewBox,
  type Warning,
} from '@big-rig/core';
import { deformedPathData, PREVIEW_CURVE_TOLERANCE } from '@big-rig/view';
import { strToU8, zipSync } from 'fflate';

import type {
  BridgeStatus,
  RemoteBatch,
  RemoteBatchResult,
  RemoteCommandResult,
  RemoteState,
} from '../bridge/protocol';
import type { ViewBoxDecision } from '../import/viewBox';
import { downloadBlob } from '../export/downloadBlob';
import { downloadProjectText } from '../export/downloadProject';
import { downloadSvgText } from '../export/downloadSvg';
import {
  importedArtworkFromProjectLayer,
  rigFileNameFor,
  type ProjectFileInput,
} from '../import/rigIO';
import {
  buildFrameEntries,
  captureFramePose,
  framePoseChanges,
  framePoseMatchesProject,
  ghostPoseFor,
  initialAnimationState,
  nextFrameId,
  propagatePinChanges,
  setFramePose,
  type AnimationFrame,
  type AnimationState,
  type FramePose,
  type PinPoseChange,
} from './animation';
import {
  mergeEditorWarnings,
  toEditorWarnings,
  type EditorWarning,
} from './editorWarnings';
import { fileBaseName, nextLayerId, uniqueLayerName } from './layerModel';
import { fitPlacement, placementIsValid } from './placement';
import { findLayer, resolveCommandPins, targetPosition } from './remoteCommands';
import { viewportEquals, type ViewportState } from './viewport';

export { mergeEditorWarnings, toEditorWarnings } from './editorWarnings';
export type { EditorWarning, WarningSource } from './editorWarnings';

export type ImportPhase = 'empty' | 'loading' | 'ready' | 'error';

export interface ImportTimings {
  sanitizeMs: number;
  parseMs: number;
  meshMs: number;
  purifyMs: number;
  totalMs: number;
}

/** Live rig session plus the preview/solve state the editor renders. */
export interface RigEditorState {
  /** Core session; mutated through the typed store API only. */
  readonly session: RigSession;
  /** Parsed source used for path records and local↔root CTMs. */
  readonly parsed: ParsedSvg;
  readonly pathRecords: readonly PathElementRecord[];
  /** Parsed record index → mounted `<path>` ordinal. */
  readonly pathOrdinals: readonly number[];
  /** Last solved field; `null` while the pose is at rest/identity. */
  readonly field: DeformationField | null;
  /**
   * Primary/last-selected pin. Details, status readouts, and single-pin fields
   * read this; multi-pin selection adds {@link selectedPinIds}.
   */
  readonly selectedPinId: string | null;
  /** Every selected pin id; empty when nothing is selected. */
  readonly selectedPinIds: readonly string[];
  /** Preview `d` per path record; `null` means "use originalPathData exactly". */
  readonly previewPaths: readonly (string | null)[];
  /** Wall-clock duration of the last session solve, in milliseconds. */
  readonly solveMs: number | null;
  /** Wall-clock duration of the last preview path regeneration, in milliseconds. */
  readonly previewMs: number | null;
  /** True when at least one pin position differs from its rest position. */
  readonly posed: boolean;
  /** Latest session warnings (solver, pin insertion, field). */
  readonly warnings: readonly Warning[];
  /** Wall-clock duration of the last mesh rebuild, in milliseconds. */
  readonly meshBuildMs: number | null;
  /** Monotonic edit counter for consumers that need a change token. */
  readonly revision: number;
}

/** Everything the editor needs to render one imported artwork. */
export interface ImportedArtwork {
  fileName: string;
  /** Canonical sanitized source from `sanitizeSvgText`; rig hashing uses this. */
  canonicalSource: string;
  /** SHA-256 of the canonical source (rig source-identity check). */
  sourceHash: string | null;
  /** Canonical source after DOMPurify (second boundary) and XML re-parse validation. */
  domSafeSource: string;
  /** Headless parse of the canonical source (path records, CTMs, viewBox). */
  parsed: ParsedSvg;
  /**
   * For each `parsed.paths[i]`, its zero-based ordinal among all `<path>`
   * elements in document order. The mounted DOM uses the same order, so this
   * maps a parsed record to the live `<path>` element whose `d` is previewed.
   */
  pathOrdinals: readonly number[];
  workingViewBox: ViewBox;
  preserveAspectRatio: string;
  viewBoxDecision: ViewBoxDecision;
  pathCount: number;
  mesh: MeshData;
  /** Parsed copy used for mesh generation (may carry a derived working viewBox). */
  meshSource: ParsedSvg;
  timings: ImportTimings;
}

export interface LayerEditorState {
  readonly id: string;
  readonly name: string;
  readonly visible: boolean;
  readonly placement: Placement;
  readonly phase: ImportPhase;
  readonly errorMessage: string | null;
  readonly artwork: ImportedArtwork | null;
  readonly rig: RigEditorState | null;
  readonly importWarnings: readonly EditorWarning[];
}

export interface EditorState {
  readonly artboard: ViewBox;
  readonly layers: readonly LayerEditorState[];
  readonly activeLayerId: string | null;
  readonly meshVisible: boolean;
  readonly statusMessage: string;
  readonly errorMessage: string | null;
  readonly warnings: readonly EditorWarning[];
  readonly viewport: ViewportState;
  readonly dirty: boolean;
  readonly busy: string | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly rigFile: RigFileInfo | null;
  readonly projectFileName: string | null;
  /** Editor-only presentation mode; never serialized or undoable. */
  readonly uiHidden: boolean;
  readonly bridge: BridgeStatus;
  /** Session-only stop-motion timeline; never serialized or undoable. */
  readonly animation: AnimationState;
}

/** How a loaded/saved project relates to the current session. */
export interface RigFileInfo {
  readonly fileName: string;
  readonly hashStatus: 'match' | 'mismatch';
}

export interface EditorStore {
  getState(): EditorState;
  subscribe(listener: () => void): () => void;
  setMeshVisible(visible: boolean): void;
  toggleMesh(): void;
  setUiHidden(hidden: boolean): void;
  toggleUiHidden(): void;
  applyRemoteBatch(batch: RemoteBatch): RemoteBatchResult;
  remoteState(): RemoteState;
  setBridgeStatus(status: BridgeStatus): void;
  beginLayerImport(fileName: string): string | null;
  completeLayerImport(
    layerId: string,
    artwork: ImportedArtwork,
    warnings: EditorWarning[],
  ): void;
  failLayerImport(layerId: string, message: string): void;
  selectLayer(id: string): void;
  renameLayer(id: string, name: string): NameMutationResult;
  setLayerVisible(id: string, visible: boolean): void;
  setLayerPlacement(id: string, patch: Partial<Placement>): void;
  moveLayer(id: string, direction: 'up' | 'down'): void;
  removeLayer(id: string): void;
  /** Report a non-import failure (load/save selection) without touching the document. */
  reportError(message: string, code?: string): void;
  /** Set a non-error status message (for example, a cancelled prompt). */
  notify(message: string): void;
  dismissError(): void;
  dismissWarning(id: string): void;
  setViewport(viewport: ViewportState): void;
  /**
   * Download the whole project as a v3 `big-rig` JSON file with every source
   * embedded. Resolves `true` only when the download was started.
   */
  saveProject(): Promise<boolean>;
  /** Validate and replace the current project. Failures leave it untouched. */
  loadProject(input: ProjectFileInput): Promise<RigLoadOutcome>;

  /** Select one pin by id (resets the selection), or clear with `null`. */
  selectPin(id: string | null): void;
  /** Replace the selection with the given pins; the last id becomes primary. */
  selectPins(ids: readonly string[]): void;
  /** Add/remove one pin from the current selection; it becomes primary when added. */
  togglePinSelection(id: string): void;
  /** Add a pin at a click in current (posed) root coordinates. Returns `null` on rejection. */
  addPinAt(x: number, y: number): Pin | null;
  /** Move one movable pin to a root-space position and schedule a preview solve. */
  movePin(id: string, x: number, y: number): boolean;
  /**
   * Move several pins at once through the session bulk API (fixed pins and
   * unknown ids are skipped). Coalesces into the pending drag transaction.
   */
  movePins(positions: Readonly<Record<string, readonly [number, number]>>): void;
  /** Lock/unlock a pin; locking returns its position to rest. */
  setPinFixed(id: string, fixed: boolean): void;
  toggleSelectedPinFixed(): void;
  /** Delete a pin; selecting `null` after delete. */
  deletePin(id: string): PinDeletionResult | null;
  deleteSelectedPin(): PinDeletionResult | null;
  /** Rename a pin (committed once, not per keystroke). */
  renamePin(id: string, name: string): NameMutationResult;
  /** Create a group from the current selection; null when selection is empty. */
  createGroup(name: string): PinGroup | null;
  /** Rename a group; reports conflicts/invalid names for the inline field. */
  renameGroup(name: string, newName: string): GroupMutationResult;
  /** Add all currently selected pins to a group. No-op when none are new. */
  addSelectedToGroup(name: string): void;
  /** Remove all currently selected pins from a group. No-op when none are members. */
  removeSelectedFromGroup(name: string): void;
  /** Delete a group, optionally deleting all member pins as one undo step. */
  deleteGroup(name: string, deletePins: boolean): GroupDeletionResult | null;
  /** Set a pin's 0–1 soft-constraint strength. */
  setPinStrength(id: string, strength: number): void;
  /** Coalesce a strength-slider interaction into one history entry. */
  beginPinStrengthEdit(id: string): void;
  endPinStrengthEdit(): void;
  /** Coalesce one pointer drag into one history entry (push at start, commit at end). */
  beginPinDrag(id: string): void;
  endPinDrag(): void;
  /** Restore the exact drag-start snapshot and drop the pending history entry. */
  cancelPinDrag(): void;
  /** Nudge every selected movable pin by a root-space delta. */
  nudgeSelectedPin(dx: number, dy: number): void;
  /** Return every pin to rest and restore the original `d` exactly. */
  resetPose(): void;
  /** Regenerate the mesh from the parsed source, preserving pins or aborting safely. */
  updateMeshOptions(patch: MeshOptions): Promise<void>;
  /** Change solver settings and re-solve the current pose. */
  updateSolverOptions(patch: Partial<SolverOptions>): void;
  undo(): void;
  redo(): void;
  /** Run a pending preview solve immediately (used by tests/handoff tooling). */
  flushPreview(): void;
  /** Export the current pose as vector SVG and download it as a .svg file. */
  exportSvg(): void;
  /** Append a frame that captures the current multi-layer pose. */
  animationAddFrame(): void;
  /** Insert a deep copy of the active frame after it and select the copy. */
  animationDuplicateFrame(): void;
  /** Delete the frame at `index` and repair the active index. */
  animationDeleteFrame(index: number): void;
  /** Apply a frame's pose to every layer without touching undo history. */
  animationSelectFrame(index: number): void;
  /** Select the frame before/after the active one, clamped to the timeline. */
  animationStep(delta: -1 | 1): void;
  /** Set the playback rate, clamped to 1–60 fps. */
  animationSetFps(fps: number): void;
  /** Enable or disable looping playback (session-only). */
  animationSetLoop(loop: boolean): void;
  /** Write moved pins into every later frame (session-only). */
  animationSetPropagate(propagate: boolean): void;
  /** Start or pause stop-motion playback. */
  animationTogglePlay(): void;
  /** Stop playback and clear the pending timer. */
  animationPause(): void;
  /** Pose for the onion-skin ghost (the previous frame), or `null`. */
  animationGhostPose(): FramePose | null;
  /**
   * Preview paths for the onion-skin ghost, reusing the previous frame's cached
   * render per ready layer. Returns `null` at frame 0 or when there is no
   * previous frame.
   */
  animationGhostPaths(): Record<string, (string | null)[]> | null;
  /** Download every frame as numbered SVGs in a single ZIP. */
  animationExportFrames(): Promise<void>;
}

/** Result of a project load attempt. */
export type RigLoadOutcome = 'loaded' | 'failed';

/**
 * Result of deleting one pin: captured name plus the final `rig.revision`
 * after the deletion and any preview flush it scheduled.
 */
export interface PinDeletionResult {
  id: string;
  name: string;
  revision: number;
}

export type NameMutationResult =
  | { status: 'ok' }
  | { status: 'conflict'; message: string }
  | { status: 'invalid'; message: string };

/** Alias used by group commands; both names are acceptable in call sites. */
export type GroupMutationResult = NameMutationResult;

export interface GroupDeletionResult {
  name: string;
  memberCount: number;
  deletedPins: boolean;
  /** Final `rig.revision` after deletion and any destructive-delete flush. */
  revision: number;
}

const DEFAULT_VIEWPORT: ViewportState = {
  zoom: 1,
  centerX: 0,
  centerY: 0,
  fitted: true,
};

const DEFAULT_ARTBOARD: ViewBox = { x: 0, y: 0, width: 1000, height: 1000 };

export const initialEditorState: EditorState = {
  artboard: DEFAULT_ARTBOARD,
  layers: [],
  activeLayerId: null,
  meshVisible: true,
  statusMessage: 'Ready. Import an SVG to begin.',
  errorMessage: null,
  warnings: [],
  viewport: DEFAULT_VIEWPORT,
  dirty: false,
  busy: null,
  canUndo: false,
  canRedo: false,
  rigFile: null,
  projectFileName: null,
  uiHidden: false,
  bridge: { state: 'off' },
  animation: initialAnimationState,
};

/** Active layer, or `null` for an empty project. */
export function activeLayer(state: EditorState): LayerEditorState | null {
  if (state.activeLayerId === null) return null;
  return state.layers.find((layer) => layer.id === state.activeLayerId) ?? null;
}

export function activeLayerIndex(state: EditorState): number {
  if (state.activeLayerId === null) return -1;
  return state.layers.findIndex((layer) => layer.id === state.activeLayerId);
}

export function activeRig(state: EditorState): RigEditorState | null {
  return activeLayer(state)?.rig ?? null;
}

export function activeArtwork(state: EditorState): ImportedArtwork | null {
  return activeLayer(state)?.artwork ?? null;
}

function layerIsReady(
  layer: LayerEditorState,
): layer is LayerEditorState & { artwork: ImportedArtwork; rig: RigEditorState } {
  return layer.artwork !== null && layer.rig !== null;
}

function firstUnreadyLayer(state: EditorState): LayerEditorState | null {
  return state.layers.find((layer) => !layerIsReady(layer)) ?? null;
}

/** Build the core project container from the editor's ready layers. */
export function projectFromState(state: EditorState): RigProject {
  if (state.layers.length === 0) {
    throw new Error('The project is empty.');
  }
  const layers = state.layers.map((layer) => {
    if (!layerIsReady(layer)) {
      throw new Error(`Layer “${layer.name}” has no loaded artwork or session.`);
    }
    return {
      id: layer.id,
      name: layer.name,
      visible: layer.visible,
      placement: layer.placement,
      fileName: layer.artwork.fileName,
      viewBox: layer.artwork.workingViewBox,
      session: layer.rig.session,
    };
  });
  return createRigProject({ artboard: state.artboard, layers });
}

/** Project download name: saved name, then the first layer's file base. */
export function defaultProjectFileName(state: EditorState): string {
  if (
    state.projectFileName !== null &&
    state.projectFileName.trim() !== ''
  ) {
    return state.projectFileName;
  }
  const first = state.layers[0]?.artwork?.fileName;
  return first === undefined ? 'untitled.rig.json' : rigFileNameFor(first);
}

/** Export download name: project base, then the first layer base, then artwork. */
export function exportedSvgFileName(state: EditorState): string {
  const projectBase = state.projectFileName
    ?.replace(/(?:\.rig)?\.json$/i, '')
    .trim();
  if (projectBase !== undefined && projectBase !== '') {
    return `${projectBase}-posed.svg`;
  }
  const first = state.layers[0]?.artwork?.fileName;
  if (first !== undefined) {
    return `${fileBaseName(first)}-posed.svg`;
  }
  return 'artwork-posed.svg';
}

/** Frame-export download name: project base, then first layer base, then artwork. */
export function animationFramesZipFileName(state: EditorState): string {
  const projectBase = state.projectFileName
    ?.replace(/(?:\.rig)?\.json$/i, '')
    .trim();
  if (projectBase !== undefined && projectBase !== '') {
    return `${projectBase}-frames.zip`;
  }
  const first = state.layers[0]?.artwork?.fileName;
  if (first !== undefined) {
    return `${fileBaseName(first)}-frames.zip`;
  }
  return 'artwork-frames.zip';
}

function now(): number {
  return globalThis.performance.now();
}

/** Browser rAF with a small timeout fallback for Node-side store tests. */
function requestFrame(callback: () => void): number {
  if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(callback);
  return setTimeout(callback, 16) as unknown as number;
}

function cancelFrame(frame: number): void {
  if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
  else clearTimeout(frame);
}

function warningKey(warning: Pick<EditorWarning, 'code' | 'message'>): string {
  return `${warning.code}\u0000${warning.message}`;
}

/** Solver warnings are refreshed on every solve; show only the latest per code. */
const SOLVER_WARNING_CODES = new Set([
  'arap-not-converged',
  'arap-inverted-triangles',
]);

function coalesceSolverWarnings(warnings: readonly Warning[]): Warning[] {
  const seen = new Set<string>();
  const result: Warning[] = [];
  for (let index = warnings.length - 1; index >= 0; index -= 1) {
    const warning = warnings[index];
    if (warning === undefined) continue;
    if (SOLVER_WARNING_CODES.has(warning.code)) {
      if (seen.has(warning.code)) continue;
      seen.add(warning.code);
    }
    result.push(warning);
  }
  return result.reverse();
}

/** A pin pose changed when any movable pin leaves its rest position. */
function pinPoseChanged(pins: readonly Pin[]): boolean {
  return pins.some(
    (pin) => pin.position.x !== pin.rest.x || pin.position.y !== pin.rest.y,
  );
}

function restPreviewPaths(rig: RigEditorState): (string | null)[] {
  return rig.pathRecords.map(() => null);
}

/** Deep copy a frame pose so duplicated frames never share pin tuples. */
function cloneFramePose(pose: FramePose): FramePose {
  const copy: FramePose = {};
  for (const [layerId, pins] of Object.entries(pose)) {
    const layerPins: Record<string, [number, number]> = {};
    for (const [pinId, position] of Object.entries(pins)) {
      layerPins[pinId] = [position[0], position[1]];
    }
    copy[layerId] = layerPins;
  }
  return copy;
}

/**
 * Regenerate every path's preview `d` from one solved field through the shared
 * view-layer policy. A preview drag uses the shared preview tolerance; every
 * other frame uses the export tolerance. `null` entries (definition paths, or an
 * identity field) tell the artboard to restore the original `d` byte-for-byte.
 */
function previewPathsFor(
  parsed: ParsedSvg,
  field: DeformationField,
  dragging = false,
): (string | null)[] {
  return deformedPathData(
    parsed,
    field,
    dragging ? { tolerance: PREVIEW_CURVE_TOLERANCE } : undefined,
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function pinCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'pin' : 'pins'}`;
}

function pointCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'point' : 'points'}`;
}

function formatBytes(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} kB`;
}

interface HistoryEntry {
  readonly layerId: string;
  readonly snapshot: SessionSnapshot;
  readonly selectedPinId: string | null;
  readonly selectedPinIds: readonly string[];
}

interface PendingTransaction {
  /**
   * What the transaction coalesces. Only a `'pose'` drag feeds the interactive
   * solver path: a strength edit changes the solver input (pin strengths), so it
   * must run the full solve on every frame.
   */
  readonly kind: 'pose' | 'strength';
  readonly entry: HistoryEntry;
  changed: boolean;
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        globalThis.setTimeout(resolve, 0);
      });
    } else {
      globalThis.setTimeout(resolve, 0);
    }
  });
}

/** Small observable store: React subscribes through `useSyncExternalStore`. */
export function createEditorStore(
  initialState: EditorState = initialEditorState,
): EditorStore {
  let state = initialState;
  const listeners = new Set<() => void>();
  /** Warnings raised by editor-level operations (history solve, aborted solves). */
  let operationWarnings: EditorWarning[] = [];
  let operationWarningSequence = 0;
  const dismissedWarningKeys = new Set<string>();
  let previewFrame: number | null = null;
  let playbackTimer: ReturnType<typeof setTimeout> | null = null;
  let undoStack: HistoryEntry[] = [];
  let redoStack: HistoryEntry[] = [];
  let transaction: PendingTransaction | null = null;
  /** Pins moved during the current pointer drag and their start positions. */
  const dragStartPositions = new Map<string, [number, number]>();
  /**
   * Deterministic render cache keyed by `frame id \u0000 layer id`. Entries are
   * valid only while the frame pose reference and layer revision match.
   */
  const frameRenderCache = new Map<string, FrameRenderCacheEntry>();
  /** Frame ids with a prefetch callback already scheduled. */
  const pendingPrefetches = new Set<string>();

  const setState = (next: EditorState): void => {
    state = next;
    for (const listener of listeners) listener();
  };

  const withHistory = (next: EditorState): EditorState => ({
    ...next,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
  });

  const allWarnings = (layers: readonly LayerEditorState[] = state.layers): EditorWarning[] => {
    const warningLayers = layers.filter(
      (layer) => layer.rig !== null && layer.rig.warnings.length > 0,
    );
    const multiple = warningLayers.length > 1;
    const collected = new Map<
      string,
      { warning: EditorWarning; layerNames: string[] }
    >();
    for (const layer of warningLayers) {
      const warnings = toEditorWarnings(
        'session',
        coalesceSolverWarnings(layer.rig?.warnings ?? []),
      );
      for (const warning of warnings) {
        const key = warningKey(warning);
        const existing = collected.get(key);
        if (existing === undefined) {
          collected.set(key, { warning, layerNames: [layer.name] });
        } else {
          existing.layerNames.push(layer.name);
        }
      }
    }
    const sessionWarnings = [...collected.values()].map(
      ({ warning, layerNames }) => ({
        ...warning,
        id: `${warning.id}-${layerNames.join('-')}`,
        // Attribute a warning to its layer only when it is unique to that layer;
        // identical warnings from several layers stay one dismissable entry.
        message:
          multiple && layerNames.length === 1
            ? `${warning.message} (${layerNames[0] ?? ''})`
            : warning.message,
      }),
    );
    const layerImportWarnings = layers.flatMap((layer) => layer.importWarnings);
    return mergeEditorWarnings(
      operationWarnings,
      layerImportWarnings,
      sessionWarnings,
    ).filter((warning) => !dismissedWarningKeys.has(warningKey(warning)));
  };

  const appendOperationWarning = (
    code: string,
    message: string,
    severity: 'info' | 'warning' | 'error' = 'error',
  ): void => {
    const key = `${code}\u0000${message}`;
    if (operationWarnings.some((warning) => warningKey(warning) === key)) return;
    operationWarningSequence += 1;
    operationWarnings = [
      ...operationWarnings,
      {
        id: `operation-${operationWarningSequence}-${code}`,
        code,
        message,
        severity,
        source: 'session',
      },
    ];
  };

  const commitRigForLayer = (
    layerId: string,
    rig: RigEditorState,
    statusMessage?: string,
    markDirty = false,
    activeLayerId: string | null = state.activeLayerId,
  ): void => {
    // Any revision bump (pin edits, solver/mesh changes, undo/redo) invalidates
    // every cached frame render for every layer.
    frameRenderCache.clear();
    const nextRig: RigEditorState = { ...rig, revision: rig.revision + 1 };
    const layers = state.layers.map((layer) =>
      layer.id === layerId ? { ...layer, rig: nextRig } : layer,
    );
    setState(
      withHistory({
        ...state,
        activeLayerId,
        layers,
        warnings: allWarnings(layers),
        busy: null,
        dirty: markDirty ? true : state.dirty,
        ...(statusMessage === undefined ? {} : { statusMessage }),
      }),
    );
  };

  const commitRig = (
    rig: RigEditorState,
    statusMessage?: string,
    markDirty = false,
  ): void => {
    const layer = activeLayer(state);
    if (layer === null) return;
    commitRigForLayer(layer.id, rig, statusMessage, markDirty);
  };

  const captureEntry = (): HistoryEntry | null => {
    const layer = activeLayer(state);
    const rig = layer?.rig ?? null;
    if (layer === null || rig === null) return null;
    return {
      layerId: layer.id,
      snapshot: rig.session.snapshot(),
      selectedPinId: rig.selectedPinId,
      selectedPinIds: [...rig.selectedPinIds],
    };
  };

  const pushEntry = (entry: HistoryEntry): void => {
    undoStack.push(entry);
    redoStack = [];
  };

  const captureBeforeEdit = (): HistoryEntry | null =>
    transaction === null ? captureEntry() : null;

  const commitEdit = (entry: HistoryEntry | null, changed = true): void => {
    if (!changed) return;
    if (transaction !== null) {
      transaction.changed = true;
      return;
    }
    if (entry !== null) pushEntry(entry);
  };

  const beginTransaction = (
    kind: PendingTransaction['kind'],
    selectedPinId?: string | null,
  ): boolean => {
    const layer = activeLayer(state);
    const rig = layer?.rig ?? null;
    if (layer === null || rig === null || transaction !== null) return false;
    transaction = {
      kind,
      entry: {
        layerId: layer.id,
        snapshot: rig.session.snapshot(),
        selectedPinId:
          selectedPinId === undefined ? rig.selectedPinId : selectedPinId,
        selectedPinIds: [...rig.selectedPinIds],
      },
      changed: false,
    };
    return true;
  };

  const endTransaction = (): void => {
    const pending = transaction;
    transaction = null;
    if (pending === null) return;
    if (pending.changed) pushEntry(pending.entry);
    setState(withHistory({ ...state }));
  };

  const cancelScheduledPreview = (): void => {
    if (previewFrame === null) return;
    cancelFrame(previewFrame);
    previewFrame = null;
  };

  interface RenderedPose {
    field: DeformationField | null;
    previewPaths: (string | null)[];
    solveMs: number | null;
    previewMs: number | null;
    posed: boolean;
    error: string | null;
  }

  interface FrameRenderCacheEntry {
    /** The frame pose object the entry was rendered for. */
    pose: FramePose;
    /** Layer revision at render time. */
    revision: number;
    rendered: RenderedPose;
    /** Session warnings captured immediately after the solve. */
    warnings: Warning[];
  }

  const frameRenderKey = (frameId: string, layerId: string): string =>
    `${frameId}\u0000${layerId}`;

  const deleteFrameRenderEntries = (frameId: string): void => {
    const prefix = `${frameId}\u0000`;
    for (const key of frameRenderCache.keys()) {
      if (key.startsWith(prefix)) frameRenderCache.delete(key);
    }
  };

  /**
   * Write the given pin positions into every frame after the active one.
   *
   * Called with the pins the user actually moved, so a drag that returns a pin
   * to the active frame's stored position still propagates (future frames
   * mirror the current frame, not just the difference from capture time). The
   * active frame itself stays as stored until `applyFrameIndex` captures it.
   */
  const propagatePinPositionsToFutureFrames = (
    changes: readonly PinPoseChange[],
  ): void => {
    const { animation } = state;
    if (!animation.propagateEdits || changes.length === 0) return;
    const index = animation.activeIndex;
    if (animation.frames[index] === undefined) return;
    const frames = propagatePinChanges(animation.frames, index, changes);
    if (frames === animation.frames) return;
    for (let next = index + 1; next < frames.length; next += 1) {
      const frame = frames[next];
      if (frame !== undefined && frame !== animation.frames[next]) {
        deleteFrameRenderEntries(frame.id);
      }
    }
    setState({
      ...state,
      animation: { ...animation, frames },
    });
  };

  /** Absolute change for a live pin on the active layer, or `null`. */
  const livePinChange = (
    rig: RigEditorState,
    id: string,
  ): PinPoseChange | null => {
    const layer = activeLayer(state);
    const pin = rig.session.pins.find((candidate) => candidate.id === id);
    if (layer === null || pin === undefined) return null;
    return {
      layerId: layer.id,
      pinId: id,
      position: [pin.position.x, pin.position.y],
    };
  };

  const cachedFrameRender = (
    frame: AnimationFrame,
    layer: LayerEditorState & { artwork: ImportedArtwork; rig: RigEditorState },
  ): FrameRenderCacheEntry | null => {
    const key = frameRenderKey(frame.id, layer.id);
    const entry = frameRenderCache.get(key);
    if (entry === undefined) return null;
    if (entry.pose === frame.pose && entry.revision === layer.rig.revision) {
      return entry;
    }
    frameRenderCache.delete(key);
    return null;
  };

  /**
   * Solve once and regenerate all preview paths.
   *
   * Only a pointer **pose** drag asks the session for the interactive path: one
   * warm-started ARAP step against the prepared system, so a drag frame stays
   * cheap. Strength-edit transactions change the solver input (pin strengths)
   * and therefore request full convergence, which is cheap because the session
   * keeps the current pose as a warm start across pin-set/option changes. Load
   * and history restores also request full convergence. Pointer-up via
   * `flushPreviewNow` uses the session's small bounded continuation budget so it
   * stays on the preview trajectory; export explicitly requests the full
   * convergence solve instead.
   */
  type SolveMode = 'commit' | 'converge' | 'interactive';

  const renderPose = (
    rig: RigEditorState,
    mode: SolveMode = 'commit',
  ): RenderedPose => {
    const fullConvergence =
      mode === 'converge' ||
      (mode === 'commit' && transaction?.kind === 'strength');
    const interactive =
      mode === 'interactive' ||
      (mode === 'commit' && transaction?.kind === 'pose');
    if (!pinPoseChanged(rig.session.pins)) {
      return {
        field: null,
        previewPaths: restPreviewPaths(rig),
        solveMs: null,
        previewMs: null,
        posed: false,
        error: null,
      };
    }

    try {
      const solveStart = now();
      const field = fullConvergence
        ? rig.session.solve({ converge: true })
        : rig.session.solve({ interactive });
      const solveMs = now() - solveStart;

      const previewStart = now();
      const previewPaths = previewPathsFor(
        rig.parsed,
        field,
        interactive || transaction !== null,
      );
      const previewMs = now() - previewStart;

      return {
        field,
        previewPaths,
        solveMs,
        previewMs,
        posed: !field.isIdentity,
        error: null,
      };
    } catch (error) {
      return {
        field: null,
        previewPaths: restPreviewPaths(rig),
        solveMs: null,
        previewMs: null,
        posed: true,
        error: errorMessage(error),
      };
    }
  };

  const applyRenderedPose = (
    rig: RigEditorState,
    rendered: RenderedPose,
    warnings: readonly Warning[] = rig.session.warnings,
  ): RigEditorState => ({
    ...rig,
    field: rendered.field,
    previewPaths: rendered.previewPaths,
    solveMs: rendered.solveMs,
    previewMs: rendered.previewMs,
    posed: rendered.posed,
    warnings: [...warnings],
  });

  /**
   * Render one frame for one layer into the cache without leaving the live
   * session changed: snapshot, reset/set/converge, then restore the snapshot and
   * re-adopt the live field (or clear the warm start at rest).
   */
  const renderFrameOffline = (
    frame: AnimationFrame,
    layer: LayerEditorState & { artwork: ImportedArtwork; rig: RigEditorState },
  ): FrameRenderCacheEntry => {
    const session = layer.rig.session;
    const snapshot = session.snapshot();
    const liveField =
      layer.rig.field ??
      (pinPoseChanged(session.pins) ? session.getDeformationField() : null);
    try {
      session.resetPose();
      session.setPins(frame.pose[layer.id] ?? {});
      const rendered = renderPose(layer.rig, 'converge');
      const entry: FrameRenderCacheEntry = {
        pose: frame.pose,
        revision: layer.rig.revision,
        rendered,
        warnings: [...session.warnings],
      };
      frameRenderCache.set(frameRenderKey(frame.id, layer.id), entry);
      return entry;
    } finally {
      session.restore(snapshot);
      if (liveField !== null) {
        session.adoptDeformationField(liveField);
      } else {
        // Restore keeps a same-mesh warm start; the offline solve overwrote it.
        session.resetPose();
      }
    }
  };

  /** Warm the render cache for a freshly added frame after the current task. */
  const scheduleFramePrefetch = (frame: AnimationFrame): void => {
    if (typeof setTimeout !== 'function') return;
    if (pendingPrefetches.has(frame.id)) return;
    pendingPrefetches.add(frame.id);
    setTimeout(() => {
      pendingPrefetches.delete(frame.id);
      if (
        state.animation.playing ||
        state.busy !== null ||
        transaction !== null
      ) {
        return;
      }
      const current = state.animation.frames.find(
        (candidate) => candidate.id === frame.id,
      );
      // A replaced or deleted frame means the captured pose is no longer current.
      if (current !== frame) return;
      for (const layer of state.layers) {
        if (!layerIsReady(layer)) continue;
        if (cachedFrameRender(frame, layer) !== null) continue;
        try {
          renderFrameOffline(frame, layer);
        } catch {
          // Prefetch is best-effort; the normal frame apply still renders.
        }
      }
    }, 0);
  };

  const clearPlaybackTimer = (): void => {
    if (playbackTimer === null) return;
    clearTimeout(playbackTimer);
    playbackTimer = null;
  };

  const pausePlayback = (): void => {
    clearPlaybackTimer();
    if (!state.animation.playing) return;
    setState({
      ...state,
      animation: { ...state.animation, playing: false },
    });
  };

  /**
   * Load a frame pose into every ready layer in one non-history commit. The
   * outgoing active frame is refreshed from the live session first so pin edits
   * made while it was selected become part of that frame. Solved renders are
   * cached per frame/layer, so revisiting a frame adopts its solved field
   * instead of re-running ARAP.
   */
  const applyFrameIndex = (index: number, playing: boolean): boolean => {
    if (state.layers.length === 0 || state.layers.some((layer) => !layerIsReady(layer))) {
      return false;
    }
    const project = projectFromState(state);
    const outgoing = state.animation.activeIndex;
    let frames = state.animation.frames;
    if (outgoing >= 0 && outgoing < frames.length) {
      const previous = frames[outgoing];
      if (previous !== undefined) {
        const captured = captureFramePose(project);
        if (!framePoseMatchesProject(project, previous.pose)) {
          // Pins absent from the outgoing frame (added after it was captured)
          // are stored at rest when a frame is applied; treating them as edits
          // would overwrite real poses in later frames.
          const changes = state.animation.propagateEdits
            ? framePoseChanges(previous.pose, captured).filter(
                (change) =>
                  previous.pose[change.layerId]?.[change.pinId] !== undefined,
              )
            : [];
          frames = frames.slice();
          frames[outgoing] = { ...previous, pose: captured };
          deleteFrameRenderEntries(previous.id);
          if (changes.length > 0) {
            const propagated = propagatePinChanges(frames, outgoing, changes);
            for (let next = outgoing + 1; next < propagated.length; next += 1) {
              const frame = propagated[next];
              if (frame !== undefined && frame !== frames[next]) {
                deleteFrameRenderEntries(frame.id);
              }
            }
            frames = propagated;
          }
        }
      }
    }
    const target = frames[index];
    if (target === undefined) return false;

    setFramePose(project, target.pose);
    const nextLayers = state.layers.map((layer) => {
      if (!layerIsReady(layer)) return layer;
      const cached = cachedFrameRender(target, layer);
      let rendered: RenderedPose;
      let warnings: Warning[];
      if (cached !== null) {
        if (cached.rendered.field !== null) {
          layer.rig.session.adoptDeformationField(cached.rendered.field);
        }
        rendered = cached.rendered;
        warnings = cached.warnings;
      } else {
        rendered = renderPose(layer.rig, 'converge');
        warnings = [...layer.rig.session.warnings];
        frameRenderCache.set(frameRenderKey(target.id, layer.id), {
          pose: target.pose,
          revision: layer.rig.revision,
          rendered,
          warnings,
        });
      }
      return {
        ...layer,
        rig: applyRenderedPose(layer.rig, rendered, warnings),
      };
    });
    setState(
      withHistory({
        ...state,
        layers: nextLayers,
        animation: { ...state.animation, frames, activeIndex: index, playing },
        dirty: true,
        warnings: allWarnings(nextLayers),
        statusMessage: `Frame ${index + 1} of ${frames.length}.`,
      }),
    );
    return true;
  };

  const schedulePlaybackTick = (): void => {
    clearPlaybackTimer();
    if (typeof setTimeout !== 'function') return;
    playbackTimer = setTimeout(playbackTick, 1000 / state.animation.fps);
  };

  const playbackTick = (): void => {
    playbackTimer = null;
    if (!state.animation.playing) return;
    if (transaction !== null || state.busy !== null) {
      pausePlayback();
      return;
    }
    const next = state.animation.activeIndex + 1;
    if (next >= state.animation.frames.length) {
      if (state.animation.loop && state.animation.frames.length > 1) {
        if (!applyFrameIndex(0, true)) {
          pausePlayback();
          return;
        }
        schedulePlaybackTick();
        return;
      }
      pausePlayback();
      return;
    }
    const last = next === state.animation.frames.length - 1;
    const keepPlaying = !last || (state.animation.loop && state.animation.frames.length > 1);
    if (!applyFrameIndex(next, keepPlaying)) {
      pausePlayback();
      return;
    }
    if (keepPlaying) schedulePlaybackTick();
  };

  const flushPreviewNow = (
    statusMessage?: string,
    markDirty = false,
    converge = false,
  ): void => {
    cancelScheduledPreview();
    if (state.busy !== null) return;
    const rig = activeRig(state);
    if (rig === null) return;

    const rendered = renderPose(rig, converge ? 'converge' : 'commit');
    if (rendered.error !== null) {
      appendOperationWarning('solver-failed', `Solve failed: ${rendered.error}`);
    }
    commitRig(applyRenderedPose(rig, rendered), statusMessage, markDirty);
  };

  /** One pending rAF at most: rapid pointer moves collapse to the latest pose. */
  const schedulePreview = (): void => {
    if (activeRig(state) === null || state.busy !== null || previewFrame !== null) return;
    previewFrame = requestFrame(() => {
      previewFrame = null;
      flushPreviewNow();
    });
  };

  /**
   * Publish a pin edit. At rest, previews are cleared immediately (exact original
   * `d`); otherwise one solve is coalesced onto the next animation frame.
   */
  const publishPinEdit = (
    rig: RigEditorState,
    selectedPinId: string | null,
    statusMessage: string | undefined,
    markDirty: boolean,
    selectedPinIds: readonly string[] = rig.selectedPinIds,
  ): void => {
    const posed = pinPoseChanged(rig.session.pins);
    if (!posed) cancelScheduledPreview();

    commitRig(
      {
        ...rig,
        selectedPinId,
        selectedPinIds,
        field: null,
        previewPaths: posed ? rig.previewPaths : restPreviewPaths(rig),
        solveMs: posed ? rig.solveMs : null,
        previewMs: posed ? rig.previewMs : null,
        posed,
        warnings: [...rig.session.warnings],
      },
      statusMessage,
      markDirty,
    );

    if (posed) schedulePreview();
  };

  /** Keep known ids only, preserving order and dropping duplicates. */
  const normalizeSelection = (
    rig: RigEditorState,
    ids: readonly string[],
  ): string[] => {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const id of ids) {
      if (seen.has(id)) continue;
      if (!rig.session.pins.some((pin) => pin.id === id)) continue;
      seen.add(id);
      result.push(id);
    }
    return result;
  };

  const sameSelection = (a: readonly string[], b: readonly string[]): boolean =>
    a.length === b.length && a.every((id, index) => id === b[index]);

  /** Replace the selection without touching history or dirty state. */
  const applySelection = (rig: RigEditorState, ids: readonly string[]): void => {
    const next = normalizeSelection(rig, ids);
    const selectedPinId =
      next.length === 0 ? null : (next[next.length - 1] ?? null);
    if (
      rig.selectedPinId === selectedPinId &&
      sameSelection(rig.selectedPinIds, next)
    ) {
      return;
    }
    commitRig({ ...rig, selectedPinId, selectedPinIds: next }, undefined, false);
  };

  /**
   * Restore a selection captured in history: unknown pins are dropped and the
   * captured primary is kept only when it is still selected.
   */
  const restoredSelection = (
    rig: RigEditorState,
    entry: Pick<HistoryEntry, 'selectedPinId' | 'selectedPinIds'>,
  ): { selectedPinId: string | null; selectedPinIds: string[] } => {
    const selectedPinIds = normalizeSelection(rig, entry.selectedPinIds);
    const selectedPinId =
      entry.selectedPinId !== null && selectedPinIds.includes(entry.selectedPinId)
        ? entry.selectedPinId
        : (selectedPinIds[selectedPinIds.length - 1] ?? null);
    return { selectedPinId, selectedPinIds };
  };

  const selectedPin = (): Pin | null => {
    const rig = activeRig(state);
    if (rig === null || rig.selectedPinId === null) return null;
    return rig.session.pins.find((pin) => pin.id === rig.selectedPinId) ?? null;
  };

  const selectPinInState = (id: string): RigEditorState | null => {
    const rig = activeRig(state);
    if (rig === null) return null;
    if (!rig.session.pins.some((pin) => pin.id === id)) return null;
    if (rig.selectedPinId === id && sameSelection(rig.selectedPinIds, [id])) return rig;
    const next = { ...rig, selectedPinId: id, selectedPinIds: [id] };
    commitRig(next, undefined, false);
    return activeRig(state);
  };

  const applyHistoryEntry = (entry: HistoryEntry, label: string): void => {
    const layer = state.layers.find((candidate) => candidate.id === entry.layerId);
    if (layer === undefined || layer.rig === null) return;
    cancelScheduledPreview();
    const rig = layer.rig;
    rig.session.restore(entry.snapshot);

    const selection = restoredSelection(rig, entry);

    // Undo/redo restores a saved pose and should land on the fully converged
    // version, now warm-started from the restored mesh/pose when possible.
    const rendered = renderPose(rig, 'converge');
    if (rendered.error !== null) {
      appendOperationWarning(
        'history-solve-failed',
        `Solve failed after ${label.toLowerCase()}: ${rendered.error}`,
      );
    }
    const switched = state.activeLayerId !== layer.id;
    commitRigForLayer(
      layer.id,
      {
        ...applyRenderedPose(rig, rendered),
        ...selection,
      },
      switched ? `${label}: layer “${layer.name}” activated.` : label,
      true,
      layer.id,
    );
  };

  const buildRigEditorState = (
    artwork: ImportedArtwork,
    session: RigSession,
    meshBuildMs: number | null,
  ): RigEditorState => ({
    session,
    parsed: artwork.parsed,
    pathRecords: artwork.parsed.paths,
    pathOrdinals: artwork.pathOrdinals,
    field: null,
    selectedPinId: null,
    selectedPinIds: [],
    previewPaths: artwork.parsed.paths.map(() => null),
    solveMs: null,
    previewMs: null,
    posed: false,
    warnings: [...session.warnings],
    meshBuildMs,
    revision: 0,
  });

  const buildLoadedLayer = (projectLayer: RigProject['layers'][number]): LayerEditorState => {
    const artwork = importedArtworkFromProjectLayer(projectLayer);
    const baseRig = buildRigEditorState(artwork, projectLayer.session, null);
    const rendered = renderPose(baseRig, 'converge');
    if (rendered.error !== null) {
      appendOperationWarning(
        'load-solve-failed',
        `The project loaded, but layer “${projectLayer.name}” could not be re-solved: ${rendered.error}`,
      );
    }
    return {
      id: projectLayer.id,
      name: projectLayer.name,
      visible: projectLayer.visible,
      placement: { ...projectLayer.placement },
      phase: 'ready',
      errorMessage: null,
      artwork,
      rig: applyRenderedPose(baseRig, rendered),
      importWarnings: [],
    };
  };

  const reportLoadFailure = (error: unknown): void => {
    const message = `Load failed: ${errorMessage(error)}`;
    appendOperationWarning('rig-load-failed', message, 'error');
    setState(
      withHistory({
        ...state,
        statusMessage: message,
        errorMessage: message,
        warnings: allWarnings(),
      }),
    );
  };

  const cancelPendingWork = (): void => {
    cancelScheduledPreview();
    transaction = null;
  };

  /** Structural layer actions cancel in-flight work and clear undo/redo. */
  const clearStructuralHistory = (): void => {
    cancelPendingWork();
    undoStack = [];
    redoStack = [];
  };

  const notReadyMessage = (action: string): string | null => {
    if (state.layers.length === 0) {
      return `${action} failed: import or load a project first.`;
    }
    const unready = firstUnreadyLayer(state);
    return unready === null
      ? null
      : `${action} failed: layer “${unready.name}” is not ready.`;
  };

  const store: EditorStore = {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setMeshVisible(visible) {
      if (state.meshVisible === visible) return;
      setState({ ...state, meshVisible: visible });
    },
    toggleMesh() {
      setState({ ...state, meshVisible: !state.meshVisible });
    },
    setUiHidden(hidden) {
      if (state.uiHidden === hidden) return;
      setState({ ...state, uiHidden: hidden });
    },
    toggleUiHidden() {
      store.setUiHidden(!state.uiHidden);
    },

    applyRemoteBatch(batch) {
      if (transaction !== null) {
        return {
          ok: false,
          seq: batch.seq,
          results: [],
          error: {
            code: 'busy',
            message: 'The editor is busy with a local edit.',
          },
        };
      }

      interface RemotePlan {
        reset: boolean;
        readonly positions: Map<string, [number, number]>;
        readonly moved: Map<string, { layer: string; pin: string; x: number; y: number }>;
      }
      const plans = new Map<string, RemotePlan>();
      const planFor = (layerId: string): RemotePlan => {
        const existing = plans.get(layerId);
        if (existing !== undefined) return existing;
        const created: RemotePlan = {
          reset: false,
          positions: new Map(),
          moved: new Map(),
        };
        plans.set(layerId, created);
        return created;
      };

      const results: RemoteCommandResult[] = [];
      let workingLayerId = state.activeLayerId;
      let nextActiveLayerId = state.activeLayerId;
      let selectedLayerName: string | null = null;

      for (const command of batch.commands) {
        if (command.op === 'selectLayer') {
          const resolved = findLayer(state, command.layer);
          if (resolved.error !== undefined) {
            results.push({
              op: command.op,
              layer: command.layer,
              moved: [],
              skipped: [],
              error: resolved.error,
            });
            continue;
          }
          const layer = resolved.layer!;
          workingLayerId = layer.id;
          nextActiveLayerId = layer.id;
          selectedLayerName = layer.name;
          results.push({
            op: command.op,
            layer: layer.id,
            moved: [],
            skipped: [],
          });
          continue;
        }

        const reference = command.layer ?? workingLayerId ?? undefined;
        const resolved = findLayer(state, reference);
        if (resolved.error !== undefined) {
          results.push({
            op: command.op,
            layer: command.layer,
            moved: [],
            skipped: [],
            error: resolved.error,
          });
          continue;
        }
        const layer = resolved.layer!;
        if (layer.rig === null || layer.phase !== 'ready') {
          results.push({
            op: command.op,
            layer: layer.id,
            moved: [],
            skipped: [],
            error: {
              code: 'unknown-layer',
              message: `Layer “${layer.name}” is not ready.`,
            },
          });
          continue;
        }

        if (command.op === 'reset') {
          const plan = planFor(layer.id);
          plan.reset = true;
          plan.positions.clear();
          plan.moved.clear();
          results.push({
            op: command.op,
            layer: layer.id,
            moved: [],
            skipped: [],
          });
          continue;
        }

        const targets = resolveCommandPins(layer, command);
        if (targets.error !== undefined) {
          results.push({
            op: command.op,
            layer: layer.id,
            moved: [],
            skipped: targets.skipped,
            error: targets.error,
          });
          continue;
        }

        const plan = planFor(layer.id);
        const moved: { layer: string; pin: string; x: number; y: number }[] = [];
        for (const pin of targets.pins) {
          const pending = plan.positions.get(pin.id);
          const current =
            pending !== undefined
              ? { x: pending[0], y: pending[1] }
              : plan.reset
                ? { x: pin.rest.x, y: pin.rest.y }
                : { x: pin.position.x, y: pin.position.y };
          const target = targetPosition(command, pin, current);
          plan.positions.set(pin.id, [target.x, target.y]);
          const entry = {
            layer: layer.id,
            pin: pin.name,
            x: target.x,
            y: target.y,
          };
          plan.moved.set(pin.id, entry);
          moved.push(entry);
        }
        results.push({
          op: command.op,
          layer: layer.id,
          moved,
          skipped: targets.skipped,
        });
      }

      const finalResults = results.map((result) => {
        if (result.layer === undefined) return result;
        const plan = plans.get(result.layer);
        if (plan === undefined) return result;
        const finalByPin = new Map(
          [...plan.moved.values()].map((entry) => [entry.pin, entry]),
        );
        return {
          ...result,
          moved: result.moved.flatMap((entry) => {
            const final = finalByPin.get(entry.pin);
            return final === undefined ? [] : [final];
          }),
        };
      });

      const affected = [...plans.entries()].filter(
        ([, plan]) => plan.reset || plan.positions.size > 0,
      );
      if (affected.length === 0 && nextActiveLayerId === state.activeLayerId) {
        return { ok: true, seq: batch.seq, results: finalResults };
      }

      const mode = batch.converge === true ? 'converge' : 'interactive';
      const nextLayers = state.layers.map((layer) => {
        const plan = plans.get(layer.id);
        if (plan === undefined || layer.rig === null) return layer;
        if (plan.reset) layer.rig.session.resetPose();
        if (plan.positions.size > 0) {
          layer.rig.session.setPins(Object.fromEntries(plan.positions));
        }
        const rendered = renderPose(layer.rig, mode);
        if (rendered.error !== null) {
          appendOperationWarning(
            'solver-failed',
            `Remote solve failed: ${rendered.error}`,
          );
        }
        return {
          ...layer,
          rig: {
            ...applyRenderedPose(layer.rig, rendered),
            revision: layer.rig.revision + 1,
          },
        };
      });

      const movedCount = affected.reduce(
        (count, [, plan]) => count + plan.moved.size,
        0,
      );
      let statusMessage = state.statusMessage;
      if (movedCount > 0) {
        statusMessage =
          affected.length === 1
            ? `Remote: ${movedCount} pins on ${
                state.layers.find((layer) => layer.id === affected[0]![0])?.name ?? 'layer'
              }`
            : `Remote: ${movedCount} pins on ${affected.length} layers`;
      } else if (affected.length === 1) {
        statusMessage = `Remote: reset ${
          state.layers.find((layer) => layer.id === affected[0]![0])?.name ?? 'layer'
        }`;
      } else if (affected.length > 1) {
        statusMessage = `Remote: reset ${affected.length} layers`;
      } else if (selectedLayerName !== null) {
        statusMessage = `Remote: selected ${selectedLayerName}`;
      }

      setState({
        ...state,
        layers: nextLayers,
        activeLayerId: nextActiveLayerId,
        statusMessage,
        warnings: allWarnings(nextLayers),
      });
      return { ok: true, seq: batch.seq, results: finalResults };
    },

    remoteState() {
      const layers: RemoteState['layers'] = state.layers.flatMap((layer) => {
        if (layer.rig === null || layer.artwork === null) return [];
        const session = layer.rig.session;
        return [
          {
            id: layer.id,
            name: layer.name,
            visible: layer.visible,
            posed: layer.rig.posed,
            placement: { ...layer.placement },
            pins: session.pins.map((pin) => ({
              id: pin.id,
              name: pin.name,
              rest: { x: pin.rest.x, y: pin.rest.y },
              position: { x: pin.position.x, y: pin.position.y },
              fixed: pin.fixed,
            })),
            groups: session.groups.map((group) => ({
              id: group.id,
              name: group.name,
              pins: group.pinIds.map(
                (pinId) =>
                  session.pins.find((pin) => pin.id === pinId)?.name ?? pinId,
              ),
            })),
          },
        ];
      });

      const { x, y, width, height } = state.artboard;
      return {
        project: { fileName: state.projectFileName, dirty: state.dirty },
        artboard: { viewBox: [x, y, width, height] },
        activeLayer: state.activeLayerId,
        layers,
        warnings: state.warnings.length,
      };
    },

    setBridgeStatus(status) {
      setState({ ...state, bridge: status });
    },
    beginLayerImport(fileName) {
      if (state.layers.some((layer) => layer.phase === 'loading')) return null;
      const id = nextLayerId(state.layers);
      const name = uniqueLayerName(state.layers, fileBaseName(fileName));
      const layer: LayerEditorState = {
        id,
        name,
        visible: true,
        placement: { x: 0, y: 0, scale: 1 },
        phase: 'loading',
        errorMessage: null,
        artwork: null,
        rig: null,
        importWarnings: [],
      };
      setState(
        withHistory({
          ...state,
          layers: [...state.layers, layer],
          activeLayerId: id,
          statusMessage: `Importing ${fileName}…`,
          errorMessage: null,
        }),
      );
      return id;
    },
    completeLayerImport(layerId, artwork, warnings) {
      const target = state.layers.find((layer) => layer.id === layerId);
      if (target === undefined) return;

      let rig: RigEditorState;
      try {
        const session = createSessionFromParsed(artwork.parsed, {
          mesh: artwork.mesh,
          meshSource: artwork.meshSource,
        });
        rig = buildRigEditorState(artwork, session, artwork.timings.meshMs);
      } catch (error) {
        const message = errorMessage(error);
        const layers = state.layers.map((layer) =>
          layer.id === layerId
            ? { ...layer, phase: 'error' as const, errorMessage: message }
            : layer,
        );
        setState(
          withHistory({
            ...state,
            layers,
            statusMessage: 'Import failed',
            errorMessage: message,
            warnings: allWarnings(layers),
            busy: null,
          }),
        );
        return;
      }

      const firstRig = !state.layers.some(
        (layer) => layer.id !== layerId && layer.rig !== null,
      );
      const artboard = firstRig ? artwork.workingViewBox : state.artboard;
      const placement: Placement = firstRig
        ? { x: 0, y: 0, scale: 1 }
        : fitPlacement(state.artboard, artwork.workingViewBox);
      const viewport: ViewportState = firstRig
        ? {
            zoom: 1,
            centerX: artboard.x + artboard.width / 2,
            centerY: artboard.y + artboard.height / 2,
            fitted: true,
          }
        : state.viewport;
      const updated: LayerEditorState = {
        ...target,
        phase: 'ready',
        errorMessage: null,
        artwork,
        rig,
        placement,
        importWarnings: [...warnings],
      };
      const layers = state.layers.map((layer) =>
        layer.id === layerId ? updated : layer,
      );
      clearStructuralHistory();
      setState(
        withHistory({
          ...state,
          artboard,
          layers,
          activeLayerId: layerId,
          projectFileName: state.projectFileName ?? rigFileNameFor(artwork.fileName),
          viewport,
          dirty: true,
          busy: null,
          rigFile: null,
          errorMessage: null,
          statusMessage: `Imported ${updated.name}.`,
          warnings: allWarnings(layers),
        }),
      );
    },
    failLayerImport(layerId, message) {
      const target = state.layers.find((layer) => layer.id === layerId);
      if (target === undefined) return;
      const layers = state.layers.map((layer) =>
        layer.id === layerId
          ? { ...layer, phase: 'error' as const, errorMessage: message }
          : layer,
      );
      setState(
        withHistory({
          ...state,
          layers,
          statusMessage: 'Import failed',
          errorMessage: message,
          warnings: allWarnings(layers),
          busy: null,
        }),
      );
    },
    selectLayer(id) {
      if (id === state.activeLayerId) return;
      const exists = state.layers.some((layer) => layer.id === id);
      if (!exists) return;

      if (transaction !== null) {
        const pending = transaction;
        transaction = null;
        const rig = activeRig(state);
        if (rig !== null) {
          cancelScheduledPreview();
          rig.session.restore(pending.entry.snapshot);
          const selection = restoredSelection(rig, pending.entry);
          const rendered = renderPose(rig);
          if (rendered.error !== null) {
            appendOperationWarning('solver-failed', `Solve failed: ${rendered.error}`);
          }
          commitRig(
            { ...applyRenderedPose(rig, rendered), ...selection },
            undefined,
            false,
          );
        }
      }

      setState(withHistory({ ...state, activeLayerId: id }));
    },
    renameLayer(id, name) {
      const layer = state.layers.find((candidate) => candidate.id === id);
      if (layer === undefined) {
        return { status: 'invalid', message: 'Layer does not exist.' };
      }
      const trimmed = name.trim();
      if (trimmed === '') {
        return { status: 'invalid', message: 'A layer name cannot be empty.' };
      }
      if (trimmed === layer.name) return { status: 'ok' };
      if (
        state.layers.some(
          (candidate) => candidate.id !== id && candidate.name.trim() === trimmed,
        )
      ) {
        return {
          status: 'conflict',
          message: `A layer named “${trimmed}” already exists.`,
        };
      }
      clearStructuralHistory();
      const layers = state.layers.map((candidate) =>
        candidate.id === id ? { ...candidate, name: trimmed } : candidate,
      );
      setState(
        withHistory({
          ...state,
          layers,
          dirty: true,
          statusMessage: `Renamed layer “${layer.name}” to “${trimmed}”.`,
          warnings: allWarnings(layers),
        }),
      );
      return { status: 'ok' };
    },
    setLayerVisible(id, visible) {
      const layer = state.layers.find((candidate) => candidate.id === id);
      if (layer === undefined || layer.visible === visible) return;
      clearStructuralHistory();
      const layers = state.layers.map((candidate) =>
        candidate.id === id ? { ...candidate, visible } : candidate,
      );
      let activeLayerId = state.activeLayerId;
      if (!visible && state.activeLayerId === id) {
        const index = state.layers.findIndex((candidate) => candidate.id === id);
        let neighbour;
        for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
          if (state.layers[cursor]?.visible === true) {
            neighbour = state.layers[cursor];
            break;
          }
        }
        if (neighbour === undefined) {
          for (let cursor = index + 1; cursor < state.layers.length; cursor += 1) {
            if (state.layers[cursor]?.visible === true) {
              neighbour = state.layers[cursor];
              break;
            }
          }
        }
        if (neighbour !== undefined) activeLayerId = neighbour.id;
      }
      setState(
        withHistory({
          ...state,
          layers,
          activeLayerId,
          dirty: true,
          statusMessage: `${visible ? 'Showing' : 'Hiding'} layer “${layer.name}”.`,
          warnings: allWarnings(layers),
        }),
      );
    },
    setLayerPlacement(id, patch) {
      const layer = state.layers.find((candidate) => candidate.id === id);
      if (layer === undefined) return;
      const next: Placement = {
        x: patch.x ?? layer.placement.x,
        y: patch.y ?? layer.placement.y,
        scale: patch.scale ?? layer.placement.scale,
      };
      if (!placementIsValid(next)) return;
      if (
        next.x === layer.placement.x &&
        next.y === layer.placement.y &&
        next.scale === layer.placement.scale
      ) {
        return;
      }
      clearStructuralHistory();
      const layers = state.layers.map((candidate) =>
        candidate.id === id ? { ...candidate, placement: next } : candidate,
      );
      setState(
        withHistory({
          ...state,
          layers,
          dirty: true,
          statusMessage: `Updated placement for “${layer.name}”.`,
          warnings: allWarnings(layers),
        }),
      );
    },
    moveLayer(id, direction) {
      const index = state.layers.findIndex((layer) => layer.id === id);
      if (index < 0) return;
      const targetIndex = direction === 'up' ? index + 1 : index - 1;
      if (targetIndex < 0 || targetIndex >= state.layers.length) return;
      clearStructuralHistory();
      const layers = [...state.layers];
      const [moved] = layers.splice(index, 1);
      if (moved === undefined) return;
      layers.splice(targetIndex, 0, moved);
      setState(
        withHistory({
          ...state,
          layers,
          dirty: true,
          statusMessage: `Moved layer “${moved.name}” ${direction}.`,
          warnings: allWarnings(layers),
        }),
      );
    },
    removeLayer(id) {
      const index = state.layers.findIndex((layer) => layer.id === id);
      if (index < 0) return;
      const removed = state.layers[index]!;
      clearStructuralHistory();
      const layers = state.layers.filter((layer) => layer.id !== id);
      const neighbour = layers[index - 1] ?? layers[index] ?? null;
      setState(
        withHistory({
          ...state,
          layers,
          activeLayerId: neighbour?.id ?? null,
          dirty: true,
          statusMessage: `Removed layer “${removed.name}”.`,
          warnings: allWarnings(layers),
        }),
      );
    },
    reportError(message, code = 'rig-load-failed') {
      appendOperationWarning(code, message, 'error');
      setState(
        withHistory({
          ...state,
          statusMessage: message,
          errorMessage: message,
          warnings: allWarnings(),
        }),
      );
    },
    notify(message) {
      setState({ ...state, statusMessage: message });
    },
    dismissError() {
      if (state.errorMessage === null) return;
      setState({ ...state, errorMessage: null });
    },
    dismissWarning(id) {
      const warning = state.warnings.find((candidate) => candidate.id === id);
      if (warning === undefined) return;
      dismissedWarningKeys.add(warningKey(warning));
      setState({
        ...state,
        warnings: state.warnings.filter((candidate) => candidate.id !== id),
      });
    },
    setViewport(viewport) {
      if (viewportEquals(state.viewport, viewport)) return;
      setState({ ...state, viewport });
    },

    async saveProject() {
      const notReady = notReadyMessage('Save');
      if (notReady !== null) {
        appendOperationWarning('rig-save-failed', notReady, 'error');
        setState(
          withHistory({
            ...state,
            statusMessage: notReady,
            errorMessage: notReady,
            warnings: allWarnings(),
          }),
        );
        return false;
      }

      const layersSnapshot = state.layers;
      const fileName = defaultProjectFileName(state);

      try {
        const project = projectFromState(state);
        const document = await serializeProject(project);
        const json = `${JSON.stringify(document, null, 2)}\n`;
        const bytes = downloadProjectText(fileName, json);

        // A concurrent import/load replaced the project while hashing; do not
        // clear the new project's dirty flag with a stale save result.
        if (state.layers !== layersSnapshot) return false;

        setState(
          withHistory({
            ...state,
            statusMessage: `Saved ${fileName} (${formatBytes(bytes)}).`,
            errorMessage: null,
            dirty: false,
            warnings: allWarnings(),
            rigFile: { fileName, hashStatus: 'match' },
            projectFileName: fileName,
          }),
        );
        return true;
      } catch (error) {
        const message = `Save failed: ${errorMessage(error)}`;
        appendOperationWarning('rig-save-failed', message, 'error');
        setState(
          withHistory({
            ...state,
            statusMessage: message,
            errorMessage: message,
            warnings: allWarnings(),
          }),
        );
        return false;
      }
    },

    async loadProject(input) {
      try {
        const project = await loadCoreProject({ rig: input.text });
        // Layer ids and revisions can repeat across projects; cached renders
        // from the previous project must never be adopted.
        frameRenderCache.clear();
        clearStructuralHistory();
        operationWarnings = [];
        dismissedWarningKeys.clear();
        const layers = project.layers.map(buildLoadedLayer);
        const artboard = { ...project.artboard };
        const viewport: ViewportState = {
          zoom: 1,
          centerX: artboard.x + artboard.width / 2,
          centerY: artboard.y + artboard.height / 2,
          fitted: true,
        };
        setState(
          withHistory({
            ...state,
            artboard,
            layers,
            activeLayerId: layers[0]?.id ?? null,
            projectFileName: input.fileName,
            rigFile: { fileName: input.fileName, hashStatus: 'match' },
            viewport,
            dirty: false,
            busy: null,
            errorMessage: null,
            statusMessage: `Loaded ${input.fileName}.`,
            warnings: allWarnings(layers),
          }),
        );
        return 'loaded';
      } catch (error) {
        reportLoadFailure(error);
        return 'failed';
      }
    },

    selectPin(id) {
      const rig = activeRig(state);
      if (rig === null) return;
      if (id !== null && !rig.session.pins.some((pin) => pin.id === id)) return;
      applySelection(rig, id === null ? [] : [id]);
    },

    selectPins(ids) {
      const rig = activeRig(state);
      if (rig === null) return;
      applySelection(rig, ids);
    },

    togglePinSelection(id) {
      const rig = activeRig(state);
      if (rig === null) return;
      if (!rig.session.pins.some((pin) => pin.id === id)) return;
      const current = rig.selectedPinIds;
      applySelection(
        rig,
        current.includes(id)
          ? current.filter((candidate) => candidate !== id)
          : [...current, id],
      );
    },

    beginPinDrag(id) {
      // The pointer-down path already applied the intended selection (single
      // or group); a drag must not collapse an existing multi-selection.
      const rig = activeRig(state);
      if (rig === null) return;
      if (!rig.session.pins.some((pin) => pin.id === id)) return;
      // Pointer-down already set the selection. Capture the current primary so
      // dragging a secondary pin cannot silently re-primary the group.
      if (!beginTransaction('pose')) return;
      dragStartPositions.clear();
    },

    endPinDrag() {
      endTransaction();
      // Pointer-up must publish the export tolerance, even if a looser
      // drag-time frame is still pending.
      const rig = activeRig(state);
      if (rig !== null && pinPoseChanged(rig.session.pins)) flushPreviewNow();
      // Only pins that ended somewhere other than where the drag began are
      // forward edits; a wiggle that returns to the start does not clobber
      // later frames.
      const changes: PinPoseChange[] = [];
      const currentRig = activeRig(state);
      if (currentRig !== null) {
        for (const [id, start] of dragStartPositions) {
          const pin = currentRig.session.pins.find(
            (candidate) => candidate.id === id,
          );
          if (pin === undefined) continue;
          if (pin.position.x === start[0] && pin.position.y === start[1]) {
            continue;
          }
          const change = livePinChange(currentRig, id);
          if (change !== null) changes.push(change);
        }
      }
      dragStartPositions.clear();
      propagatePinPositionsToFutureFrames(changes);
    },

    cancelPinDrag() {
      const pending = transaction;
      if (pending === null) return;
      transaction = null;
      dragStartPositions.clear();
      const rig = activeRig(state);
      if (rig === null) return;
      cancelScheduledPreview();
      rig.session.restore(pending.entry.snapshot);
      const selection = restoredSelection(rig, pending.entry);
      const rendered = renderPose(rig);
      if (rendered.error !== null) {
        appendOperationWarning('solver-failed', `Solve failed: ${rendered.error}`);
      }
      commitRig(
        { ...applyRenderedPose(rig, rendered), ...selection },
        'Drag cancelled; the pose was restored.',
        false,
      );
    },

    beginPinStrengthEdit(id) {
      const rig = selectPinInState(id);
      if (rig === null) return;
      // A strength edit is coalesced into one history entry but is not a pose
      // drag: each frame changes the solver input, so frames must solve fully.
      beginTransaction('strength', id);
    },

    endPinStrengthEdit() {
      endTransaction();
      const rig = activeRig(state);
      if (rig !== null && pinPoseChanged(rig.session.pins)) {
        flushPreviewNow(undefined, false, true);
      }
    },

    addPinAt(x, y) {
      const rig = activeRig(state);
      if (rig === null) return null;

      const entry = captureBeforeEdit();
      try {
        const pin = rig.session.addPinAtCurrent(x, y);
        commitEdit(entry);
        const posed = pinPoseChanged(rig.session.pins);
        cancelScheduledPreview();

        if (!posed) {
          commitRig(
            {
              ...rig,
              selectedPinId: pin.id,
              selectedPinIds: [pin.id],
              field: null,
              previewPaths: restPreviewPaths(rig),
              solveMs: null,
              previewMs: null,
              posed: false,
              warnings: [...rig.session.warnings],
            },
            `Added ${pin.name} at rest.`,
            true,
          );
          return pin;
        }

        // A posed insertion extends the previous mapping, so this is normally a
        // cache read (no re-solve) and the artwork must not jump.
        const fieldStart = now();
        const field = rig.session.getDeformationField();
        const fieldMs = now() - fieldStart;
        const previewStart = now();
        const previewPaths = previewPathsFor(rig.parsed, field, transaction !== null);
        const previewMs = now() - previewStart;

        commitRig(
          {
            ...rig,
            selectedPinId: pin.id,
            selectedPinIds: [pin.id],
            field,
            previewPaths,
            solveMs: fieldMs > 0.5 ? fieldMs : rig.solveMs,
            previewMs,
            posed: true,
            warnings: [...rig.session.warnings],
          },
          `Added ${pin.name} while posed; the pose was preserved.`,
          true,
        );
        return pin;
      } catch (error) {
        commitRig(
          { ...rig, warnings: [...rig.session.warnings] },
          `Cannot add pin: ${errorMessage(error)}`,
          false,
        );
        return null;
      }
    },

    movePin(id, x, y) {
      const rig = activeRig(state);
      if (rig === null) return false;
      const pin = rig.session.pins.find((candidate) => candidate.id === id);
      if (pin === undefined) return false;
      const selection = rig.selectedPinIds.includes(id)
        ? { selectedPinId: rig.selectedPinId, selectedPinIds: rig.selectedPinIds }
        : { selectedPinId: id, selectedPinIds: [id] };
      if (pin.fixed) {
        commitRig(
          { ...rig, ...selection },
          `${pin.name} is fixed; unlock it to move it.`,
          false,
        );
        return false;
      }
      if (pin.position.x === x && pin.position.y === y) {
        if (rig.selectedPinId !== selection.selectedPinId) {
          commitRig({ ...rig, ...selection }, undefined, false);
        }
        return true;
      }

      const entry = captureBeforeEdit();
      if (transaction !== null && !dragStartPositions.has(id)) {
        dragStartPositions.set(id, [pin.position.x, pin.position.y]);
      }
      rig.session.setPinPosition(id, x, y);
      commitEdit(entry);
      publishPinEdit(
        rig,
        selection.selectedPinId,
        undefined,
        true,
        selection.selectedPinIds,
      );
      if (transaction === null) {
        const change = livePinChange(rig, id);
        if (change !== null) propagatePinPositionsToFutureFrames([change]);
      }
      return true;
    },

    movePins(positions) {
      const rig = activeRig(state);
      if (rig === null) return;
      const movable = Object.fromEntries(
        Object.entries(positions).filter(([id]) =>
          rig.session.pins.some((pin) => pin.id === id && !pin.fixed),
        ),
      );
      if (Object.keys(movable).length === 0) return;

      const entry = captureBeforeEdit();
      if (transaction !== null) {
        for (const id of Object.keys(movable)) {
          if (dragStartPositions.has(id)) continue;
          const pin = rig.session.pins.find((candidate) => candidate.id === id);
          if (pin !== undefined) {
            dragStartPositions.set(id, [pin.position.x, pin.position.y]);
          }
        }
      }
      rig.session.setPins(movable);
      commitEdit(entry);
      publishPinEdit(rig, rig.selectedPinId, undefined, true);
      if (transaction === null) {
        const changes = Object.keys(movable)
          .map((id) => livePinChange(rig, id))
          .filter((change): change is PinPoseChange => change !== null);
        propagatePinPositionsToFutureFrames(changes);
      }
    },

    setPinFixed(id, fixed) {
      const rig = activeRig(state);
      if (rig === null) return;
      const pin = rig.session.pins.find((candidate) => candidate.id === id);
      if (pin === undefined || pin.fixed === fixed) return;
      const selection = rig.selectedPinIds.includes(id)
        ? { selectedPinId: rig.selectedPinId, selectedPinIds: rig.selectedPinIds }
        : { selectedPinId: id, selectedPinIds: [id] };

      const entry = captureBeforeEdit();
      rig.session.setPinFixed(id, fixed);
      commitEdit(entry);
      publishPinEdit(
        rig,
        selection.selectedPinId,
        fixed
          ? `${pin.name} locked at its rest position.`
          : `${pin.name} unlocked.`,
        true,
        selection.selectedPinIds,
      );
    },

    toggleSelectedPinFixed() {
      const pin = selectedPin();
      if (pin === null) return;
      store.setPinFixed(pin.id, !pin.fixed);
    },

    deletePin(id) {
      const rig = activeRig(state);
      if (rig === null) return null;
      const pin = rig.session.pins.find((candidate) => candidate.id === id);
      if (pin === undefined) return null;
      const name = pin.name;
      const entry = captureBeforeEdit();
      const selectionBefore = rig.selectedPinIds;
      rig.session.deletePin(id);
      commitEdit(entry);

      // `publishPinEdit` schedules a coalesced preview when the remaining pins
      // are still posed. Run that existing flush synchronously so the revision
      // returned to the caller is the one the delete toast must guard against;
      // a later frame must not invalidate a fresh toast.
      const posed = pinPoseChanged(rig.session.pins);
      const remaining = selectionBefore.filter((candidate) => candidate !== id);
      const selectedPinId =
        rig.selectedPinId === id
          ? (remaining[remaining.length - 1] ?? null)
          : rig.selectedPinId;
      publishPinEdit(rig, selectedPinId, 'Pin deleted.', true, remaining);
      if (posed) flushPreviewNow();

      const revision = activeRig(state)?.revision;
      if (revision === undefined) return null;
      return { id, name, revision };
    },

    deleteSelectedPin() {
      const rig = activeRig(state);
      if (rig === null || rig.selectedPinId === null) return null;
      return store.deletePin(rig.selectedPinId);
    },

    createGroup(name) {
      const rig = activeRig(state);
      if (rig === null || rig.selectedPinIds.length === 0 || state.busy !== null) {
        return null;
      }
      const selectedNames = rig.selectedPinIds
        .map((id) => rig.session.pins.find((pin) => pin.id === id))
        .filter((pin): pin is Pin => pin !== undefined)
        .map((pin) => pin.name);

      const entry = captureBeforeEdit();
      try {
        const group = rig.session.createGroup(name, selectedNames);
        commitEdit(entry);
        commitRig(
          { ...rig, warnings: [...rig.session.warnings] },
          `Created group “${group.name}”.`,
          true,
        );
        return group;
      } catch (error) {
        commitRig(
          { ...rig, warnings: [...rig.session.warnings] },
          `Cannot create group: ${errorMessage(error)}`,
          false,
        );
        return null;
      }
    },

    renameGroup(name, newName) {
      if (state.busy !== null) {
        return {
          status: 'invalid',
          message: 'Cannot rename a group while a mesh operation is running.',
        };
      }
      const rig = activeRig(state);
      if (rig === null || rig.session.getGroup(name) === undefined) {
        return { status: 'invalid', message: 'Group does not exist.' };
      }
      const trimmed = newName.trim();
      if (trimmed === '') {
        return { status: 'invalid', message: 'A group name cannot be empty.' };
      }
      if (trimmed === name) return { status: 'ok' };

      const entry = captureBeforeEdit();
      try {
        rig.session.renameGroup(name, trimmed);
      } catch (error) {
        const message = errorMessage(error);
        commitRig(
          { ...rig, warnings: [...rig.session.warnings] },
          message,
          false,
        );
        if (error instanceof NameConflictError) {
          return { status: 'conflict', message };
        }
        if (error instanceof InvalidNameError || error instanceof GroupNotFoundError) {
          return { status: 'invalid', message };
        }
        return { status: 'invalid', message };
      }
      commitEdit(entry);
      commitRig(
        { ...rig, warnings: [...rig.session.warnings] },
        `Renamed group “${name}” to “${trimmed}”.`,
        true,
      );
      return { status: 'ok' };
    },

    addSelectedToGroup(name) {
      if (state.busy !== null) return;
      const rig = activeRig(state);
      if (rig === null) return;
      const group = rig.session.getGroup(name);
      if (group === undefined) return;

      const newPinNames = rig.selectedPinIds
        .map((id) => rig.session.pins.find((pin) => pin.id === id))
        .filter((pin): pin is Pin => pin !== undefined)
        .filter((pin) => !group.pinIds.includes(pin.id))
        .map((pin) => pin.name);
      if (newPinNames.length === 0) return;

      const entry = captureBeforeEdit();
      try {
        rig.session.addPinsToGroup(name, newPinNames);
        commitEdit(entry);
        commitRig(
          { ...rig, warnings: [...rig.session.warnings] },
          `Added ${pinCountLabel(newPinNames.length)} to “${name}”.`,
          true,
        );
      } catch (error) {
        commitRig(
          { ...rig, warnings: [...rig.session.warnings] },
          `Cannot update group “${name}”: ${errorMessage(error)}`,
          false,
        );
      }
    },

    removeSelectedFromGroup(name) {
      if (state.busy !== null) return;
      const rig = activeRig(state);
      if (rig === null) return;
      const group = rig.session.getGroup(name);
      if (group === undefined) return;

      const memberNames = rig.selectedPinIds
        .map((id) => rig.session.pins.find((pin) => pin.id === id))
        .filter((pin): pin is Pin => pin !== undefined)
        .filter((pin) => group.pinIds.includes(pin.id))
        .map((pin) => pin.name);
      if (memberNames.length === 0) return;

      const entry = captureBeforeEdit();
      try {
        rig.session.removePinsFromGroup(name, memberNames);
        commitEdit(entry);
        commitRig(
          { ...rig, warnings: [...rig.session.warnings] },
          `Removed ${pinCountLabel(memberNames.length)} from “${name}”.`,
          true,
        );
      } catch (error) {
        commitRig(
          { ...rig, warnings: [...rig.session.warnings] },
          `Cannot update group “${name}”: ${errorMessage(error)}`,
          false,
        );
      }
    },

    deleteGroup(name, deletePins) {
      if (state.busy !== null) return null;
      const rig = activeRig(state);
      if (rig === null) return null;
      const group = rig.session.getGroup(name);
      if (group === undefined) return null;

      const memberCount = group.pinIds.length;
      const memberIds = new Set(group.pinIds);
      const entry = captureBeforeEdit();
      try {
        rig.session.deleteGroup(name, { deletePins });
      } catch (error) {
        commitRig(
          { ...rig, warnings: [...rig.session.warnings] },
          `Cannot delete group “${name}”: ${errorMessage(error)}`,
          false,
        );
        return null;
      }
      commitEdit(entry);

      if (!deletePins) {
        commitRig(
          { ...rig, warnings: [...rig.session.warnings] },
          `Deleted group “${name}”.`,
          true,
        );
      } else {
        const remaining = rig.selectedPinIds.filter((id) => !memberIds.has(id));
        const selectedPinId =
          rig.selectedPinId !== null && memberIds.has(rig.selectedPinId)
            ? (remaining[remaining.length - 1] ?? null)
            : rig.selectedPinId;
        const posed = pinPoseChanged(rig.session.pins);
        publishPinEdit(
          rig,
          selectedPinId,
          `Deleted group “${name}” and ${pointCountLabel(memberCount)}.`,
          true,
          remaining,
        );
        if (posed) flushPreviewNow();
      }

      const revision = activeRig(state)?.revision;
      if (revision === undefined) return null;
      return { name, memberCount, deletedPins: deletePins, revision };
    },

    renamePin(id, name) {
      if (state.busy !== null) {
        return {
          status: 'invalid',
          message: 'Cannot rename a pin while a mesh operation is running.',
        };
      }
      const rig = activeRig(state);
      if (rig === null) {
        return { status: 'invalid', message: 'Pin does not exist.' };
      }
      const pin = rig.session.pins.find((candidate) => candidate.id === id);
      if (pin === undefined) {
        return { status: 'invalid', message: 'Pin does not exist.' };
      }
      const trimmed = name.trim();
      if (trimmed === '') {
        return { status: 'invalid', message: 'A pin name cannot be empty.' };
      }
      if (trimmed === pin.name) return { status: 'ok' };

      const entry = captureBeforeEdit();
      try {
        rig.session.updatePin(id, { name: trimmed });
      } catch (error) {
        const message = errorMessage(error);
        commitRig(
          { ...rig, warnings: [...rig.session.warnings] },
          message,
          false,
        );
        if (error instanceof NameConflictError) {
          return { status: 'conflict', message };
        }
        return { status: 'invalid', message };
      }
      commitEdit(entry);
      commitRig(
        { ...rig, warnings: [...rig.session.warnings] },
        `Renamed ${pin.name} to ${trimmed}.`,
        true,
      );
      return { status: 'ok' };
    },

    setPinStrength(id, strength) {
      const rig = activeRig(state);
      if (rig === null) return;
      const pin = rig.session.pins.find((candidate) => candidate.id === id);
      if (pin === undefined) return;
      const clamped = Math.min(1, Math.max(0, strength));
      if (!Number.isFinite(clamped) || clamped === pin.strength) return;
      const selection = rig.selectedPinIds.includes(id)
        ? { selectedPinId: rig.selectedPinId, selectedPinIds: rig.selectedPinIds }
        : { selectedPinId: id, selectedPinIds: [id] };

      const entry = captureBeforeEdit();
      rig.session.updatePin(id, { strength: clamped });
      commitEdit(entry);
      publishPinEdit(
        rig,
        selection.selectedPinId,
        `${pin.name} strength ${clamped.toFixed(2)}.`,
        true,
        selection.selectedPinIds,
      );
    },

    nudgeSelectedPin(dx, dy) {
      const rig = activeRig(state);
      if (rig === null) return;
      const positions: Record<string, [number, number]> = {};
      for (const pin of rig.session.pins) {
        if (pin.fixed || !rig.selectedPinIds.includes(pin.id)) continue;
        positions[pin.id] = [pin.position.x + dx, pin.position.y + dy];
      }
      if (Object.keys(positions).length === 0) return;
      store.movePins(positions);
    },

    resetPose() {
      const rig = activeRig(state);
      if (rig === null) return;
      if (!pinPoseChanged(rig.session.pins)) {
        commitRig(
          { ...rig, warnings: [...rig.session.warnings] },
          'Pose is already at rest.',
          false,
        );
        return;
      }
      cancelScheduledPreview();
      const entry = captureBeforeEdit();
      rig.session.resetPose();
      commitEdit(entry);
      commitRig(
        {
          ...rig,
          field: null,
          previewPaths: restPreviewPaths(rig),
          solveMs: null,
          previewMs: null,
          posed: false,
          warnings: [...rig.session.warnings],
        },
        'Pose reset. Original artwork restored.',
        true,
      );
    },

    async updateMeshOptions(patch) {
      const rig = activeRig(state);
      if (rig === null || state.busy !== null) return;
      const currentOptions = rig.session.mesh.generator.options;
      const unchanged = Object.entries(patch).every(
        ([key, value]) => currentOptions[key as keyof typeof currentOptions] === value,
      );
      if (unchanged) return;

      const entry = captureBeforeEdit();
      cancelScheduledPreview();
      setState(
        withHistory({
          ...state,
          busy: 'Rebuilding mesh…',
          statusMessage: 'Rebuilding mesh from the parsed source…',
        }),
      );
      // Let the busy state paint before the synchronous mesh pipeline runs.
      await nextPaint();
      if (activeRig(state) !== rig) return;

      const meshStart = now();
      try {
        rig.session.rebuildMesh(patch);
        const meshBuildMs = now() - meshStart;
        commitEdit(entry);

        const rendered = renderPose(rig);
        if (rendered.error !== null) {
          appendOperationWarning(
            'mesh-solve-failed',
            `Mesh rebuilt, but the pose could not be re-solved: ${rendered.error}`,
          );
        }
        commitRig(
          {
            ...applyRenderedPose(rig, rendered),
            meshBuildMs,
          },
          `Mesh rebuilt in ${meshBuildMs.toFixed(0)} ms. ${
            rendered.error === null
              ? `${rig.session.pins.length} pin${rig.session.pins.length === 1 ? '' : 's'} preserved.`
              : 'The previous pose could not be re-solved; the mesh and pins were kept.'
          }`,
          true,
        );
      } catch (error) {
        commitRig(
          { ...rig, warnings: [...rig.session.warnings] },
          `Mesh change aborted: ${errorMessage(error)}`,
          false,
        );
      }
    },

    updateSolverOptions(patch) {
      const rig = activeRig(state);
      if (rig === null) return;
      const current = rig.session.solver;
      const next = { ...current, ...patch };
      if (
        next.maxIterations === current.maxIterations &&
        next.tolerance === current.tolerance &&
        next.weights === current.weights &&
        next.influence === current.influence &&
        next.influenceRadius === current.influenceRadius
      ) {
        return;
      }

      const entry = captureBeforeEdit();
      try {
        rig.session.setSolverOptions(patch);
        commitEdit(entry);
        const rendered = renderPose(rig);
        if (rendered.error !== null) {
          appendOperationWarning(
            'solver-failed',
            `Solver changed, but the pose could not be re-solved: ${rendered.error}`,
          );
        }
        const solver = rig.session.solver;
        commitRig(
          applyRenderedPose(rig, rendered),
          `Solver ARAP · ${solver.maxIterations} iteration${
            solver.maxIterations === 1 ? '' : 's'
          }.`,
          true,
        );
      } catch (error) {
        commitRig(
          { ...rig, warnings: [...rig.session.warnings] },
          `Solver change rejected: ${errorMessage(error)}`,
          false,
        );
      }
    },

    undo() {
      if (state.busy !== null) return;
      const entry = undoStack.pop();
      if (entry === undefined) return;
      const current = captureEntry();
      if (current !== null) redoStack.push(current);
      applyHistoryEntry(entry, 'Undo');
    },

    redo() {
      if (state.busy !== null) return;
      const entry = redoStack.pop();
      if (entry === undefined) return;
      const current = captureEntry();
      if (current !== null) undoStack.push(current);
      applyHistoryEntry(entry, 'Redo');
    },

    flushPreview() {
      flushPreviewNow();
    },

    animationAddFrame() {
      if (
        state.layers.length === 0 ||
        state.layers.some((layer) => !layerIsReady(layer))
      ) {
        return;
      }
      const pose = captureFramePose(projectFromState(state));
      const frames = [...state.animation.frames];
      const insertAt =
        state.animation.activeIndex < 0 ? 0 : state.animation.activeIndex + 1;
      const added: AnimationFrame = { id: nextFrameId(frames), pose };
      frames.splice(insertAt, 0, added);
      clearPlaybackTimer();
      setState({
        ...state,
        animation: {
          ...state.animation,
          frames,
          activeIndex: insertAt,
          playing: false,
        },
      });
      scheduleFramePrefetch(added);
    },

    animationDuplicateFrame() {
      const source = state.animation.frames[state.animation.activeIndex];
      if (source === undefined) return;
      // Duplicate the displayed pose, not the stored snapshot: the active frame
      // can have uncommitted pin edits. Fall back to the snapshot when layers
      // are not ready to be captured.
      const pose =
        state.layers.length > 0 && state.layers.every(layerIsReady)
          ? captureFramePose(projectFromState(state))
          : cloneFramePose(source.pose);
      const frames = [...state.animation.frames];
      const insertAt = state.animation.activeIndex + 1;
      const added: AnimationFrame = {
        id: nextFrameId(frames),
        pose,
      };
      frames.splice(insertAt, 0, added);
      clearPlaybackTimer();
      setState({
        ...state,
        animation: {
          ...state.animation,
          frames,
          activeIndex: insertAt,
          playing: false,
        },
      });
      scheduleFramePrefetch(added);
    },

    animationDeleteFrame(index) {
      const frames = state.animation.frames;
      if (index < 0 || index >= frames.length) return;
      const deleted = frames[index];
      if (deleted !== undefined) deleteFrameRenderEntries(deleted.id);
      const remaining = frames.filter((_, frameIndex) => frameIndex !== index);
      let activeIndex = state.animation.activeIndex;
      if (remaining.length === 0) {
        activeIndex = -1;
      } else if (index === activeIndex) {
        activeIndex = Math.min(index, remaining.length - 1);
      } else if (index < activeIndex) {
        activeIndex -= 1;
      }
      clearPlaybackTimer();
      setState({
        ...state,
        animation: {
          ...state.animation,
          frames: remaining,
          activeIndex,
          playing: false,
        },
      });
    },

    animationSelectFrame(index) {
      if (transaction !== null || state.busy !== null) return;
      if (index < 0 || index >= state.animation.frames.length) return;
      clearPlaybackTimer();
      applyFrameIndex(index, false);
    },

    animationStep(delta) {
      const frames = state.animation.frames;
      if (frames.length === 0) return;
      const next = Math.min(
        Math.max(state.animation.activeIndex + delta, 0),
        frames.length - 1,
      );
      store.animationSelectFrame(next);
    },

    animationSetFps(fps) {
      if (!Number.isFinite(fps)) return;
      const clamped = Math.min(60, Math.max(1, fps));
      if (clamped === state.animation.fps) return;
      setState({
        ...state,
        animation: { ...state.animation, fps: clamped },
      });
    },

    animationSetLoop(loop) {
      if (loop === state.animation.loop) return;
      setState({
        ...state,
        animation: { ...state.animation, loop },
      });
    },

    animationSetPropagate(propagate) {
      if (propagate === state.animation.propagateEdits) return;
      setState({
        ...state,
        animation: { ...state.animation, propagateEdits: propagate },
      });
    },

    animationTogglePlay() {
      if (state.animation.playing) {
        pausePlayback();
        return;
      }
      const frames = state.animation.frames;
      if (frames.length === 0 || state.busy !== null || transaction !== null) {
        return;
      }
      if (state.animation.activeIndex >= frames.length - 1) {
        if (!applyFrameIndex(0, frames.length > 1)) {
          pausePlayback();
          return;
        }
        if (frames.length > 1) schedulePlaybackTick();
        return;
      }
      setState({
        ...state,
        animation: { ...state.animation, playing: true },
      });
      schedulePlaybackTick();
    },

    animationPause() {
      pausePlayback();
    },

    animationGhostPose() {
      return ghostPoseFor(
        state.animation.frames,
        state.animation.activeIndex,
      );
    },

    animationGhostPaths() {
      const previous = state.animation.frames[state.animation.activeIndex - 1];
      if (previous === undefined) return null;
      const result: Record<string, (string | null)[]> = {};
      for (const layer of state.layers) {
        if (!layerIsReady(layer)) continue;
        const cached = cachedFrameRender(previous, layer);
        if (cached !== null) {
          result[layer.id] = cached.rendered.previewPaths;
          continue;
        }
        result[layer.id] = renderFrameOffline(previous, layer).rendered.previewPaths;
      }
      return result;
    },

    async animationExportFrames() {
      if (state.animation.frames.length === 0) {
        store.notify('Add a frame before exporting.');
        return;
      }

      const notReady = notReadyMessage('Export');
      if (notReady !== null) {
        appendOperationWarning('export-failed', notReady, 'error');
        setState(
          withHistory({
            ...state,
            statusMessage: notReady,
            errorMessage: notReady,
            warnings: allWarnings(),
          }),
        );
        return;
      }

      try {
        const project = projectFromState(state);
        const entries = buildFrameEntries(project, state.animation.frames);
        // One ZIP entry per frame; `buildFrameEntries` already restored the pose.
        const zipBytes = zipSync(
          Object.fromEntries(
            entries.map((entry) => [entry.name, strToU8(entry.svg)]),
          ),
        );
        const zipName = animationFramesZipFileName(state);
        downloadBlob(zipName, zipBytes, 'application/zip');
        setState(
          withHistory({
            ...state,
            statusMessage: `Exported ${entries.length} frames to ${zipName}.`,
            errorMessage: null,
            warnings: allWarnings(),
          }),
        );
      } catch (error) {
        const message = `Export failed: ${errorMessage(error)}`;
        appendOperationWarning('export-failed', message, 'error');
        setState(
          withHistory({
            ...state,
            statusMessage: message,
            errorMessage: message,
            warnings: allWarnings(),
          }),
        );
      }
    },

    exportSvg() {
      const notReady = notReadyMessage('Export');
      if (notReady !== null) {
        appendOperationWarning('export-failed', notReady, 'error');
        setState(
          withHistory({
            ...state,
            statusMessage: notReady,
            errorMessage: notReady,
            warnings: allWarnings(),
          }),
        );
        return;
      }

      try {
        // WYSIWYG: export exactly the current pose of every visible layer.
        const project = projectFromState(state);
        const result = exportProjectSVG(project);
        const fileName = exportedSvgFileName(state);
        const bytes = downloadSvgText(fileName, result.svg);

        if (result.warnings.length > 0) {
          operationWarnings = mergeEditorWarnings(
            operationWarnings,
            toEditorWarnings('session', result.warnings),
          );
        }

        const size = bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} kB`;
        setState(
          withHistory({
            ...state,
            statusMessage: `Exported ${fileName} (${size}).`,
            errorMessage: null,
            warnings: allWarnings(),
          }),
        );
      } catch (error) {
        const message = `Export failed: ${errorMessage(error)}`;
        appendOperationWarning('export-failed', message, 'error');
        setState(
          withHistory({
            ...state,
            statusMessage: message,
            errorMessage: message,
            warnings: allWarnings(),
          }),
        );
      }
    },
  };

  return store;
}
