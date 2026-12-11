import type { MeshOptions, Pin, PinGroup, Placement, SolverOptions } from '@big-rig/core';

import type { AnimationState } from '../state/animation';
import type {
  EditorWarning,
  ImportedArtwork,
  LayerEditorState,
  NameMutationResult,
  RigEditorState,
} from '../state/editorState';
import { AnimationPanel } from './AnimationPanel';
import { DocumentPanel } from './DocumentPanel';
import { CollapseIcon } from './icons';
import { LayersPanel } from './LayersPanel';
import { PinsPanel } from './PinsPanel';
import { TabBar } from './TabBar';

export type InspectorTabId = 'pins' | 'layers' | 'document' | 'animation';

const INSPECTOR_TABS = [
  { id: 'pins', label: 'Pins' },
  { id: 'layers', label: 'Layers' },
  { id: 'document', label: 'Document' },
  { id: 'animation', label: 'Animation' },
] as const;

interface InspectorProps {
  artwork: ImportedArtwork | null;
  rig: RigEditorState | null;
  selectedPin: Pin | null;
  selectedPinCount: number;
  warnings: readonly EditorWarning[];
  busy: string | null;
  activeTab: InspectorTabId;
  collapsed: boolean;
  editingPinId: string | null;
  renameRequest: number;
  editingGroupId: string | null;
  groupRenameRequest: number;
  warningsFocusRequest: number;
  layers: readonly LayerEditorState[];
  activeLayerId: string | null;
  editingLayerId: string | null;
  layerRenameRequest: number;
  animation: AnimationState;
  onTabChange: (tab: InspectorTabId) => void;
  onCollapse: () => void;
  onBeginPinRename: (id: string) => void;
  onEndPinRename: () => void;
  onImportClick: () => void;
  onDismissWarning: (id: string) => void;
  onWarningsFocusExit: () => void;
  onRenamePin: (id: string, name: string) => NameMutationResult;
  onSelectGroup: (group: PinGroup) => void;
  onRequestCreateGroup: () => void;
  onBeginGroupRename: (group: PinGroup) => void;
  onEndGroupRename: () => void;
  onRenameGroup: (name: string, newName: string) => NameMutationResult;
  onAddSelectedToGroup: (name: string) => void;
  onRemoveSelectedFromGroup: (name: string) => void;
  onRequestDeleteGroup: (group: PinGroup) => void;
  onSetPinFixed: (id: string, fixed: boolean) => void;
  onSetPinStrength: (id: string, strength: number) => void;
  onBeginStrengthEdit: (id: string) => void;
  onEndStrengthEdit: () => void;
  onMovePin: (id: string, x: number, y: number) => void;
  onDeletePin: (id: string) => void;
  onMeshOptionChange: (patch: MeshOptions) => void;
  onSolverChange: (patch: Partial<SolverOptions>) => void;
  onSelectLayer: (id: string) => void;
  onBeginLayerRename: (id: string) => void;
  onEndLayerRename: () => void;
  onRenameLayer: (id: string, name: string) => NameMutationResult;
  onSetLayerVisible: (id: string, visible: boolean) => void;
  onSetLayerPlacement: (id: string, patch: Partial<Placement>) => void;
  onMoveLayer: (id: string, direction: 'up' | 'down') => void;
  onRequestDeleteLayer: (id: string) => void;
  onAddLayer: () => void;
  onAddFrame: () => void;
  onDuplicateFrame: () => void;
  onDeleteFrame: (index: number) => void;
  onSelectFrame: (index: number) => void;
  onStep: (delta: -1 | 1) => void;
  onSetFps: (fps: number) => void;
  onSetLoop: (loop: boolean) => void;
  onSetPropagate: (propagate: boolean) => void;
  onTogglePlay: () => void;
  onExportFrames: () => void;
}

/**
 * Inspector landmark: heading, busy notice, `Pins` / `Layers` / `Document` /
 * `Animation` tabs, and all four tab panels. Panels stay mounted (decision
 * D13); inactive ones are `hidden`, so inline drafts survive a tab switch and
 * warnings focus stays deterministic.
 */
export function Inspector({
  artwork,
  rig,
  selectedPin,
  selectedPinCount,
  warnings,
  busy,
  activeTab,
  collapsed,
  editingPinId,
  renameRequest,
  editingGroupId,
  groupRenameRequest,
  warningsFocusRequest,
  layers,
  activeLayerId,
  editingLayerId,
  layerRenameRequest,
  animation,
  onTabChange,
  onCollapse,
  onBeginPinRename,
  onEndPinRename,
  onImportClick,
  onDismissWarning,
  onWarningsFocusExit,
  onRenamePin,
  onSelectGroup,
  onRequestCreateGroup,
  onBeginGroupRename,
  onEndGroupRename,
  onRenameGroup,
  onAddSelectedToGroup,
  onRemoveSelectedFromGroup,
  onRequestDeleteGroup,
  onSetPinFixed,
  onSetPinStrength,
  onBeginStrengthEdit,
  onEndStrengthEdit,
  onMovePin,
  onDeletePin,
  onMeshOptionChange,
  onSolverChange,
  onSelectLayer,
  onBeginLayerRename,
  onEndLayerRename,
  onRenameLayer,
  onSetLayerVisible,
  onSetLayerPlacement,
  onMoveLayer,
  onRequestDeleteLayer,
  onAddLayer,
  onAddFrame,
  onDuplicateFrame,
  onDeleteFrame,
  onSelectFrame,
  onStep,
  onSetFps,
  onSetLoop,
  onSetPropagate,
  onTogglePlay,
  onExportFrames,
}: InspectorProps) {
  const pins = rig?.session.pins ?? [];
  const groups = rig?.session.groups ?? [];
  const selectedPinIds = rig?.selectedPinIds ?? [];
  const disabled = artwork === null || busy !== null;

  return (
    <aside
      className="panel panel--inspector"
      aria-label="Inspector"
      aria-busy={busy !== null}
      aria-hidden={collapsed}
      data-testid="inspector"
      inert={collapsed}
    >
      <h2 className="panel__heading">Inspector</h2>
      {busy !== null && (
        <p className="panel__busy" role="status" data-testid="inspector-busy">
          {busy} Controls are disabled until this finishes.
        </p>
      )}

      <div className="inspector__tab-header">
        {/* The collapse control precedes the tab list in DOM order so Tab from
            an active tab still enters its panel; CSS places it on the right. */}
        <button
          type="button"
          className="ui-button ui-button--small inspector-collapse"
          onClick={onCollapse}
          aria-label="Collapse inspector"
          title="Collapse inspector"
          data-testid="inspector-collapse"
        >
          <CollapseIcon size={16} />
        </button>
        <TabBar
          items={INSPECTOR_TABS}
          activeId={activeTab}
          onChange={(id) => {
            if (
              id === 'pins' ||
              id === 'layers' ||
              id === 'document' ||
              id === 'animation'
            ) {
              onTabChange(id);
            }
          }}
          ariaLabel="Inspector sections"
          testIdPrefix="inspector"
          getIds={(id) => ({ tab: `${id}-tab`, panel: `${id}-panel` })}
        />
      </div>

      <PinsPanel
        active={activeTab === 'pins'}
        artwork={artwork}
        pins={pins}
        selectedPin={selectedPin}
        selectedPinCount={selectedPinCount}
        disabled={disabled}
        editingPinId={editingPinId}
        renameRequest={renameRequest}
        groups={groups}
        selectedPinIds={selectedPinIds}
        editingGroupId={editingGroupId}
        groupRenameRequest={groupRenameRequest}
        onRenamePin={onRenamePin}
        onBeginPinRename={onBeginPinRename}
        onEndPinRename={onEndPinRename}
        onImportClick={onImportClick}
        onSetPinFixed={onSetPinFixed}
        onSetPinStrength={onSetPinStrength}
        onBeginStrengthEdit={onBeginStrengthEdit}
        onEndStrengthEdit={onEndStrengthEdit}
        onMovePin={onMovePin}
        onDeletePin={onDeletePin}
        onSelectGroup={onSelectGroup}
        onRequestCreateGroup={onRequestCreateGroup}
        onBeginGroupRename={onBeginGroupRename}
        onEndGroupRename={onEndGroupRename}
        onRenameGroup={onRenameGroup}
        onAddSelectedToGroup={onAddSelectedToGroup}
        onRemoveSelectedFromGroup={onRemoveSelectedFromGroup}
        onRequestDeleteGroup={onRequestDeleteGroup}
      />

      <LayersPanel
        active={activeTab === 'layers'}
        layers={layers}
        activeLayerId={activeLayerId}
        busy={busy}
        editingLayerId={editingLayerId}
        renameRequest={layerRenameRequest}
        onSelectLayer={onSelectLayer}
        onBeginRename={onBeginLayerRename}
        onEndRename={onEndLayerRename}
        onRenameLayer={onRenameLayer}
        onSetLayerVisible={onSetLayerVisible}
        onSetLayerPlacement={onSetLayerPlacement}
        onMoveLayer={onMoveLayer}
        onRequestDeleteLayer={onRequestDeleteLayer}
        onAddLayer={onAddLayer}
      />

      <DocumentPanel
        active={activeTab === 'document'}
        artwork={artwork}
        rig={rig}
        warnings={warnings}
        disabled={disabled}
        warningsFocusRequest={warningsFocusRequest}
        onDismissWarning={onDismissWarning}
        onWarningsFocusExit={onWarningsFocusExit}
        onMeshOptionChange={onMeshOptionChange}
        onSolverChange={onSolverChange}
      />

      <AnimationPanel
        active={activeTab === 'animation'}
        animation={animation}
        onAddFrame={onAddFrame}
        onDuplicateFrame={onDuplicateFrame}
        onDeleteFrame={onDeleteFrame}
        onSelectFrame={onSelectFrame}
        onStep={onStep}
        onSetFps={onSetFps}
        onSetLoop={onSetLoop}
        onSetPropagate={onSetPropagate}
        onTogglePlay={onTogglePlay}
        onExportFrames={onExportFrames}
      />
    </aside>
  );
}
