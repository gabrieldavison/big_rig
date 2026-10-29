import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

import { BridgeError } from '../src/bridge';
import type { BridgeState } from '../src/bridge';
import {
  HIDDEN_IDLE_FRAME_BUDGET,
  HIDDEN_IDLE_MS,
  compileSketch,
  createRunController,
} from '../src/sketch';
import type { RunDeps, SketchApi } from '../src/sketch';
import { formatStats } from '../src/stats';
import type { RemoteBatchResult, RemoteCommand } from '../src/types';

const STATE: BridgeState = {
  ok: true,
  connected: true,
  seq: 4,
  project: { fileName: 'demo.rig.json', dirty: false },
  artboard: { viewBox: [0, 0, 100, 100] },
  activeLayer: 'layer-main',
  layers: [
    {
      id: 'layer-main',
      name: 'Main',
      visible: true,
      posed: false,
      placement: { x: 0, y: 0, scale: 1 },
      pins: [
        {
          id: 'pin-right-hand',
          name: 'Right Hand',
          rest: { x: 40, y: 10 },
          position: { x: 40, y: 10 },
          fixed: false,
        },
        {
          id: 'pin-left-foot',
          name: 'Left Foot',
          rest: { x: 10, y: 90 },
          position: { x: 10, y: 90 },
          fixed: false,
        },
      ],
      groups: [{ id: 'group-hands', name: 'Hands', pins: ['pin-right-hand'] }],
    },
  ],
  warnings: 0,
};

const STATE_2: BridgeState = {
  ...STATE,
  seq: 5,
  activeLayer: 'layer-second',
  layers: [
    ...STATE.layers,
    {
      id: 'layer-second',
      name: 'Second',
      visible: true,
      posed: true,
      placement: { x: 0, y: 0, scale: 1 },
      pins: [],
      groups: [],
    },
  ],
};

const ACK: RemoteBatchResult = { ok: true, seq: 1, results: [] };

interface Report {
  readonly level: 'info' | 'warn' | 'error';
  readonly message: string;
}

interface BatchCall {
  readonly commands: readonly RemoteCommand[];
  readonly options: { readonly wait?: boolean; readonly converge?: boolean };
  readonly signal: AbortSignal | undefined;
}

interface Harness {
  readonly deps: RunDeps;
  readonly reports: Report[];
  readonly batches: BatchCall[];
  readonly sendBatch: Mock<RunDeps['sendBatch']>;
  readonly getState: Mock<RunDeps['getState']>;
}

type SendHandler = (call: BatchCall) => Promise<RemoteBatchResult>;

function createHarness(state: BridgeState = STATE, send: SendHandler = async () => ACK): Harness {
  const reports: Report[] = [];
  const batches: BatchCall[] = [];

  const sendBatch = vi.fn<RunDeps['sendBatch']>(
    async (_baseUrl, commands, options, signal) => {
      const call: BatchCall = { commands, options, signal };
      batches.push(call);
      return send(call);
    },
  );
  const getState = vi.fn<RunDeps['getState']>(async () => state);

  const deps: RunDeps = {
    baseUrl: 'http://bridge:9',
    getState,
    sendBatch,
    report: (level, message): void => {
      reports.push({ level, message });
    },
  };

  return { deps, reports, batches, sendBatch, getState };
}

interface AnimationFrames {
  pending(): number;
  requests(): number;
  take(): FrameRequestCallback | undefined;
  run(ts: number): Promise<void>;
}

function stubAnimationFrames(): AnimationFrames {
  let nextId = 1;
  let requested = 0;
  const queue = new Map<number, FrameRequestCallback>();

  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback): number => {
    const id = nextId;
    nextId += 1;
    requested += 1;
    queue.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number): void => {
    queue.delete(id);
  });

  function take(): FrameRequestCallback | undefined {
    const entry = [...queue.entries()][0];
    if (entry === undefined) return undefined;
    queue.delete(entry[0]);
    return entry[1];
  }

  return {
    pending: (): number => queue.size,
    requests: (): number => requested,
    take,
    async run(ts: number): Promise<void> {
      const callback = take();
      expect(callback).toBeDefined();
      callback?.(ts);
      await flushAsync();
    },
  };
}

function flushAsync(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

class FakeMessagePort {
  onmessage: ((event: MessageEvent) => void) | null = null;
  closed = false;
  readonly queue: unknown[] = [];
  peer: FakeMessagePort | null = null;

  postMessage(data: unknown): void {
    if (this.closed || this.peer === null || this.peer.closed) return;
    this.peer.queue.push(data);
  }

  close(): void {
    this.closed = true;
  }

  dispatch(): boolean {
    if (this.closed) return false;
    const data = this.queue.shift();
    if (data === undefined) return false;
    this.onmessage?.({ data } as unknown as MessageEvent);
    return true;
  }
}

class FakeMessageChannel {
  static instances: FakeMessageChannel[] = [];
  readonly port1 = new FakeMessagePort();
  readonly port2 = new FakeMessagePort();

  constructor() {
    this.port1.peer = this.port2;
    this.port2.peer = this.port1;
    FakeMessageChannel.instances.push(this);
  }

  static reset(): void {
    FakeMessageChannel.instances = [];
  }
}

interface ChannelHarness {
  instance(): FakeMessageChannel;
  pending(): number;
  flush(): Promise<boolean>;
}

function stubMessageChannel(): ChannelHarness {
  FakeMessageChannel.reset();
  vi.stubGlobal('MessageChannel', FakeMessageChannel);

  function instance(): FakeMessageChannel {
    const created = FakeMessageChannel.instances[0];
    if (created === undefined) throw new Error('No MessageChannel was created');
    return created;
  }

  return {
    instance,
    pending: (): number => FakeMessageChannel.instances[0]?.port1.queue.length ?? 0,
    async flush(): Promise<boolean> {
      const created = FakeMessageChannel.instances[0];
      if (created === undefined) return false;
      const delivered = created.port1.dispatch();
      await flushAsync();
      return delivered;
    },
  };
}

type Visibility = 'visible' | 'hidden';

interface DocumentHarness {
  setVisibility(state: Visibility): void;
  listeners(): number;
}

function stubDocument(initial: Visibility): DocumentHarness {
  const listeners = new Set<() => void>();
  const doc = {
    visibilityState: initial,
    addEventListener(type: string, listener: () => void): void {
      if (type === 'visibilitychange') listeners.add(listener);
    },
    removeEventListener(type: string, listener: () => void): void {
      if (type === 'visibilitychange') listeners.delete(listener);
    },
  };

  vi.stubGlobal('document', doc);
  return {
    setVisibility(state: Visibility): void {
      doc.visibilityState = state;
      for (const listener of [...listeners]) listener();
    },
    listeners: (): number => listeners.size,
  };
}

function stubNavigator(): void {
  // Feature detection must tolerate a navigator without a Web Locks implementation.
  vi.stubGlobal('navigator', {});
}

interface LockRequest {
  readonly name: string;
  readonly options: LockOptions;
  readonly released: () => boolean;
}

interface LockHarness {
  readonly requests: LockRequest[];
  /** Make `locks.request` return a rejected promise instead of holding the lock. */
  reject(): void;
  /** Make `locks.request` throw synchronously instead of holding the lock. */
  throwSync(): void;
}

type LockBehavior = 'hold' | 'reject' | 'throw';

function stubLocks(initial: LockBehavior = 'hold'): LockHarness {
  const requests: LockRequest[] = [];
  let behavior = initial;

  const locks = {
    request(
      name: string,
      options: LockOptions,
      callback: (lock: Lock) => Promise<void>,
    ): Promise<void> {
      if (behavior === 'throw') throw new Error('Locks unavailable');
      const request: LockRequest = {
        name,
        options,
        released: (): boolean => released,
      };
      requests.push(request);
      if (behavior === 'reject') return Promise.reject(new Error('Lock request failed'));
      let released = false;
      return Promise.resolve(callback({ name } as Lock)).then(() => {
        released = true;
      });
    },
  };

  vi.stubGlobal('navigator', { locks });
  return {
    requests,
    reject: (): void => {
      behavior = 'reject';
    },
    throwSync: (): void => {
      behavior = 'throw';
    },
  };
}

function createCompileApi() {
  const move = vi.fn<SketchApi['move']>();
  const nudge = vi.fn<SketchApi['nudge']>();
  const reset = vi.fn<SketchApi['reset']>();
  const select = vi.fn<SketchApi['select']>();
  const api: SketchApi = {
    move,
    nudge,
    reset,
    select,
    layers: [],
    layer: () => undefined,
    pin: () => undefined,
    group: () => undefined,
    activeLayer: null,
    frameCount: 0,
    time: 0,
    delta: 0,
    millis: () => 0,
  };
  return { api, move };
}

interface FrameProbe {
  readonly frameCount: number;
  readonly time: number;
  readonly delta: number;
  readonly millis: number;
  readonly t: number;
}

interface StateProbe {
  readonly layerCount: number;
  readonly activeLayer: string | null;
  readonly layerName: string | undefined;
  readonly pinName: string | undefined;
  readonly groupName: string | undefined;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('compileSketch', () => {
  it('detects a function draw declaration but not a const arrow draw', () => {
    const { api, move } = createCompileApi();

    const compiled = compileSketch('function draw(t) { move("Hands", t, 0) }', api);
    expect(compiled.error).toBeUndefined();
    expect(typeof compiled.draw).toBe('function');
    compiled.draw?.(0.5);
    expect(move).toHaveBeenCalledWith('Hands', 0.5, 0);

    const arrow = compileSketch('const draw = () => {}', api);
    expect(arrow.draw).toBeUndefined();
    expect(arrow.error).toBeUndefined();
  });

  it('returns a compile error instead of throwing on a syntax error', () => {
    const { api } = createCompileApi();

    const compiled = compileSketch('function draw( {', api);

    expect(compiled.draw).toBeUndefined();
    expect(compiled.error).toBeTruthy();
  });
});

describe('createRunController', () => {
  it('appends setOffset commands and clears the buffer for every frame', async () => {
    const frames = stubAnimationFrames();
    const harness = createHarness();
    const control = createRunController(harness.deps);

    await control.run('function draw(t) { move("Right Hand", t, 0) }');
    expect(frames.pending()).toBe(1);

    const base = performance.now();
    await frames.run(base + 1000);

    expect(harness.batches).toHaveLength(1);
    const first = harness.batches[0];
    expect(first?.options).toEqual({ wait: true, converge: false });
    expect(first?.signal).toBeInstanceOf(AbortSignal);
    expect(first?.commands).toHaveLength(1);
    expect(first?.commands[0]?.op).toBe('setOffset');
    expect(first?.commands[0]?.layer).toBe('layer-main');
    expect(first?.commands[0]?.pins).toEqual(['Right Hand']);
    expect(first?.commands[0]?.offset?.dx).toBeCloseTo(1, 2);
    expect(first?.commands[0]?.offset?.dy).toBe(0);
    expect(frames.pending()).toBe(1);

    await frames.run(base + 1032);

    expect(harness.batches).toHaveLength(2);
    expect(harness.batches[1]?.commands).toHaveLength(1);
    const firstDx = first?.commands[0]?.offset?.dx;
    const secondDx = harness.batches[1]?.commands[0]?.offset?.dx;
    expect(secondDx).toBeCloseTo((firstDx ?? Number.NaN) + 0.032, 2);
  });

  it('ends the old loop and aborts the old signal on re-run', async () => {
    const frames = stubAnimationFrames();
    const harness = createHarness();
    const control = createRunController(harness.deps);

    await control.run('function draw(t) { move("Right Hand", t, 0) }');
    const base = performance.now();
    await frames.run(base + 1000);

    const oldSignal = harness.batches[0]?.signal;
    expect(oldSignal?.aborted).toBe(false);
    const staleTick = frames.take();
    expect(staleTick).toBeDefined();

    await control.run('function draw(t) { nudge("Right Hand", 1, 1) }');

    expect(oldSignal?.aborted).toBe(true);
    expect(frames.pending()).toBe(1);

    staleTick?.(base + 5000);
    await flushAsync();

    expect(harness.batches).toHaveLength(1);
    expect(frames.pending()).toBe(1);

    await frames.run(base + 6000);

    expect(harness.batches).toHaveLength(2);
    expect(harness.batches[1]?.commands[0]?.op).toBe('translate');
  });

  it('reports a rejected BridgeError and keeps the loop running', async () => {
    const frames = stubAnimationFrames();
    let attempts = 0;
    const harness = createHarness(STATE, async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new BridgeError('ack-timeout', 'The editor timed out.');
      }
      return ACK;
    });
    const control = createRunController(harness.deps);

    await control.run('function draw(t) { move("Right Hand", t, 0) }');
    const base = performance.now();
    await frames.run(base + 1000);

    expect(harness.reports).toContainEqual({
      level: 'error',
      message: 'Command batch failed: The editor did not acknowledge the batch in time.',
    });
    expect(frames.pending()).toBe(1);

    await frames.run(base + 1016);

    expect(harness.batches).toHaveLength(2);
    expect(harness.reports.filter((report) => report.level === 'error')).toHaveLength(1);
    expect(frames.pending()).toBe(1);
  });

  it('schedules the next frame only after the batch settles', async () => {
    const frames = stubAnimationFrames();
    let settle: ((result: RemoteBatchResult) => void) | undefined;
    const harness = createHarness(
      STATE,
      () =>
        new Promise<RemoteBatchResult>((resolve) => {
          settle = resolve;
        }),
    );
    const control = createRunController(harness.deps);

    await control.run('function draw(t) { move("Right Hand", t, 0) }');
    const callback = frames.take();
    expect(callback).toBeDefined();
    callback?.(performance.now() + 1000);
    await flushAsync();

    expect(harness.batches).toHaveLength(1);
    expect(frames.pending()).toBe(0);

    settle?.(ACK);
    await flushAsync();

    expect(frames.pending()).toBe(1);
  });

  it('keeps frame accessors live across frames', async () => {
    const frames = stubAnimationFrames();
    const harness = createHarness();
    const control = createRunController(harness.deps);
    const probes: FrameProbe[] = [];
    vi.stubGlobal('sketchProbe', probes);

    await control.run(`
      function draw(t) {
        sketchProbe.push({ frameCount, time, delta, millis: millis(), t });
      }
    `);

    const base = performance.now();
    await frames.run(base + 1000);
    await frames.run(base + 1032);

    expect(probes).toHaveLength(2);
    const first = probes[0];
    const second = probes[1];
    expect(first?.frameCount).toBe(1);
    expect(first?.delta).toBe(0);
    expect(first?.time).toBeCloseTo((first?.millis ?? Number.NaN) / 1000, 6);
    expect(first?.t).toBeCloseTo(first?.time ?? Number.NaN, 6);

    expect(second?.frameCount).toBe(2);
    expect(second?.delta).toBeCloseTo(0.032, 6);
    expect((second?.time ?? Number.NaN) - (first?.time ?? Number.NaN)).toBeCloseTo(0.032, 6);
  });

  it('reads the state snapshot and refreshes it on demand', async () => {
    const frames = stubAnimationFrames();
    const harness = createHarness();
    const control = createRunController(harness.deps);
    const probes: StateProbe[] = [];
    vi.stubGlobal('sketchProbe', probes);

    await control.run(`
      function draw() {
        sketchProbe.push({
          layerCount: layers.length,
          activeLayer,
          layerName: layer('layer-main')?.name,
          pinName: pin('Right Hand')?.name,
          groupName: group('Hands')?.name,
        });
      }
    `);

    const base = performance.now();
    await frames.run(base + 1000);

    expect(probes[0]).toEqual({
      layerCount: 1,
      activeLayer: 'layer-main',
      layerName: 'Main',
      pinName: 'Right Hand',
      groupName: 'Hands',
    });

    harness.getState.mockResolvedValueOnce(STATE_2);
    await control.refreshState();
    await frames.run(base + 1016);

    expect(probes[1]).toEqual({
      layerCount: 2,
      activeLayer: 'layer-second',
      layerName: 'Main',
      pinName: undefined,
      groupName: undefined,
    });
  });

  it('reports warnings without throwing or sending the dropped command', async () => {
    const frames = stubAnimationFrames();
    const harness = createHarness();
    const control = createRunController(harness.deps);

    await control.run(`
      function draw() {
        move('Nope', 0, 0);
        nudge('Right Hand', Infinity, 0);
        move('Right Hand', 1, 2);
      }
    `);
    await frames.run(performance.now() + 1000);

    expect(harness.reports).toContainEqual({
      level: 'warn',
      message: 'Unknown target "Nope".',
    });
    expect(harness.reports).toContainEqual({
      level: 'warn',
      message: 'Invalid dx: Infinity is not a finite number.',
    });
    expect(harness.batches).toHaveLength(1);
    expect(harness.batches[0]?.commands).toEqual([
      { op: 'setOffset', layer: 'layer-main', pins: ['Right Hand'], offset: { dx: 1, dy: 2 } },
    ]);
    expect(frames.pending()).toBe(1);
  });

  it('reports a draw throw and stops the loop', async () => {
    const frames = stubAnimationFrames();
    const harness = createHarness();
    const control = createRunController(harness.deps);

    await control.run('function draw(t) { throw new Error("boom") }');
    await frames.run(performance.now() + 1000);

    expect(harness.reports).toContainEqual({
      level: 'error',
      message: 'Error in draw(): boom',
    });
    expect(frames.pending()).toBe(0);
    expect(harness.batches).toHaveLength(0);
  });

  it('reports compile errors and no-draw snippets without starting a loop', async () => {
    const frames = stubAnimationFrames();
    const harness = createHarness();
    const control = createRunController(harness.deps);

    await control.run('function draw( {');
    expect(
      harness.reports.some(
        (report) =>
          report.level === 'error' && report.message.startsWith('Could not compile sketch:'),
      ),
    ).toBe(true);
    expect(frames.pending()).toBe(0);

    await control.run('move("Right Hand", 1, 1)');
    expect(harness.reports).toContainEqual({
      level: 'info',
      message: 'No draw() defined; top-level ran once.',
    });
    expect(frames.pending()).toBe(0);
    expect(harness.batches).toHaveLength(0);
  });

  it('stops the loop and aborts the active run', async () => {
    const frames = stubAnimationFrames();
    const harness = createHarness();
    const control = createRunController(harness.deps);

    await control.run('function draw(t) { move("Right Hand", t, 0) }');
    await frames.run(performance.now() + 1000);

    const signal = harness.batches[0]?.signal;
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(frames.pending()).toBe(1);

    control.stop();

    expect(signal?.aborted).toBe(true);
    expect(frames.pending()).toBe(0);
  });

  it('resets the pose through the bridge and reports the result or error', async () => {
    const harness = createHarness();
    const control = createRunController(harness.deps);

    await control.resetPose();

    expect(harness.batches).toHaveLength(1);
    expect(harness.batches[0]?.commands).toEqual([{ op: 'reset' }]);
    expect(harness.batches[0]?.options).toEqual({ wait: true, converge: false });
    expect(harness.reports).toContainEqual({
      level: 'info',
      message: 'Reset the active layer to rest.',
    });

    const failing = createHarness(STATE, async () => {
      throw new BridgeError('editor-not-connected', 'No editor is connected.');
    });
    const failingControl = createRunController(failing.deps);

    await failingControl.resetPose();

    expect(failing.reports).toContainEqual({
      level: 'error',
      message: 'Reset failed: No editor is connected to the bridge.',
    });
  });
});

describe('background scheduling', () => {
  it('drives hidden frames through MessageChannel without requesting animation frames', async () => {
    const frames = stubAnimationFrames();
    const channel = stubMessageChannel();
    const doc = stubDocument('hidden');
    stubNavigator();
    const harness = createHarness();
    const control = createRunController(harness.deps);

    await control.run('function draw(t) { move("Right Hand", t, 0) }');

    expect(frames.requests()).toBe(0);
    expect(frames.pending()).toBe(0);
    expect(channel.pending()).toBe(1);
    expect(control.stats().scheduler).toBe('message');
    expect(doc.listeners()).toBe(1);

    expect(await channel.flush()).toBe(true);

    expect(harness.batches).toHaveLength(1);
    expect(harness.batches[0]?.commands).toHaveLength(1);
    expect(frames.pending()).toBe(0);
    expect(channel.pending()).toBe(1);
    expect(control.stats().frames).toBe(1);

    control.stop();

    expect(doc.listeners()).toBe(0);
    expect(channel.instance().port1.closed).toBe(true);
    expect(channel.instance().port2.closed).toBe(true);
  });

  it('resumes rAF when visible and ignores a stale hidden wake', async () => {
    const frames = stubAnimationFrames();
    const channel = stubMessageChannel();
    const doc = stubDocument('hidden');
    stubNavigator();
    const harness = createHarness();
    const control = createRunController(harness.deps);
    const probe: number[] = [];
    vi.stubGlobal('sketchProbe', probe);

    await control.run(
      'function draw(t) { sketchProbe.push(t); move("Right Hand", t, 0) }',
    );
    await channel.flush();

    expect(probe).toHaveLength(1);
    expect(harness.batches).toHaveLength(1);
    expect(channel.pending()).toBe(1);

    doc.setVisibility('visible');

    expect(control.stats().scheduler).toBe('raf');
    expect(channel.pending()).toBe(1);
    expect(frames.pending()).toBe(1);

    // The message queued before the switch is now stale and must not draw again.
    await channel.flush();

    expect(probe).toHaveLength(1);
    expect(harness.batches).toHaveLength(1);
    expect(frames.pending()).toBe(1);

    await frames.run(performance.now() + 1000);

    expect(probe).toHaveLength(2);
    expect(harness.batches).toHaveLength(2);
    expect(frames.pending()).toBe(1);
  });

  it('stop() invalidates a pending hidden wake', async () => {
    const frames = stubAnimationFrames();
    const channel = stubMessageChannel();
    const doc = stubDocument('hidden');
    stubNavigator();
    const harness = createHarness();
    const control = createRunController(harness.deps);
    const probe: number[] = [];
    vi.stubGlobal('sketchProbe', probe);

    await control.run('function draw(t) { sketchProbe.push(t) }');
    await channel.flush();

    expect(probe).toHaveLength(1);
    expect(channel.pending()).toBe(1);

    control.stop();

    expect(doc.listeners()).toBe(0);
    expect(channel.instance().port1.closed).toBe(true);

    await channel.flush();

    expect(probe).toHaveLength(1);
    expect(frames.pending()).toBe(0);
  });

  it('falls back to a slow timer after the hidden idle budget', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const frames = stubAnimationFrames();
    const channel = stubMessageChannel();
    stubDocument('hidden');
    stubNavigator();
    const harness = createHarness();
    const control = createRunController(harness.deps);
    const probe: number[] = [];
    vi.stubGlobal('sketchProbe', probe);

    await control.run('function draw(t) { sketchProbe.push(t) }');

    for (let index = 0; index < HIDDEN_IDLE_FRAME_BUDGET; index += 1) {
      expect(await channel.flush()).toBe(true);
    }

    expect(probe).toHaveLength(HIDDEN_IDLE_FRAME_BUDGET);
    expect(channel.pending()).toBe(0);
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(HIDDEN_IDLE_MS);

    expect(probe).toHaveLength(HIDDEN_IDLE_FRAME_BUDGET + 1);
    expect(channel.pending()).toBe(1);
    expect(frames.requests()).toBe(0);

    control.stop();

    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps frame time monotonic across a mode switch', async () => {
    const frames = stubAnimationFrames();
    const channel = stubMessageChannel();
    const doc = stubDocument('hidden');
    stubNavigator();
    const harness = createHarness();
    const control = createRunController(harness.deps);
    const probe: number[] = [];
    vi.stubGlobal('sketchProbe', probe);

    await control.run('function draw(t) { sketchProbe.push(t) }');
    await channel.flush();

    expect(probe).toHaveLength(1);

    doc.setVisibility('visible');

    // A rAF timestamp may trail the hidden clock's performance.now() reading.
    await frames.run(performance.now() - 5000);

    expect(probe).toHaveLength(2);
    expect(probe[1]).toBeGreaterThanOrEqual(probe[0] ?? 0);

    control.stop();
  });

  it('reports fps, last batch duration, scheduler, and frames', async () => {
    const frames = stubAnimationFrames();
    const harness = createHarness();
    const control = createRunController(harness.deps);

    expect(control.stats()).toEqual({
      fps: 0,
      lastBatchMs: null,
      scheduler: 'idle',
      frames: 0,
    });

    await control.run('function draw(t) { move("Right Hand", t, 0) }');
    const base = performance.now();
    await frames.run(base + 1000);
    await frames.run(base + 1032);

    const running = control.stats();
    expect(running.scheduler).toBe('raf');
    expect(running.frames).toBe(2);
    expect(running.fps).toBeGreaterThan(0);
    expect(typeof running.lastBatchMs).toBe('number');

    control.stop();

    expect(control.stats()).toEqual({
      fps: 0,
      lastBatchMs: null,
      scheduler: 'idle',
      frames: 0,
    });
  });

  it('switches to rAF without double framing a batch in flight', async () => {
    const frames = stubAnimationFrames();
    const channel = stubMessageChannel();
    const doc = stubDocument('hidden');
    stubNavigator();
    let settle: ((result: RemoteBatchResult) => void) | undefined;
    const harness = createHarness(
      STATE,
      () =>
        new Promise<RemoteBatchResult>((resolve) => {
          settle = resolve;
        }),
    );
    const control = createRunController(harness.deps);

    await control.run('function draw(t) { move("Right Hand", t, 0) }');
    expect(channel.pending()).toBe(1);

    expect(await channel.flush()).toBe(true);

    expect(harness.batches).toHaveLength(1);
    expect(frames.pending()).toBe(0);
    expect(channel.pending()).toBe(0);

    doc.setVisibility('visible');

    // The switch must not schedule anything while the batch is still in flight.
    expect(frames.pending()).toBe(0);
    expect(channel.pending()).toBe(0);

    settle?.(ACK);
    await flushAsync();

    expect(harness.batches).toHaveLength(1);
    expect(frames.pending()).toBe(1);
    expect(channel.pending()).toBe(0);
    expect(doc.listeners()).toBe(1);

    await frames.run(performance.now() + 1000);

    // The next frame starts its own batch and waits for that ack.
    expect(harness.batches).toHaveLength(2);
    expect(frames.pending()).toBe(0);

    settle?.(ACK);
    await flushAsync();

    expect(harness.batches).toHaveLength(2);
    expect(frames.pending()).toBe(1);
    expect(channel.pending()).toBe(0);

    control.stop();
  });
});

describe('web lock', () => {
  it('is held for the lifetime of the loop and released on stop', async () => {
    const frames = stubAnimationFrames();
    const locks = stubLocks();
    const harness = createHarness();
    const control = createRunController(harness.deps);
    const source = 'function draw(t) { move("Right Hand", t, 0) }';

    await control.run(source);

    expect(locks.requests).toHaveLength(1);
    const first = locks.requests[0];
    expect(first?.name).toBe('big-rig-live-coding');
    expect(first?.options.mode).toBe('exclusive');
    expect(first?.options.signal?.aborted).toBe(false);
    expect(first?.released()).toBe(false);

    control.stop();

    // Releasing a held lock resolves the request promise on a microtask.
    await flushAsync();

    expect(first?.options.signal?.aborted).toBe(true);
    expect(first?.released()).toBe(true);

    await control.run(source);

    expect(locks.requests).toHaveLength(2);
    expect(locks.requests[1]?.options.signal?.aborted).toBe(false);

    control.stop();

    await flushAsync();

    expect(locks.requests[1]?.released()).toBe(true);
    expect(frames.pending()).toBe(0);
  });

  it('keeps drawing when the Web Lock request fails', async () => {
    const frames = stubAnimationFrames();
    const locks = stubLocks();
    const harness = createHarness();
    const control = createRunController(harness.deps);
    const probe: number[] = [];
    vi.stubGlobal('sketchProbe', probe);

    await control.run('function draw(t) { sketchProbe.push(t); move("Right Hand", t, 0) }');
    await frames.run(performance.now() + 1000);

    expect(probe).toHaveLength(1);
    expect(harness.batches).toHaveLength(1);

    control.stop();

    locks.reject();
    await control.run('function draw(t) { sketchProbe.push(t); move("Right Hand", t, 0) }');
    await flushAsync();
    await frames.run(performance.now() + 2000);

    expect(probe).toHaveLength(2);
    expect(harness.batches).toHaveLength(2);

    control.stop();

    locks.throwSync();
    await control.run('function draw(t) { sketchProbe.push(t); move("Right Hand", t, 0) }');
    await frames.run(performance.now() + 3000);

    expect(probe).toHaveLength(3);
    expect(harness.batches).toHaveLength(3);
    expect(harness.reports.filter((report) => report.level === 'error')).toEqual([]);

    control.stop();
  });
});

describe('formatStats', () => {
  it('formats running and idle stats', () => {
    expect(
      formatStats({ fps: 1.8, lastBatchMs: 566.4, scheduler: 'raf', frames: 12 }),
    ).toBe('1.8 fps · batch 566 ms · raf');
    expect(
      formatStats({ fps: 4, lastBatchMs: null, scheduler: 'message', frames: 3 }),
    ).toBe('4.0 fps · batch — · message');
    expect(formatStats({ fps: 0, lastBatchMs: null, scheduler: 'idle', frames: 0 })).toBe(
      'Idle',
    );
  });
});
