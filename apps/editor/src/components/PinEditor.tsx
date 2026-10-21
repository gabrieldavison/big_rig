import { useEffect, useRef, useState } from 'react';

import type { Pin } from '@big-rig/core';

function formatNumber(value: number, digits = 3): string {
  return Number(value.toFixed(digits)).toString();
}

/** Parse a numeric draft, treating empty/whitespace as invalid. */
function parseDraft(raw: string): number | null {
  if (raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

const FIXED_POSITION_REASON =
  'Fixed pins are locked at rest. Unlock the pin to edit its position.';

function pinStateLabel(pin: Pin): string {
  return `${pin.fixed ? 'Fixed' : 'Movable'} · ${Math.round(pin.strength * 100)}%`;
}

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
      className="text-input pin-editor__input"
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
      data-testid={`pin-name-input-${pinId}`}
      aria-label="Pin name"
    />
  );
}

export interface PinEditorProps {
  pin: Pin | null;
  /** Number of selected pins; drives the empty, single, and multi states. */
  selectedPinCount: number;
  disabled: boolean;
  editingPinId: string | null;
  renameRequest: number;
  /** Begin/restart the inline rename for a pin. */
  onRename: (id: string) => void;
  onRenamePin: (id: string, name: string) => void;
  onEndPinRename: () => void;
  onSetFixed: (id: string, fixed: boolean) => void;
  onSetStrength: (id: string, strength: number) => void;
  onBeginStrengthEdit: (id: string) => void;
  onEndStrengthEdit: () => void;
  onMovePin: (id: string, x: number, y: number) => void;
  onDelete: (id: string) => void;
}

/**
 * Selected-pin editor. With exactly one selected pin it edits name, locked
 * state, strength, and position. With several selected pins it shows a concise
 * group summary instead of single-pin fields. Strength has a synchronized
 * slider and numeric field; movable pins also get editable root-space X/Y
 * fields. Numeric fields commit once on Enter/blur, revert on Escape or invalid
 * input, and never overwrite an in-progress draft with store updates
 * (drag/nudge updates the display while a field is not focused).
 */
export function PinEditor({
  pin,
  selectedPinCount,
  disabled,
  editingPinId,
  renameRequest,
  onRename,
  onRenamePin,
  onEndPinRename,
  onSetFixed,
  onSetStrength,
  onBeginStrengthEdit,
  onEndStrengthEdit,
  onMovePin,
  onDelete,
}: PinEditorProps) {
  const strength = pin?.strength ?? 1;
  const positionX = pin?.position.x ?? 0;
  const positionY = pin?.position.y ?? 0;

  const [strengthDraft, setStrengthDraft] = useState(formatNumber(strength, 2));
  const [xDraft, setXDraft] = useState(formatNumber(positionX));
  const [yDraft, setYDraft] = useState(formatNumber(positionY));

  const strengthFocused = useRef(false);
  const xFocused = useRef(false);
  const yFocused = useRef(false);
  const strengthSkipBlur = useRef(false);
  const xSkipBlur = useRef(false);
  const ySkipBlur = useRef(false);

  useEffect(() => {
    if (!strengthFocused.current) setStrengthDraft(formatNumber(strength, 2));
  }, [pin?.id, strength]);

  useEffect(() => {
    if (!xFocused.current) setXDraft(formatNumber(positionX));
  }, [pin?.id, positionX]);

  useEffect(() => {
    if (!yFocused.current) setYDraft(formatNumber(positionY));
  }, [pin?.id, positionY]);

  const revertStrengthDraft = (): void => {
    setStrengthDraft(formatNumber(strength, 2));
  };

  const commitStrengthDraft = (): void => {
    if (pin === null) return;
    const value = parseDraft(strengthDraft);
    if (value === null) {
      revertStrengthDraft();
      return;
    }
    const clamped = Math.min(1, Math.max(0, value));
    setStrengthDraft(formatNumber(clamped, 2));
    onSetStrength(pin.id, clamped);
  };

  const revertXDraft = (): void => {
    setXDraft(formatNumber(positionX));
  };

  const revertYDraft = (): void => {
    setYDraft(formatNumber(positionY));
  };

  const commitXDraft = (): void => {
    if (pin === null) return;
    const value = parseDraft(xDraft);
    if (value === null) {
      revertXDraft();
      return;
    }
    setXDraft(formatNumber(value));
    onMovePin(pin.id, value, pin.position.y);
  };

  const commitYDraft = (): void => {
    if (pin === null) return;
    const value = parseDraft(yDraft);
    if (value === null) {
      revertYDraft();
      return;
    }
    setYDraft(formatNumber(value));
    onMovePin(pin.id, pin.position.x, value);
  };

  const positionDisabled = disabled || pin?.fixed === true;
  const positionReason = pin?.fixed === true ? FIXED_POSITION_REASON : undefined;
  const editing = pin !== null && editingPinId === pin.id;

  return (
    <section
      className="panel__section panel__section--selected"
      aria-labelledby="inspector-selected-heading"
    >
      <h3 className="panel__subheading" id="inspector-selected-heading">
        Selected pin
      </h3>
      {pin === null || selectedPinCount > 1 ? (
        selectedPinCount > 1 ? (
          <div className="panel__empty" data-testid="inspector-selected-multi">
            <p data-testid="selected-pins-summary">{selectedPinCount} pins selected</p>
            <p className="panel__hint">
              Dragging any selected pin moves the group; fixed pins stay locked at rest.
            </p>
          </div>
        ) : (
          <div className="panel__empty" data-testid="inspector-selected-empty">
            <p className="panel__hint">No pin selected</p>
            <p className="panel__hint">
              Select a pin on the canvas to edit its locked state, strength, and position.
            </p>
          </div>
        )
      ) : (
        <>
          <div className="pin-editor__heading">
            <p className="pin-editor__title" data-testid="selected-pin-heading">
              {editing ? (
                <PinNameInput
                  key={pin.id}
                  pinId={pin.id}
                  name={pin.name}
                  renameRequest={renameRequest}
                  onCommit={(name) => onRenamePin(pin.id, name)}
                  onExit={onEndPinRename}
                />
              ) : (
                <span
                  className="pin-editor__name"
                  data-testid="selected-pin-name"
                  title={pin.name}
                  onDoubleClick={() => onRename(pin.id)}
                >
                  {pin.name}
                </span>
              )}
              <span className="pin-editor__state" data-testid="selected-pin-state">
                {pinStateLabel(pin)}
              </span>
            </p>
            <button
              type="button"
              className="ui-button ui-button--small"
              onClick={() => onRename(pin.id)}
              data-testid="pin-rename"
              aria-label={`Rename ${pin.name}`}
              title="Rename the selected pin"
            >
              Rename
            </button>
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={pin.fixed}
              onChange={(event) => onSetFixed(pin.id, event.currentTarget.checked)}
              data-testid="inspector-pin-fixed"
            />
            Fixed (locked at rest)
          </label>

          <div className="field-row pin-editor__strength">
            <div className="field-row__label">
              <label htmlFor="inspector-pin-strength-value">Strength</label>
              <span className="field-row__unit">0–1</span>
            </div>
            <div className="pin-editor__strength-controls">
              <input
                id="inspector-pin-strength"
                className="range-input"
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={pin.strength}
                onChange={(event) => onSetStrength(pin.id, Number(event.currentTarget.value))}
                onFocus={() => onBeginStrengthEdit(pin.id)}
                onBlur={onEndStrengthEdit}
                onPointerUp={onEndStrengthEdit}
                data-testid="inspector-pin-strength"
                aria-label="Pin strength (0 to 1)"
                aria-valuetext={`${Math.round(pin.strength * 100)} percent`}
                disabled={disabled}
              />
              <input
                id="inspector-pin-strength-value"
                className="number-input pin-editor__strength-value"
                type="number"
                min={0}
                max={1}
                step={0.01}
                value={strengthDraft}
                onChange={(event) => setStrengthDraft(event.currentTarget.value)}
                onFocus={() => {
                  strengthFocused.current = true;
                }}
                onBlur={() => {
                  strengthFocused.current = false;
                  if (strengthSkipBlur.current) {
                    strengthSkipBlur.current = false;
                    return;
                  }
                  commitStrengthDraft();
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    event.currentTarget.blur();
                  } else if (event.key === 'Escape') {
                    event.preventDefault();
                    strengthSkipBlur.current = true;
                    strengthFocused.current = false;
                    revertStrengthDraft();
                    event.currentTarget.blur();
                  }
                }}
                data-testid="inspector-pin-strength-value"
                aria-label="Pin strength value"
                disabled={disabled}
              />
            </div>
          </div>

          <div className="pin-editor__position">
            <label className="field-row" htmlFor="inspector-pin-x">
              <span className="field-row__label">
                Position X <span className="field-row__unit">units</span>
              </span>
              <input
                id="inspector-pin-x"
                className="number-input"
                type="number"
                step={0.001}
                value={xDraft}
                onChange={(event) => setXDraft(event.currentTarget.value)}
                onFocus={() => {
                  xFocused.current = true;
                }}
                onBlur={() => {
                  xFocused.current = false;
                  if (xSkipBlur.current) {
                    xSkipBlur.current = false;
                    return;
                  }
                  commitXDraft();
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    event.currentTarget.blur();
                  } else if (event.key === 'Escape') {
                    event.preventDefault();
                    xSkipBlur.current = true;
                    xFocused.current = false;
                    revertXDraft();
                    event.currentTarget.blur();
                  }
                }}
                data-testid="inspector-pin-x"
                aria-label="Position X"
                title={positionReason}
                disabled={positionDisabled}
              />
            </label>
            <label className="field-row" htmlFor="inspector-pin-y">
              <span className="field-row__label">
                Position Y <span className="field-row__unit">units</span>
              </span>
              <input
                id="inspector-pin-y"
                className="number-input"
                type="number"
                step={0.001}
                value={yDraft}
                onChange={(event) => setYDraft(event.currentTarget.value)}
                onFocus={() => {
                  yFocused.current = true;
                }}
                onBlur={() => {
                  yFocused.current = false;
                  if (ySkipBlur.current) {
                    ySkipBlur.current = false;
                    return;
                  }
                  commitYDraft();
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    event.currentTarget.blur();
                  } else if (event.key === 'Escape') {
                    event.preventDefault();
                    ySkipBlur.current = true;
                    yFocused.current = false;
                    revertYDraft();
                    event.currentTarget.blur();
                  }
                }}
                data-testid="inspector-pin-y"
                aria-label="Position Y"
                title={positionReason}
                disabled={positionDisabled}
              />
            </label>
          </div>
          {pin.fixed && (
            <p className="field-row__hint" data-testid="inspector-pin-fixed-reason">
              {FIXED_POSITION_REASON}
            </p>
          )}

          <dl className="property-list">
            <div>
              <dt>Rest</dt>
              <dd data-testid="inspector-pin-rest">
                {formatNumber(pin.rest.x)}, {formatNumber(pin.rest.y)}
              </dd>
            </div>
          </dl>

          <button
            type="button"
            className="ui-button ui-button--small"
            onClick={() => onDelete(pin.id)}
            data-testid="inspector-pin-delete"
            title="Delete the selected pin (Delete/Backspace)"
          >
            Delete Pin
          </button>
        </>
      )}
    </section>
  );
}
