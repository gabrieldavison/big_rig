/**
 * Animation player for the demo.
 *
 * This is deliberately the only place that connects the app clock to the core
 * engine. The engine sees ordinary `RigSession` calls: move pins, solve, export.
 */

import type { RigSession } from '@big-rig/core';
import {
  CURVE_TOLERANCE,
  PREVIEW_CURVE_TOLERANCE,
  type RigView,
} from '@big-rig/view';

import { evaluateClip, type Clip, type PinOffset } from './animation';
import type { PinOverlay } from './artwork';
import type { DemoShell, DemoStats } from './ui';

export interface AnimationDemoOptions {
  readonly session: RigSession;
  readonly clips: readonly Clip[];
  readonly shell: DemoShell;
  readonly view: RigView;
  readonly overlay: PinOverlay;
}

const FRAME_INTERVAL_SAMPLES = 30;

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Drives keyframes into a `RigSession` and patches mounted SVG paths. */
export class AnimationDemo {
  private readonly session: RigSession;
  private readonly clips: readonly Clip[];
  private readonly shell: DemoShell;
  private readonly view: RigView;
  private readonly overlay: PinOverlay;

  private clip: Clip;
  private timeMs = 0;
  private playing: boolean;
  private speed = 1;
  private loop = true;
  private dirty = true;
  private stopped = false;

  private lastTimestamp: number | null = null;
  private frameIntervals: number[] = [];
  private stats: DemoStats = { fps: 0, solveMs: 0, patchMs: 0, totalMs: 0 };
  private rafId: number | null = null;

  constructor(options: AnimationDemoOptions) {
    this.session = options.session;
    this.clips = options.clips;
    this.shell = options.shell;
    this.view = options.view;
    this.overlay = options.overlay;

    const firstClip = this.clips[0];
    if (firstClip === undefined) {
      throw new Error('The animation demo has no clips to play.');
    }
    this.clip = firstClip;

    // Respect the OS preference by starting paused; the first frame still
    // renders so the artwork and pin overlay are visible.
    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.playing = !reduceMotion;

    this.shell.renderClips(this.clips, (clipId) => this.selectClip(clipId));
    this.shell.setActiveClip(this.clip);
    this.shell.setPlaying(this.playing);

    this.bindControls();
  }

  /** Render the initial frame and start the playback loop. */
  start(): void {
    if (this.rafId !== null || this.stopped) return;
    this.lastTimestamp = null;
    this.renderFrame(true);
    this.updateUi();
    this.rafId = requestAnimationFrame(this.tick);
  }

  /** Stop scheduling frames. Used only on unrecoverable render failures. */
  stop(): void {
    this.stopped = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rafId = null;
  }

  private bindControls(): void {
    this.shell.playButton.addEventListener('click', () => {
      this.setPlaying(!this.playing);
    });

    this.shell.restartButton.addEventListener('click', () => {
      this.timeMs = 0;
      this.dirty = true;
      if (this.playing) this.updateUi();
      else this.renderNow();
    });

    this.shell.timeline.addEventListener('input', () => {
      const fraction = Number(this.shell.timeline.value) / 1000;
      this.timeMs = Math.min(1, Math.max(0, fraction)) * this.clip.duration;
      this.dirty = true;
      if (this.playing) this.updateUi();
      else this.renderNow();
    });

    this.shell.speed.addEventListener('change', () => {
      const value = Number(this.shell.speed.value);
      if (Number.isFinite(value) && value > 0) this.speed = value;
    });

    this.shell.loop.addEventListener('change', () => {
      this.loop = this.shell.loop.checked;
    });

    this.shell.pinToggle.addEventListener('change', () => {
      this.overlay.group.style.display = this.shell.pinToggle.checked ? '' : 'none';
    });

    this.shell.exportButton.addEventListener('click', () => {
      this.exportFrame();
    });

    window.addEventListener('keydown', this.handleKeydown);
  }

  private readonly handleKeydown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName.toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'button') {
      return;
    }

    if (event.code === 'Space') {
      event.preventDefault();
      this.setPlaying(!this.playing);
      return;
    }

    if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
      event.preventDefault();
      const direction = event.code === 'ArrowLeft' ? -1 : 1;
      const step = (event.shiftKey ? 500 : 100) * direction;
      this.timeMs = Math.min(
        this.clip.duration,
        Math.max(0, this.timeMs + step),
      );
      this.dirty = true;
      if (this.playing) this.updateUi();
      else this.renderNow();
    }
  };

  private readonly tick = (timestamp: number): void => {
    if (this.stopped) return;

    const delta =
      this.lastTimestamp === null
        ? 0
        : Math.min(100, Math.max(0, timestamp - this.lastTimestamp));
    this.lastTimestamp = timestamp;

    if (this.playing) {
      if (delta > 0) {
        this.frameIntervals.push(delta);
        if (this.frameIntervals.length > FRAME_INTERVAL_SAMPLES) {
          this.frameIntervals.shift();
        }
      }

      if (this.clip.duration > 0) {
        this.timeMs += delta * this.speed;
        if (this.timeMs >= this.clip.duration) {
          if (this.loop) {
            this.timeMs %= this.clip.duration;
          } else {
            this.timeMs = this.clip.duration;
            this.setPlaying(false);
          }
        }
      }
    }

    // Continuous playback advances one bounded continuation frame. A paused
    // render, scrub, restart, or clip change goes through `renderNow()`, which
    // converges so the pose depends only on time, not on playback history.
    if (this.dirty) {
      this.renderNow();
    } else if (this.playing) {
      this.renderFrame(false);
    }

    if (this.stopped) return;
    this.rafId = requestAnimationFrame(this.tick);
  };

  private setPlaying(playing: boolean): void {
    if (playing && !this.loop && this.timeMs >= this.clip.duration) {
      this.timeMs = 0;
    }

    this.playing = playing;
    this.shell.setPlaying(playing);

    if (!playing) {
      this.frameIntervals = [];
      this.stats = { ...this.stats, fps: 0 };
      this.dirty = true;
    }

    this.updateUi();
  }

  private selectClip(clipId: string): void {
    const next = this.clips.find((clip) => clip.id === clipId);
    if (next === undefined) return;

    this.clip = next;
    this.timeMs = 0;
    this.dirty = true;
    this.shell.setActiveClip(next);

    if (this.playing) this.updateUi();
    else this.renderNow();
  }

  private renderNow(): void {
    if (this.stopped) return;
    this.dirty = false;
    // Seek/scrub, paused, restart, and clip-selection renders converge (or reset
    // the warm start) so scrubbing to T matches a paused playback frame at T.
    this.renderFrame(true);
    this.updateUi();
  }

  private renderFrame(converge: boolean): void {
    try {
      const offsets = evaluateClip(this.clip, this.timeMs);
      const positions: Record<string, [number, number]> = {};

      for (const pin of this.session.pins) {
        if (pin.fixed) continue;
        const offset: PinOffset = offsets[pin.id] ?? [0, 0];
        positions[pin.id] = [
          pin.rest.x + offset[0],
          pin.rest.y + offset[1],
        ];
      }

      const solveStart = performance.now();
      this.session.setPins(positions);
      // Only continuous playback uses the bounded continuation. Everything
      // else is an explicit full solve, so the pose is a function of time.
      const field = converge
        ? this.session.solve({ converge: true })
        : this.session.solve();
      const solveEnd = performance.now();

      // Playback uses the shared preview tolerance; pausing and exporting use
      // the engine's regular precision, matching the editor's drag trade-off.
      const tolerance = this.playing ? PREVIEW_CURVE_TOLERANCE : CURVE_TOLERANCE;
      const paint = this.view.paint(field, { tolerance });

      this.overlay.update(this.session.pins);
      const totalEnd = performance.now();

      const averageInterval =
        this.frameIntervals.length === 0
          ? 0
          : this.frameIntervals.reduce((sum, value) => sum + value, 0) /
            this.frameIntervals.length;

      this.stats = {
        fps: averageInterval > 0 ? 1000 / averageInterval : 0,
        solveMs: solveEnd - solveStart,
        patchMs: paint.paintMs,
        totalMs: totalEnd - solveStart,
      };

      this.shell.setIdentity(this.session.isIdentity);
      this.shell.setStats(this.stats);
    } catch (error) {
      this.stop();
      this.shell.showError(`The animation frame could not be rendered: ${formatError(error)}`);
    }
  }

  private updateUi(): void {
    this.shell.setTime(this.timeMs, this.clip.duration);
    this.shell.setStats(this.stats);
  }

  private exportFrame(): void {
    try {
      const svg = this.session.exportSVG();
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);

      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `ink-gesture-${this.clip.id}-${Math.round(this.timeMs)}ms.svg`;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();

      window.setTimeout(() => URL.revokeObjectURL(url), 0);

      const original = 'Export frame';
      this.shell.exportButton.textContent = 'Exported';
      window.setTimeout(() => {
        this.shell.exportButton.textContent = original;
      }, 900);
    } catch (error) {
      this.shell.showError(`The frame could not be exported: ${formatError(error)}`);
    }
  }
}
