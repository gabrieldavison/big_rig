import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  connectBridge,
  resolveBridgeUrl,
} from '../src/bridge/client';
import type {
  BridgeStatus,
  RemoteBatchResult,
  RemoteState,
} from '../src/bridge/protocol';

const STATE: RemoteState = {
  project: { fileName: 'scene.rig.json', dirty: false },
  artboard: { viewBox: [0, 0, 10, 10] },
  activeLayer: 'layer-1',
  layers: [],
  warnings: 0,
};

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readonly url: string;
  readonly listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>();
  onopen: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  closed = false;

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (event: MessageEvent<string>) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  close(): void {
    this.closed = true;
  }

  open(): void {
    this.onopen?.(new Event('open'));
  }

  emitCommands(payload: unknown): void {
    for (const listener of this.listeners.get('commands') ?? []) {
      listener({ data: JSON.stringify(payload) } as MessageEvent<string>);
    }
  }
}

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(() => {
      setTimeout(resolve, 0);
    }, 0);
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  FakeEventSource.instances = [];
});

describe('resolveBridgeUrl', () => {
  it('13. handles off/none, explicit, env fallback, default, and trailing slash', () => {
    expect(resolveBridgeUrl('?bridge=off', {})).toBeNull();
    expect(resolveBridgeUrl('?bridge=none', {})).toBeNull();
    expect(resolveBridgeUrl('?bridge=0', {})).toBeNull();
    expect(resolveBridgeUrl('?bridge=http://host:9///', {})).toBe('http://host:9');
    expect(resolveBridgeUrl('', { VITE_BIG_RIG_BRIDGE: 'http://env:1/' })).toBe(
      'http://env:1',
    );
    expect(resolveBridgeUrl('', {})).toBe('http://127.0.0.1:4789');
    expect(
      resolveBridgeUrl('?bridge=http://explicit:2', {
        VITE_BIG_RIG_BRIDGE: 'http://env:1',
      }),
    ).toBe('http://explicit:2');
  });
});

describe('bridge client', () => {
  it('14. connects, pushes state, forwards commands, acks results, and handles ack failure', async () => {
    const statuses: BridgeStatus[] = [];
    const fetchMock = vi.fn(async (url: string, _options?: RequestInit) => {
      if (url.endsWith('/health')) return new Response('{}', { status: 200 });
      if (url.endsWith('/ack')) return new Response(null, { status: 204 });
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('EventSource', FakeEventSource);

    const onCommands = vi.fn((_batch: unknown): RemoteBatchResult => ({
      ok: true,
      seq: 7,
      results: [{ op: 'reset', moved: [], skipped: [] }],
    }));
    const client = connectBridge({
      url: 'http://bridge:9/',
      onCommands,
      getState: () => STATE,
      onStatus: (status) => statuses.push(status),
    });

    await flush();
    expect(FakeEventSource.instances).toHaveLength(1);
    const source = FakeEventSource.instances[0]!;
    expect(source.url).toBe('http://bridge:9/events');
    expect(statuses.at(-1)?.state).toBe('connecting');

    source.open();
    await flush();
    expect(statuses.at(-1)?.state).toBe('connected');
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/state'))).toBe(true);

    source.emitCommands({ seq: 7, commands: [{ op: 'reset' }] });
    await flush();
    expect(onCommands).toHaveBeenCalledWith({ seq: 7, commands: [{ op: 'reset' }] });
    const ackCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/ack'));
    expect(ackCall).toBeDefined();
    const ackBody = JSON.parse(String(ackCall?.[1]?.body)) as {
      seq: number;
      ok: boolean;
      state: RemoteState;
    };
    expect(ackBody).toMatchObject({ seq: 7, ok: true, state: STATE });

    onCommands.mockReturnValueOnce({
      ok: false,
      seq: 8,
      results: [],
      error: { code: 'busy', message: 'The editor is busy with a local edit.' },
    });
    fetchMock.mockClear();
    source.emitCommands({ seq: 8, commands: [{ op: 'reset' }] });
    await flush();
    const busyAckCall = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/ack'),
    );
    const busyAckBody = JSON.parse(String(busyAckCall?.[1]?.body)) as {
      ok: boolean;
      error?: { code: string; message: string };
    };
    expect(busyAckBody.ok).toBe(false);
    expect(busyAckBody.error).toEqual({
      code: 'busy',
      message: 'The editor is busy with a local edit.',
    });

    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/ack')) return new Response(null, { status: 500 });
      return new Response(null, { status: 204 });
    });
    source.emitCommands({ seq: 9, commands: [{ op: 'reset' }] });
    await flush();
    expect(statuses.at(-1)).toMatchObject({ state: 'error' });

    client.dispose();
    expect(source.closed).toBe(true);
  });

  it('15. reports health failure without EventSource, then connects on retry', async () => {
    vi.useFakeTimers();
    const statuses: BridgeStatus[] = [];
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('EventSource', FakeEventSource);

    const client = connectBridge({
      url: 'http://bridge:9',
      onCommands: () => ({ ok: true, seq: 1, results: [] }),
      getState: () => STATE,
      onStatus: (status) => statuses.push(status),
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(FakeEventSource.instances).toHaveLength(0);
    expect(statuses.at(-1)).toMatchObject({
      state: 'error',
      detail: 'Bridge not reachable at http://bridge:9',
    });

    await vi.advanceTimersByTimeAsync(3000);
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(statuses.at(-1)?.state).toBe('connecting');

    client.dispose();
    expect(FakeEventSource.instances[0]?.closed).toBe(true);
  });

  it('16. acks without waiting for paint while the document is hidden', async () => {
    const statuses: BridgeStatus[] = [];
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/health')) return new Response('{}', { status: 200 });
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal('document', { visibilityState: 'hidden' });
    // A hidden tab may have rAF paused; the ack must not depend on it firing.
    vi.stubGlobal('requestAnimationFrame', () => 1);

    const client = connectBridge({
      url: 'http://bridge:9',
      onCommands: () => ({ ok: true, seq: 11, results: [] }),
      getState: () => STATE,
      onStatus: (status) => statuses.push(status),
    });

    await flush();
    const source = FakeEventSource.instances[0]!;
    source.open();
    await flush();
    fetchMock.mockClear();

    source.emitCommands({ seq: 11, commands: [{ op: 'reset' }] });
    await flush();

    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/ack'))).toBe(true);
    expect(statuses.at(-1)?.state).toBe('connected');

    client.dispose();
  });

  it('17. caps the paint wait when rAF is throttled in a visible document', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/health')) return new Response('{}', { status: 200 });
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal('document', { visibilityState: 'visible' });
    vi.stubGlobal('requestAnimationFrame', () => 1);

    const client = connectBridge({
      url: 'http://bridge:9',
      onCommands: () => ({ ok: true, seq: 12, results: [] }),
      getState: () => STATE,
      onStatus: () => undefined,
    });

    await vi.advanceTimersByTimeAsync(0);
    const source = FakeEventSource.instances[0]!;
    source.open();
    await vi.advanceTimersByTimeAsync(0);
    fetchMock.mockClear();

    source.emitCommands({ seq: 12, commands: [{ op: 'reset' }] });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/ack'))).toBe(false);

    await vi.advanceTimersByTimeAsync(300);
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/ack'))).toBe(true);

    client.dispose();
  });
});
