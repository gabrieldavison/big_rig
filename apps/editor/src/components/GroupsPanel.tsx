import type { PinGroup } from '@big-rig/core';

import type { NameMutationResult } from '../state/editorState';
import { InlineNameInput } from './InlineNameInput';

function pinCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'pin' : 'pins'}`;
}

export interface GroupsPanelProps {
  groups: readonly PinGroup[];
  selectedPinIds: readonly string[];
  disabled: boolean;
  editingGroupId: string | null;
  renameRequest: number;
  onSelectGroup: (group: PinGroup) => void;
  onRequestCreate: () => void;
  onBeginRename: (group: PinGroup) => void;
  onEndRename: () => void;
  onRenameGroup: (name: string, newName: string) => NameMutationResult;
  onAddSelected: (name: string) => void;
  onRemoveSelected: (name: string) => void;
  onRequestDelete: (group: PinGroup) => void;
}

/** Groups section of the Pins tab. Selection is derived from the pin selection. */
export function GroupsPanel({
  groups,
  selectedPinIds,
  disabled,
  editingGroupId,
  renameRequest,
  onSelectGroup,
  onRequestCreate,
  onBeginRename,
  onEndRename,
  onRenameGroup,
  onAddSelected,
  onRemoveSelected,
  onRequestDelete,
}: GroupsPanelProps) {
  return (
    <section className="panel__section groups" aria-labelledby="inspector-groups-heading">
      <div className="groups__header">
        <h3 className="panel__subheading" id="inspector-groups-heading">
          Groups ({groups.length})
        </h3>
        <button
          type="button"
          className="ui-button ui-button--small"
          onClick={onRequestCreate}
          disabled={disabled || selectedPinIds.length === 0}
          title={
            selectedPinIds.length === 0
              ? 'Select at least one pin to create a group'
              : 'Create a group from the current selection'
          }
          data-testid="group-new"
        >
          New group…
        </button>
      </div>

      {groups.length === 0 ? (
        <p className="group-empty" data-testid="groups-empty">
          No groups yet
        </p>
      ) : (
        <ul className="group-list">
          {groups.map((group) => {
            const memberIds = new Set(group.pinIds);
            const selectedMembers = selectedPinIds.filter((id) => memberIds.has(id));
            const addDisabled =
              disabled ||
              selectedPinIds.length === 0 ||
              selectedPinIds.every((id) => memberIds.has(id));
            const removeDisabled =
              disabled || selectedPinIds.length === 0 || selectedMembers.length === 0;

            return (
              <li key={group.id} className="group-row" data-testid={group.id}>
                <div className="group-row__main">
                  {editingGroupId === group.id ? (
                    <InlineNameInput
                      testId={`group-name-input-${group.id}`}
                      label="Group name"
                      initialValue={group.name}
                      request={renameRequest}
                      onCommit={(newName) => onRenameGroup(group.name, newName)}
                      onExit={onEndRename}
                      errorTestId={`group-name-error-${group.id}`}
                    />
                  ) : (
                    <button
                      type="button"
                      className="group-row__name"
                      onClick={() => onSelectGroup(group)}
                      title={group.name}
                      aria-label={`Select pins in ${group.name}`}
                      data-testid={`group-select-${group.id}`}
                    >
                      {group.name}
                    </button>
                  )}
                  <span
                    className="group-row__count"
                    data-testid={`group-count-${group.id}`}
                  >
                    {pinCountLabel(group.pinIds.length)}
                  </span>
                </div>
                <div className="group-row__actions">
                  <button
                    type="button"
                    className="ui-button ui-button--small"
                    onClick={() => onAddSelected(group.name)}
                    disabled={addDisabled}
                    aria-label={`Add selected pins to ${group.name}`}
                    data-testid={`group-add-${group.id}`}
                  >
                    Add selected
                  </button>
                  <button
                    type="button"
                    className="ui-button ui-button--small"
                    onClick={() => onRemoveSelected(group.name)}
                    disabled={removeDisabled}
                    aria-label={`Remove selected pins from ${group.name}`}
                    data-testid={`group-remove-${group.id}`}
                  >
                    Remove selected
                  </button>
                  <button
                    type="button"
                    className="ui-button ui-button--small"
                    onClick={() => onBeginRename(group)}
                    disabled={disabled}
                    aria-label={`Rename ${group.name}`}
                    data-testid={`group-rename-${group.id}`}
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    className="ui-button ui-button--small"
                    onClick={() => onRequestDelete(group)}
                    disabled={disabled}
                    aria-label={`Delete ${group.name}`}
                    data-testid={`group-delete-${group.id}`}
                  >
                    Delete
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
