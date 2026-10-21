import { useCallback, useState, type RefObject } from 'react';

import type { EditorState } from '../state/editorState';
import { DetailsPopover } from './DetailsPopover';
import { DetailsIcon, WarningIcon } from './icons';

interface StatusBarProps {
  state: EditorState;
  dragReadout: { x: number; y: number } | null;
  detailsButtonRef: RefObject<HTMLButtonElement | null>;
  /** Open the Document tab and request focus on its warnings list. */
  onActivateWarnings: () => void;
}

export function StatusBar({
  state,
  dragReadout,
  detailsButtonRef,
  onActivateWarnings,
}: StatusBarProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const warningCount = state.warnings.length;
  const pinCount = state.rig?.session.pins.length ?? 0;
  const solverType = state.rig?.session.solver.type ?? null;
  const working = state.phase === 'loading' || state.busy !== null;

  const closeDetails = useCallback(() => {
    setDetailsOpen(false);
  }, []);

  return (
    <footer className="status-bar" aria-label="Status">
      {working && (
        <span className="status-bar__busy" data-testid="status-busy" aria-hidden="true">
          <span className="status-bar__spinner" aria-hidden="true" />
        </span>
      )}
      <span
        className="status-bar__message"
        data-testid="status-message"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        title={state.statusMessage}
      >
        {state.statusMessage}
      </span>
      {dragReadout !== null && (
        <span
          className="status-bar__readout"
          data-testid="drag-readout"
          aria-live="off"
        >
          X {dragReadout.x.toFixed(3)} · Y {dragReadout.y.toFixed(3)}
        </span>
      )}

      <div className="status-bar__metrics">
        {warningCount > 0 && (
          <button
            type="button"
            className="ui-button ui-button--small status-bar__warnings-badge"
            onClick={onActivateWarnings}
            aria-label={`Warnings: ${warningCount}. Show warnings in the Document tab.`}
            data-testid="status-warnings"
            title="Show warnings in the Document tab"
          >
            <WarningIcon size={14} />
            <span>Warnings: {warningCount}</span>
          </button>
        )}
        <span className="status-bar__item" title="Current zoom">
          Zoom{' '}
          <strong data-testid="status-zoom">
            {state.artwork === null ? '—' : `${Math.round(state.viewport.zoom * 100)}%`}
          </strong>
        </span>
        <span className="status-bar__item" title="Pins in the current rig">
          Pins <strong data-testid="status-pins">{pinCount}</strong>
        </span>
        <span
          className="status-bar__item status-bar__item--solver"
          title="Active solver"
        >
          Solver{' '}
          <strong data-testid="status-solver-type">
            {solverType === null ? '—' : solverType.toUpperCase()}
          </strong>
        </span>
        <span
          className="status-bar__item"
          title="Unsaved changes are cleared by saving or loading a rig"
        >
          <strong data-testid="status-dirty" data-dirty={state.dirty}>
            {state.dirty ? 'Unsaved' : 'Clean'}
          </strong>
        </span>

        <div className="status-bar__details">
          <button
            ref={detailsButtonRef}
            type="button"
            className="ui-button ui-button--small status-bar__details-button"
            onClick={() => setDetailsOpen((open) => !open)}
            aria-expanded={detailsOpen}
            aria-controls="details-popover"
            aria-haspopup="dialog"
            data-testid="details-button"
            title="Show document, mesh, solver, pin, and warning details"
          >
            <DetailsIcon size={16} />
            Details
          </button>
          <DetailsPopover
            open={detailsOpen}
            onClose={closeDetails}
            triggerRef={detailsButtonRef}
            state={state}
          />
        </div>
      </div>
    </footer>
  );
}
