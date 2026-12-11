import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';

import type { PinGroup } from '@big-rig/core';

import { connectBridge, resolveBridgeUrl, type BridgeClient } from './bridge/client';
import { AppHeader } from './components/AppHeader';
import { ArtboardPane } from './components/ArtboardPane';
import { Dialog } from './components/Dialog';
import { CreateGroupDialog, DeleteGroupDialog } from './components/GroupDialogs';
import { DeleteLayerDialog } from './components/LayersPanel';
import { Inspector, type InspectorTabId } from './components/Inspector';
import { ShortcutHelpDialog } from './components/ShortcutHelpDialog';
import { StatusBar } from './components/StatusBar';
import { Toast } from './components/Toast';
import { describeImportError, importSvgFile } from './import/importSvg';
import { readProjectFile, type ProjectFileInput } from './import/rigIO';
import {
  activeArtwork,
  activeLayer,
  activeRig,
  createEditorStore,
} from './state/editorState';
import { useEditorStore } from './state/useEditorStore';
import { zoomBy, type ViewportState } from './state/viewport';

function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      window.setTimeout(resolve, 0);
    });
  });
}

function hasFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes('Files') ?? false;
}

function isEditingField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest('input, textarea, select, [contenteditable="true"]') !== null
  );
}

/** A file action deferred until the unsaved-changes prompt is answered. */
type PendingFileAction =
  | { kind: 'import'; file: File }
  | { kind: 'load'; input: ProjectFileInput };

/** Local undo toast: the deletion revision and the document it belongs to. */
type DeleteToastState =
  | {
      kind: 'pin';
      name: string;
      revision: number;
      layerId: string;
    }
  | {
      kind: 'group';
      name: string;
      memberCount: number;
      deletedPins: boolean;
      revision: number;
      layerId: string;
    };

function pointCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'point' : 'points'}`;
}

export function App() {
  const [store] = useState(() => createEditorStore());
  const state = useEditorStore(store);
  const layer = activeLayer(state);
  const artwork = activeArtwork(state);
  const rig = activeRig(state);
  const phase = layer?.phase ?? 'empty';
  const canUseProject =
    state.layers.length > 0 && state.layers.every((entry) => entry.rig !== null);
  const selectedPin =
    rig === null
      ? null
      : (rig.session.pins.find((pin) => pin.id === rig.selectedPinId) ?? null);
  const selectedPinCount = rig?.selectedPinIds.length ?? 0;
  // The ghost reuses the previous frame's cached render; it is recomputed only
  // when the timeline, layer set, or a layer revision changes, not on every
  // pin-drag state update.
  const ghostLayerKey = state.layers
    .map((layer) => `${layer.id}:${layer.rig?.revision ?? 0}`)
    .join('|');
  const ghostPaths = useMemo(() => {
    return store.animationGhostPaths();
    // Dependencies intentionally exclude the whole state: only the timeline and
    // layer revisions should trigger a re-solve, not every pin-drag render.
  }, [store, state.animation.frames, state.animation.activeIndex, ghostLayerKey]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const rigFileInputRef = useRef<HTMLInputElement>(null);
  const importTokenRef = useRef(0);
  const bridgeRef = useRef<BridgeClient | null>(null);
  const addLayerFromPanelRef = useRef(false);
  const previousUiHiddenRef = useRef(state.uiHidden);
  const [dragActive, setDragActive] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingFileAction | null>(null);
  const [promptBusy, setPromptBusy] = useState(false);
  // Inspector UI state is local, not persisted (plan §4.2).
  const [inspectorTab, setInspectorTab] = useState<InspectorTabId>('pins');
  // Default open at every supported width, including 1024px (decision D5).
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  const [editingPinId, setEditingPinId] = useState<string | null>(null);
  const [renameRequest, setRenameRequest] = useState(0);
  const [editingLayerId, setEditingLayerId] = useState<string | null>(null);
  const [layerRenameRequest, setLayerRenameRequest] = useState(0);
  const [pendingLayerDelete, setPendingLayerDelete] = useState<string | null>(null);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [pendingGroupDelete, setPendingGroupDelete] = useState<PinGroup | null>(null);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupRenameRequest, setGroupRenameRequest] = useState(0);
  const [warningsFocusRequest, setWarningsFocusRequest] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);
  const [dragReadout, setDragReadout] = useState<{ x: number; y: number } | null>(null);
  const [deleteToast, setDeleteToast] = useState<DeleteToastState | null>(null);
  const helpButtonRef = useRef<HTMLButtonElement>(null);
  const detailsButtonRef = useRef<HTMLButtonElement>(null);
  const inspectorOpenButtonRef = useRef<HTMLButtonElement>(null);
  // The next collapse/expand transition moves focus deliberately; normal
  // renders and mount must not steal it.
  const inspectorFocusTargetRef = useRef<'open' | 'tab' | null>(null);

  useEffect(() => {
    const url = resolveBridgeUrl(
      window.location.search,
      import.meta.env as Record<string, unknown>,
    );
    if (url === null) {
      store.setBridgeStatus({ state: 'off' });
      return undefined;
    }
    const client = connectBridge({
      url,
      onCommands: (batch) => store.applyRemoteBatch(batch),
      getState: () => store.remoteState(),
      onStatus: (status) => store.setBridgeStatus(status),
    });
    bridgeRef.current = client;
    return () => {
      client.dispose();
      bridgeRef.current = null;
    };
  }, [store]);

  useEffect(() => {
    const client = bridgeRef.current;
    if (client === null) return undefined;
    const timer = window.setTimeout(() => client.pushState(), 100);
    return () => window.clearTimeout(timer);
  }, [state.layers, state.activeLayerId, state.dirty, state.warnings]);

  /**
   * Commit an active inline rename before the editor switches to another pin.
   * The input can unmount as soon as selection changes, so waiting for a native
   * blur would silently discard the draft.
   */
  const commitActiveRename = useCallback(() => {
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active.closest(
        '[data-testid^="pin-name-input-"], [data-testid^="group-name-input-"]',
      ) !== null
    ) {
      active.blur();
    }
  }, []);

  const selectPin = useCallback(
    (id: string | null) => {
      commitActiveRename();
      store.selectPin(id);
    },
    [commitActiveRename, store],
  );

  const selectPins = useCallback(
    (ids: readonly string[]) => {
      commitActiveRename();
      store.selectPins(ids);
    },
    [commitActiveRename, store],
  );

  const togglePinSelection = useCallback(
    (id: string) => {
      commitActiveRename();
      store.togglePinSelection(id);
    },
    [commitActiveRename, store],
  );

  const beginPinRename = useCallback(
    (id: string) => {
      store.selectPin(id);
      setInspectorTab('pins');
      setInspectorCollapsed(false);
      setEditingPinId(id);
      // A monotonic token re-focuses the inline field even while it is editing.
      setRenameRequest((value) => value + 1);
    },
    [store],
  );

  const collapseInspector = useCallback(() => {
    inspectorFocusTargetRef.current = 'open';
    setInspectorCollapsed(true);
  }, []);

  const openInspector = useCallback(() => {
    inspectorFocusTargetRef.current = 'tab';
    setInspectorCollapsed(false);
  }, []);

  // Collapsing hides the inspector (it stays mounted); expanding restores the
  // active tab. Run after the commit so the target is visible and focusable.
  useEffect(() => {
    const target = inspectorFocusTargetRef.current;
    if (target === null) return undefined;
    inspectorFocusTargetRef.current = null;
    const frame = requestAnimationFrame(() => {
      if (target === 'open') {
        inspectorOpenButtonRef.current?.focus();
        return;
      }
      const tabId = `${inspectorTab}-tab`;
      document.querySelector<HTMLElement>(`[data-testid="${tabId}"]`)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [inspectorCollapsed, inspectorTab]);

  const endPinRename = useCallback(() => {
    setEditingPinId(null);
  }, []);

  const selectGroup = useCallback(
    (group: PinGroup) => {
      commitActiveRename();
      store.selectPins(group.pinIds);
      const count = group.pinIds.length;
      store.notify(
        count === 0
          ? `Group “${group.name}” is empty.`
          : `Selected ${count} ${count === 1 ? 'pin' : 'pins'} in “${group.name}”.`,
      );
    },
    [commitActiveRename, store],
  );

  const beginGroupRename = useCallback((group: PinGroup) => {
    setInspectorTab('pins');
    setInspectorCollapsed(false);
    setEditingGroupId(group.id);
    setGroupRenameRequest((value) => value + 1);
  }, []);

  const endGroupRename = useCallback(() => {
    setEditingGroupId(null);
  }, []);

  const selectLayer = useCallback(
    (id: string) => {
      commitActiveRename();
      store.selectLayer(id);
    },
    [commitActiveRename, store],
  );

  const beginLayerRename = useCallback(
    (id: string) => {
      commitActiveRename();
      store.selectLayer(id);
      setInspectorTab('layers');
      setEditingLayerId(id);
      setLayerRenameRequest((value) => value + 1);
    },
    [commitActiveRename, store],
  );

  const endLayerRename = useCallback(() => {
    setEditingLayerId(null);
  }, []);

  const onAddLayer = useCallback(() => {
    addLayerFromPanelRef.current = true;
    setInspectorTab('layers');
    fileInputRef.current?.click();
  }, []);

  const confirmDeleteLayer = useCallback(() => {
    if (pendingLayerDelete === null) return;
    const removedActive =
      store.getState().activeLayerId === pendingLayerDelete;
    store.removeLayer(pendingLayerDelete);
    setEditingLayerId((current) =>
      current === pendingLayerDelete ? null : current,
    );
    setPendingLayerDelete(null);
    if (removedActive) setDeleteToast(null);
  }, [pendingLayerDelete, store]);

  const requestCreateGroup = useCallback(() => {
    if (selectedPinCount === 0) return;
    setCreateGroupOpen(true);
  }, [selectedPinCount]);

  const requestDeleteGroup = useCallback((group: PinGroup) => {
    setPendingGroupDelete(group);
  }, []);

  const handleDeleteGroup = useCallback(
    (name: string, deletePins: boolean) => {
      const deletedGroupId = activeRig(store.getState())?.session.getGroup(name)?.id ?? null;
      const result = store.deleteGroup(name, deletePins);
      setPendingGroupDelete(null);
      setEditingGroupId((current) =>
        current === deletedGroupId ? null : current,
      );
      if (result === null) return;
      const layerId = store.getState().activeLayerId;
      if (layerId === null) return;
      setDeleteToast({
        kind: 'group',
        name: result.name,
        memberCount: result.memberCount,
        deletedPins: result.deletedPins,
        revision: result.revision,
        layerId,
      });
    },
    [store],
  );

  /** Badge activation is the only warnings-driven inspector tab switch. */
  const showWarningsInDocument = useCallback(() => {
    // The badge is a route to warnings even when the inspector was collapsed;
    // DocumentPanel owns the final focus request after its panel is unhidden.
    setInspectorCollapsed(false);
    setInspectorTab('document');
    // A monotonic token re-focuses the list even when Document is already active.
    setWarningsFocusRequest((value) => value + 1);
  }, []);

  const focusDetailsButton = useCallback(() => {
    detailsButtonRef.current?.focus();
  }, []);

  /**
   * One deletion wrapper for the inspector button and Delete/Backspace. The
   * store returns the final revision after any deletion-owned preview flush;
   * the toast is anchored to that revision and the current document identity.
   */
  const handleDelete = useCallback(
    (id?: string) => {
      const result = id === undefined ? store.deleteSelectedPin() : store.deletePin(id);
      if (result === null) return;
      setEditingPinId((current) => (current === result.id ? null : current));
      const layerId = store.getState().activeLayerId;
      if (layerId === null) return;
      setDeleteToast({
        kind: 'pin',
        name: result.name,
        revision: result.revision,
        layerId,
      });
    },
    [store],
  );

  const deleteToastMatchesDocument =
    deleteToast !== null && state.activeLayerId === deleteToast.layerId;
  const deleteToastMatchesRevision =
    deleteToast !== null && rig?.revision === deleteToast.revision;
  const deleteToastVisible = deleteToastMatchesDocument && deleteToastMatchesRevision;

  // A revision change (edit, selection, undo/redo, preview) or a document
  // replacement (including an import that resets the revision to 0) dismisses.
  useEffect(() => {
    if (deleteToast === null || deleteToastVisible) return;
    setDeleteToast(null);
  }, [deleteToast, deleteToastVisible]);

  // No hover pause (D3); replacing the toast restarts the timer, and unmount
  // clears it because the effect dependency is the toast object itself.
  useEffect(() => {
    if (deleteToast === null) return undefined;
    const timer = window.setTimeout(() => setDeleteToast(null), 8000);
    return () => window.clearTimeout(timer);
  }, [deleteToast]);

  const working = phase === 'loading' || state.busy !== null;
  // A new document discards any inline-rename session from the previous one.
  useEffect(() => {
    setEditingPinId(null);
    setEditingGroupId(null);
  }, [artwork]);

  useEffect(() => {
    if (editingLayerId === null) return;
    if (state.layers.some((entry) => entry.id === editingLayerId)) return;
    setEditingLayerId(null);
  }, [editingLayerId, state.layers]);

  const groups = rig?.session.groups;
  useEffect(() => {
    if (editingGroupId === null) return;
    if (groups?.some((group) => group.id === editingGroupId) === true) return;
    setEditingGroupId(null);
  }, [editingGroupId, groups]);

  // The inline rename field belongs to the single selected pin; a selection
  // change ends the session instead of leaving a stale editor for another pin.
  const selectedPinIds = rig?.selectedPinIds;
  useEffect(() => {
    if (editingPinId === null) return;
    if (selectedPinIds?.length === 1 && selectedPinIds[0] === editingPinId) return;
    setEditingPinId(null);
  }, [editingPinId, selectedPinIds]);

  // The drag readout is local UI state: no store commit, no history entry.
  useEffect(() => {
    if (phase !== 'ready' || state.busy !== null) setDragReadout(null);
  }, [state.busy, phase]);

  // Hidden UI moves focus off removed chrome and back to the hide control (or
  // the artboard when the button is not mounted).
  useEffect(() => {
    if (previousUiHiddenRef.current === state.uiHidden) return;
    previousUiHiddenRef.current = state.uiHidden;
    const frame = requestAnimationFrame(() => {
      const surface = document.querySelector<HTMLElement>(
        '[data-testid="artboard-surface"], [data-testid="artboard-empty"]',
      );
      if (state.uiHidden) {
        surface?.focus();
        return;
      }
      const hide = document.querySelector<HTMLElement>('[data-testid="hide-ui"]');
      (hide ?? surface)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [state.uiHidden]);

  // Escape/Close must land on the canvas toolbar's Help button even when `?`
  // opened the dialog from an unrelated focused control. Run after the Dialog
  // cleanup.
  const helpWasOpen = useRef(false);
  useEffect(() => {
    if (helpOpen) {
      helpWasOpen.current = true;
      return undefined;
    }
    if (!helpWasOpen.current) return undefined;
    helpWasOpen.current = false;
    const frame = requestAnimationFrame(() => helpButtonRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [helpOpen]);

  const runImport = useCallback(
    async (file: File) => {
      if (
        store.getState().layers.some((layer) => layer.phase === 'loading')
      ) {
        store.notify('An import is already in progress.');
        return;
      }
      const token = importTokenRef.current + 1;
      importTokenRef.current = token;
      const fromLayers = addLayerFromPanelRef.current;
      addLayerFromPanelRef.current = false;
      setDragActive(false);
      const layerId = store.beginLayerImport(file.name);
      if (layerId === null) return;

      // Let the loading state paint before the synchronous parse/mesh work.
      await nextPaint();

      try {
        const result = await importSvgFile(file);
        if (token !== importTokenRef.current) return;
        store.completeLayerImport(layerId, result.artwork, result.warnings);
        // A successful import selects Pins; Add layer from the Layers panel
        // keeps the user in Layers for the new layer.
        setInspectorTab(fromLayers ? 'layers' : 'pins');
      } catch (error) {
        if (token !== importTokenRef.current) return;
        store.failLayerImport(layerId, describeImportError(error));
      }
    },
    [store],
  );

  const onFileInputChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (file === undefined) {
      addLayerFromPanelRef.current = false;
      return;
    }
    requestAction({ kind: 'import', file });
  };

  const executeAction = useCallback(
    async (action: PendingFileAction) => {
      setPendingAction(null);
      if (action.kind === 'import') {
        await runImport(action.file);
        return;
      }
      await store.loadProject(action.input);
    },
    [runImport, store],
  );

  /** Importing/loading is deferred behind Save/Discard/Cancel while dirty. */
  const requestAction = useCallback(
    (action: PendingFileAction) => {
      if (store.getState().dirty) setPendingAction(action);
      else void executeAction(action);
    },
    [executeAction, store],
  );

  const onDirtySave = useCallback(async () => {
    setPromptBusy(true);
    try {
      const saved = await store.saveProject();
      if (!saved) return;
      const action = pendingAction;
      if (action !== null) await executeAction(action);
      else setPendingAction(null);
    } finally {
      setPromptBusy(false);
    }
  }, [executeAction, pendingAction, store]);

  const onDirtyDiscard = useCallback(() => {
    const action = pendingAction;
    setPendingAction(null);
    if (action !== null) void executeAction(action);
  }, [executeAction, pendingAction]);

  const onDirtyCancel = useCallback(() => {
    setPendingAction(null);
    store.notify('Action cancelled. The current document is unchanged.');
  }, [store]);

  const onRigFileInputChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (file === undefined) {
      addLayerFromPanelRef.current = false;
      return;
    }
    void (async () => {
      try {
        const input = await readProjectFile(file);
        requestAction({ kind: 'load', input });
      } catch (error) {
        store.reportError(`Load failed: ${describeImportError(error)}`);
      }
    })();
  };

  const onViewportChange = useCallback(
    (viewport: ViewportState) => {
      store.setViewport(viewport);
    },
    [store],
  );

  const onFitView = useCallback(() => {
    store.setViewport({ ...store.getState().viewport, fitted: true });
  }, [store]);

  const onZoom100 = useCallback(() => {
    const artboard = store.getState().artboard;
    store.setViewport({
      zoom: 1,
      centerX: artboard.x + artboard.width / 2,
      centerY: artboard.y + artboard.height / 2,
      fitted: false,
    });
  }, [store]);

  const onDismissError = useCallback(() => {
    store.dismissError();
  }, [store]);

  const onMountError = useCallback(
    (layerId: string, message: string) => {
      store.failLayerImport(layerId, message);
    },
    [store],
  );

  useEffect(() => {
    const onDragOver = (event: DragEvent): void => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'copy';
      setDragActive(true);
    };
    const onDragLeave = (event: DragEvent): void => {
      if (event.relatedTarget === null) setDragActive(false);
    };
    const onDrop = (event: DragEvent): void => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragActive(false);
      const file = event.dataTransfer?.files.item(0);
      if (file !== null && file !== undefined) requestAction({ kind: 'import', file });
    };

    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [requestAction]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target;
      // A modal prompt, popover, or help dialog owns keyboard interaction
      // (Escape is handled by those components before this bubble listener).
      const inDialog = document.querySelector('[role="dialog"]') !== null;

      // F2 may refocus an already-open inline rename field, but never takes
      // over other text fields or an open dialog.
      if (event.key === 'F2') {
        if (inDialog || store.getState().uiHidden) return;
        const renameField =
          target instanceof HTMLElement &&
          target.closest('[data-testid^="pin-name-input-"]') !== null;
        if (isEditingField(target) && !renameField) return;
        const rig = activeRig(store.getState());
        // Rename edits exactly one pin; a multi-selection has no single name.
        if (rig === null || rig.selectedPinIds.length !== 1) return;
        const selectedPinId = rig.selectedPinIds[0];
        if (selectedPinId === undefined) return;
        event.preventDefault();
        beginPinRename(selectedPinId);
        return;
      }

      if (isEditingField(target)) return;
      if (inDialog) return;

      const modifier = event.metaKey || event.ctrlKey;
      if (modifier && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) store.redo();
        else store.undo();
        return;
      }
      if (modifier && event.shiftKey && event.key.toLowerCase() === 'r') {
        event.preventDefault();
        store.resetPose();
        return;
      }
      if (modifier && event.key === '0') {
        event.preventDefault();
        store.setViewport({ ...store.getState().viewport, fitted: true });
        return;
      }
      if (modifier || event.altKey) return;

      const key = event.key.toLowerCase();
      if (key === 'h') {
        event.preventDefault();
        store.toggleUiHidden();
        return;
      }
      if (
        store.getState().uiHidden &&
        (key === 'delete' ||
          key === 'backspace' ||
          key.startsWith('arrow') ||
          key === 'l' ||
          key === 'm' ||
          key === 'k' ||
          event.key === '[' ||
          event.key === ']' ||
          event.key === '?' ||
          (event.shiftKey && event.key === '/'))
      ) {
        return;
      }
      if (key === 'delete' || key === 'backspace') {
        event.preventDefault();
        handleDelete();
        return;
      }
      if (key === 'escape') {
        const current = store.getState();
        const currentRig = activeRig(current);
        if (currentRig !== null && currentRig.selectedPinIds.length > 0) {
          store.selectPin(null);
        }
        return;
      }
      if (key.startsWith('arrow')) {
        const step = event.shiftKey ? 5 : 1;
        const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0;
        const dy = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0;
        if (dx !== 0 || dy !== 0) {
          event.preventDefault();
          store.nudgeSelectedPin(dx, dy);
        }
        return;
      }

      if (key === 'k') {
        event.preventDefault();
        setInspectorTab('animation');
        store.animationAddFrame();
        return;
      }
      if (event.key === '[') {
        event.preventDefault();
        store.animationStep(-1);
        return;
      }
      if (event.key === ']') {
        event.preventDefault();
        store.animationStep(1);
        return;
      }

      if (event.key === '?' || (event.shiftKey && event.key === '/')) {
        event.preventDefault();
        setHelpOpen(true);
      } else if (key === 'l') {
        store.toggleSelectedPinFixed();
      } else if (key === 'm') {
        store.toggleMesh();
      } else if (key === '0') {
        store.setViewport({ ...store.getState().viewport, fitted: true });
      } else if (key === '+' || key === '=') {
        store.setViewport(zoomBy(store.getState().viewport, 1.25));
      } else if (key === '-' || key === '_') {
        store.setViewport(zoomBy(store.getState().viewport, 0.8));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [beginPinRename, handleDelete, store]);

  return (
    <div
      className={`app${state.uiHidden ? ' app--ui-hidden' : ''}`}
      data-ui-hidden={state.uiHidden ? 'true' : undefined}
      onDragEnter={(event) => {
        if (event.dataTransfer.types.includes('Files')) setDragActive(true);
      }}
    >
      <div className="app-shell">
        {!state.uiHidden && (
          <AppHeader
          documentName={state.projectFileName ?? 'Untitled project'}
          layerCount={state.layers.length}
          dirty={state.dirty}
          working={working}
          canExport={canUseProject}
          canSaveRig={canUseProject}
          errorMessage={state.errorMessage}
          onImportClick={() => fileInputRef.current?.click()}
          onLoadRigClick={() => rigFileInputRef.current?.click()}
          onSaveRig={() => {
            void store.saveProject();
          }}
          onExport={() => store.exportSvg()}
          onDismissError={onDismissError}
          />
        )}

        <div
          className={`workspace${
            inspectorCollapsed ? ' workspace--inspector-collapsed' : ''
          }`}
        >
          <ArtboardPane
            artboard={state.artboard}
            layers={state.layers}
            activeLayerId={state.activeLayerId}
            ghostPaths={ghostPaths}
            meshVisible={state.meshVisible}
            uiHidden={state.uiHidden}
            busy={state.busy}
            onHideUi={() => store.setUiHidden(true)}
            onRestoreUi={() => store.setUiHidden(false)}
            viewport={state.viewport}
            canUndo={state.canUndo && !working}
            canRedo={state.canRedo && !working}
            canResetPose={artwork !== null && !working}
            onUndo={() => store.undo()}
            onRedo={() => store.redo()}
            onResetPose={() => store.resetPose()}
            onMeshVisibleChange={(visible) => store.setMeshVisible(visible)}
            onFitView={onFitView}
            onZoom100={onZoom100}
            helpOpen={helpOpen}
            helpButtonRef={helpButtonRef}
            onHelpClick={() => setHelpOpen(true)}
            onViewportChange={onViewportChange}
            onMountError={onMountError}
            onOpenSvg={() => fileInputRef.current?.click()}
            onLoadRig={() => rigFileInputRef.current?.click()}
            onDragReadout={setDragReadout}
            inspectorCollapsed={inspectorCollapsed}
            inspectorOpenButtonRef={inspectorOpenButtonRef}
            onOpenInspector={openInspector}
            onSelectPin={selectPin}
            onSelectPins={selectPins}
            onTogglePinSelection={togglePinSelection}
            onAddPin={(x, y) => {
              const pin = store.addPinAt(x, y);
              // Adding a pin is the only action that switches inspector tabs.
              if (pin !== null) setInspectorTab('pins');
            }}
            onBeginPinDrag={(id) => store.beginPinDrag(id)}
            onMovePins={(positions) => store.movePins(positions)}
            onEndPinDrag={() => store.endPinDrag()}
            onCancelPinDrag={() => store.cancelPinDrag()}
          />
          {!state.uiHidden && (
          <Inspector
            artwork={artwork}
            rig={rig}
            selectedPin={selectedPin}
            selectedPinCount={selectedPinCount}
            warnings={state.warnings}
            busy={state.busy}
            layers={state.layers}
            activeLayerId={state.activeLayerId}
            editingLayerId={editingLayerId}
            layerRenameRequest={layerRenameRequest}
            activeTab={inspectorTab}
            editingPinId={editingPinId}
            renameRequest={renameRequest}
            editingGroupId={editingGroupId}
            groupRenameRequest={groupRenameRequest}
            warningsFocusRequest={warningsFocusRequest}
            animation={state.animation}
            onTabChange={setInspectorTab}
            collapsed={inspectorCollapsed}
            onCollapse={collapseInspector}
            onBeginPinRename={beginPinRename}
            onEndPinRename={endPinRename}
            onImportClick={() => fileInputRef.current?.click()}
            onDismissWarning={(id) => store.dismissWarning(id)}
            onWarningsFocusExit={focusDetailsButton}
            onRenamePin={(id, name) => store.renamePin(id, name)}
            onSelectGroup={selectGroup}
            onRequestCreateGroup={requestCreateGroup}
            onBeginGroupRename={beginGroupRename}
            onEndGroupRename={endGroupRename}
            onRenameGroup={(name, newName) => store.renameGroup(name, newName)}
            onAddSelectedToGroup={(name) => store.addSelectedToGroup(name)}
            onRemoveSelectedFromGroup={(name) => store.removeSelectedFromGroup(name)}
            onRequestDeleteGroup={requestDeleteGroup}
            onSetPinFixed={(id, fixed) => store.setPinFixed(id, fixed)}
            onSetPinStrength={(id, strength) => store.setPinStrength(id, strength)}
            onBeginStrengthEdit={(id) => store.beginPinStrengthEdit(id)}
            onEndStrengthEdit={() => store.endPinStrengthEdit()}
            onMovePin={(id, x, y) => {
              store.movePin(id, x, y);
            }}
            onDeletePin={(id) => handleDelete(id)}
            onMeshOptionChange={(patch) => {
              void store.updateMeshOptions(patch);
            }}
            onSolverChange={(patch) => store.updateSolverOptions(patch)}
            onSelectLayer={selectLayer}
            onBeginLayerRename={beginLayerRename}
            onEndLayerRename={endLayerRename}
            onRenameLayer={(id, name) => store.renameLayer(id, name)}
            onSetLayerVisible={(id, visible) => store.setLayerVisible(id, visible)}
            onSetLayerPlacement={(id, patch) => store.setLayerPlacement(id, patch)}
            onMoveLayer={(id, direction) => store.moveLayer(id, direction)}
            onRequestDeleteLayer={(id) => setPendingLayerDelete(id)}
            onAddLayer={onAddLayer}
            onAddFrame={() => store.animationAddFrame()}
            onDuplicateFrame={() => store.animationDuplicateFrame()}
            onDeleteFrame={(index) => store.animationDeleteFrame(index)}
            onSelectFrame={(index) => store.animationSelectFrame(index)}
            onStep={(delta) => store.animationStep(delta)}
            onSetFps={(fps) => store.animationSetFps(fps)}
            onSetLoop={(loop) => store.animationSetLoop(loop)}
            onSetPropagate={(propagate) => store.animationSetPropagate(propagate)}
            onTogglePlay={() => store.animationTogglePlay()}
            onExportFrames={() => {
              void store.animationExportFrames();
            }}
            />
          )}
        </div>

        {!state.uiHidden && (
        <StatusBar
          state={state}
          dragReadout={dragReadout}
          detailsButtonRef={detailsButtonRef}
          onActivateWarnings={showWarningsInDocument}
          />
        )}

        {deleteToast !== null && deleteToastVisible && (
          <div className="delete-toast">
            <Toast
              testId="delete-toast"
              dismissTestId="toast-dismiss"
              closeTestId="delete-toast-close"
              onDismiss={() => setDeleteToast(null)}
              actions={
                <button
                  type="button"
                  className="ui-button ui-button--small"
                  onClick={() => {
                    if (!deleteToastMatchesDocument || !deleteToastMatchesRevision) {
                      setDeleteToast(null);
                      return;
                    }
                    store.undo();
                    setDeleteToast(null);
                  }}
                  data-testid="toast-undo"
                >
                  Undo
                </button>
              }
            >
              {deleteToast.kind === 'pin' ? (
                <>Pin “{deleteToast.name}” deleted.</>
              ) : deleteToast.deletedPins ? (
                <>
                  Group “{deleteToast.name}” and{' '}
                  {pointCountLabel(deleteToast.memberCount)} deleted.
                </>
              ) : (
                <>Group “{deleteToast.name}” deleted.</>
              )}
            </Toast>
          </div>
        )}

        <input
          ref={fileInputRef}
          className="visually-hidden"
          type="file"
          accept=".svg,image/svg+xml"
          aria-label="Import SVG file"
          data-testid="file-input"
          onChange={onFileInputChange}
        />
        <input
          ref={rigFileInputRef}
          className="visually-hidden"
          type="file"
          accept=".json,application/json"
          aria-label="Select a project JSON file"
          data-testid="rig-file-input"
          onChange={onRigFileInputChange}
        />
      </div>

      {pendingAction !== null && (
        <Dialog
          testId="dirty-dialog"
          title="Unsaved changes"
          onCancel={promptBusy ? undefined : onDirtyCancel}
          initialFocusTestId="dirty-save"
          actions={
            <>
              <button
                type="button"
                className="ui-button ui-button--primary"
                onClick={() => {
                  void onDirtySave();
                }}
                disabled={promptBusy}
                data-testid="dirty-save"
              >
                Save Project
              </button>
              <button
                type="button"
                className="ui-button"
                onClick={onDirtyDiscard}
                disabled={promptBusy}
                data-testid="dirty-discard"
              >
                Discard
              </button>
              <button
                type="button"
                className="ui-button"
                onClick={onDirtyCancel}
                disabled={promptBusy}
                data-testid="dirty-cancel"
              >
                Cancel
              </button>
            </>
          }
        >
          <p>
            The current rig has unsaved pin, mesh, or solver changes. Save it before{' '}
            {pendingAction.kind === 'import' ? 'importing another SVG' : 'loading another rig'}?
          </p>
          {state.errorMessage !== null && (
            <p className="dialog__error" data-testid="dirty-dialog-error">
              {state.errorMessage}
            </p>
          )}
        </Dialog>
      )}

      {pendingLayerDelete !== null &&
        state.layers.some((entry) => entry.id === pendingLayerDelete) && (
          <DeleteLayerDialog
            layer={
              state.layers.find((entry) => entry.id === pendingLayerDelete)!
            }
            onCancel={() => setPendingLayerDelete(null)}
            onConfirm={confirmDeleteLayer}
          />
        )}

      {createGroupOpen && (
        <CreateGroupDialog
          groups={rig?.session.groups ?? []}
          selectedPinCount={selectedPinCount}
          onCancel={() => setCreateGroupOpen(false)}
          onCreate={(name) => store.createGroup(name)}
          onCreated={() => {
            setCreateGroupOpen(false);
            setInspectorTab('pins');
            setInspectorCollapsed(false);
          }}
        />
      )}

      {pendingGroupDelete !== null && (
        <DeleteGroupDialog
          group={pendingGroupDelete}
          onCancel={() => setPendingGroupDelete(null)}
          onDeleteOnly={() => handleDeleteGroup(pendingGroupDelete.name, false)}
          onDeleteWithPins={() => handleDeleteGroup(pendingGroupDelete.name, true)}
        />
      )}

      {dragActive && (
        <div className="drop-overlay" data-testid="drop-overlay" aria-hidden="true">
          <div className="drop-overlay__panel">Drop an .svg file to import</div>
        </div>
      )}

      {helpOpen && <ShortcutHelpDialog onClose={() => setHelpOpen(false)} />}
    </div>
  );
}
