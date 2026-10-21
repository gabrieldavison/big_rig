import type { Pin } from '@big-rig/core';

import type { ImportedArtwork } from '../state/editorState';
import { PinEditor } from './PinEditor';
import { PinList } from './PinList';

export interface PinsPanelProps {
  active: boolean;
  artwork: ImportedArtwork | null;
  pins: readonly Pin[];
  selectedPin: Pin | null;
  disabled: boolean;
  editingPinId: string | null;
  renameRequest: number;
  onSelectPin: (id: string) => void;
  onRenamePin: (id: string, name: string) => void;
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
}

/** Pins tab: compact pin list plus the selected-pin editor. */
export function PinsPanel({
  active,
  artwork,
  pins,
  selectedPin,
  disabled,
  editingPinId,
  renameRequest,
  onSelectPin,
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
        ) : (
          <PinList
            pins={pins}
            selectedPinId={selectedPin?.id ?? null}
            editingPinId={editingPinId}
            renameRequest={renameRequest}
            onSelectPin={onSelectPin}
            onRenamePin={onRenamePin}
            onBeginPinRename={onBeginPinRename}
            onEndPinRename={onEndPinRename}
          />
        )}
      </section>

      <PinEditor
        pin={selectedPin}
        disabled={disabled}
        onRename={onBeginPinRename}
        onSetFixed={onSetPinFixed}
        onSetStrength={onSetPinStrength}
        onBeginStrengthEdit={onBeginStrengthEdit}
        onEndStrengthEdit={onEndStrengthEdit}
        onMovePin={onMovePin}
        onDelete={onDeletePin}
      />
    </div>
  );
}
