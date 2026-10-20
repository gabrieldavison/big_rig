import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';

import { CORE_VERSION } from '@big-rig/core';

import { Artboard } from './components/Artboard';
import { Dialog } from './components/Dialog';
import { Inspector } from './components/Inspector';
import { StatusBar } from './components/StatusBar';
import { Toolbar } from './components/Toolbar';
import { ToolPalette } from './components/ToolPalette';
import { describeImportError, importSvgFile } from './import/importSvg';
import { readRigSelection, type RigLoadInput } from './import/rigIO';
import { createEditorStore } from './state/editorState';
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

/** A file action deferred until the unsaved-changes prompt is answered. */
type PendingFileAction =
  | { kind: 'import'; file: File }
  | { kind: 'load'; input: RigLoadInput };

export function App() {
  const [store] = useState(() => createEditorStore());
  const state = useEditorStore(store);
  const selectedPin =
    state.rig === null
      ? null
      : (state.rig.session.pins.find((pin) => pin.id === state.rig?.selectedPinId) ?? null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const rigFileInputRef = useRef<HTMLInputElement>(null);
  const importTokenRef = useRef(0);
  const [dragActive, setDragActive] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingFileAction | null>(null);
  const [promptBusy, setPromptBusy] = useState(false);

  const runImport = useCallback(
    async (file: File) => {
      const token = importTokenRef.current + 1;
      importTokenRef.current = token;
      setDragActive(false);
      store.beginImport(file.name);

      // Let the loading state paint before the synchronous parse/mesh work.
      await nextPaint();

      try {
        const result = await importSvgFile(file);
        if (token !== importTokenRef.current) return;
        store.completeImport(result.artwork, result.warnings);
      } catch (error) {
        if (token !== importTokenRef.current) return;
        store.failImport(describeImportError(error));
      }
    },
    [store],
  );

  const onFileInputChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (file === undefined) return;
    requestAction({ kind: 'import', file });
  };

  const executeAction = useCallback(
    async (action: PendingFileAction) => {
      setPendingAction(null);
      if (action.kind === 'import') {
        await runImport(action.file);
        return;
      }
      await store.loadRig(action.input);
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
      const saved = await store.saveRig();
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
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (files.length === 0) return;
    void (async () => {
      try {
        const input = await readRigSelection(files);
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

  const onMountError = useCallback(
    (message: string) => {
      store.failImport(message);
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
      if (
        target instanceof HTMLElement &&
        target.closest('input, textarea, select, [contenteditable="true"]') !== null
      ) {
        return;
      }
      // A modal prompt owns keyboard interaction (Escape is handled by Dialog).
      if (document.querySelector('[role="dialog"]') !== null) return;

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
      if (key === 'delete' || key === 'backspace') {
        event.preventDefault();
        store.deleteSelectedPin();
        return;
      }
      if (key === 'escape') {
        store.selectPin(null);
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

      if (key === 'v') {
        store.setTool('select');
      } else if (key === 'p') {
        store.setTool('add-pin');
      } else if (key === 'h') {
        store.setTool('pan');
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
  }, [store]);

  return (
    <div
      className="app"
      onDragEnter={(event) => {
        if (event.dataTransfer.types.includes('Files')) setDragActive(true);
      }}
    >
      <header className="title-bar">
        <span className="title-bar__close" aria-hidden="true" />
        <h1 className="title-bar__title" data-testid="app-title">
          big_rig
        </h1>
        <span className="title-bar__note">
          SVG puppet warp · <span data-testid="core-version">core {CORE_VERSION}</span>
        </span>
      </header>

      <Toolbar
        loading={state.phase === 'loading'}
        canResetPose={state.artwork !== null}
        canExport={state.phase === 'ready' && state.artwork !== null}
        canSaveRig={state.phase === 'ready' && state.artwork !== null && state.rig !== null}
        embedSource={state.embedSource}
        canUndo={state.canUndo}
        canRedo={state.canRedo}
        onImportClick={() => fileInputRef.current?.click()}
        onSaveRig={() => {
          void store.saveRig();
        }}
        onLoadRigClick={() => rigFileInputRef.current?.click()}
        onEmbedSourceChange={(embed) => store.setEmbedSource(embed)}
        onResetPose={() => store.resetPose()}
        onExport={() => store.exportSvg()}
        onUndo={() => store.undo()}
        onRedo={() => store.redo()}
      />

      <div className="workspace">
        <ToolPalette
          tool={state.tool}
          hasArtwork={state.artwork !== null}
          selectedPin={selectedPin}
          onToolChange={(tool) => store.setTool(tool)}
          onToggleSelectedFixed={() => store.toggleSelectedPinFixed()}
          onDeleteSelected={() => store.deleteSelectedPin()}
        />
        <Artboard
          artwork={state.artwork}
          phase={state.phase}
          errorMessage={state.errorMessage}
          tool={state.tool}
          meshVisible={state.meshVisible}
          viewport={state.viewport}
          rig={state.rig}
          onViewportChange={onViewportChange}
          onMountError={onMountError}
          onSelectPin={(id) => store.selectPin(id)}
          onAddPin={(x, y) => {
            store.addPinAt(x, y);
          }}
          onBeginPinDrag={(id) => store.beginPinDrag(id)}
          onMovePin={(id, x, y) => {
            store.movePin(id, x, y);
          }}
          onEndPinDrag={() => store.endPinDrag()}
          onCancelPinDrag={() => store.cancelPinDrag()}
        />
        <Inspector
          artwork={state.artwork}
          rig={state.rig}
          selectedPin={selectedPin}
          warnings={state.warnings}
          meshVisible={state.meshVisible}
          busy={state.busy}
          onMeshVisibleChange={(visible) => store.setMeshVisible(visible)}
          onDismissWarning={(id) => store.dismissWarning(id)}
          onSelectPin={(id) => store.selectPin(id)}
          onRenamePin={(id, name) => store.renamePin(id, name)}
          onSetPinFixed={(id, fixed) => store.setPinFixed(id, fixed)}
          onSetPinStrength={(id, strength) => store.setPinStrength(id, strength)}
          onBeginStrengthEdit={(id) => store.beginPinStrengthEdit(id)}
          onEndStrengthEdit={() => store.endPinStrengthEdit()}
          onDeletePin={(id) => store.deletePin(id)}
          onMeshOptionChange={(patch) => {
            void store.updateMeshOptions(patch);
          }}
          onSolverChange={(patch) => store.updateSolverOptions(patch)}
        />
      </div>

      {state.errorMessage !== null && state.artwork !== null && (
        <div className="error-banner" role="alert" data-testid="error-banner">
          <span className="error-banner__message">{state.errorMessage}</span>
          <button
            type="button"
            className="ui-button ui-button--small"
            onClick={() => store.dismissError()}
            data-testid="dismiss-error"
          >
            Dismiss
          </button>
        </div>
      )}

      <StatusBar state={state} />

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
        multiple
        accept=".json,.svg,application/json,image/svg+xml"
        aria-label="Select rig JSON and source SVG files"
        data-testid="rig-file-input"
        onChange={onRigFileInputChange}
      />

      {pendingAction !== null && (
        <Dialog
          testId="dirty-dialog"
          title="Unsaved changes"
          onCancel={promptBusy ? undefined : onDirtyCancel}
          actions={
            <>
              <button
                type="button"
                className="ui-button ui-button--primary"
                onClick={() => {
                  void onDirtySave();
                }}
                disabled={promptBusy}
                autoFocus
                data-testid="dirty-save"
              >
                Save Rig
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

      {state.pendingLoad !== null && (
        <Dialog
          testId="mismatch-dialog"
          title="Source SVG does not match this rig"
          onCancel={() => store.cancelLoad()}
          actions={
            <>
              <button
                type="button"
                className="ui-button ui-button--danger"
                onClick={() => {
                  void store.confirmLoad();
                }}
                data-testid="mismatch-confirm"
              >
                Load anyway
              </button>
              <button
                type="button"
                className="ui-button"
                onClick={() => store.cancelLoad()}
                autoFocus
                data-testid="mismatch-cancel"
              >
                Cancel
              </button>
            </>
          }
        >
          <p data-testid="mismatch-message">{state.pendingLoad.message}</p>
          <dl className="property-list">
            <div>
              <dt>Rig</dt>
              <dd data-testid="mismatch-rig-name">{state.pendingLoad.rigFileName}</dd>
            </div>
            <div>
              <dt>SVG</dt>
              <dd data-testid="mismatch-source-name">{state.pendingLoad.sourceFileName}</dd>
            </div>
            <div>
              <dt>Expected hash</dt>
              <dd data-testid="mismatch-expected">{state.pendingLoad.expectedHash.slice(0, 12)}…</dd>
            </div>
            <div>
              <dt>Actual hash</dt>
              <dd data-testid="mismatch-actual">{state.pendingLoad.actualHash.slice(0, 12)}…</dd>
            </div>
          </dl>
          <p className="panel__hint">
            Pin positions are stored in the rig's coordinate space. Loading against different
            artwork can place pins and the mesh incorrectly; cancel and select the matching SVG
            unless this is intentional.
          </p>
        </Dialog>
      )}

      {dragActive && (
        <div className="drop-overlay" data-testid="drop-overlay" aria-hidden="true">
          <div className="drop-overlay__panel">Drop an .svg file to import</div>
        </div>
      )}
    </div>
  );
}
