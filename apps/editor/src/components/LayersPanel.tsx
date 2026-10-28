import { useEffect, useRef, useState } from 'react';

import type { Placement } from '@big-rig/core';

import type { LayerEditorState, NameMutationResult } from '../state/editorState';
import { Dialog } from './Dialog';
import { InlineNameInput } from './InlineNameInput';

interface LayersPanelProps {
  active: boolean;
  layers: readonly LayerEditorState[];
  activeLayerId: string | null;
  busy: string | null;
  editingLayerId: string | null;
  renameRequest: number;
  onSelectLayer: (id: string) => void;
  onBeginRename: (id: string) => void;
  onEndRename: () => void;
  onRenameLayer: (id: string, name: string) => NameMutationResult;
  onSetLayerVisible: (id: string, visible: boolean) => void;
  onSetLayerPlacement: (id: string, patch: Partial<Placement>) => void;
  onMoveLayer: (id: string, direction: 'up' | 'down') => void;
  onRequestDeleteLayer: (id: string) => void;
  onAddLayer: () => void;
}

interface PlacementFieldProps {
  label: string;
  testId: string;
  value: number;
  step: number;
  scale?: boolean;
  onCommit: (value: number) => void;
}

function parseNumber(raw: string, scale: boolean): number | null {
  const value = Number(raw);
  if (!Number.isFinite(value)) return null;
  if (scale && value <= 0) return null;
  return value;
}

/** Numeric placement field: valid changes commit immediately and on blur. */
function PlacementField({
  label,
  testId,
  value,
  step,
  scale = false,
  onCommit,
}: PlacementFieldProps) {
  const [draft, setDraft] = useState(String(value));
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Do not rewrite the text the user is currently editing with each commit.
    if (document.activeElement === inputRef.current) return;
    setDraft(String(value));
  }, [value]);

  const commit = (raw: string): void => {
    const parsed = parseNumber(raw, scale);
    if (parsed === null) {
      setDraft(String(value));
      return;
    }
    setDraft(String(parsed));
    if (parsed !== value) onCommit(parsed);
  };

  return (
    <label className="layer-placement__field">
      <span>{label}</span>
      <input
        ref={inputRef}
        className="text-input"
        type="number"
        inputMode="decimal"
        step={step}
        min={scale ? 0.01 : undefined}
        value={draft}
        onChange={(event) => {
          const next = event.currentTarget.value;
          setDraft(next);
          const parsed = parseNumber(next, scale);
          if (parsed !== null && parsed !== value) onCommit(parsed);
        }}
        onBlur={(event) => commit(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          commit(event.currentTarget.value);
          event.currentTarget.blur();
        }}
        data-testid={testId}
        aria-label={label}
      />
    </label>
  );
}

/** Layers inspector tab: ordered rows, active placement, and layer actions. */
export function LayersPanel({
  active,
  layers,
  activeLayerId,
  busy,
  editingLayerId,
  renameRequest,
  onSelectLayer,
  onBeginRename,
  onEndRename,
  onRenameLayer,
  onSetLayerVisible,
  onSetLayerPlacement,
  onMoveLayer,
  onRequestDeleteLayer,
  onAddLayer,
}: LayersPanelProps) {
  const ordered = [...layers].reverse();
  const layerLabel = (count: number): string => `${count} ${count === 1 ? 'layer' : 'layers'}`;

  return (
    <div
      className="inspector-panel"
      id="layers-panel"
      role="tabpanel"
      aria-labelledby="layers-tab"
      data-testid="layers-panel"
      hidden={!active}
    >
      <section className="panel__section" aria-labelledby="inspector-layers-heading">
        <div className="groups__header">
          <h3 className="panel__subheading" id="inspector-layers-heading">
            Layers
          </h3>
          <span className="group-row__count">{layerLabel(layers.length)}</span>
          {layers.length > 0 && (
            <button
              type="button"
              className="ui-button ui-button--small"
              onClick={onAddLayer}
              disabled={busy !== null}
              data-testid="layer-add"
            >
              Add layer…
            </button>
          )}
        </div>

        {layers.length === 0 ? (
          <div className="panel__empty" data-testid="layers-empty">
            <p className="panel__hint">No layers yet. Import an SVG to add one.</p>
            <button
              type="button"
              className="ui-button ui-button--small"
              onClick={onAddLayer}
              disabled={busy !== null}
              data-testid="layer-add-first"
            >
              Add layer…
            </button>
          </div>
        ) : (
          <ul className="layer-list">
            {ordered.map((layer) => {
              const index = layers.findIndex((candidate) => candidate.id === layer.id);
              const isActive = layer.id === activeLayerId;
              const isEditing = layer.id === editingLayerId;
              return (
                <li
                  key={layer.id}
                  className={`layer-row${isActive ? ' layer-row--active' : ''}`}
                  data-testid={`layer-row-${layer.id}`}
                  data-layer-id={layer.id}
                >
                  <div className="layer-row__main">
                    <button
                      type="button"
                      className="ui-button ui-button--small"
                      onClick={() => onSetLayerVisible(layer.id, !layer.visible)}
                      aria-pressed={layer.visible}
                      aria-label={`${layer.visible ? 'Hide' : 'Show'} layer “${layer.name}”`}
                      data-testid={`layer-visibility-${layer.id}`}
                    >
                      {layer.visible ? 'Hide' : 'Show'}
                    </button>

                    {isEditing ? (
                      <InlineNameInput
                        testId={`layer-name-input-${layer.id}`}
                        label="Layer name"
                        initialValue={layer.name}
                        request={renameRequest}
                        onCommit={(name) => onRenameLayer(layer.id, name)}
                        onExit={onEndRename}
                        errorTestId={`layer-name-error-${layer.id}`}
                        className="text-input layer-row__name-input"
                      />
                    ) : (
                      <button
                        type="button"
                        className="layer-row__name"
                        onClick={() => onSelectLayer(layer.id)}
                        aria-current={isActive ? 'true' : undefined}
                        data-testid={`layer-select-${layer.id}`}
                      >
                        {layer.name}
                      </button>
                    )}

                    {!isEditing && (
                      <button
                        type="button"
                        className="ui-button ui-button--small"
                        onClick={() => onBeginRename(layer.id)}
                        aria-label={`Rename layer “${layer.name}”`}
                        data-testid={`layer-rename-${layer.id}`}
                      >
                        Rename
                      </button>
                    )}
                    <button
                      type="button"
                      className="ui-button ui-button--small"
                      onClick={() => onMoveLayer(layer.id, 'up')}
                      disabled={index === layers.length - 1}
                      aria-label={`Move layer “${layer.name}” up`}
                      data-testid={`layer-up-${layer.id}`}
                    >
                      Up
                    </button>
                    <button
                      type="button"
                      className="ui-button ui-button--small"
                      onClick={() => onMoveLayer(layer.id, 'down')}
                      disabled={index === 0}
                      aria-label={`Move layer “${layer.name}” down`}
                      data-testid={`layer-down-${layer.id}`}
                    >
                      Down
                    </button>
                    <button
                      type="button"
                      className="ui-button ui-button--small ui-button--danger"
                      onClick={() => onRequestDeleteLayer(layer.id)}
                      disabled={busy !== null}
                      aria-label={`Delete layer “${layer.name}”`}
                      data-testid={`layer-delete-${layer.id}`}
                    >
                      Delete
                    </button>
                  </div>

                  {isActive && (
                    <div className="layer-placement">
                      <PlacementField
                        label="X"
                        testId="layer-placement-x"
                        value={layer.placement.x}
                        step={1}
                        onCommit={(x) => onSetLayerPlacement(layer.id, { x })}
                      />
                      <PlacementField
                        label="Y"
                        testId="layer-placement-y"
                        value={layer.placement.y}
                        step={1}
                        onCommit={(y) => onSetLayerPlacement(layer.id, { y })}
                      />
                      <PlacementField
                        label="Scale"
                        testId="layer-placement-scale"
                        value={layer.placement.scale}
                        step={0.01}
                        scale
                        onCommit={(scale) => onSetLayerPlacement(layer.id, { scale })}
                      />
                      <p className="panel__hint layer-placement__hint">
                        Placement in artboard units; scale must be greater than 0.
                      </p>
                    </div>
                  )}

                  {layer.phase === 'error' && (
                    <p
                      className="inline-name-error"
                      role="alert"
                      data-testid={`layer-error-${layer.id}`}
                    >
                      {layer.errorMessage ?? 'This layer could not be loaded.'}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

export interface DeleteLayerDialogProps {
  layer: LayerEditorState;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Destructive layer confirmation. Focus starts on Cancel. */
export function DeleteLayerDialog({
  layer,
  onCancel,
  onConfirm,
}: DeleteLayerDialogProps) {
  const pinCount = layer.rig?.session.pins.length ?? 0;
  return (
    <Dialog
      testId="delete-layer-dialog"
      title={`Delete layer “${layer.name}”?`}
      initialFocusTestId="delete-layer-cancel"
      onCancel={onCancel}
      actions={
        <>
          <button
            type="button"
            className="ui-button"
            onClick={onCancel}
            data-testid="delete-layer-cancel"
          >
            Cancel
          </button>
          <button
            type="button"
            className="ui-button ui-button--danger"
            onClick={onConfirm}
            data-testid="delete-layer-confirm"
          >
            Delete layer
          </button>
        </>
      }
    >
      <p>
        This removes the layer and its {pinCount}{' '}
        {pinCount === 1 ? 'pin' : 'pins'}.
      </p>
    </Dialog>
  );
}
