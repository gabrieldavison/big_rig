import type { Pin } from '@big-rig/core';

import type { EditorTool } from '../state/editorState';

interface ToolPaletteProps {
  tool: EditorTool;
  /** Artwork must be imported before pin tools can do anything useful. */
  hasArtwork: boolean;
  selectedPin: Pin | null;
  onToolChange: (tool: EditorTool) => void;
  onToggleSelectedFixed: () => void;
  onDeleteSelected: () => void;
}

export function ToolPalette({
  tool,
  hasArtwork,
  selectedPin,
  onToolChange,
  onToggleSelectedFixed,
  onDeleteSelected,
}: ToolPaletteProps) {
  const pinLabel = selectedPin === null ? 'No pin selected' : selectedPin.name;

  return (
    <nav className="panel panel--tools" aria-label="Tools">
      <h2 className="panel__heading">Tools</h2>
      <div className="tool-list" role="group" aria-label="Tool palette">
        <button
          type="button"
          className="ui-button tool-button"
          aria-pressed={tool === 'select'}
          onClick={() => onToolChange('select')}
          data-testid="tool-select"
          title="Select/Move (V). Click a pin to select; drag a movable pin."
        >
          <span className="tool-button__key" aria-hidden="true">
            V
          </span>
          Select / Move
        </button>
        <button
          type="button"
          className="ui-button tool-button"
          aria-pressed={tool === 'add-pin'}
          onClick={() => onToolChange('add-pin')}
          data-testid="tool-add-pin"
          title="Add Pin (P). Click the artwork to insert a pin; posed clicks are inverse-mapped."
        >
          <span className="tool-button__key" aria-hidden="true">
            P
          </span>
          Add Pin
        </button>
        <button
          type="button"
          className="ui-button tool-button"
          aria-pressed={tool === 'pan'}
          onClick={() => onToolChange('pan')}
          data-testid="tool-pan"
          title="Pan (H). Drag the artboard; hold Space for temporary pan."
        >
          <span className="tool-button__key" aria-hidden="true">
            H
          </span>
          Pan
        </button>
      </div>

      <div className="panel__section">
        <h3 className="panel__subheading">Selected pin</h3>
        <p className="panel__hint" data-testid="selected-pin-label">
          {pinLabel}
          {selectedPin === null ? '' : selectedPin.fixed ? ' · fixed' : ' · movable'}
        </p>
        <div className="pin-action-list">
          <button
            type="button"
            className="ui-button ui-button--small"
            disabled={!hasArtwork || selectedPin === null}
            onClick={onToggleSelectedFixed}
            data-testid="pin-lock-toggle"
            title="Lock or unlock the selected pin (L)"
          >
            {selectedPin?.fixed === true ? 'Unlock Pin' : 'Lock Pin'}
          </button>
          <button
            type="button"
            className="ui-button ui-button--small"
            disabled={!hasArtwork || selectedPin === null}
            onClick={onDeleteSelected}
            data-testid="pin-delete"
            title="Delete the selected pin (Delete/Backspace)"
          >
            Delete Pin
          </button>
        </div>
      </div>

      <div className="panel__section">
        <h3 className="panel__subheading">Shortcuts</h3>
        <dl className="shortcut-list">
          <div>
            <dt>V / P</dt>
            <dd>Select / Add pin</dd>
          </div>
          <div>
            <dt>H / Space</dt>
            <dd>Pan</dd>
          </div>
          <div>
            <dt>M</dt>
            <dd>Toggle mesh</dd>
          </div>
          <div>
            <dt>Arrows</dt>
            <dd>Nudge pin</dd>
          </div>
          <div>
            <dt>Shift+Arrows</dt>
            <dd>Nudge ×5</dd>
          </div>
          <div>
            <dt>Delete</dt>
            <dd>Delete pin</dd>
          </div>
          <div>
            <dt>L</dt>
            <dd>Lock / unlock</dd>
          </div>
          <div>
            <dt>⌘Z / ⇧⌘Z</dt>
            <dd>Undo / redo</dd>
          </div>
          <div>
            <dt>Esc</dt>
            <dd>Cancel / deselect</dd>
          </div>
          <div>
            <dt>⌘⇧R</dt>
            <dd>Reset pose</dd>
          </div>
          <div>
            <dt>0 / + / −</dt>
            <dd>Fit / zoom</dd>
          </div>
        </dl>
      </div>

      <p className="panel__hint">
        Pins deform the artwork live through a dense polyline preview. The preview is not the
        vector export path.
      </p>
    </nav>
  );
}
