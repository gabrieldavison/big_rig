import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  BridgeError,
  DEFAULT_BRIDGE_URL,
  getHealth,
  getState,
  mapBridgeError,
  resolveBridgeUrl,
  sendBatch,
} from '../src/bridge';
import type { RemoteCommand } from '../src/types';

const HEALTH = {
  ok: true,
  editorConnected: true,
  queued: 2,
  inFlight: 5,
  seq: 6,
};

const STATE_BODY = {
  ok: true,
  connected: true,
  seq: 7,
  project: { fileName: 'demo.rig.json', dirty: false },
  artboard: { viewBox: [0, 0, 100, 100] },
  activeLayer: 'layer-1',
  layers: [
    {
      id: 'layer-1',
      name: 'Layer 1',
      visible: true,
      posed: false,
      placement: { x: 0, y: 0, scale: 1 },
      pins: [
        {
          id: 'pin-1',
          name: 'Pin 1',
          rest: { x: 10, y: 20 },
          position: { x: 10, y: 20 },
          fixed: false,
        },
      ],
      groups: [{ id: 'group-1', name: 'Group 1', pins: ['pin-1'] }],
    },
  ],
  warnings: 0,
};

const COMMANDS: readonly RemoteCommand[] = [
  { op: 'setOffset', layer: 'layer-1', pins: ['Pin 1'], offset: { dx: 4, dy: -2 } },
];

const ACK = {
  ok: true,
  seq: 3,
  results: [
    {
      op: 'setOffset',
      layer: 'layer-1',
      moved: [{ layer: 'layer-1', pin: 'Pin 1', x: 14, y: 18 }],
      skipped: [],
    },
  ],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function stubFetch(handler: (url: string, init?: RequestInit) => Promise<Response>) {
  const fetchMock = vi.fn(handler);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function captureError(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error('Expected the bridge call to reject.');
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('resolveBridgeUrl', () => {
  it('falls back to the default when the param is absent or empty', () => {
    expect(resolveBridgeUrl('')).toBe(DEFAULT_BRIDGE_URL);
    expect(resolveBridgeUrl('?')).toBe(DEFAULT_BRIDGE_URL);
    expect(resolveBridgeUrl('?bridge=')).toBe(DEFAULT_BRIDGE_URL);
    expect(resolveBridgeUrl('?bridge=%20%20')).toBe(DEFAULT_BRIDGE_URL);
  });

  it('disables the bridge for off/none/0 in any case', () => {
    for (const value of ['off', 'OFF', 'Off', 'none', 'NoNe', '0']) {
      expect(resolveBridgeUrl(`?bridge=${value}`)).toBeNull();
      expect(resolveBridgeUrl(`bridge=${value}`)).toBeNull();
      expect(resolveBridgeUrl(`?bridge=%20${value}%20`)).toBeNull();
    }
  });

  it('trims explicit urls without a leading question mark', () => {
    expect(resolveBridgeUrl('bridge=http://127.0.0.1:4790')).toBe('http://127.0.0.1:4790');
    expect(resolveBridgeUrl('?bridge=%20http://127.0.0.1:4790%20')).toBe(
      'http://127.0.0.1:4790',
    );
  });

  it('removes trailing slashes from explicit urls', () => {
    expect(resolveBridgeUrl('?bridge=http://127.0.0.1:4790/')).toBe('http://127.0.0.1:4790');
    expect(resolveBridgeUrl('?bridge=http://127.0.0.1:4790///')).toBe(
      'http://127.0.0.1:4790',
    );
  });
});

describe('mapBridgeError', () => {
  it('maps every stable bridge error code to a sentence', () => {
    const expected: Record<string, string> = {
      'invalid-json': 'The bridge rejected the request body as invalid JSON.',
      'invalid-batch': 'The bridge rejected the command batch as invalid.',
      'invalid-state': 'The bridge rejected the state snapshot as invalid.',
      'batch-too-large': 'The command batch is larger than the bridge allows.',
      'editor-not-connected': 'No editor is connected to the bridge.',
      'ack-timeout': 'The editor did not acknowledge the batch in time.',
      'method-not-allowed': 'The bridge does not allow that HTTP method.',
      'not-found': 'The bridge has no route for that request.',
      'internal-error': 'The bridge encountered an internal error.',
    };

    for (const [code, message] of Object.entries(expected)) {
      expect(mapBridgeError(code)).toBe(message);
    }
  });

  it('returns unknown codes verbatim', () => {
    expect(mapBridgeError('some-future-code')).toBe('some-future-code');
  });
});

describe('sendBatch', () => {
  it('POSTs the documented body shape and parses the ack', async () => {
    const fetchMock = stubFetch(async () => jsonResponse(ACK));

    const result = await sendBatch('http://bridge:9/', COMMANDS, {
      wait: true,
      converge: false,
    });

    expect(result).toEqual(ACK);
    const call = fetchMock.mock.calls[0];
    expect(call).toBeDefined();
    const [url, init] = call!;
    expect(url).toBe('http://bridge:9/commands');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(String(init?.body))).toEqual({
      wait: true,
      converge: false,
      commands: COMMANDS,
    });
  });

  it('omits wait and converge when they are undefined', async () => {
    const fetchMock = stubFetch(async () => jsonResponse(ACK));

    await sendBatch('http://bridge:9', COMMANDS, {});

    const [, init] = fetchMock.mock.calls[0]!;
    expect(JSON.parse(String(init?.body))).toEqual({ commands: COMMANDS });
  });

  it('turns a 503 editor-not-connected body into a BridgeError', async () => {
    stubFetch(async () =>
      jsonResponse(
        {
          ok: false,
          error: {
            code: 'editor-not-connected',
            message: 'No editor is connected to the bridge.',
          },
        },
        503,
      ),
    );

    const error = await captureError(() => sendBatch('http://bridge:9', COMMANDS, {}));

    expect(error).toBeInstanceOf(BridgeError);
    expect(error).toMatchObject({
      code: 'editor-not-connected',
      message: 'No editor is connected to the bridge.',
      status: 503,
    });
  });

  it('turns an ok:false ack into a BridgeError with the ack status', async () => {
    stubFetch(async () =>
      jsonResponse(
        {
          ok: false,
          seq: 9,
          results: [],
          error: { code: 'invalid-batch', message: 'Command 0 has an unknown op.' },
        },
        200,
      ),
    );

    const error = await captureError(() => sendBatch('http://bridge:9', COMMANDS, {}));

    expect(error).toBeInstanceOf(BridgeError);
    expect(error).toMatchObject({
      code: 'invalid-batch',
      message: 'Command 0 has an unknown op.',
      status: 200,
    });
  });

  it('reports bad-response for a non-JSON error response', async () => {
    stubFetch(async () => new Response('not json', { status: 502 }));

    const error = await captureError(() => sendBatch('http://bridge:9', COMMANDS, {}));

    expect(error).toBeInstanceOf(BridgeError);
    expect(error).toMatchObject({ code: 'bad-response', status: 502 });
  });

  it('forwards the supplied AbortSignal to fetch', async () => {
    const fetchMock = stubFetch(async () => jsonResponse(ACK));
    const controller = new AbortController();

    await sendBatch('http://bridge:9', COMMANDS, {}, controller.signal);

    const [, init] = fetchMock.mock.calls[0]!;
    expect(init?.signal).toBe(controller.signal);
  });
});

describe('getHealth', () => {
  it('parses the health body', async () => {
    const fetchMock = stubFetch(async () => jsonResponse(HEALTH));

    await expect(getHealth('http://bridge:9/')).resolves.toEqual(HEALTH);

    const call = fetchMock.mock.calls[0];
    expect(call).toBeDefined();
    const [url, init] = call!;
    expect(url).toBe('http://bridge:9/health');
    expect(init?.method).toBe('GET');
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('throws a BridgeError on a non-OK response', async () => {
    stubFetch(async () =>
      jsonResponse(
        {
          ok: false,
          error: {
            code: 'editor-not-connected',
            message: 'No editor is connected to the bridge.',
          },
        },
        503,
      ),
    );

    const error = await captureError(() => getHealth('http://bridge:9'));

    expect(error).toBeInstanceOf(BridgeError);
    expect(error).toMatchObject({
      code: 'editor-not-connected',
      message: 'No editor is connected to the bridge.',
      status: 503,
    });
  });
});

describe('getState', () => {
  it('parses the state body', async () => {
    const fetchMock = stubFetch(async () => jsonResponse(STATE_BODY));

    const state = await getState('http://bridge:9');

    expect(state).toEqual(STATE_BODY);
    const call = fetchMock.mock.calls[0];
    expect(call).toBeDefined();
    const [url, init] = call!;
    expect(url).toBe('http://bridge:9/state');
    expect(init?.method).toBe('GET');
  });

  it('throws a BridgeError on a non-OK response', async () => {
    stubFetch(async () =>
      jsonResponse(
        {
          ok: false,
          error: {
            code: 'editor-not-connected',
            message: 'No editor state has been reported yet.',
          },
        },
        503,
      ),
    );

    const error = await captureError(() => getState('http://bridge:9'));

    expect(error).toBeInstanceOf(BridgeError);
    expect(error).toMatchObject({
      code: 'editor-not-connected',
      message: 'No editor state has been reported yet.',
      status: 503,
    });
  });

  it('forwards the supplied AbortSignal to fetch', async () => {
    const fetchMock = stubFetch(async () => jsonResponse(STATE_BODY));
    const controller = new AbortController();

    await getState('http://bridge:9', controller.signal);

    const [, init] = fetchMock.mock.calls[0]!;
    expect(init?.signal).toBe(controller.signal);
  });
});
