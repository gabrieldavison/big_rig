import {
  createSessionFromParsed,
  exportSvg as exportSvgDocument,
  GroupNotFoundError,
  InvalidNameError,
  NameConflictError,
  RigSourceMismatchError,
  type DeformationField,
  type MeshData,
  type MeshOptions,
  type ParsedSvg,
  type PathElementRecord,
  type Pin,
  type PinGroup,
  type RigSession,
  type SessionSnapshot,
  type SolverOptions,
  type ViewBox,
  type Warning,
} from '@big-rig/core';
import { deformedPathData, PREVIEW_CURVE_TOLERANCE } from '@big-rig/view';

import type { ViewBoxDecision } from '../import/viewBox';
import { downloadRigText } from '../export/downloadRig';
import { downloadSvgText } from '../export/downloadSvg';
import {
  prepareRigLoad,
  rigFileNameFor,
  type PreparedRigLoad,
  type RigLoadInput,
} from '../import/rigIO';
import {
  mergeEditorWarnings,
  toEditorWarnings,
  type EditorWarning,
} from './editorWarnings';
import { viewportEquals, type ViewportState } from './viewport';

export { mergeEditorWarnings, toEditorWarnings } from './editorWarnings';
export type { EditorWarning, WarningSource } from './editorWarnings';

/** Tools exposed in the shell. */
export type EditorTool = 'select' | 'add-pin' | 'pan';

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

export interface EditorState {
  tool: EditorTool;
  meshVisible: boolean;
  phase: ImportPhase;
  statusMessage: string;
  errorMessage: string | null;
  artwork: ImportedArtwork | null;
  /** Active rig session and live preview state (task 12). */
  rig: RigEditorState | null;
  warnings: EditorWarning[];
  viewport: ViewportState;
  /** True after any rig edit or undo/redo; cleared only by save, load, or import. */
  dirty: boolean;
  /** Non-null while a synchronous mesh operation is running. */
  busy: string | null;
  canUndo: boolean;
  canRedo: boolean;
  /** When true, Save Rig embeds the canonical sanitized source in the rig JSON. */
  embedSource: boolean;
  /** Identity of the rig file most recently loaded or saved, for the status bar. */
  rigFile: RigFileInfo | null;
  /** Non-null while a source-hash mismatch awaits explicit confirmation. */
  pendingLoad: PendingRigLoad | null;
}

/** How a loaded/saved rig relates to its source SVG. */
export interface RigFileInfo {
  fileName: string;
  mode: 'paired' | 'embedded';
  hashStatus: 'match' | 'mismatch';
}

/** Source-identity mismatch that needs the user's explicit confirmation. */
export interface PendingRigLoad {
  rigFileName: string;
  sourceFileName: string;
  expectedHash: string;
  actualHash: string;
  message: string;
}

export interface EditorStore {
  getState(): EditorState;
  subscribe(listener: () => void): () => void;
  setTool(tool: EditorTool): void;
  setMeshVisible(visible: boolean): void;
  toggleMesh(): void;
  beginImport(fileName: string): void;
  completeImport(artwork: ImportedArtwork, warnings: EditorWarning[]): void;
  failImport(message: string, warnings?: EditorWarning[]): void;
  /** Report a non-import failure (load/save selection) without touching the document. */
  reportError(message: string, code?: string): void;
  /** Set a non-error status message (for example, a cancelled prompt). */
  notify(message: string): void;
  dismissError(): void;
  dismissWarning(id: string): void;
  setViewport(viewport: ViewportState): void;
  /** Toggle whether Save Rig embeds the canonical sanitized SVG. */
  setEmbedSource(embed: boolean): void;
  /**
   * Download the current session as a versioned `big-rig` v1 JSON file.
   * Resolves `true` only when the download was started; saving adds no history.
   */
  saveRig(): Promise<boolean>;
  /**
   * Validate and apply a rig JSON plus optional paired SVG. Resolves `'mismatch'`
   * when the source hash differs and `state.pendingLoad` awaits confirmation.
   * Failures leave the current document untouched.
   */
  loadRig(input: RigLoadInput): Promise<RigLoadOutcome>;
  /** Apply the pending load after the user confirmed a source mismatch. */
  confirmLoad(): Promise<RigLoadOutcome>;
  /** Discard a pending mismatch; the current document stays untouched. */
  cancelLoad(): void;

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
}

/** Result of a load attempt. */
export type RigLoadOutcome = 'loaded' | 'mismatch' | 'failed';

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

export const initialEditorState: EditorState = {
  tool: 'select',
  meshVisible: true,
  phase: 'empty',
  statusMessage: 'Ready. Import an SVG to begin.',
  errorMessage: null,
  artwork: null,
  rig: null,
  warnings: [],
  viewport: DEFAULT_VIEWPORT,
  dirty: false,
  busy: null,
  canUndo: false,
  canRedo: false,
  embedSource: false,
  rigFile: null,
  pendingLoad: null,
};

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

/** Deterministic download name derived from the imported source file. */
function exportedSvgFileName(sourceFileName: string): string {
  const base = sourceFileName.replace(/\.svg$/i, '').trim();
  return `${base === '' ? 'artwork' : base}-deformed.svg`;
}

function formatBytes(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} kB`;
}

interface HistoryEntry {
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
  /** Import warnings are kept separate so a solve refresh never drops them. */
  let importWarnings: EditorWarning[] = [];
  /** Warnings raised by editor-level operations (history solve, aborted solves). */
  let operationWarnings: EditorWarning[] = [];
  let operationWarningSequence = 0;
  const dismissedWarningKeys = new Set<string>();
  let previewFrame: number | null = null;
  let undoStack: HistoryEntry[] = [];
  let redoStack: HistoryEntry[] = [];
  let transaction: PendingTransaction | null = null;
  /** Input kept only while a source-hash mismatch awaits confirmation. */
  let pendingLoadInput: RigLoadInput | null = null;

  const setState = (next: EditorState): void => {
    state = next;
    for (const listener of listeners) listener();
  };

  const withHistory = (next: EditorState): EditorState => ({
    ...next,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
  });

  const allWarnings = (rig: RigEditorState | null): EditorWarning[] => {
    const sessionWarnings =
      rig === null
        ? []
        : toEditorWarnings('session', coalesceSolverWarnings(rig.warnings));
    return mergeEditorWarnings(importWarnings, operationWarnings, sessionWarnings).filter(
      (warning) => !dismissedWarningKeys.has(warningKey(warning)),
    );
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

  const commitRig = (
    rig: RigEditorState,
    statusMessage?: string,
    markDirty = false,
  ): void => {
    const nextRig: RigEditorState = { ...rig, revision: rig.revision + 1 };
    setState(
      withHistory({
        ...state,
        rig: nextRig,
        warnings: allWarnings(nextRig),
        busy: null,
        dirty: markDirty ? true : state.dirty,
        ...(statusMessage === undefined ? {} : { statusMessage }),
      }),
    );
  };

  const captureEntry = (): HistoryEntry | null => {
    const rig = state.rig;
    if (rig === null) return null;
    return {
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
    const rig = state.rig;
    if (rig === null || transaction !== null) return false;
    transaction = {
      kind,
      entry: {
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
  const renderPose = (rig: RigEditorState, converge = false): RenderedPose => {
    const fullConvergence = converge || transaction?.kind === 'strength';
    const interactive = !fullConvergence && transaction?.kind === 'pose';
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
      const previewPaths = previewPathsFor(rig.parsed, field, transaction !== null);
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
  ): RigEditorState => ({
    ...rig,
    field: rendered.field,
    previewPaths: rendered.previewPaths,
    solveMs: rendered.solveMs,
    previewMs: rendered.previewMs,
    posed: rendered.posed,
    warnings: [...rig.session.warnings],
  });

  const flushPreviewNow = (
    statusMessage?: string,
    markDirty = false,
    converge = false,
  ): void => {
    cancelScheduledPreview();
    if (state.busy !== null) return;
    const rig = state.rig;
    if (rig === null) return;

    const rendered = renderPose(rig, converge);
    if (rendered.error !== null) {
      appendOperationWarning('solver-failed', `Solve failed: ${rendered.error}`);
    }
    commitRig(applyRenderedPose(rig, rendered), statusMessage, markDirty);
  };

  /** One pending rAF at most: rapid pointer moves collapse to the latest pose. */
  const schedulePreview = (): void => {
    if (state.rig === null || state.busy !== null || previewFrame !== null) return;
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
    const rig = state.rig;
    if (rig === null || rig.selectedPinId === null) return null;
    return rig.session.pins.find((pin) => pin.id === rig.selectedPinId) ?? null;
  };

  const selectPinInState = (id: string): RigEditorState | null => {
    const rig = state.rig;
    if (rig === null) return null;
    if (!rig.session.pins.some((pin) => pin.id === id)) return null;
    if (rig.selectedPinId === id && sameSelection(rig.selectedPinIds, [id])) return rig;
    const next = { ...rig, selectedPinId: id, selectedPinIds: [id] };
    commitRig(next, undefined, false);
    return state.rig;
  };

  const applyHistoryEntry = (entry: HistoryEntry, label: string): void => {
    const rig = state.rig;
    if (rig === null) return;
    cancelScheduledPreview();
    rig.session.restore(entry.snapshot);

    const selection = restoredSelection(rig, entry);

    // Undo/redo restores a saved pose and should land on the fully converged
    // version, now warm-started from the restored mesh/pose when possible.
    const rendered = renderPose(rig, true);
    if (rendered.error !== null) {
      appendOperationWarning('history-solve-failed', `Solve failed after ${label.toLowerCase()}: ${rendered.error}`);
    }
    commitRig(
      {
        ...applyRenderedPose(rig, rendered),
        ...selection,
      },
      label,
      true,
    );
  };

  const reportLoadFailure = (error: unknown): void => {
    pendingLoadInput = null;
    const message = `Load failed: ${errorMessage(error)}`;
    appendOperationWarning('rig-load-failed', message, 'error');
    setState(
      withHistory({
        ...state,
        statusMessage: message,
        errorMessage: message,
        pendingLoad: null,
        warnings: allWarnings(state.rig),
      }),
    );
  };

  /**
   * Replace the live document with a validated rig.
   *
   * The stored mesh is reused (never regenerated), pins/poses/solver settings are
   * restored from the rig, the coordinate space comes from the rig's recorded
   * viewBox, and the undo/redo stacks are cleared so history cannot resurrect the
   * pre-load document. Warnings, selection, and the viewport are reset.
   */
  const applyPreparedLoad = (prepared: PreparedRigLoad): void => {
    cancelScheduledPreview();
    transaction = null;
    undoStack = [];
    redoStack = [];
    importWarnings = [];
    operationWarnings = [];
    dismissedWarningKeys.clear();

    const session = prepared.session;
    const rig: RigEditorState = {
      session,
      parsed: prepared.artwork.parsed,
      pathRecords: prepared.artwork.parsed.paths,
      pathOrdinals: prepared.artwork.pathOrdinals,
      field: null,
      selectedPinId: null,
      selectedPinIds: [],
      previewPaths: prepared.artwork.parsed.paths.map(() => null),
      solveMs: null,
      previewMs: null,
      posed: false,
      warnings: [...session.warnings],
      meshBuildMs: null,
      revision: 0,
    };

    // Loading a saved rig is latency-tolerant and should reproduce the stored
    // fully converged pose, so it uses the explicit full-convergence solve.
    const rendered = renderPose(rig, true);
    if (rendered.error !== null) {
      appendOperationWarning(
        'load-solve-failed',
        `The rig loaded, but its saved pose could not be re-solved: ${rendered.error}`,
      );
    }
    const nextRig = applyRenderedPose(rig, rendered);
    const viewBox = prepared.artwork.workingViewBox;
    const mode = prepared.mode === 'embedded' ? 'embedded source' : 'paired source';
    const hashNote =
      prepared.hashStatus === 'mismatch' ? ', source hash mismatch confirmed' : '';

    setState(
      withHistory({
        ...state,
        phase: 'ready',
        statusMessage: `Loaded ${prepared.rigFileName} (${mode}${hashNote}).`,
        errorMessage: null,
        artwork: prepared.artwork,
        rig: nextRig,
        warnings: allWarnings(nextRig),
        viewport: {
          zoom: 1,
          centerX: viewBox.x + viewBox.width / 2,
          centerY: viewBox.y + viewBox.height / 2,
          fitted: true,
        },
        dirty: false,
        busy: null,
        rigFile: {
          fileName: prepared.rigFileName,
          mode: prepared.mode,
          hashStatus: prepared.hashStatus,
        },
        pendingLoad: null,
      }),
    );
  };

  const store: EditorStore = {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setTool(tool) {
      if (state.tool === tool) return;
      setState({ ...state, tool });
    },
    setMeshVisible(visible) {
      if (state.meshVisible === visible) return;
      setState({ ...state, meshVisible: visible });
    },
    toggleMesh() {
      setState({ ...state, meshVisible: !state.meshVisible });
    },
    beginImport(fileName) {
      cancelScheduledPreview();
      transaction = null;
      pendingLoadInput = null;
      undoStack = [];
      redoStack = [];
      importWarnings = [];
      operationWarnings = [];
      dismissedWarningKeys.clear();
      setState(
        withHistory({
          ...state,
          phase: 'loading',
          statusMessage: `Importing ${fileName}…`,
          errorMessage: null,
          artwork: null,
          rig: null,
          warnings: [],
          dirty: false,
          busy: null,
          rigFile: null,
          pendingLoad: null,
        }),
      );
    },
    completeImport(artwork, warnings) {
      cancelScheduledPreview();
      transaction = null;
      pendingLoadInput = null;
      undoStack = [];
      redoStack = [];
      importWarnings = warnings;
      operationWarnings = [];
      dismissedWarningKeys.clear();

      let rig: RigEditorState;
      try {
        const session = createSessionFromParsed(artwork.parsed, {
          mesh: artwork.mesh,
          meshSource: artwork.meshSource,
        });
        rig = {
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
          meshBuildMs: artwork.timings.meshMs,
          revision: 0,
        };
      } catch (error) {
        setState(
          withHistory({
            ...state,
            phase: 'error',
            statusMessage: 'Import failed',
            errorMessage: errorMessage(error),
            artwork: null,
            rig: null,
            warnings: allWarnings(null),
            dirty: false,
            busy: null,
            rigFile: null,
            pendingLoad: null,
          }),
        );
        return;
      }

      const viewBox = artwork.workingViewBox;
      const viewport: ViewportState = {
        zoom: 1,
        centerX: viewBox.x + viewBox.width / 2,
        centerY: viewBox.y + viewBox.height / 2,
        fitted: true,
      };
      setState(
        withHistory({
          ...state,
          phase: 'ready',
          statusMessage: `Imported ${artwork.fileName}`,
          errorMessage: null,
          artwork,
          rig,
          warnings: allWarnings(rig),
          viewport,
          dirty: false,
          busy: null,
          rigFile: null,
          pendingLoad: null,
        }),
      );
    },
    failImport(message, warnings = []) {
      cancelScheduledPreview();
      transaction = null;
      pendingLoadInput = null;
      undoStack = [];
      redoStack = [];
      importWarnings = warnings;
      operationWarnings = [];
      setState(
        withHistory({
          ...state,
          phase: 'error',
          statusMessage: 'Import failed',
          errorMessage: message,
          artwork: null,
          rig: null,
          warnings: allWarnings(null),
          dirty: false,
          busy: null,
          rigFile: null,
          pendingLoad: null,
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
          pendingLoad: null,
          warnings: allWarnings(state.rig),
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
    setEmbedSource(embed) {
      if (state.embedSource === embed) return;
      setState({ ...state, embedSource: embed });
    },

    async saveRig() {
      const rig = state.rig;
      const artwork = state.artwork;
      if (rig === null || artwork === null) {
        const message = 'Save failed: import an SVG before saving a rig.';
        appendOperationWarning('rig-save-failed', message, 'error');
        setState(
          withHistory({
            ...state,
            statusMessage: message,
            errorMessage: message,
            warnings: allWarnings(state.rig),
          }),
        );
        return false;
      }

      const embedSource = state.embedSource;
      const fileName = rigFileNameFor(artwork.fileName);
      const viewBox = artwork.workingViewBox;

      try {
        const document = await rig.session.serializeRig({
          embedSource,
          fileName: artwork.fileName,
          viewBox: [viewBox.x, viewBox.y, viewBox.width, viewBox.height],
        });
        const json = `${JSON.stringify(document, null, 2)}\n`;
        const bytes = downloadRigText(fileName, json);

        // A concurrent import/load replaced the document while hashing; do not
        // clear the new document's dirty flag with a stale save result.
        if (state.rig !== rig) return false;

        setState(
          withHistory({
            ...state,
            statusMessage: `Saved ${fileName} (${formatBytes(bytes)}, ${
              embedSource ? 'embedded source' : 'paired source'
            }).`,
            errorMessage: null,
            dirty: false,
            warnings: allWarnings(state.rig),
            rigFile: {
              fileName,
              mode: embedSource ? 'embedded' : 'paired',
              hashStatus: 'match',
            },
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
            warnings: allWarnings(state.rig),
          }),
        );
        return false;
      }
    },

    async loadRig(input) {
      // Paired input is preflighted with `allowSourceMismatch: false` so a
      // mismatch needs explicit confirmation. An embedded-only rig has no
      // separate file to compare against, so it loads with a warning instead.
      const allowSourceMismatch = input.svg === undefined;
      try {
        const prepared = await prepareRigLoad(input, allowSourceMismatch);
        applyPreparedLoad(prepared);
        return 'loaded';
      } catch (error) {
        if (error instanceof RigSourceMismatchError) {
          pendingLoadInput = input;
          setState(
            withHistory({
              ...state,
              statusMessage:
                'Source SVG does not match this rig. Confirm to load anyway, or cancel to keep the current document.',
              errorMessage: null,
              warnings: allWarnings(state.rig),
              pendingLoad: {
                rigFileName: input.rig.fileName,
                sourceFileName: input.svg?.fileName ?? '',
                expectedHash: error.expected,
                actualHash: error.actual,
                message: error.message,
              },
            }),
          );
          return 'mismatch';
        }
        reportLoadFailure(error);
        return 'failed';
      }
    },

    async confirmLoad() {
      const input = pendingLoadInput;
      if (input === null) return 'failed';
      pendingLoadInput = null;
      try {
        const prepared = await prepareRigLoad(input, true);
        applyPreparedLoad(prepared);
        return 'loaded';
      } catch (error) {
        reportLoadFailure(error);
        return 'failed';
      }
    },

    cancelLoad() {
      if (pendingLoadInput === null && state.pendingLoad === null) return;
      pendingLoadInput = null;
      setState(
        withHistory({
          ...state,
          statusMessage: 'Load cancelled. The current document is unchanged.',
          pendingLoad: null,
          warnings: allWarnings(state.rig),
        }),
      );
    },

    selectPin(id) {
      const rig = state.rig;
      if (rig === null) return;
      if (id !== null && !rig.session.pins.some((pin) => pin.id === id)) return;
      applySelection(rig, id === null ? [] : [id]);
    },

    selectPins(ids) {
      const rig = state.rig;
      if (rig === null) return;
      applySelection(rig, ids);
    },

    togglePinSelection(id) {
      const rig = state.rig;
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
      const rig = state.rig;
      if (rig === null) return;
      if (!rig.session.pins.some((pin) => pin.id === id)) return;
      // Pointer-down already set the selection. Capture the current primary so
      // dragging a secondary pin cannot silently re-primary the group.
      beginTransaction('pose');
    },

    endPinDrag() {
      endTransaction();
      // Pointer-up must publish the export tolerance, even if a looser
      // drag-time frame is still pending.
      const rig = state.rig;
      if (rig !== null && pinPoseChanged(rig.session.pins)) flushPreviewNow();
    },

    cancelPinDrag() {
      const pending = transaction;
      if (pending === null) return;
      transaction = null;
      const rig = state.rig;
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
      const rig = state.rig;
      if (rig !== null && pinPoseChanged(rig.session.pins)) {
        flushPreviewNow(undefined, false, true);
      }
    },

    addPinAt(x, y) {
      const rig = state.rig;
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
      const rig = state.rig;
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
      rig.session.setPinPosition(id, x, y);
      commitEdit(entry);
      publishPinEdit(
        rig,
        selection.selectedPinId,
        undefined,
        true,
        selection.selectedPinIds,
      );
      return true;
    },

    movePins(positions) {
      const rig = state.rig;
      if (rig === null) return;
      const movable = Object.fromEntries(
        Object.entries(positions).filter(([id]) =>
          rig.session.pins.some((pin) => pin.id === id && !pin.fixed),
        ),
      );
      if (Object.keys(movable).length === 0) return;

      const entry = captureBeforeEdit();
      rig.session.setPins(movable);
      commitEdit(entry);
      publishPinEdit(rig, rig.selectedPinId, undefined, true);
    },

    setPinFixed(id, fixed) {
      const rig = state.rig;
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
      const rig = state.rig;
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

      const revision = state.rig?.revision;
      if (revision === undefined) return null;
      return { id, name, revision };
    },

    deleteSelectedPin() {
      const rig = state.rig;
      if (rig === null || rig.selectedPinId === null) return null;
      return store.deletePin(rig.selectedPinId);
    },

    createGroup(name) {
      const rig = state.rig;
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
      const rig = state.rig;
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
      const rig = state.rig;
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
      const rig = state.rig;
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
      const rig = state.rig;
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

      const revision = state.rig?.revision;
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
      const rig = state.rig;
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
      const rig = state.rig;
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
      const rig = state.rig;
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
      const rig = state.rig;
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
      const rig = state.rig;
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
      if (state.rig !== rig) return;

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
      const rig = state.rig;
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

    exportSvg() {
      const rig = state.rig;
      if (rig === null || state.artwork === null) {
        const message = 'Export failed: import an SVG before exporting.';
        appendOperationWarning('export-failed', message, 'error');
        setState(
          withHistory({
            ...state,
            statusMessage: message,
            errorMessage: message,
            warnings: allWarnings(state.rig),
          }),
        );
        return;
      }

      try {
        // WYSIWYG export: serialize exactly the pose that is on screen. A
        // caller that wants a refined pose asks the solver explicitly first;
        // exporting never replaces the visible field behind the user's back.
        const field = rig.session.getDeformationField();
        const result = exportSvgDocument(rig.parsed, field);
        const fileName = exportedSvgFileName(state.artwork.fileName);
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
            warnings: allWarnings(state.rig),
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
            warnings: allWarnings(state.rig),
          }),
        );
      }
    },
  };

  return store;
}
