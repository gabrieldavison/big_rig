import { useRef, useState } from 'react';

import type { PinGroup } from '@big-rig/core';

import { Dialog } from './Dialog';

function pinCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'pin' : 'pins'}`;
}

function pointCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'point' : 'points'}`;
}

export interface CreateGroupDialogProps {
  groups: readonly PinGroup[];
  selectedPinCount: number;
  onCancel: () => void;
  /** Store command; returns the created group or null. */
  onCreate: (name: string) => PinGroup | null;
  onCreated: (group: PinGroup) => void;
}

/** Create a group from the current pin selection. */
export function CreateGroupDialog({
  groups,
  selectedPinCount,
  onCancel,
  onCreate,
  onCreated,
}: CreateGroupDialogProps) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const focusInput = (): void => {
    inputRef.current?.focus();
    inputRef.current?.select();
  };

  const submit = (): void => {
    const trimmed = name.trim();
    if (trimmed === '') {
      setError('A group name cannot be empty.');
      focusInput();
      return;
    }
    if (groups.some((group) => group.name === trimmed)) {
      setError(`A group named “${trimmed}” already exists.`);
      focusInput();
      return;
    }

    const group = onCreate(trimmed);
    if (group === null) {
      setError('The group could not be created; check the name and try again.');
      focusInput();
      return;
    }
    setError(null);
    onCreated(group);
  };

  return (
    <Dialog
      testId="group-create-dialog"
      title="New group"
      initialFocusTestId="group-create-name"
      onCancel={onCancel}
      actions={
        <>
          <button
            type="button"
            className="ui-button"
            onClick={onCancel}
            data-testid="group-create-cancel"
          >
            Cancel
          </button>
          <button
            type="button"
            className="ui-button ui-button--primary"
            onClick={submit}
            data-testid="group-create-confirm"
          >
            Create group
          </button>
        </>
      }
    >
      <p>
        The current {pinCountLabel(selectedPinCount)}{' '}
        {selectedPinCount === 1
          ? 'becomes the initial member of this group.'
          : 'become the initial members of this group.'}
      </p>
      <input
        ref={inputRef}
        className="text-input"
        type="text"
        value={name}
        onChange={(event) => setName(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          submit();
        }}
        autoComplete="off"
        spellCheck={false}
        data-testid="group-create-name"
        aria-label="Group name"
        aria-invalid={error !== null}
        aria-describedby={error !== null ? 'group-create-error' : undefined}
      />
      {error !== null && (
        <p
          className="inline-name-error"
          role="alert"
          id="group-create-error"
          data-testid="group-create-error"
        >
          {error}
        </p>
      )}
    </Dialog>
  );
}

export interface DeleteGroupDialogProps {
  group: PinGroup;
  onCancel: () => void;
  onDeleteOnly: () => void;
  onDeleteWithPins: () => void;
}

/** Choose between deleting only the group or the group and its member pins. */
export function DeleteGroupDialog({
  group,
  onCancel,
  onDeleteOnly,
  onDeleteWithPins,
}: DeleteGroupDialogProps) {
  return (
    <Dialog
      testId="group-delete-dialog"
      title={`Delete group “${group.name}”?`}
      initialFocusTestId="group-delete-cancel"
      onCancel={onCancel}
      actions={
        <>
          <button
            type="button"
            className="ui-button"
            onClick={onDeleteOnly}
            data-testid="group-delete-only"
          >
            Delete group only
          </button>
          <button
            type="button"
            className="ui-button ui-button--danger"
            onClick={onDeleteWithPins}
            data-testid="group-delete-with-pins"
          >
            Delete group and {pointCountLabel(group.pinIds.length)}
          </button>
          <button
            type="button"
            className="ui-button"
            onClick={onCancel}
            data-testid="group-delete-cancel"
          >
            Cancel
          </button>
        </>
      }
    >
      <p>
        Group “{group.name}” has {pinCountLabel(group.pinIds.length)}.
      </p>
      <p>
        Deleting the points also removes them from any other groups that contain
        them.
      </p>
    </Dialog>
  );
}
