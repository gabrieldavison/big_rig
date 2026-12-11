import type { AnimationState } from '../state/animation';

interface AnimationPanelProps {
  active: boolean;
  animation: AnimationState;
  onAddFrame(): void;
  onDuplicateFrame(): void;
  onDeleteFrame(index: number): void;
  onSelectFrame(index: number): void;
  onStep(delta: -1 | 1): void;
  onSetFps(fps: number): void;
  onSetLoop(loop: boolean): void;
  onSetPropagate(propagate: boolean): void;
  onTogglePlay(): void;
  onExportFrames(): void;
}

/**
 * Animation inspector tab: session-only frame list, transport, scrub, FPS and
 * frame export. Frame reordering is intentionally absent (amendment A-4).
 */
export function AnimationPanel({
  active,
  animation,
  onAddFrame,
  onDuplicateFrame,
  onDeleteFrame,
  onSelectFrame,
  onStep,
  onSetFps,
  onSetLoop,
  onSetPropagate,
  onTogglePlay,
  onExportFrames,
}: AnimationPanelProps) {
  const { frames, activeIndex, fps, playing, loop, propagateEdits } = animation;
  const empty = frames.length === 0;

  return (
    <div
      className="inspector-panel"
      id="animation-panel"
      role="tabpanel"
      aria-labelledby="animation-tab"
      data-testid="animation-panel"
      hidden={!active}
    >
      <section className="panel__section" aria-labelledby="inspector-animation-heading">
        <div className="groups__header">
          <h3 className="panel__subheading" id="inspector-animation-heading">
            Animation
          </h3>
          <button
            type="button"
            className="ui-button ui-button--small"
            onClick={onAddFrame}
            data-testid="animation-add"
          >
            Add frame
          </button>
        </div>

        <p className="panel__hint" data-testid="animation-hint">
          Animation is not saved with the project.
        </p>

        {empty ? (
          <p className="panel__hint" data-testid="animation-empty">
            No frames yet.
          </p>
        ) : (
          <ul className="animation-frame-list">
            {frames.map((frame, index) => {
              const isActive = index === activeIndex;
              return (
                <li
                  key={frame.id}
                  className={`animation-frame-row${
                    isActive ? ' animation-frame-row--active' : ''
                  }`}
                  data-testid={`animation-frame-${index}`}
                  aria-current={isActive ? 'true' : undefined}
                >
                  <button
                    type="button"
                    className="animation-frame-row__name"
                    onClick={() => onSelectFrame(index)}
                    aria-current={isActive ? 'true' : undefined}
                    data-testid={`animation-select-${index}`}
                  >
                    {frame.id}
                  </button>
                  <span className="animation-frame-row__actions">
                    <button
                      type="button"
                      className="ui-button ui-button--small"
                      onClick={onDuplicateFrame}
                      aria-label="Duplicate frame"
                      data-testid={`animation-duplicate-${index}`}
                    >
                      Duplicate
                    </button>
                    <button
                      type="button"
                      className="ui-button ui-button--small ui-button--danger"
                      onClick={() => onDeleteFrame(index)}
                      aria-label={`Delete ${frame.id}`}
                      data-testid={`animation-delete-${index}`}
                    >
                      Delete
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="panel__section" aria-labelledby="inspector-animation-playback-heading">
        <h3 className="panel__subheading" id="inspector-animation-playback-heading">
          Playback
        </h3>

        <div className="animation-transport" role="group" aria-label="Frame transport">
          <button
            type="button"
            className="ui-button ui-button--small"
            onClick={() => onStep(-1)}
            disabled={empty}
            aria-label="Previous frame"
            data-testid="animation-prev"
          >
            Prev
          </button>
          <button
            type="button"
            className="ui-button ui-button--small"
            onClick={onTogglePlay}
            disabled={empty}
            aria-label={playing ? 'Pause' : 'Play'}
            data-testid="animation-play"
          >
            {playing ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            className="ui-button ui-button--small"
            onClick={() => onStep(1)}
            disabled={empty}
            aria-label="Next frame"
            data-testid="animation-next"
          >
            Next
          </button>
        </div>

        <input
          className="range-input"
          type="range"
          min={0}
          max={Math.max(0, frames.length - 1)}
          value={Math.max(0, activeIndex)}
          disabled={empty}
          onChange={(event) => {
            const index = Number.parseInt(event.currentTarget.value, 10);
            if (Number.isFinite(index)) onSelectFrame(index);
          }}
          aria-label="Scrub frames"
          data-testid="animation-scrub"
        />

        <label className="field-row animation-fps" htmlFor="animation-fps-input">
          <span className="field-row__label">
            Frames per second
          </span>
          <input
            id="animation-fps-input"
            className="number-input"
            type="number"
            min={1}
            max={60}
            step={1}
            value={fps}
            onChange={(event) => {
              const raw = event.currentTarget.value;
              if (raw.trim() === '') return;
              const next = Number(raw);
              if (Number.isFinite(next)) onSetFps(next);
            }}
            data-testid="animation-fps"
          />
        </label>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={loop}
            disabled={empty}
            onChange={(event) => onSetLoop(event.currentTarget.checked)}
            data-testid="animation-loop"
          />
          Loop
        </label>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={propagateEdits}
            onChange={(event) => onSetPropagate(event.currentTarget.checked)}
            data-testid="animation-propagate"
          />
          Propagate edits forward
        </label>

        <button
          type="button"
          className="ui-button ui-button--small"
          onClick={onExportFrames}
          disabled={empty}
          data-testid="animation-export"
        >
          Export Frames…
        </button>
      </section>
    </div>
  );
}
