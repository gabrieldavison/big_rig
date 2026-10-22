import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';

import {
  DEFAULT_MESH_OPTIONS,
  INK_CAGE_TARGET_EDGE_LENGTH,
  type MeshOptions,
  type SolverOptions,
} from '@big-rig/core';

import { describeViewBoxDecision } from '../import/viewBox';
import type {
  EditorWarning,
  ImportedArtwork,
  RigEditorState,
} from '../state/editorState';

function formatNumber(value: number, digits = 3): string {
  return Number(value.toFixed(digits)).toString();
}

function formatDuration(value: number): string {
  return `${value.toFixed(value < 10 ? 1 : 0)} ms`;
}

/** Human-readable cage mode; matches the select option labels. */
function cageLabel(cage: MeshOptions['cage']): string {
  return cage === 'ink' ? 'Ink with holes' : 'Outer silhouette';
}

/**
 * Patch for a cage switch.
 *
 * The session rebuild merges the stored resolved options, so sending only `cage`
 * would keep the previous mode's density (loading the 1.0-unit ink rig and
 * switching to outer would produce a ~4× denser cage than the outer default).
 * The density is therefore re-defaulted to the new mode's value as part of the
 * same patch, which keeps the switch one undo entry.
 */
function cagePatch(cage: 'ink' | 'outer'): MeshOptions {
  return {
    cage,
    targetEdgeLength:
      cage === 'ink' ? INK_CAGE_TARGET_EDGE_LENGTH : DEFAULT_MESH_OPTIONS.targetEdgeLength,
  };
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

export interface DocumentPanelProps {
  active: boolean;
  artwork: ImportedArtwork | null;
  rig: RigEditorState | null;
  warnings: EditorWarning[];
  disabled: boolean;
  /** Monotonic badge-activation token; a new value focuses the warnings list. */
  warningsFocusRequest: number;
  onDismissWarning: (id: string) => void;
  /** Move focus to the stable Details control when a dismissed row held focus. */
  onWarningsFocusExit: () => void;
  onMeshOptionChange: (patch: MeshOptions) => void;
  onSolverChange: (patch: Partial<SolverOptions>) => void;
}

/**
 * Document tab: concise Artwork, Mesh, Solver, and Warnings sections. The mesh
 * overlay toggle lives in the canvas toolbar; this panel owns the editable
 * document and diagnostics controls.
 */
export function DocumentPanel({
  active,
  artwork,
  rig,
  warnings,
  disabled,
  warningsFocusRequest,
  onDismissWarning,
  onWarningsFocusExit,
  onMeshOptionChange,
  onSolverChange,
}: DocumentPanelProps) {
  const mesh = rig?.session.mesh ?? artwork?.mesh ?? null;
  const options = mesh?.generator.options ?? null;
  const solver = rig?.session.solver ?? null;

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
    String(solver?.maxIterations ?? 64),
  );
  const warningsRef = useRef<HTMLElement | null>(null);
  const setWarningsRef = useCallback((element: HTMLElement | null) => {
    warningsRef.current = element;
  }, []);
  const lastFocusRequest = useRef(warningsFocusRequest);

  // Both panels stay mounted (D13). This effect runs after the active panel is
  // unhidden, so focusing a tabIndex=-1 list needs no timer. A new token also
  // re-focuses when the Document tab was already active.
  useEffect(() => {
    if (!active) return;
    if (warningsFocusRequest === lastFocusRequest.current) return;
    lastFocusRequest.current = warningsFocusRequest;
    warningsRef.current?.focus();
  }, [active, warningsFocusRequest]);

  const dismissWarning = (id: string): void => {
    const focusWasInWarnings = warningsRef.current?.contains(document.activeElement) ?? false;
    onDismissWarning(id);
    if (focusWasInWarnings) onWarningsFocusExit();
  };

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
    setIterationsDraft(String(solver?.maxIterations ?? 64));
  }, [solver?.maxIterations]);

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
      setIterationsDraft(String(solver?.maxIterations ?? 64));
      return;
    }
    onSolverChange({ maxIterations: value });
  };

  return (
    <div
      className="inspector-panel"
      id="document-panel"
      role="tabpanel"
      aria-labelledby="document-tab"
      data-testid="document-panel"
      hidden={!active}
    >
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
                <dd data-testid="artwork-file-name" title={artwork.fileName}>
                  {artwork.fileName}
                </dd>
              </div>
              <div>
                <dt>Paths</dt>
                <dd data-testid="artwork-path-count">{artwork.pathCount}</dd>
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
          </>
        )}
      </section>

      <section className="panel__section" aria-labelledby="inspector-mesh-heading">
        <h3 className="panel__subheading" id="inspector-mesh-heading">
          Mesh
        </h3>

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
                <dt>Cage</dt>
                <dd data-testid="mesh-cage">{cageLabel(options.cage)}</dd>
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
              <label className="field-row" htmlFor="inspector-mesh-cage">
                <span className="field-row__label">Cage</span>
                <select
                  id="inspector-mesh-cage"
                  className="select-input"
                  aria-describedby="inspector-mesh-cage-hint"
                  value={options.cage}
                  onChange={(event) =>
                    onMeshOptionChange(
                      cagePatch(event.currentTarget.value === 'ink' ? 'ink' : 'outer'),
                    )
                  }
                  data-testid="inspector-mesh-cage"
                  disabled={disabled}
                >
                  <option value="outer">Outer silhouette</option>
                  <option value="ink">Ink with holes</option>
                </select>
              </label>
              <p
                id="inspector-mesh-cage-hint"
                className="field-row__hint"
                data-testid="mesh-cage-hint"
              >
                Changing the cage rebuilds the mesh and reinserts pins, and restores that
                cage's default target edge. If a pin cannot be reinserted, the rebuild aborts
                and the previous mesh and pins are kept.
              </p>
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
                  onBlur={() => commitMeshNumber(dilationDraft, 'dilation', 0)}
                  onKeyDown={(event) =>
                    commitOnEnter(event, () => commitMeshNumber(dilationDraft, 'dilation', 0))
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
                  onBlur={() => commitMeshNumber(densityDraft, 'targetEdgeLength', 0.1)}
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
                  onBlur={() => commitMeshNumber(simplifyDraft, 'simplifyTolerance', 0)}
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
                  onBlur={() => commitMeshNumber(rasterDraft, 'rasterResolution', 256)}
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
              <label className="field-row" htmlFor="inspector-solver-influence">
                <span className="field-row__label">Influence</span>
                <select
                  id="inspector-solver-influence"
                  className="select-input"
                  value={solver.influence}
                  onChange={(event) =>
                    onSolverChange({
                      influence:
                        event.currentTarget.value === 'layer' ? 'layer' : 'local',
                    })
                  }
                  data-testid="inspector-solver-influence"
                  disabled={disabled}
                >
                  <option value="layer">Whole layer</option>
                  <option value="local">Local radius</option>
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

      <section
        className="panel__section panel__section--warnings"
        aria-labelledby="inspector-warnings-heading"
      >
        <h3 className="panel__subheading" id="inspector-warnings-heading">
          Warnings ({warnings.length})
        </h3>
        {warnings.length === 0 ? (
          <p
            ref={setWarningsRef}
            className="panel__hint warning-list warning-list--empty"
            data-testid="warning-list"
            tabIndex={-1}
          >
            No warnings.
          </p>
        ) : (
          <ul
            ref={setWarningsRef}
            className="warning-list"
            data-testid="warning-list"
            tabIndex={-1}
          >
            {warnings.map((warning) => (
              <li
                key={warning.id}
                className={`warning warning--${warning.severity}`}
                data-severity={warning.severity}
              >
                <div className="warning__body">
                  <span className="warning__severity">{warning.severity}</span>
                  <span className="warning__code">{warning.code}</span>
                  <span className="warning__message">{warning.message}</span>
                </div>
                <button
                  type="button"
                  className="ui-button ui-button--small"
                  onClick={() => dismissWarning(warning.id)}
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
    </div>
  );
}
