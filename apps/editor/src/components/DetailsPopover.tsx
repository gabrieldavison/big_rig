import { CORE_VERSION } from '@big-rig/core';
import { useEffect, useRef, type RefObject } from 'react';

import { activeArtwork, activeRig, type EditorState } from '../state/editorState';
import { Popover } from './Popover';

interface DetailsPopoverProps {
  open: boolean;
  onClose: () => void;
  triggerRef: RefObject<HTMLElement | null>;
  state: EditorState;
}

function formatDuration(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${value.toFixed(value < 10 ? 1 : 0)} ms`;
}

function formatNumber(value: number, digits = 3): string {
  return Number(value.toFixed(digits)).toString();
}

/**
 * Non-modal technical readouts for the current document.
 *
 * Diagnostics that used to live in the status bar keep their `status-*` hooks
 * here (D9); Details-only values use `details-*`.
 */
export function DetailsPopover({ open, onClose, triggerRef, state }: DetailsPopoverProps) {
  const artwork = activeArtwork(state);
  const rig = activeRig(state);
  const displayMesh = rig?.session.mesh ?? artwork?.mesh ?? null;
  const options = displayMesh?.generator.options ?? null;
  const selectedPin =
    rig?.session.pins.find((pin) => pin.id === rig.selectedPinId) ?? null;
  const solver = rig?.session.solver ?? null;
  const influenceRadius = rig?.session.influenceRadius ?? null;
  const sourceHash = artwork?.sourceHash ?? null;
  const rigFile = state.rigFile;
  const sourceText = artwork === null ? 'No document' : artwork.fileName;
  const hashText = sourceHash === null ? '—' : `${sourceHash.slice(0, 8)}…`;
  const rigText =
    rigFile === null
      ? '—'
      : `${rigFile.fileName} (hash ${rigFile.hashStatus})`;
  const pinPosition =
    selectedPin === null
      ? '—'
      : `${formatNumber(selectedPin.position.x)}, ${formatNumber(selectedPin.position.y)}`;
  const influenceText =
    solver === null
      ? '—'
      : solver.influence === 'layer'
        ? // Whole-layer ARAP is global by design; the resolved radius is unused.
          'Whole layer (global)'
        : influenceRadius === null
          ? '—'
          : `${formatNumber(influenceRadius)} units${
              solver.influenceRadius === 'auto' ? ' (auto)' : ''
            }`;
  const wasOpen = useRef(open);

  // The primitive restores focus on Escape, but an outside pointerdown is
  // followed by the browser's own focus/default action. Restore after that
  // action so dismissing Details always returns focus to its trigger.
  useEffect(() => {
    const closed = wasOpen.current && !open;
    wasOpen.current = open;
    if (!closed) return undefined;
    const frame = requestAnimationFrame(() => {
      triggerRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open, triggerRef]);

  return (
    <Popover
      open={open}
      onClose={onClose}
      triggerRef={triggerRef}
      testId="details-popover"
      label="Document details"
      className="details-popover"
    >
      <h2 className="details-popover__title">Details</h2>
      <div className="details-popover__body">
        <section className="details-group" aria-labelledby="details-document-heading">
          <h3 className="details-group__heading" id="details-document-heading">
            Document
          </h3>
          <dl className="details-list">
            <div>
              <dt>Source</dt>
              <dd data-testid="status-source-name" title={sourceText}>
                {sourceText}
              </dd>
            </div>
            <div>
              <dt>SHA-256</dt>
              <dd data-testid="status-source-hash" title={sourceHash ?? hashText}>
                {hashText}
              </dd>
            </div>
            <div>
              <dt>Rig</dt>
              <dd
                data-testid="status-rig-file"
                data-hash-status={rigFile?.hashStatus ?? 'none'}
                title={rigText}
              >
                {rigText}
              </dd>
            </div>
            <div>
              <dt>Project</dt>
              <dd data-testid="status-project-file">
                {state.projectFileName ?? 'Untitled project'}
              </dd>
            </div>
            <div>
              <dt>Artboard</dt>
              <dd data-testid="status-artboard-viewbox">
                {formatNumber(state.artboard.x)} {formatNumber(state.artboard.y)}{' '}
                {formatNumber(state.artboard.width)} {formatNumber(state.artboard.height)}
              </dd>
            </div>
          </dl>
        </section>

        <section className="details-group" aria-labelledby="details-mesh-heading">
          <h3 className="details-group__heading" id="details-mesh-heading">
            Mesh
          </h3>
          <dl className="details-list">
            <div>
              <dt>Vertices</dt>
              <dd data-testid="status-vertices">
                {displayMesh === null ? '—' : displayMesh.stats.vertexCount.toLocaleString()}
              </dd>
            </div>
            <div>
              <dt>Triangles</dt>
              <dd data-testid="status-triangles">
                {displayMesh === null ? '—' : displayMesh.stats.triangleCount.toLocaleString()}
              </dd>
            </div>
            <div>
              <dt>Dilation</dt>
              <dd data-testid="status-dilation">
                {options === null ? '—' : `${options.dilation} u`}
              </dd>
            </div>
            <div>
              <dt>Generator</dt>
              <dd data-testid="details-generator">
                {displayMesh === null
                  ? '—'
                  : `${displayMesh.generator.name} v${displayMesh.generator.version}`}
              </dd>
            </div>
            <div>
              <dt>Last rebuild</dt>
              <dd data-testid="status-mesh-time">
                {formatDuration(rig?.meshBuildMs ?? null)}
              </dd>
            </div>
          </dl>
        </section>

        <section className="details-group" aria-labelledby="details-solver-heading">
          <h3 className="details-group__heading" id="details-solver-heading">
            Solver
          </h3>
          <dl className="details-list">
            <div>
              <dt>Type</dt>
              <dd data-testid="details-solver-type">{solver === null ? '—' : 'ARAP'}</dd>
            </div>
            <div>
              <dt>Influence</dt>
              <dd data-testid="details-solver-influence">{influenceText}</dd>
            </div>
            <div>
              <dt>Tolerance</dt>
              <dd data-testid="details-tolerance">
                {solver === null ? '—' : String(solver.tolerance)}
              </dd>
            </div>
            <div>
              <dt>Weights</dt>
              <dd data-testid="details-weights">{solver === null ? '—' : solver.weights}</dd>
            </div>
            <div>
              <dt>Last solve</dt>
              <dd data-testid="status-solve">{formatDuration(rig?.solveMs ?? null)}</dd>
            </div>
            <div>
              <dt>Last preview</dt>
              <dd data-testid="status-preview">{formatDuration(rig?.previewMs ?? null)}</dd>
            </div>
          </dl>
        </section>

        <section className="details-group" aria-labelledby="details-pin-heading">
          <h3 className="details-group__heading" id="details-pin-heading">
            Selected pin
          </h3>
          <dl className="details-list">
            <div>
              <dt>Name</dt>
              <dd data-testid="status-selected-pin" title={selectedPin?.name ?? '—'}>
                {selectedPin === null ? '—' : selectedPin.name}
              </dd>
            </div>
            <div>
              <dt>Position</dt>
              <dd data-testid="details-pin-position" title={pinPosition}>
                {pinPosition}
              </dd>
            </div>
          </dl>
        </section>

        <section className="details-group" aria-labelledby="details-warnings-heading">
          <h3 className="details-group__heading" id="details-warnings-heading">
            Warnings
          </h3>
          <dl className="details-list">
            <div>
              <dt>Count</dt>
              <dd data-testid="details-warnings">{state.warnings.length}</dd>
            </div>
          </dl>
        </section>

        <section className="details-group" aria-labelledby="details-about-heading">
          <h3 className="details-group__heading" id="details-about-heading">
            About
          </h3>
          <dl className="details-list">
            <div>
              <dt>Core</dt>
              <dd data-testid="core-version">core {CORE_VERSION}</dd>
            </div>
            <div>
              <dt>Product</dt>
              <dd>SVG puppet warp</dd>
            </div>
          </dl>
        </section>
      </div>
    </Popover>
  );
}
