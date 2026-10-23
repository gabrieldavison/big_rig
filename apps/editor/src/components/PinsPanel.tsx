import type { Pin, PinGroup } from '@big-rig/core';

import type { ImportedArtwork, NameMutationResult } from '../state/editorState';
import { GroupsPanel } from './GroupsPanel';
import { PinEditor } from './PinEditor';

export interface PinsPanelProps {
  active: boolean;
  artwork: ImportedArtwork | null;
  pins: readonly Pin[];
  selectedPin: Pin | null;
  selectedPinCount: number;
  disabled: boolean;
  editingPinId: string | null;
  renameRequest: number;
  groups: readonly PinGroup[];
  selectedPinIds: readonly string[];
  editingGroupId: string | null;
  groupRenameRequest: number;
  onRenamePin: (id: string, name: string) => NameMutationResult;
  onBeginPinRename: (id: string) => void;
  onEndPinRename: () => void;
  onImportClick: () => void;
  onActivateAddPin: () => void;
  onSetPinFixed: (id: string, fixed: boolean) => void;
  onSetPinStrength: (id: string, strength: number) => void;
  onBeginStrengthEdit: (id: string) => void;
  onEndStrengthEdit: () => void;
  onMovePin: (id: string, x: number, y: number) => void;
  onDeletePin: (id: string) => void;
  onSelectGroup: (group: PinGroup) => void;
  onRequestCreateGroup: () => void;
  onBeginGroupRename: (group: PinGroup) => void;
  onEndGroupRename: () => void;
  onRenameGroup: (name: string, newName: string) => NameMutationResult;
  onAddSelectedToGroup: (name: string) => void;
  onRemoveSelectedFromGroup: (name: string) => void;
  onRequestDeleteGroup: (group: PinGroup) => void;
}

/**
 * Pins tab: pin count plus import/empty states, then the selected-pin editor.
 * Selection now lives on the canvas, so there is no pin row list.
 */
export function PinsPanel({
  active,
  artwork,
  pins,
  selectedPin,
  selectedPinCount,
  disabled,
  editingPinId,
  renameRequest,
  groups,
  selectedPinIds,
  editingGroupId,
  groupRenameRequest,
  onRenamePin,
  onBeginPinRename,
  onEndPinRename,
  onImportClick,
  onActivateAddPin,
  onSetPinFixed,
  onSetPinStrength,
  onBeginStrengthEdit,
  onEndStrengthEdit,
  onMovePin,
  onDeletePin,
  onSelectGroup,
  onRequestCreateGroup,
  onBeginGroupRename,
  onEndGroupRename,
  onRenameGroup,
  onAddSelectedToGroup,
  onRemoveSelectedFromGroup,
  onRequestDeleteGroup,
}: PinsPanelProps) {
  return (
    <div
      className="inspector-panel"
      id="pins-panel"
      role="tabpanel"
      aria-labelledby="pins-tab"
      data-testid="pins-panel"
      hidden={!active}
    >
      <section className="panel__section" aria-labelledby="inspector-pins-heading">
        <h3 className="panel__subheading" id="inspector-pins-heading">
          Pins ({pins.length})
        </h3>
        {artwork === null ? (
          <div className="panel__empty" data-testid="inspector-pins-empty">
            <p className="panel__hint">Import an SVG to add pins</p>
            <button
              type="button"
              className="ui-button ui-button--small"
              onClick={onImportClick}
              data-testid="pins-empty-import"
            >
              Import…
            </button>
          </div>
        ) : pins.length === 0 ? (
          <div className="panel__empty" data-testid="inspector-pins-empty">
            <p className="panel__hint">No pins yet</p>
            <button
              type="button"
              className="ui-button ui-button--small"
              onClick={onActivateAddPin}
              data-testid="pins-empty-add"
            >
              Add Pin
            </button>
          </div>
        ) : null}
      </section>

      <PinEditor
        pin={selectedPin}
        selectedPinCount={selectedPinCount}
        disabled={disabled}
        editingPinId={editingPinId}
        renameRequest={renameRequest}
        onRename={onBeginPinRename}
        onRenamePin={onRenamePin}
        onEndPinRename={onEndPinRename}
        onSetFixed={onSetPinFixed}
        onSetStrength={onSetPinStrength}
        onBeginStrengthEdit={onBeginStrengthEdit}
        onEndStrengthEdit={onEndStrengthEdit}
        onMovePin={onMovePin}
        onDelete={onDeletePin}
      />

      {artwork !== null && (
        <GroupsPanel
          groups={groups}
          selectedPinIds={selectedPinIds}
          disabled={disabled}
          editingGroupId={editingGroupId}
          renameRequest={groupRenameRequest}
          onSelectGroup={onSelectGroup}
          onRequestCreate={onRequestCreateGroup}
          onBeginRename={onBeginGroupRename}
          onEndRename={onEndGroupRename}
          onRenameGroup={onRenameGroup}
          onAddSelected={onAddSelectedToGroup}
          onRemoveSelected={onRemoveSelectedFromGroup}
          onRequestDelete={onRequestDeleteGroup}
        />
      )}
    </div>
  );
}
