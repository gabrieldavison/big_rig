import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';

import type { MeshOptions, Pin, SolverOptions } from '@big-rig/core';

import { describeViewBoxDecision } from '../import/viewBox';
import type {
  EditorWarning,
  ImportedArtwork,
  RigEditorState,
} from '../state/editorState';

interface InspectorProps {
  artwork: ImportedArtwork | null;
  rig: RigEditorState | null;
  selectedPin: Pin | null;
  warnings: EditorWarning[];
  meshVisible: boolean;
  busy: string | null;
  onMeshVisibleChange: (visible: boolean) => void;
  onDismissWarning: (id: string) => void;
  onSelectPin: (id: string | null) => void;
  onRenamePin: (id: string, name: string) => void;
  onSetPinFixed: (id: string, fixed: boolean) => void;
  onSetPinStrength: (id: string, strength: number) => void;
  onBeginStrengthEdit: (id: string) => void;
  onEndStrengthEdit: () => void;
  onDeletePin: (id: string) => void;
  onMeshOptionChange: (patch: MeshOptions) => void;
  onSolverChange: (patch: Partial<SolverOptions>) => void;
}

function formatNumber(value: number, digits = 3): string {
  return Number(value.toFixed(digits)).toString();
}

function formatDuration(value: number): string {
  return `${value.toFixed(value < 10 ? 1 : 0)} ms`;
}

function commitOnEnter(
  event: ReactKeyboardEvent<HTMLInputElement>,
  commit: () => void,
): void {
  if (event.key === 'Enter') {
    event.preventDefault();
    commit();
    event.currentTarget.blur();
  }
}

export function Inspector({
  artwork,
  rig,
  selectedPin,
  warnings,
  meshVisible,
  busy,
  onMeshVisibleChange,
  onDismissWarning,
  onSelectPin,
  onRenamePin,
  onSetPinFixed,
  onSetPinStrength,
  onBeginStrengthEdit,
  onEndStrengthEdit,
  onDeletePin,
  onMeshOptionChange,
  onSolverChange,
}: InspectorProps) {
  const mesh = rig?.session.mesh ?? artwork?.mesh ?? null;
  const options = mesh?.generator.options ?? null;
  const solver = rig?.session.solver ?? null;
  const pins = rig?.session.pins ?? [];
  const disabled = artwork === null || busy !== null;

  const nameInputRef = useRef<HTMLInputElement>(null);
  const [focusName, setFocusName] = useState(false);
  const [nameDraft, setNameDraft] = useState(selectedPin?.name ?? '');
  const [strengthDraft, setStrengthDraft] = useState(selectedPin?.strength ?? 1);
  const [dilationDraft, setDilationDraft] = useState(String(options?.dilation ?? 0.5));
  const [densityDraft, setDensityDraft] = useState(
    String(options?.targetEdgeLength ?? 1),
  );
  const [simplifyDraft, setSimplifyDraft] = useState(
    String(options?.simplifyTolerance ?? 0.08),
  );
  const [rasterDraft, setRasterDraft] = useState(
    String(options?.rasterResolution ?? 2048),
  );
  const [iterationsDraft, setIterationsDraft] = useState(
    String(solver?.maxIterations ?? 10),
  );

  useEffect(() => {
    setNameDraft(selectedPin?.name ?? '');
    setStrengthDraft(selectedPin?.strength ?? 1);
  }, [selectedPin?.id, selectedPin?.name, selectedPin?.strength]);

  useEffect(() => {
    setDilationDraft(String(options?.dilation ?? 0.5));
    setDensityDraft(String(options?.targetEdgeLength ?? 1));
    setSimplifyDraft(String(options?.simplifyTolerance ?? 0.08));
    setRasterDraft(String(options?.rasterResolution ?? 2048));
  }, [
    options?.dilation,
    options?.targetEdgeLength,
    options?.simplifyTolerance,
    options?.rasterResolution,
  ]);

  useEffect(() => {
    setIterationsDraft(String(solver?.maxIterations ?? 10));
  }, [solver?.maxIterations]);

  useEffect(() => {
    if (!focusName || selectedPin === null) return;
    const input = nameInputRef.current;
    if (input === null) return;
    input.focus();
    input.select();
    setFocusName(false);
  }, [focusName, selectedPin]);

  const commitName = (): void => {
    if (selectedPin === null) return;
    const trimmed = nameDraft.trim();
    if (trimmed === '' || trimmed === selectedPin.name) {
      setNameDraft(selectedPin.name);
      return;
    }
    onRenamePin(selectedPin.id, trimmed);
  };

  const commitStrength = (value: number): void => {
    if (selectedPin === null) return;
    setStrengthDraft(value);
    onSetPinStrength(selectedPin.id, value);
  };

  const commitMeshNumber = (
    raw: string,
    key: 'dilation' | 'targetEdgeLength' | 'simplifyTolerance' | 'rasterResolution',
    minimum: number,
  ): void => {
    const value = Number(raw);
    if (!Number.isFinite(value) || value < minimum) {
      if (options !== null) {
        const current = options[key];
        if (key === 'dilation') setDilationDraft(String(current));
        else if (key === 'targetEdgeLength') setDensityDraft(String(current));
        else if (key === 'simplifyTolerance') setSimplifyDraft(String(current));
        else setRasterDraft(String(current));
      }
      return;
    }
    const normalized = key === 'rasterResolution' ? Math.round(value) : value;
    if (options !== null && options[key] === normalized) return;
    onMeshOptionChange({ [key]: normalized });
  };

  const commitIterations = (): void => {
    const value = Number(iterationsDraft);
    if (!Number.isInteger(value) || value < 1 || value === solver?.maxIterations) {
      setIterationsDraft(String(solver?.maxIterations ?? 10));
      return;
    }
    onSolverChange({ maxIterations: value });
  };

  return (
    <aside
      className="panel panel--inspector"
      aria-label="Inspector"
      aria-busy={busy !== null}
    >
      <h2 className="panel__heading">Inspector</h2>
      {busy !== null && (
        <p className="panel__busy" role="status" data-testid="inspector-busy">
          {busy} Controls are disabled until this finishes.
        </p>
      )}

      <section className="panel__section" aria-labelledby="inspector-pins-heading">
        <h3 className="panel__subheading" id="inspector-pins-heading">
          Pins ({pins.length})
        </h3>
        {artwork === null ? (
          <p className="panel__hint" data-testid="inspector-pins-empty">
            Import an SVG to add pins.
          </p>
        ) : pins.length === 0 ? (
          <p className="panel__hint" data-testid="inspector-pins-empty">
            No pins yet. Choose Add Pin and click the artwork.
          </p>
        ) : (
          <ul className="pin-list" data-testid="pin-list" aria-label="Pin list">
            {pins.map((pin) => {
              const selected = pin.id === selectedPin?.id;
              return (
                <li
                  key={pin.id}
                  className={`pin-row${selected ? ' pin-row--selected' : ''}`}
                  data-testid={`pin-row-${pin.id}`}
                  data-pin-fixed={pin.fixed}
                >
                  <button
                    type="button"
                    className="pin-row__select"
                    aria-pressed={selected}
                    onClick={() => onSelectPin(pin.id)}
                    data-testid={`pin-row-select-${pin.id}`}
                    title={`Select ${pin.name}`}
                  >
                    <span className="pin-row__name">{pin.name}</span>
                    <span className="pin-row__state">
                      {pin.fixed ? 'Fixed' : 'Movable'} · {Math.round(pin.strength * 100)}%
                    </span>
                  </button>
                  <div className="pin-row__actions">
                    <button
                      type="button"
                      className="ui-button ui-button--small"
                      onClick={() => {
                        onSelectPin(pin.id);
                        setFocusName(true);
                      }}
                      aria-label={`Rename ${pin.name}`}
                      data-testid={`pin-row-rename-${pin.id}`}
                      title={`Rename ${pin.name}`}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      className="ui-button ui-button--small"
                      onClick={() => onSetPinFixed(pin.id, !pin.fixed)}
                      aria-label={`${pin.fixed ? 'Unlock' : 'Lock'} ${pin.name}`}
                      data-testid={`pin-row-lock-${pin.id}`}
                      title={`${pin.fixed ? 'Unlock' : 'Lock'} ${pin.name}`}
                    >
                      {pin.fixed ? 'Unlock' : 'Lock'}
                    </button>
                    <button
                      type="button"
                      className="ui-button ui-button--small"
                      onClick={() => onDeletePin(pin.id)}
                      aria-label={`Delete ${pin.name}`}
                      data-testid={`pin-row-delete-${pin.id}`}
                      title={`Delete ${pin.name}`}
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

      <section className="panel__section" aria-labelledby="inspector-selected-heading">
        <h3 className="panel__subheading" id="inspector-selected-heading">
          Selected pin
        </h3>
        {selectedPin === null ? (
          <p className="panel__hint" data-testid="inspector-selected-empty">
            No pin selected.
          </p>
        ) : (
          <>
            <label className="field-row">
              <span className="field-row__label">Name</span>
              <input
                ref={nameInputRef}
                className="text-input"
                type="text"
                value={nameDraft}
                onChange={(event) => setNameDraft(event.currentTarget.value)}
                onBlur={commitName}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    setNameDraft(selectedPin.name);
                    event.currentTarget.blur();
                    return;
                  }
                  commitOnEnter(event, commitName);
                }}
                data-testid="inspector-pin-name"
                aria-label="Selected pin name"
                disabled={disabled}
              />
            </label>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={selectedPin.fixed}
                onChange={(event) =>
                  onSetPinFixed(selectedPin.id, event.currentTarget.checked)
                }
                data-testid="inspector-pin-fixed"
              />
              Fixed (locked at rest)
            </label>

            <label className="field-row" htmlFor="inspector-pin-strength">
              <span className="field-row__label">
                Strength
                <output
                  className="field-row__value"
                  htmlFor="inspector-pin-strength"
                  data-testid="inspector-pin-strength-value"
                >
                  {strengthDraft.toFixed(2)}
                </output>
              </span>
              <input
                id="inspector-pin-strength"
                className="range-input"
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={strengthDraft}
                onChange={(event) => commitStrength(Number(event.currentTarget.value))}
                onFocus={() => onBeginStrengthEdit(selectedPin.id)}
                onBlur={onEndStrengthEdit}
                onPointerUp={onEndStrengthEdit}
                data-testid="inspector-pin-strength"
                aria-label="Pin strength (0 to 1)"
                aria-valuetext={`${Math.round(strengthDraft * 100)} percent`}
                disabled={disabled}
              />
            </label>

            <dl className="property-list">
              <div>
                <dt>Position</dt>
                <dd data-testid="inspector-pin-position">
                  {formatNumber(selectedPin.position.x)}, {formatNumber(selectedPin.position.y)}
                </dd>
              </div>
              <div>
                <dt>Rest</dt>
                <dd data-testid="inspector-pin-rest">
                  {formatNumber(selectedPin.rest.x)}, {formatNumber(selectedPin.rest.y)}
                </dd>
              </div>
              <div>
                <dt>State</dt>
                <dd>{selectedPin.fixed ? 'Fixed' : 'Movable'}</dd>
              </div>
            </dl>

            <button
              type="button"
              className="ui-button ui-button--small"
              onClick={() => onDeletePin(selectedPin.id)}
              data-testid="inspector-pin-delete"
              title="Delete the selected pin (Delete/Backspace)"
            >
              Delete Pin
            </button>
          </>
        )}
      </section>

      <section className="panel__section" aria-labelledby="inspector-artwork-heading">
        <h3 className="panel__subheading" id="inspector-artwork-heading">
          Artwork
        </h3>
        {artwork === null ? (
          <p className="panel__hint" data-testid="inspector-artwork-empty">
            Nothing imported.
          </p>
        ) : (
          <>
            <dl className="property-list">
              <div>
                <dt>File</dt>
                <dd data-testid="artwork-file-name">{artwork.fileName}</dd>
              </div>
              <div>
                <dt>Paths</dt>
                <dd>{artwork.pathCount}</dd>
              </div>
              <div>
                <dt>ViewBox</dt>
                <dd data-testid="artwork-viewbox">
                  {formatNumber(artwork.workingViewBox.x)} {formatNumber(artwork.workingViewBox.y)}{' '}
                  {formatNumber(artwork.workingViewBox.width)}{' '}
                  {formatNumber(artwork.workingViewBox.height)}
                </dd>
              </div>
              <div>
                <dt>Space</dt>
                <dd data-testid="viewbox-decision">{describeViewBoxDecision(artwork.viewBoxDecision)}</dd>
              </div>
            </dl>
            {artwork.viewBoxDecision.message !== null && (
              <p className="panel__notice" data-testid="viewbox-decision-note">
                {artwork.viewBoxDecision.message}
              </p>
            )}
            <p className="panel__hint" data-testid="import-timing">
              Import {formatDuration(artwork.timings.totalMs)} · sanitize{' '}
              {formatDuration(artwork.timings.sanitizeMs)} · parse{' '}
              {formatDuration(artwork.timings.parseMs)} · mesh{' '}
              {formatDuration(artwork.timings.meshMs)} · purify{' '}
              {formatDuration(artwork.timings.purifyMs)}
            </p>
          </>
        )}
      </section>

      <section className="panel__section" aria-labelledby="inspector-mesh-heading">
        <h3 className="panel__subheading" id="inspector-mesh-heading">
          Mesh
        </h3>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={meshVisible}
            onChange={(event) => onMeshVisibleChange(event.currentTarget.checked)}
            data-testid="mesh-visibility"
          />
          Show mesh overlay
        </label>

        {mesh !== null && options !== null ? (
          <>
            <dl className="property-list">
              <div>
                <dt>Vertices</dt>
                <dd data-testid="inspector-vertices">{mesh.stats.vertexCount.toLocaleString()}</dd>
              </div>
              <div>
                <dt>Triangles</dt>
                <dd data-testid="inspector-triangles">{mesh.stats.triangleCount.toLocaleString()}</dd>
              </div>
              <div>
                <dt>Dilation</dt>
                <dd data-testid="mesh-dilation">{formatNumber(options.dilation)} units</dd>
              </div>
              <div>
                <dt>Density</dt>
                <dd data-testid="mesh-density">{options.targetEdgeLength.toFixed(1)} units</dd>
              </div>
              <div>
                <dt>Last rebuild</dt>
                <dd data-testid="inspector-mesh-build-time">
                  {rig?.meshBuildMs === null || rig?.meshBuildMs === undefined
                    ? '—'
                    : formatDuration(rig.meshBuildMs)}
                </dd>
              </div>
            </dl>

            <div className="mesh-controls">
              <label className="field-row" htmlFor="inspector-mesh-dilation">
                <span className="field-row__label">Dilation (units)</span>
                <input
                  id="inspector-mesh-dilation"
                  className="number-input"
                  type="number"
                  min={0}
                  step={0.1}
                  value={dilationDraft}
                  onChange={(event) => setDilationDraft(event.currentTarget.value)}
                  onBlur={() =>
                    commitMeshNumber(dilationDraft, 'dilation', 0)
                  }
                  onKeyDown={(event) =>
                    commitOnEnter(event, () =>
                      commitMeshNumber(dilationDraft, 'dilation', 0),
                    )
                  }
                  data-testid="inspector-mesh-dilation"
                  disabled={disabled}
                />
              </label>
              <label className="field-row" htmlFor="inspector-mesh-density">
                <span className="field-row__label">Target edge (units)</span>
                <input
                  id="inspector-mesh-density"
                  className="number-input"
                  type="number"
                  min={0.1}
                  step={0.1}
                  value={densityDraft}
                  onChange={(event) => setDensityDraft(event.currentTarget.value)}
                  onBlur={() =>
                    commitMeshNumber(densityDraft, 'targetEdgeLength', 0.1)
                  }
                  onKeyDown={(event) =>
                    commitOnEnter(event, () =>
                      commitMeshNumber(densityDraft, 'targetEdgeLength', 0.1),
                    )
                  }
                  data-testid="inspector-mesh-density"
                  disabled={disabled}
                />
              </label>
            </div>

            <details className="mesh-details" data-testid="mesh-advanced">
              <summary>Advanced mesh settings</summary>
              <label className="field-row" htmlFor="inspector-mesh-simplify">
                <span className="field-row__label">Simplify (units)</span>
                <input
                  id="inspector-mesh-simplify"
                  className="number-input"
                  type="number"
                  min={0}
                  step={0.01}
                  value={simplifyDraft}
                  onChange={(event) => setSimplifyDraft(event.currentTarget.value)}
                  onBlur={() =>
                    commitMeshNumber(simplifyDraft, 'simplifyTolerance', 0)
                  }
                  onKeyDown={(event) =>
                    commitOnEnter(event, () =>
                      commitMeshNumber(simplifyDraft, 'simplifyTolerance', 0),
                    )
                  }
                  data-testid="inspector-mesh-simplify"
                  disabled={disabled}
                />
              </label>
              <label className="field-row" htmlFor="inspector-mesh-raster">
                <span className="field-row__label">Raster (px)</span>
                <input
                  id="inspector-mesh-raster"
                  className="number-input"
                  type="number"
                  min={256}
                  max={4096}
                  step={256}
                  value={rasterDraft}
                  onChange={(event) => setRasterDraft(event.currentTarget.value)}
                  onBlur={() =>
                    commitMeshNumber(rasterDraft, 'rasterResolution', 256)
                  }
                  onKeyDown={(event) =>
                    commitOnEnter(event, () =>
                      commitMeshNumber(rasterDraft, 'rasterResolution', 256),
                    )
                  }
                  data-testid="inspector-mesh-raster"
                  disabled={disabled}
                />
              </label>
              <dl className="property-list">
                <div>
                  <dt>Min hole</dt>
                  <dd>{formatNumber(options.minHoleArea)} units²</dd>
                </div>
                <div>
                  <dt>Generator</dt>
                  <dd>
                    {mesh.generator.name} v{mesh.generator.version}
                  </dd>
                </div>
              </dl>
            </details>
          </>
        ) : (
          <p className="panel__hint">No mesh yet.</p>
        )}
      </section>

      <section className="panel__section" aria-labelledby="inspector-solver-heading">
        <h3 className="panel__subheading" id="inspector-solver-heading">
          Solver
        </h3>
        <details className="mesh-details" data-testid="solver-advanced">
          <summary>Advanced solver settings</summary>
          {solver === null ? (
            <p className="panel__hint">No rig yet.</p>
          ) : (
            <>
              <label className="field-row" htmlFor="inspector-solver-type">
                <span className="field-row__label">Type</span>
                <select
                  id="inspector-solver-type"
                  className="select-input"
                  value={solver.type}
                  onChange={(event) =>
                    onSolverChange({
                      type: event.currentTarget.value === 'mls' ? 'mls' : 'arap',
                    })
                  }
                  data-testid="inspector-solver-type"
                  disabled={disabled}
                >
                  <option value="arap">ARAP</option>
                  <option value="mls">MLS</option>
                </select>
              </label>
              <label className="field-row" htmlFor="inspector-solver-iterations">
                <span className="field-row__label">Max iterations</span>
                <input
                  id="inspector-solver-iterations"
                  className="number-input"
                  type="number"
                  min={1}
                  step={1}
                  value={iterationsDraft}
                  onChange={(event) => setIterationsDraft(event.currentTarget.value)}
                  onBlur={commitIterations}
                  onKeyDown={(event) => commitOnEnter(event, commitIterations)}
                  data-testid="inspector-solver-iterations"
                  disabled={disabled}
                />
              </label>
              <label className="field-row" htmlFor="inspector-solver-fallback">
                <span className="field-row__label">Fallback policy</span>
                <select
                  id="inspector-solver-fallback"
                  className="select-input"
                  value={solver.fallback}
                  onChange={(event) =>
                    onSolverChange({
                      fallback: event.currentTarget.value === 'none' ? 'none' : 'mls',
                    })
                  }
                  data-testid="inspector-solver-fallback"
                  disabled={disabled}
                >
                  <option value="mls">Fall back to MLS</option>
                  <option value="none">No fallback</option>
                </select>
              </label>
              <label className="field-row" htmlFor="inspector-solver-inversion">
                <span className="field-row__label">Inversion policy</span>
                <select
                  id="inspector-solver-inversion"
                  className="select-input"
                  value={solver.inversionPolicy}
                  onChange={(event) =>
                    onSolverChange({
                      inversionPolicy:
                        event.currentTarget.value === 'warn' ? 'warn' : 'fallback',
                    })
                  }
                  data-testid="inspector-solver-inversion"
                  disabled={disabled}
                >
                  <option value="fallback">Warn and fall back</option>
                  <option value="warn">Warn only</option>
                </select>
              </label>
              <dl className="property-list">
                <div>
                  <dt>Type</dt>
                  <dd data-testid="inspector-solver-current">{solver.type.toUpperCase()}</dd>
                </div>
                <div>
                  <dt>Tolerance</dt>
                  <dd>{solver.tolerance}</dd>
                </div>
                <div>
                  <dt>Weights</dt>
                  <dd>{solver.weights}</dd>
                </div>
              </dl>
            </>
          )}
        </details>
      </section>

      <section className="panel__section panel__section--warnings" aria-labelledby="inspector-warnings-heading">
        <h3 className="panel__subheading" id="inspector-warnings-heading">
          Warnings ({warnings.length})
        </h3>
        {warnings.length === 0 ? (
          <p className="panel__hint" data-testid="warning-list">
            No warnings.
          </p>
        ) : (
          <ul className="warning-list" data-testid="warning-list">
            {warnings.map((warning) => (
              <li key={warning.id} className={`warning warning--${warning.severity}`}>
                <div className="warning__body">
                  <span className="warning__code">{warning.code}</span>
                  <span className="warning__message">{warning.message}</span>
                </div>
                <button
                  type="button"
                  className="ui-button ui-button--small"
                  onClick={() => onDismissWarning(warning.id)}
                  aria-label={`Dismiss warning: ${warning.message}`}
                  title="Dismiss this warning"
                >
                  Dismiss
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="panel__hint panel__hint--footer">
        History covers pin add/delete/rename/lock/strength/position, reset, and mesh/solver
        changes. Save Rig writes the rig next to its source (or embeds the sanitized SVG); Load
        restores it and starts a fresh history. Named poses are supported by the rig format but
        have no editor UI in v1.
      </p>
    </aside>
  );
}
