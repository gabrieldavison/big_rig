import type { RefObject } from 'react';

import {
  FitIcon,
  HelpIcon,
  MeshIcon,
  RedoIcon,
  ResetIcon,
  UndoIcon,
  Zoom100Icon,
} from './icons';

interface CanvasToolbarProps {
  canUndo: boolean;
  canRedo: boolean;
  canResetPose: boolean;
  canView: boolean;
  meshVisible: boolean;
  helpOpen: boolean;
  helpButtonRef: RefObject<HTMLButtonElement | null>;
  onUndo: () => void;
  onRedo: () => void;
  onResetPose: () => void;
  onMeshVisibleChange: (visible: boolean) => void;
  onFitView: () => void;
  onZoom100: () => void;
  onHelpClick: () => void;
}

export function CanvasToolbar({
  canUndo,
  canRedo,
  canResetPose,
  canView,
  meshVisible,
  helpOpen,
  helpButtonRef,
  onUndo,
  onRedo,
  onResetPose,
  onMeshVisibleChange,
  onFitView,
  onZoom100,
  onHelpClick,
}: CanvasToolbarProps) {
  return (
    <div className="canvas-toolbar" role="toolbar" aria-label="Canvas toolbar">
      <button
        type="button"
        className="ui-button ui-button--small"
        onClick={onUndo}
        disabled={!canUndo}
        data-testid="undo-button"
        aria-label="Undo last rig edit (Cmd/Ctrl+Z)"
        title="Undo (Cmd/Ctrl+Z)"
      >
        <UndoIcon />
        Undo
      </button>
      <button
        type="button"
        className="ui-button ui-button--small"
        onClick={onRedo}
        disabled={!canRedo}
        data-testid="redo-button"
        aria-label="Redo last reverted rig edit (Cmd/Ctrl+Shift+Z)"
        title="Redo (Cmd/Ctrl+Shift+Z)"
      >
        <RedoIcon />
        Redo
      </button>
      <button
        type="button"
        className="ui-button ui-button--small"
        onClick={onResetPose}
        disabled={!canResetPose}
        data-testid="reset-pose"
        title="Reset pose: return every pin to rest and restore the original artwork (Cmd/Ctrl+Shift+R)"
      >
        <ResetIcon />
        Reset Pose
      </button>

      <span className="canvas-toolbar__separator" aria-hidden="true" />

      <button
        type="button"
        className="ui-button ui-button--small"
        onClick={() => onMeshVisibleChange(!meshVisible)}
        aria-pressed={meshVisible}
        data-testid="mesh-visibility"
        aria-label="Mesh overlay"
        title="Mesh overlay (M)"
      >
        <MeshIcon />
        Mesh
      </button>
      <button
        type="button"
        className="ui-button ui-button--small"
        onClick={onFitView}
        disabled={!canView}
        data-testid="fit-view"
        title="Fit artwork (0)"
      >
        <FitIcon />
        Fit
      </button>
      <button
        type="button"
        className="ui-button ui-button--small"
        onClick={onZoom100}
        disabled={!canView}
        data-testid="zoom-100"
        title="Zoom to 100%"
      >
        <Zoom100Icon />
        100%
      </button>

      <span className="canvas-toolbar__separator" aria-hidden="true" />

      <button
        ref={helpButtonRef}
        type="button"
        className="ui-button ui-button--small"
        onClick={onHelpClick}
        aria-label="Keyboard shortcuts (?)"
        aria-haspopup="dialog"
        aria-expanded={helpOpen}
        data-testid="help-button"
        title="Keyboard shortcuts (?)"
      >
        <HelpIcon />
      </button>
    </div>
  );
}
