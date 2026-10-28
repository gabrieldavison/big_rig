import type { RefObject } from 'react';

import { Artboard, type ArtboardProps } from './Artboard';
import { CanvasToolbar } from './CanvasToolbar';
import { InspectorIcon } from './icons';

interface ArtboardPaneProps extends ArtboardProps {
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
  artwork,
  meshVisible,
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
      <CanvasToolbar
        canUndo={canUndo}
        canRedo={canRedo}
        canResetPose={canResetPose}
        canView={artwork !== null}
        meshVisible={meshVisible}
        onUndo={onUndo}
        onRedo={onRedo}
        onResetPose={onResetPose}
        onMeshVisibleChange={onMeshVisibleChange}
        onFitView={onFitView}
        onZoom100={onZoom100}
        helpOpen={helpOpen}
        helpButtonRef={helpButtonRef}
        onHelpClick={onHelpClick}
      />
      <Artboard artwork={artwork} meshVisible={meshVisible} {...artboardProps} />
      {inspectorCollapsed && (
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
    </main>
  );
}
