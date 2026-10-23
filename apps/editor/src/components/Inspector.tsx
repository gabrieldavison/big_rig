import type { MeshOptions, Pin, PinGroup, SolverOptions } from '@big-rig/core';

import type {
  EditorWarning,
  ImportedArtwork,
  NameMutationResult,
  RigEditorState,
} from '../state/editorState';
import { DocumentPanel } from './DocumentPanel';
import { CollapseIcon } from './icons';
import { PinsPanel } from './PinsPanel';
import { TabBar } from './TabBar';

export type InspectorTabId = 'pins' | 'document';

const INSPECTOR_TABS = [
  { id: 'pins', label: 'Pins' },
  { id: 'document', label: 'Document' },
] as const;

interface InspectorProps {
  artwork: ImportedArtwork | null;
  rig: RigEditorState | null;
  selectedPin: Pin | null;
  selectedPinCount: number;
  warnings: EditorWarning[];
  busy: string | null;
  activeTab: InspectorTabId;
  collapsed: boolean;
  editingPinId: string | null;
  renameRequest: number;
  editingGroupId: string | null;
  groupRenameRequest: number;
  warningsFocusRequest: number;
  onTabChange: (tab: InspectorTabId) => void;
  onCollapse: () => void;
  onBeginPinRename: (id: string) => void;
  onEndPinRename: () => void;
  onImportClick: () => void;
  onActivateAddPin: () => void;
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
}

/**
 * Inspector landmark: heading, busy notice, `Pins` / `Document` tabs, and both
 * tab panels. Both panels stay mounted (decision D13); the inactive one is
 * `hidden`, so inline drafts survive a tab switch and warnings focus stays
 * deterministic.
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
  onTabChange,
  onCollapse,
  onBeginPinRename,
  onEndPinRename,
  onImportClick,
  onActivateAddPin,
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
          onChange={(id) => onTabChange(id === 'document' ? 'document' : 'pins')}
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
        onActivateAddPin={onActivateAddPin}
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
    </aside>
  );
}
