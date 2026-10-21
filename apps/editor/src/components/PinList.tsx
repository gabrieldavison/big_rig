import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

import type { Pin } from '@big-rig/core';

interface PinNameInputProps {
  pinId: string;
  name: string;
  renameRequest: number;
  onCommit: (name: string) => void;
  onExit: () => void;
}

/**
 * Inline pin-name field.
 *
 * The component is mounted per edit session (keyed by pin id) and focused on
 * mount. `renameRequest` bumps re-focus an already editing field without
 * discarding the draft. Exactly one terminal event commits: `Enter` and blur
 * commit, `Escape` reverts; the first terminal event wins so an unmount-related
 * blur cannot produce a second history entry.
 */
function PinNameInput({
  pinId,
  name,
  renameRequest,
  onCommit,
  onExit,
}: PinNameInputProps) {
  const [draft, setDraft] = useState(name);
  const finished = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (input === null) return;
    input.focus();
    input.select();
  }, [renameRequest]);

  const finish = (commit: boolean): void => {
    if (finished.current) return;
    finished.current = true;
    const trimmed = draft.trim();
    // Empty/whitespace names are rejected: the stored name is left untouched.
    if (commit && trimmed !== '') onCommit(trimmed);
    onExit();
  };

  return (
    <input
      ref={inputRef}
      className="text-input pin-row__input"
      type="text"
      value={draft}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          finish(true);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          finish(false);
        }
      }}
      autoComplete="off"
      spellCheck={false}
      data-testid={`pin-row-name-input-${pinId}`}
      aria-label="Pin name"
    />
  );
}

function pinStateLabel(pin: Pin): string {
  return `${pin.fixed ? 'Fixed' : 'Movable'} · ${Math.round(pin.strength * 100)}%`;
}

export interface PinListProps {
  pins: readonly Pin[];
  selectedPinId: string | null;
  editingPinId: string | null;
  renameRequest: number;
  onSelectPin: (id: string) => void;
  onRenamePin: (id: string, name: string) => void;
  onBeginPinRename: (id: string) => void;
  onEndPinRename: () => void;
}

/**
 * Compact selectable pin list. Rows are the keyboard path to every pin; the
 * selected row keeps its `Movable · 100%` / `Fixed · 100%` text so selection is
 * never conveyed by colour alone. Lock/delete live only in the editor.
 */
export function PinList({
  pins,
  selectedPinId,
  editingPinId,
  renameRequest,
  onSelectPin,
  onRenamePin,
  onBeginPinRename,
  onEndPinRename,
}: PinListProps) {
  const listRef = useRef<HTMLUListElement>(null);

  // Tab/Shift+Tab move between adjacent pins only while focus is already on a
  // row button. Everywhere else (header, tabs, inspector fields, dialogs) Tab
  // stays native. At either end we let native Tab leave the list so the
  // selected-pin editor and the rest of the inspector stay reachable.
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>): void => {
    if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const button = target.closest<HTMLButtonElement>('.pin-row__select');
    if (button === null) return;
    const currentId = button.dataset['pinId'];
    const index = pins.findIndex((pin) => pin.id === currentId);
    if (index < 0 || pins.length === 0) return;
    // With one row there is no adjacent pin; keep native Tab behavior.
    if (pins.length < 2) return;

    const nextIndex = index + (event.shiftKey ? -1 : 1);
    // Do not wrap: at the list ends, native Tab leaves the pin list.
    if (nextIndex < 0 || nextIndex >= pins.length) return;
    const next = pins[nextIndex];
    if (next === undefined) return;

    event.preventDefault();
    onSelectPin(next.id);
    const nextButton = listRef.current?.querySelector<HTMLElement>(
      `[data-testid="pin-row-select-${CSS.escape(next.id)}"]`,
    );
    nextButton?.focus();
  };

  return (
    <ul
      ref={listRef}
      className="pin-list"
      data-testid="pin-list"
      aria-label="Pin list"
      onKeyDown={onKeyDown}
    >
      {pins.map((pin) => {
        const selected = pin.id === selectedPinId;
        const editing = pin.id === editingPinId;
        const stateLabel = pinStateLabel(pin);
        return (
          <li
            key={pin.id}
            className={`pin-row${selected ? ' pin-row--selected' : ''}${
              editing ? ' pin-row--editing' : ''
            }`}
            data-testid={`pin-row-${pin.id}`}
            data-pin-fixed={pin.fixed}
          >
            {editing ? (
              <div className="pin-row__edit">
                <PinNameInput
                  key={pin.id}
                  pinId={pin.id}
                  name={pin.name}
                  renameRequest={renameRequest}
                  onCommit={(name) => onRenamePin(pin.id, name)}
                  onExit={onEndPinRename}
                />
                <span className="pin-row__state">{stateLabel}</span>
              </div>
            ) : (
              <button
                type="button"
                className="pin-row__select"
                aria-pressed={selected}
                onClick={() => onSelectPin(pin.id)}
                data-testid={`pin-row-select-${pin.id}`}
                data-pin-id={pin.id}
                title={`Select ${pin.name}`}
              >
                <span
                  className="pin-row__name"
                  data-testid={`pin-row-name-${pin.id}`}
                  onDoubleClick={() => onBeginPinRename(pin.id)}
                >
                  {pin.name}
                </span>
                <span className="pin-row__state">{stateLabel}</span>
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
