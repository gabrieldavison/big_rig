import { afterEach, describe, expect, it } from 'vitest';

import { createBridgeServer } from '../bridge.mjs';

const servers = [];
const editors = [];

/** Non-SSE requests opt out of undici keep-alive so a reused ephemeral port
 * cannot hand the next test a stale pooled socket. */
function request(url, options = {}) {
  return fetch(url, {
    ...options,
    headers: { ...(options.headers ?? {}), Connection: 'close' },
  });
}

async function startBridge(options = {}) {
  const bridge = createBridgeServer(options);
  servers.push(bridge);
  const address = await bridge.listen();
  return { bridge, baseUrl: `http://${address.host}:${address.port}` };
}

function parseFrame(frame) {
  let event = 'message';
  const data = [];
  for (const line of frame.split('\n')) {
    if (line.startsWith(':')) continue;
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }
  return { event, data: data.join('\n') };
}

async function openEditor(baseUrl) {
  const controller = new AbortController();
  const response = await fetch(`${baseUrl}/events`, { signal: controller.signal });
  if (response.status !== 200) throw new Error(`SSE status ${response.status}`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const events = [];
  const waiters = [];
  let buffer = '';
  let closed = false;
  let resolveClosed;
  const closedPromise = new Promise((resolve) => {
    resolveClosed = resolve;
  });

  const dispatch = (event) => {
    const waiter = waiters.shift();
    if (waiter !== undefined) waiter.resolve(event);
    else events.push(event);
  };

  const pump = (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let index = buffer.indexOf('\n\n');
        while (index >= 0) {
          const frame = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          const parsed = parseFrame(frame);
          if (parsed.data !== '') dispatch({ event: parsed.event, data: JSON.parse(parsed.data) });
          index = buffer.indexOf('\n\n');
        }
      }
    } catch {
      // Abort is the normal close path.
    } finally {
      closed = true;
      resolveClosed();
      for (const waiter of waiters.splice(0)) waiter.reject(new Error('SSE closed'));
    }
  })();

  const hello = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for hello')), 2000);
    const check = () => {
      const event = events.shift();
      if (event === undefined) {
        waiters.push({
          resolve: (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        });
        return;
      }
      clearTimeout(timer);
      resolve(event);
    };
    check();
  });

  const editor = {
    hello,
    get closed() {
      return closed;
    },
    nextEvent({ timeoutMs = 2000 } = {}) {
      const existing = events.shift();
      if (existing !== undefined) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const index = waiters.findIndex((entry) => entry.resolve === resolve);
          if (index >= 0) waiters.splice(index, 1);
          reject(new Error('Timed out waiting for SSE event'));
        }, timeoutMs);
        waiters.push({
          resolve: (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        });
      });
    },
    async close() {
      controller.abort();
      await pump.catch(() => {});
    },
    closedPromise,
  };
  editors.push(editor);
  return editor;
}

async function postJson(url, body) {
  return request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function ack(baseUrl, seq, payload = {}) {
  return postJson(`${baseUrl}/ack`, { ok: true, results: [], ...payload, seq });
}

async function commands(baseUrl, batch) {
  return postJson(`${baseUrl}/commands`, batch);
}

const RESET_BATCH = { commands: [{ op: 'reset' }] };

afterEach(async () => {
  for (const editor of editors.splice(0)) {
    await editor.close();
  }
  for (const bridge of servers.splice(0)) {
    await bridge.close();
  }
});

describe('bridge protocol', () => {
  it('1. reports editor connection and queue health', async () => {
    const { baseUrl } = await startBridge();
    const before = await (await request(`${baseUrl}/health`)).json();
    expect(before).toMatchObject({
      ok: true,
      editorConnected: false,
      queued: 0,
      inFlight: null,
      seq: 0,
    });

    const editor = await openEditor(baseUrl);
    expect(editor.hello.event).toBe('hello');
    expect(editor.hello.data.bridgeVersion).toBe(1);
    const after = await (await request(`${baseUrl}/health`)).json();
    expect(after.editorConnected).toBe(true);
    expect(after.inFlight).toBeNull();
  });

  it('2. rejects commands when no editor is connected', async () => {
    const { baseUrl } = await startBridge();
    const response = await commands(baseUrl, RESET_BATCH);
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      ok: false,
      error: { code: 'editor-not-connected' },
    });
  });

  it('3. forwards a wait batch, acks it, and stores the reported state', async () => {
    const { baseUrl } = await startBridge();
    const editor = await openEditor(baseUrl);
    const state = { project: { fileName: 'scene.rig.json', dirty: false } };
    const batch = {
      wait: true,
      converge: true,
      commands: [{ op: 'translate', layer: 'body', by: { dx: 4, dy: -2 } }],
    };

    const responsePromise = commands(baseUrl, batch);
    const event = await editor.nextEvent();
    expect(event.event).toBe('commands');
    expect(event.data).toEqual({ seq: 1, commands: batch.commands, converge: true });

    const ackPayload = {
      ok: true,
      seq: 1,
      results: [{ op: 'translate', moved: [], skipped: [] }],
      state,
    };
    const ackResponse = await ack(baseUrl, 1, ackPayload);
    expect(ackResponse.status).toBe(204);

    const response = await responsePromise;
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(ackPayload);

    const stored = await (await request(`${baseUrl}/state`)).json();
    expect(stored).toMatchObject({ ...state, ok: true, connected: true, seq: 1 });
  });

  it('3b. resolves a busy ack with status 409', async () => {
    const { baseUrl } = await startBridge();
    const editor = await openEditor(baseUrl);
    const responsePromise = commands(baseUrl, RESET_BATCH);
    const event = await editor.nextEvent();
    const busy = {
      ok: false,
      seq: event.data.seq,
      results: [],
      error: { code: 'busy', message: 'The editor is busy with a local edit.' },
    };
    expect((await postJson(`${baseUrl}/ack`, busy)).status).toBe(204);
    const response = await responsePromise;
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual(busy);
  });

  it('4. wait:false returns 202 immediately, still delivers, and a later ack updates state', async () => {
    const { baseUrl } = await startBridge();
    const editor = await openEditor(baseUrl);
    const response = await commands(baseUrl, {
      wait: false,
      commands: [{ op: 'reset' }],
    });
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ ok: true, seq: 1, queued: true });

    const event = await editor.nextEvent();
    expect(event.data).toMatchObject({ seq: 1, converge: false });
    await ack(baseUrl, 1, { state: { activeLayer: 'layer-1' } });
    const stored = await (await request(`${baseUrl}/state`)).json();
    expect(stored.activeLayer).toBe('layer-1');
    expect(stored.connected).toBe(true);
  });

  it('5. times out an unacknowledged batch and remains usable', async () => {
    const { baseUrl } = await startBridge({ ackTimeoutMs: 50 });
    const editor = await openEditor(baseUrl);

    const first = await commands(baseUrl, RESET_BATCH);
    expect(first.status).toBe(504);
    expect(await first.json()).toMatchObject({ error: { code: 'ack-timeout' } });
    await editor.nextEvent();

    const secondPromise = commands(baseUrl, RESET_BATCH);
    const second = await editor.nextEvent();
    expect(second.data.seq).toBe(2);
    await ack(baseUrl, 2);
    expect((await secondPromise).status).toBe(200);
  });

  it('6. fails in-flight work on disconnect and accepts a reconnected editor', async () => {
    const { baseUrl } = await startBridge();
    const firstEditor = await openEditor(baseUrl);
    const pending = commands(baseUrl, RESET_BATCH);
    await firstEditor.nextEvent();
    await firstEditor.close();

    const disconnected = await pending;
    expect(disconnected.status).toBe(503);
    expect(await disconnected.json()).toMatchObject({
      error: { code: 'editor-not-connected' },
    });

    const secondEditor = await openEditor(baseUrl);
    const nextPromise = commands(baseUrl, RESET_BATCH);
    const event = await secondEditor.nextEvent();
    await ack(baseUrl, event.data.seq);
    expect((await nextPromise).status).toBe(200);
  });

  it('7. rejects malformed, oversized, and invalid batches', async () => {
    const { baseUrl } = await startBridge({ maxBodyBytes: 256 });
    await openEditor(baseUrl);

    const malformed = await postJson(`${baseUrl}/commands`, '{not json');
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({ error: { code: 'invalid-json' } });

    const oversized = await postJson(
      `${baseUrl}/commands`,
      JSON.stringify({ commands: [{ op: 'reset' }], pad: 'x'.repeat(400) }),
    );
    expect(oversized.status).toBe(413);
    expect(await oversized.json()).toMatchObject({
      error: { code: 'batch-too-large' },
    });

    const unknownOp = await commands(baseUrl, { commands: [{ op: 'explode' }] });
    expect(unknownOp.status).toBe(400);
    expect(await unknownOp.json()).toMatchObject({
      error: { code: 'invalid-batch', message: expect.stringContaining('command 0') },
    });

    const badBy = await commands(baseUrl, {
      commands: [{ op: 'translate', by: { dx: 'left', dy: 0 } }],
    });
    expect(badBy.status).toBe(400);
    expect(await badBy.json()).toMatchObject({
      error: { code: 'invalid-batch', message: expect.stringContaining('command 0') },
    });
  });

  it('8. ignores stale acks without resolving the real in-flight batch', async () => {
    const { baseUrl } = await startBridge();
    const editor = await openEditor(baseUrl);
    const responsePromise = commands(baseUrl, RESET_BATCH);
    const event = await editor.nextEvent();
    const seq = event.data.seq;

    expect((await ack(baseUrl, seq + 99)).status).toBe(204);
    const race = await Promise.race([
      responsePromise.then(() => 'resolved'),
      new Promise((resolve) => setTimeout(() => resolve('pending'), 50)),
    ]);
    expect(race).toBe('pending');

    await ack(baseUrl, seq);
    expect((await responsePromise).status).toBe(200);
  });

  it('9. delivers concurrent wait batches FIFO, one at a time', async () => {
    const { baseUrl } = await startBridge();
    const editor = await openEditor(baseUrl);
    const firstPromise = commands(baseUrl, {
      commands: [{ op: 'reset', layer: 'one' }],
    });
    const secondPromise = commands(baseUrl, {
      commands: [{ op: 'reset', layer: 'two' }],
    });

    const first = await editor.nextEvent();
    expect(first.data.seq).toBe(1);
    const health = await (await request(`${baseUrl}/health`)).json();
    expect(health.inFlight).toBe(1);
    expect(health.queued).toBe(1);

    await ack(baseUrl, 1);
    expect((await firstPromise).status).toBe(200);
    const second = await editor.nextEvent();
    expect(second.data.seq).toBe(2);
    await ack(baseUrl, 2);
    expect((await secondPromise).status).toBe(200);
  });

  it('10. handles CORS preflight, unknown routes, and wrong methods', async () => {
    const { baseUrl } = await startBridge();
    const options = await request(`${baseUrl}/commands`, { method: 'OPTIONS' });
    expect(options.status).toBe(204);
    expect(options.headers.get('access-control-allow-origin')).toBe('*');
    expect(options.headers.get('access-control-allow-methods')).toBe('GET,POST,OPTIONS');
    expect(options.headers.get('access-control-allow-headers')).toBe('Content-Type');
    expect(options.headers.get('access-control-max-age')).toBe('600');

    const missing = await request(`${baseUrl}/`);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: { code: 'not-found' } });

    const wrongMethod = await request(`${baseUrl}/commands`, { method: 'PUT' });
    expect(wrongMethod.status).toBe(405);
    expect(await wrongMethod.json()).toMatchObject({
      error: { code: 'method-not-allowed' },
    });
  });

  it('11. rejects state reads before a report and non-object state pushes', async () => {
    const { baseUrl } = await startBridge();
    const before = await request(`${baseUrl}/state`);
    expect(before.status).toBe(503);
    expect(await before.json()).toMatchObject({
      error: { code: 'editor-not-connected' },
    });

    const invalid = await postJson(`${baseUrl}/state`, []);
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: { code: 'invalid-state' } });

    const valid = await postJson(`${baseUrl}/state`, { activeLayer: 'layer-2', seq: 9 });
    expect(valid.status).toBe(204);
    const stored = await (await request(`${baseUrl}/state`)).json();
    expect(stored).toMatchObject({ activeLayer: 'layer-2', ok: true, seq: 9 });
  });

  it('12. closes while an editor is connected and ends the SSE stream', async () => {
    const { bridge, baseUrl } = await startBridge();
    const editor = await openEditor(baseUrl);
    expect(editor.closed).toBe(false);

    await bridge.close();
    await editor.closedPromise;
    expect(editor.closed).toBe(true);
  });
});
