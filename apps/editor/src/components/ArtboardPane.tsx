import type { RefObject } from 'react';

import { Artboard, type ArtboardProps } from './Artboard';
import { CanvasToolbar } from './CanvasToolbar';
import { InspectorIcon } from './icons';

interface ArtboardPaneProps extends ArtboardProps {
  uiHidden: boolean;
  busy: string | null;
  onHideUi: () => void;
  onRestoreUi: () => void;
  canUndo: boolean;
  canRedo: boolean;
  canResetPose: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onResetPose: () => void;
  onMeshVisibleChange: (visible: boolean) => void;
  onFitView: () => void;
  onZoom100: () => void;
  helpOpen: boolean;
  helpButtonRef: RefObject<HTMLButtonElement | null>;
  onHelpClick: () => void;
  inspectorCollapsed: boolean;
  inspectorOpenButtonRef: RefObject<HTMLButtonElement | null>;
  onOpenInspector: () => void;
}

export function ArtboardPane({
  artboard,
  layers,
  activeLayerId,
  meshVisible,
  uiHidden,
  busy,
  onHideUi,
  onRestoreUi,
  canUndo,
  canRedo,
  canResetPose,
  onUndo,
  onRedo,
  onResetPose,
  onMeshVisibleChange,
  onFitView,
  onZoom100,
  helpOpen,
  helpButtonRef,
  onHelpClick,
  inspectorCollapsed,
  inspectorOpenButtonRef,
  onOpenInspector,
  ...artboardProps
}: ArtboardPaneProps) {
  return (
    <main className="artboard-pane" aria-label="Artboard">
      {!uiHidden && (
        <CanvasToolbar
        canUndo={canUndo}
        canRedo={canRedo}
        canResetPose={canResetPose}
        canView={layers.length > 0}
        meshVisible={meshVisible}
        onUndo={onUndo}
        onRedo={onRedo}
        onResetPose={onResetPose}
        onMeshVisibleChange={onMeshVisibleChange}
        onFitView={onFitView}
        onZoom100={onZoom100}
        helpOpen={helpOpen}
        busy={busy}
        helpButtonRef={helpButtonRef}
        onHelpClick={onHelpClick}
        onHideUi={onHideUi}
        />
      )}
      <Artboard
        artboard={artboard}
        layers={layers}
        activeLayerId={activeLayerId}
        meshVisible={meshVisible}
        uiHidden={uiHidden}
        {...artboardProps}
      />
      {!uiHidden && inspectorCollapsed && (
        <button
          ref={inspectorOpenButtonRef}
          type="button"
          className="ui-button ui-button--small inspector-open"
          onClick={onOpenInspector}
          data-testid="inspector-open"
          title="Show inspector"
        >
          <InspectorIcon size={16} />
          Inspector
        </button>
      )}
      {uiHidden && (
        <button
          type="button"
          className="ui-button ui-button--small ui-restore"
          onClick={onRestoreUi}
          data-testid="ui-restore"
          title="Show editor UI (H)"
          aria-label="Show editor UI (H)"
        >
          Show UI
        </button>
      )}
    </main>
  );
}
