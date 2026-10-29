/** Sketch compilation and the visibility-aware, single-flight run controller. */

import { BridgeError, mapBridgeError } from './bridge';
import type { BridgeState } from './bridge';
import { moveCommand, nudgeCommand, resetCommand, selectCommand } from './resolve';
import type { CommandResult, Target } from './resolve';
import type {
  RemoteCommand,
  RemoteState,
  RemoteStateGroup,
  RemoteStateLayer,
  RemoteStatePin,
} from './types';

export type DrawFunction = (t: number) => void | Promise<void>;

export interface CompiledSketch {
  readonly draw: DrawFunction | undefined;
  /** Set when compilation (or one-time top-level evaluation) failed. */
  readonly error?: string;
  dispose(): void;
}

export interface SketchApi {
  move(target: Target, dx: number, dy: number): void;
  nudge(target: Target, dx: number, dy: number): void;
  reset(layer?: string): void;
  select(layer: string): void;
  readonly layers: readonly RemoteStateLayer[];
  layer(nameOrId: string): RemoteStateLayer | undefined;
  pin(name: string): RemoteStatePin | undefined;
  group(name: string): RemoteStateGroup | undefined;
  readonly activeLayer: string | null;
  readonly frameCount: number;
  readonly time: number;
  readonly delta: number;
  millis(): number;
}

export interface RunDeps {
  readonly baseUrl: string;
  readonly getState: (signal?: AbortSignal) => Promise<BridgeState>;
  readonly sendBatch: typeof import('./bridge').sendBatch;
  readonly report: (level: 'info' | 'warn' | 'error', message: string) => void;
}

export interface RunController {
  run(source: string): Promise<void>;
  stop(): void;
  resetPose(): Promise<void>;
  refreshState(): Promise<void>;
  stats(): RunStats;
}

export interface RunStats {
  /** Frames started in the last ~1000 ms; 0 when no loop is running. */
  readonly fps: number;
  /** Duration of the most recent sendBatch in ms; null before one completes. */
  readonly lastBatchMs: number | null;
  readonly scheduler: 'raf' | 'message' | 'idle';
  /** Frames drawn in the current run. */
  readonly frames: number;
}

interface FrameContext {
  startedAt: number;
  frameCount: number;
  prevTs: number;
  delta: number;
}

function clockNow(): number {
  return typeof performance === 'undefined' ? Date.now() : performance.now();
}

function resetFrameContext(): FrameContext {
  const now = clockNow();
  return { startedAt: now, frameCount: 0, prevTs: now, delta: 0 };
}

/** Consecutive command-free hidden frames before the loop falls back to a slow timer. */
export const HIDDEN_IDLE_FRAME_BUDGET = 30;
/** Wake interval for a hidden sketch that has stayed idle for the whole budget. */
export const HIDDEN_IDLE_MS = 250;

const WEB_LOCK_NAME = 'big-rig-live-coding';
const FPS_WINDOW_MS = 1000;
const FPS_MAX_SAMPLES = 60;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { readonly name?: unknown }).name === 'AbortError'
  );
}

function describeBatchError(error: unknown): string {
  return error instanceof BridgeError ? mapBridgeError(error.code) : errorMessage(error);
}

function findLayer(
  state: RemoteState,
  nameOrId: string,
): RemoteStateLayer | undefined {
  const byId = state.layers.find((layer) => layer.id === nameOrId);
  if (byId !== undefined) return byId;

  const trimmed = nameOrId.trim();
  if (trimmed === '') return undefined;
  return state.layers.find((layer) => layer.name.trim() === trimmed);
}

function activeLayerOf(state: RemoteState | null): RemoteStateLayer | undefined {
  if (state === null || state.activeLayer === null) return undefined;
  return state.layers.find((layer) => layer.id === state.activeLayer);
}

/**
 * Compile a snippet exactly once in sloppy mode so `with (sketch)` binds the bare identifiers and
 * getters stay live. A syntax error is returned as `error`, never thrown.
 */
export function compileSketch(source: string, api: SketchApi): CompiledSketch {
  let draw: DrawFunction | undefined;
  let error: string | undefined;

  try {
    const factory = new Function(
      'sketch',
      `with (sketch) {\n${source}\n}\n;return typeof draw === "function" ? draw : undefined;`,
    ) as (sketch: SketchApi) => unknown;

    const result = factory(api);
    if (typeof result === 'function') {
      draw = result as DrawFunction;
    }
  } catch (cause) {
    error = errorMessage(cause);
  }

  return {
    get draw() {
      return draw;
    },
    get error() {
      return error;
    },
    dispose() {
      draw = undefined;
    },
  };
}

/** Create the run/stop controller driving one sketch at a time. */
export function createRunController(deps: RunDeps): RunController {
  let generation = 0;
  let controller: AbortController | null = null;
  let buffer: RemoteCommand[] = [];
  let snapshot: BridgeState | null = null;
  let compiled: CompiledSketch | null = null;
  let frame: FrameContext = resetFrameContext();

  let running = false;
  let inFlight = false;
  let drawFunction: DrawFunction | null = null;
  let rafHandle: number | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let wakeToken = 0;
  let messageToken = 0;
  let hiddenIdleFrames = 0;
  let channel: MessageChannel | null = null;
  let visibilityListener: (() => void) | null = null;
  let lockAbort: AbortController | null = null;
  let lockRelease: (() => void) | null = null;

  let framesStarted = 0;
  let lastBatchMs: number | null = null;
  const frameTimes: number[] = [];

  function requireState(): RemoteState | null {
    if (snapshot === null) {
      deps.report('warn', 'No editor state snapshot is available.');
      return null;
    }
    return snapshot;
  }

  function buildApi(runGeneration: number): SketchApi {
    function append(result: CommandResult): void {
      if (runGeneration !== generation) return;
      if ('command' in result) {
        buffer.push(result.command);
      } else {
        deps.report('warn', result.warning);
      }
    }

    return {
      move(target: Target, dx: number, dy: number): void {
        const state = requireState();
        if (state !== null) append(moveCommand(target, dx, dy, state));
      },
      nudge(target: Target, dx: number, dy: number): void {
        const state = requireState();
        if (state !== null) append(nudgeCommand(target, dx, dy, state));
      },
      reset(layer?: string): void {
        const state = requireState();
        if (state !== null) append(resetCommand(layer, state));
      },
      select(layer: string): void {
        const state = requireState();
        if (state !== null) append(selectCommand(layer, state));
      },
      get layers(): readonly RemoteStateLayer[] {
        return snapshot?.layers ?? [];
      },
      layer(nameOrId: string): RemoteStateLayer | undefined {
        return snapshot === null ? undefined : findLayer(snapshot, nameOrId);
      },
      pin(name: string): RemoteStatePin | undefined {
        const layer = activeLayerOf(snapshot);
        const trimmed = name.trim();
        return layer?.pins.find((pin) => pin.name.trim() === trimmed);
      },
      group(name: string): RemoteStateGroup | undefined {
        const layer = activeLayerOf(snapshot);
        const trimmed = name.trim();
        return layer?.groups.find((group) => group.name.trim() === trimmed);
      },
      get activeLayer(): string | null {
        return snapshot?.activeLayer ?? null;
      },
      get frameCount(): number {
        return frame.frameCount;
      },
      get time(): number {
        return (frame.prevTs - frame.startedAt) / 1000;
      },
      get delta(): number {
        return frame.delta;
      },
      millis(): number {
        return frame.prevTs - frame.startedAt;
      },
    };
  }

  function isHidden(): boolean {
    return typeof document !== 'undefined' && document.visibilityState === 'hidden';
  }

  function resetStats(): void {
    framesStarted = 0;
    lastBatchMs = null;
    frameTimes.length = 0;
  }

  function recordFrameStart(): void {
    frameTimes.push(clockNow());
    if (frameTimes.length > FPS_MAX_SAMPLES) frameTimes.shift();
  }

  function currentFps(now: number): number {
    let count = 0;
    let oldest = now;
    for (let index = frameTimes.length - 1; index >= 0; index -= 1) {
      const startedAt = frameTimes[index];
      if (startedAt === undefined || now - startedAt > FPS_WINDOW_MS) break;
      count += 1;
      oldest = startedAt;
    }
    if (count === 0) return 0;
    const span = now - oldest;
    if (count === 1 || span < 1) return count;
    return (count - 1) / (span / 1000);
  }

  /** Invalidate the current wake and drop any pending rAF or idle timeout. */
  function cancelWake(): void {
    wakeToken += 1;
    messageToken = 0;
    if (rafHandle !== null) {
      cancelAnimationFrame(rafHandle);
      rafHandle = null;
    }
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  }

  /** Lazily create the MessageChannel that clocks hidden frames. */
  function ensureChannel(): MessageChannel {
    if (channel !== null) return channel;
    const created = new MessageChannel();
    created.port1.onmessage = (): void => {
      // A message is a wake only while its token is current and the page is still hidden. Anything
      // else is a stale callback from before a mode switch or teardown.
      const token = messageToken;
      if (!running || token === 0 || token !== wakeToken || !isHidden()) return;
      messageToken = 0;
      dispatchWake(token, clockNow());
    };
    channel = created;
    return created;
  }

  function scheduleNext(): void {
    if (!running || inFlight) return;
    cancelWake();
    const token = wakeToken;

    if (isHidden()) {
      // Chrome throttles timers in background tabs, so the MessageChannel is the primary clock.
      // Once a sketch has produced no commands for the whole budget, fall back to a slow timer so
      // an idle hidden loop does not burn a core on message round-trips.
      if (hiddenIdleFrames >= HIDDEN_IDLE_FRAME_BUDGET) {
        idleTimer = setTimeout(() => {
          idleTimer = null;
          if (!running || token !== wakeToken) return;
          hiddenIdleFrames = 0;
          dispatchWake(token, clockNow());
        }, HIDDEN_IDLE_MS);
        return;
      }

      messageToken = token;
      ensureChannel().port2.postMessage(0);
      return;
    }

    rafHandle = requestAnimationFrame((ts: number): void => {
      if (!running || token !== wakeToken) return;
      rafHandle = null;
      dispatchWake(token, ts);
    });
  }

  /** Clamp to the previous timestamp so `t` never moves backwards across a mode switch. */
  function frameTimestamp(rawTs: number): number {
    const ts = Number.isFinite(rawTs) ? rawTs : clockNow();
    return ts < frame.prevTs ? frame.prevTs : ts;
  }

  function dispatchWake(token: number, rawTs: number): void {
    if (!running || token !== wakeToken) return;
    inFlight = true;
    void step(token, rawTs);
  }

  async function step(token: number, rawTs: number): Promise<void> {
    const runGeneration = generation;
    if (!running || token !== wakeToken) {
      inFlight = false;
      return;
    }

    const draw = drawFunction;
    if (draw === null) {
      inFlight = false;
      return;
    }

    const ts = frameTimestamp(rawTs);
    const t = (ts - frame.startedAt) / 1000;
    const delta = frame.frameCount === 0 ? 0 : (ts - frame.prevTs) / 1000;
    frame.frameCount += 1;
    frame.prevTs = ts;
    frame.delta = delta;
    buffer = [];
    framesStarted += 1;
    recordFrameStart();

    try {
      await draw(t);
    } catch (cause) {
      if (runGeneration !== generation || !running) return;
      // Tear down before reporting so a throwing `report` cannot leave the loop running.
      const message = errorMessage(cause);
      teardownLoop();
      deps.report('error', `Error in draw(): ${message}`);
      return;
    }

    if (runGeneration !== generation || !running) return;

    if (buffer.length > 0) {
      const commands = buffer;
      buffer = [];
      hiddenIdleFrames = 0;

      const batchStartedAt = clockNow();
      let batchError: unknown = null;
      try {
        await deps.sendBatch(
          deps.baseUrl,
          commands,
          { wait: true, converge: false },
          controller?.signal,
        );
      } catch (cause) {
        batchError = cause;
      }

      if (runGeneration !== generation || !running) return;
      lastBatchMs = clockNow() - batchStartedAt;
      // Resume the loop before reporting so a throwing `report` cannot stall it.
      inFlight = false;
      scheduleNext();

      if (batchError !== null && !isAbortError(batchError)) {
        deps.report('error', `Command batch failed: ${describeBatchError(batchError)}`);
      }
      return;
    }

    if (isHidden()) hiddenIdleFrames += 1;

    inFlight = false;
    scheduleNext();
  }

  function onVisibilityChange(): void {
    if (!running) return;
    hiddenIdleFrames = 0;
    // A step in flight will schedule the next wake itself once it settles.
    if (inFlight) return;
    scheduleNext();
  }

  function acquireWebLock(): void {
    // Best effort only: holding a lock reduces Chrome's freezing/Memory Saver discards of the
    // hidden tab, but scheduling never waits on it and failures are ignored.
    if (typeof navigator === 'undefined') return;
    const locks = navigator.locks;
    if (locks === undefined || typeof locks.request !== 'function') return;

    const abort = new AbortController();
    lockAbort = abort;
    try {
      void locks
        .request(WEB_LOCK_NAME, { mode: 'exclusive', signal: abort.signal }, () => {
          if (abort.signal.aborted) return Promise.resolve();
          return new Promise<void>((resolve) => {
            lockRelease = resolve;
          });
        })
        .catch(() => {
          // Lock unavailable; scheduling does not depend on it.
        });
    } catch {
      // Lock unavailable; scheduling does not depend on it.
    }
  }

  function releaseWebLock(): void {
    const release = lockRelease;
    lockRelease = null;
    lockAbort?.abort();
    lockAbort = null;
    release?.();
  }

  function teardownLoop(): void {
    running = false;
    inFlight = false;
    cancelWake();

    if (visibilityListener !== null && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', visibilityListener);
    }
    visibilityListener = null;

    if (channel !== null) {
      channel.port1.onmessage = null;
      channel.port1.close();
      channel.port2.close();
      channel = null;
    }

    hiddenIdleFrames = 0;
    drawFunction = null;
    releaseWebLock();
  }

  function startLoop(draw: DrawFunction): void {
    running = true;
    inFlight = false;
    hiddenIdleFrames = 0;
    drawFunction = draw;

    if (typeof document !== 'undefined') {
      visibilityListener = (): void => {
        onVisibilityChange();
      };
      document.addEventListener('visibilitychange', visibilityListener);
    }

    acquireWebLock();
    scheduleNext();
  }

  async function run(source: string): Promise<void> {
    generation += 1;
    const runGeneration = generation;

    controller?.abort();
    const runController = new AbortController();
    controller = runController;

    teardownLoop();
    resetStats();

    compiled?.dispose();
    compiled = null;
    buffer = [];
    frame = resetFrameContext();

    let state: BridgeState;
    try {
      state = await deps.getState(runController.signal);
    } catch (cause) {
      if (runGeneration !== generation || isAbortError(cause)) return;
      deps.report('error', `Could not load editor state: ${errorMessage(cause)}`);
      return;
    }

    if (runGeneration !== generation) return;
    snapshot = state;

    const api = buildApi(runGeneration);
    const sketch = compileSketch(source, api);
    compiled = sketch;

    if (sketch.error !== undefined) {
      deps.report('error', `Could not compile sketch: ${sketch.error}`);
      return;
    }
    if (sketch.draw === undefined) {
      deps.report('info', 'No draw() defined; top-level ran once.');
      return;
    }

    startLoop(sketch.draw);
  }

  function stop(): void {
    generation += 1;
    controller?.abort();
    controller = null;

    teardownLoop();
    resetStats();

    compiled?.dispose();
    compiled = null;
    buffer = [];
  }

  async function resetPose(): Promise<void> {
    try {
      await deps.sendBatch(
        deps.baseUrl,
        [{ op: 'reset' }],
        { wait: true, converge: false },
        controller?.signal,
      );
      deps.report('info', 'Reset the active layer to rest.');
    } catch (cause) {
      if (isAbortError(cause)) return;
      deps.report('error', `Reset failed: ${describeBatchError(cause)}`);
    }
  }

  async function refreshState(): Promise<void> {
    try {
      snapshot = await deps.getState(controller?.signal);
    } catch (cause) {
      if (isAbortError(cause)) return;
      deps.report('error', `Could not refresh editor state: ${errorMessage(cause)}`);
    }
  }

  return {
    run,
    stop,
    resetPose,
    refreshState,
    stats(): RunStats {
      try {
        const now = clockNow();
        return {
          fps: running ? currentFps(now) : 0,
          lastBatchMs,
          scheduler: running ? (isHidden() ? 'message' : 'raf') : 'idle',
          frames: framesStarted,
        };
      } catch {
        return { fps: 0, lastBatchMs: null, scheduler: 'idle', frames: 0 };
      }
    },
  };
}
