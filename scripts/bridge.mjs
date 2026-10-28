#!/usr/bin/env node
/**
 * Local big_rig remote-control bridge.
 *
 * A zero-dependency Node process that accepts HTTP command batches, forwards
 * them to the connected editor over SSE, waits for the editor's acknowledgement,
 * and exposes the last editor-reported state. Command semantics live in the
 * editor; this process only validates shape, queues, forwards, and correlates.
 *
 * Protocol limits (overridable with CLI flags/options):
 *   1 MiB body, 1,000 commands per batch, 2,000 ms ack timeout.
 * Only one batch is in flight at a time; later batches wait FIFO.
 */

import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export const BRIDGE_VERSION = 1;
export const DEFAULT_BRIDGE_HOST = '127.0.0.1';
export const DEFAULT_BRIDGE_PORT = 4789;
export const DEFAULT_ACK_TIMEOUT_MS = 2000;
export const MAX_BODY_BYTES = 1_048_576;
export const MAX_COMMANDS = 1000;

const SSE_PING_MS = 15_000;
const JSON_TYPE = 'application/json; charset=utf-8';
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
};
const OPS = new Set(['translate', 'setOffset', 'reset', 'selectLayer']);

function noop() {}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function errorBody(code, message) {
  return { ok: false, error: { code, message } };
}

function sendJson(res, status, payload) {
  const text = JSON.stringify(payload);
  res.writeHead(status, {
    ...CORS_HEADERS,
    'Content-Type': JSON_TYPE,
    'Content-Length': Buffer.byteLength(text),
  });
  res.end(text);
}

function sendEmpty(res, status, headers = {}) {
  res.writeHead(status, { ...CORS_HEADERS, ...headers });
  res.end();
}

function sendOptions(res) {
  sendEmpty(res, 204, {
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
  });
}

function readBody(req, maxBodyBytes) {
  return new Promise((resolve, reject) => {
    let total = 0;
    let tooLarge = false;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBodyBytes) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      if (!tooLarge) chunks.push(chunk);
    });
    req.on('end', () => {
      resolve({
        tooLarge,
        text: tooLarge ? '' : Buffer.concat(chunks).toString('utf8'),
      });
    });
    req.on('error', reject);
  });
}

function validStringArray(value) {
  return (
    Array.isArray(value) &&
    value.every((entry) => typeof entry === 'string' && entry.trim() !== '')
  );
}

function validateCommand(command, index) {
  if (!isObject(command)) return `command ${index} must be an object`;
  if (typeof command.op !== 'string' || !OPS.has(command.op)) {
    return `command ${index} has an unknown op`;
  }
  if (command.layer !== undefined) {
    if (typeof command.layer !== 'string' || command.layer.trim() === '') {
      return `command ${index} layer must be a non-empty string`;
    }
  }
  if (command.pins !== undefined && !validStringArray(command.pins)) {
    return `command ${index} pins must be an array of non-empty strings`;
  }
  if (command.groups !== undefined && !validStringArray(command.groups)) {
    return `command ${index} groups must be an array of non-empty strings`;
  }
  if (command.op === 'translate') {
    if (
      !isObject(command.by) ||
      !Number.isFinite(command.by.dx) ||
      !Number.isFinite(command.by.dy)
    ) {
      return `command ${index} translate requires finite by.dx/by.dy`;
    }
  }
  if (command.op === 'setOffset') {
    if (
      !isObject(command.offset) ||
      !Number.isFinite(command.offset.dx) ||
      !Number.isFinite(command.offset.dy)
    ) {
      return `command ${index} setOffset requires finite offset.dx/offset.dy`;
    }
  }
  if (command.op === 'selectLayer' && command.layer === undefined) {
    return `command ${index} selectLayer requires layer`;
  }
  return null;
}

function validateBatch(value, maxCommands) {
  if (!isObject(value)) return 'batch must be an object';
  if (!Array.isArray(value.commands)) return 'commands must be an array';
  if (value.commands.length < 1) return 'commands must contain at least one command';
  if (value.commands.length > maxCommands) {
    return `commands must contain at most ${maxCommands} commands`;
  }
  if (value.wait !== undefined && typeof value.wait !== 'boolean') {
    return 'wait must be a boolean';
  }
  if (value.converge !== undefined && typeof value.converge !== 'boolean') {
    return 'converge must be a boolean';
  }
  for (let index = 0; index < value.commands.length; index += 1) {
    const problem = validateCommand(value.commands[index], index);
    if (problem !== null) return problem;
  }
  return null;
}

/**
 * Create a bridge server without starting it.
 *
 * @param {{host?: string, port?: number, ackTimeoutMs?: number,
 *          maxBodyBytes?: number, logger?: (message: string) => void}} [options]
 */
export function createBridgeServer(options = {}) {
  const host = options.host ?? DEFAULT_BRIDGE_HOST;
  const port = options.port ?? DEFAULT_BRIDGE_PORT;
  const ackTimeoutMs = options.ackTimeoutMs ?? DEFAULT_ACK_TIMEOUT_MS;
  const maxBodyBytes = options.maxBodyBytes ?? MAX_BODY_BYTES;
  const logger = options.logger ?? noop;

  const clients = new Set();
  const queue = [];
  let inFlight = null;
  let counter = 0;
  let lastState = null;
  let lastStateSeq = 0;
  let closing = false;

  const health = () => ({
    ok: true,
    editorConnected: clients.size > 0,
    queued: queue.length,
    inFlight: inFlight === null ? null : inFlight.seq,
    seq: counter,
  });

  const finishItem = (item, result) => {
    if (item.timer !== null) {
      clearTimeout(item.timer);
      item.timer = null;
    }
    item.resolve(result);
  };

  const failDisconnected = () => {
    if (closing) return;
    if (inFlight !== null) {
      const item = inFlight;
      inFlight = null;
      if (item.wait !== false) {
        finishItem(
          item,
          {
            status: 503,
            body: errorBody(
              'editor-not-connected',
              'The editor disconnected before acknowledging the batch.',
            ),
          },
        );
      } else if (item.timer !== null) {
        clearTimeout(item.timer);
        item.timer = null;
      }
    }
    const pending = queue.splice(0, queue.length);
    for (const item of pending) {
      if (item.wait !== false) {
        finishItem(
          item,
          {
            status: 503,
            body: errorBody(
              'editor-not-connected',
              'The editor disconnected before the queued batch ran.',
            ),
          },
        );
      }
    }
  };

  const broadcast = (item) => {
    const data = JSON.stringify({
      seq: item.seq,
      commands: item.commands,
      converge: item.converge,
    });
    const frame = `event: commands\ndata: ${data}\n\n`;
    for (const client of clients) {
      try {
        client.res.write(frame);
      } catch {
        // The close handler unregisters a dead client.
      }
    }
  };

  const pump = () => {
    if (closing || inFlight !== null || queue.length === 0) return;
    if (clients.size === 0) {
      failDisconnected();
      return;
    }

    const item = queue.shift();
    inFlight = item;
    item.startedAt = Date.now();
    logger(`batch ${item.seq}: ${item.commands.length} command(s)`);
    broadcast(item);

    item.timer = setTimeout(() => {
      if (inFlight !== item) return;
      inFlight = null;
      item.timer = null;
      if (item.wait !== false) {
        finishItem(
          item,
          {
            status: 504,
            body: errorBody(
              'ack-timeout',
              `The editor did not acknowledge batch ${item.seq} within ${ackTimeoutMs} ms.`,
            ),
          },
        );
      }
      pump();
    }, ackTimeoutMs);
    item.timer.unref?.();
  };

  const enqueue = (batch) => {
    const seq = ++counter;
    const wait = batch.wait !== false;
    const item = {
      seq,
      commands: batch.commands,
      converge: batch.converge === true,
      wait,
      timer: null,
      startedAt: 0,
      resolve: noop,
    };
    const promise = new Promise((resolve) => {
      item.resolve = resolve;
    });
    queue.push(item);
    pump();
    return { seq, promise };
  };

  const settleAck = (ack) => {
    if (inFlight === null || ack.seq !== inFlight.seq) return false;
    const item = inFlight;
    inFlight = null;
    if (item.timer !== null) {
      clearTimeout(item.timer);
      item.timer = null;
    }
    if (isObject(ack.state)) {
      lastState = ack.state;
      if (typeof ack.state.seq === 'number') lastStateSeq = ack.state.seq;
      else lastStateSeq = item.seq;
    }
    logger(
      `ack ${item.seq}: ${ack.ok === false ? 'error' : 'ok'} in ${
        Date.now() - item.startedAt
      } ms`,
    );
    item.resolve({
      status: ack.ok === false && ack.error?.code === 'busy' ? 409 : 200,
      body: ack,
    });
    pump();
    return true;
  };

  const removeClient = (client) => {
    if (!clients.delete(client)) return;
    if (client.ping !== null) clearInterval(client.ping);
    if (clients.size === 0) failDisconnected();
  };

  const handleEvents = (req, res) => {
    res.writeHead(200, {
      ...CORS_HEADERS,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 1000\n\n');

    const client = { res, ping: null };
    clients.add(client);
    res.write(
      `event: hello\ndata: ${JSON.stringify({
        bridgeVersion: BRIDGE_VERSION,
        seq: counter,
      })}\n\n`,
    );

    client.ping = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        removeClient(client);
      }
    }, SSE_PING_MS);
    client.ping.unref?.();

    const cleanup = () => removeClient(client);
    req.on('close', cleanup);
    res.on('close', cleanup);
  };

  const handleCommands = async (req, res) => {
    const body = await readBody(req, maxBodyBytes);
    if (body.tooLarge) {
      sendJson(
        res,
        413,
        errorBody('batch-too-large', `Request body exceeds ${maxBodyBytes} bytes.`),
      );
      return;
    }

    let parsed;
    try {
      parsed = JSON.parse(body.text);
    } catch {
      sendJson(res, 400, errorBody('invalid-json', 'Request body is not valid JSON.'));
      return;
    }

    const problem = validateBatch(parsed, MAX_COMMANDS);
    if (problem !== null) {
      sendJson(res, 400, errorBody('invalid-batch', problem));
      return;
    }
    if (clients.size === 0) {
      sendJson(
        res,
        503,
        errorBody('editor-not-connected', 'No editor is connected to the bridge.'),
      );
      return;
    }

    const { seq, promise } = enqueue(parsed);
    if (parsed.wait === false) {
      sendJson(res, 202, { ok: true, seq, queued: true });
      return;
    }

    const result = await promise;
    if (res.writableEnded) return;
    sendJson(res, result.status, result.body);
  };

  const handleAck = async (req, res) => {
    const body = await readBody(req, maxBodyBytes);
    if (body.tooLarge) {
      sendJson(
        res,
        413,
        errorBody('batch-too-large', `Request body exceeds ${maxBodyBytes} bytes.`),
      );
      return;
    }
    let ack;
    try {
      ack = JSON.parse(body.text);
    } catch {
      sendJson(res, 400, errorBody('invalid-json', 'Request body is not valid JSON.'));
      return;
    }
    if (!isObject(ack) || typeof ack.seq !== 'number') {
      sendJson(
        res,
        400,
        errorBody('invalid-batch', 'Ack must be an object with a numeric seq.'),
      );
      return;
    }
    settleAck(ack);
    sendEmpty(res, 204);
  };

  const handleStatePush = async (req, res) => {
    const body = await readBody(req, maxBodyBytes);
    if (body.tooLarge) {
      sendJson(
        res,
        413,
        errorBody('batch-too-large', `Request body exceeds ${maxBodyBytes} bytes.`),
      );
      return;
    }
    let state;
    try {
      state = JSON.parse(body.text);
    } catch {
      sendJson(res, 400, errorBody('invalid-json', 'Request body is not valid JSON.'));
      return;
    }
    if (!isObject(state)) {
      sendJson(res, 400, errorBody('invalid-state', 'State must be a JSON object.'));
      return;
    }
    lastState = state;
    if (typeof state.seq === 'number') lastStateSeq = state.seq;
    sendEmpty(res, 204);
  };

  const server = createServer((req, res) => {
    const method = req.method ?? 'GET';
    const pathname = new URL(req.url ?? '/', 'http://bridge').pathname;

    if (method === 'OPTIONS') {
      sendOptions(res);
      return;
    }

    const known = new Set(['/health', '/state', '/events', '/ack', '/commands']);
    if (!known.has(pathname)) {
      sendJson(res, 404, errorBody('not-found', `No route for ${pathname}.`));
      return;
    }

    const routes = {
      '/health': ['GET'],
      '/state': ['GET', 'POST'],
      '/events': ['GET'],
      '/ack': ['POST'],
      '/commands': ['POST'],
    };
    if (!routes[pathname].includes(method)) {
      sendJson(
        res,
        405,
        errorBody('method-not-allowed', `${method} is not allowed for ${pathname}.`),
      );
      return;
    }

    const run = async () => {
      if (pathname === '/health' && method === 'GET') {
        sendJson(res, 200, health());
        return;
      }
      if (pathname === '/events' && method === 'GET') {
        handleEvents(req, res);
        return;
      }
      if (pathname === '/state' && method === 'GET') {
        if (lastState === null) {
          sendJson(
            res,
            503,
            errorBody('editor-not-connected', 'No editor state has been reported yet.'),
          );
          return;
        }
        sendJson(res, 200, {
          ...lastState,
          ok: true,
          connected: clients.size > 0,
          seq: lastStateSeq,
        });
        return;
      }
      if (pathname === '/state' && method === 'POST') {
        await handleStatePush(req, res);
        return;
      }
      if (pathname === '/ack' && method === 'POST') {
        await handleAck(req, res);
        return;
      }
      await handleCommands(req, res);
    };

    run().catch((error) => {
      if (res.writableEnded) return;
      sendJson(
        res,
        500,
        errorBody(
          'internal-error',
          error instanceof Error ? error.message : String(error),
        ),
      );
    });
  });

  const listen = () =>
    new Promise((resolve, reject) => {
      const onError = (error) => {
        server.off('listening', onListening);
        reject(error);
      };
      const onListening = () => {
        server.off('error', onError);
        const address = server.address();
        if (address === null || typeof address === 'string') {
          reject(new Error('Bridge server did not report a TCP address.'));
          return;
        }
        resolve({ host: address.address, port: address.port });
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, host);
    });

  const close = async () => {
    if (closing) return;
    closing = true;
    for (const client of [...clients]) {
      if (client.ping !== null) clearInterval(client.ping);
      client.ping = null;
      try {
        client.res.end();
      } catch {
        // Already closed.
      }
    }
    clients.clear();

    if (inFlight !== null) {
      const item = inFlight;
      inFlight = null;
      if (item.wait !== false) {
        finishItem(
          item,
          {
            status: 503,
            body: errorBody(
              'editor-not-connected',
              'The bridge closed before the batch was acknowledged.',
            ),
          },
        );
      } else if (item.timer !== null) {
        clearTimeout(item.timer);
        item.timer = null;
      }
    }
    for (const item of queue.splice(0, queue.length)) {
      if (item.wait !== false) {
        finishItem(
          item,
          {
            status: 503,
            body: errorBody(
              'editor-not-connected',
              'The bridge closed before the queued batch ran.',
            ),
          },
        );
      }
    }

    if (!server.listening) return;
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeIdleConnections?.();
      server.closeAllConnections?.();
    });
  };

  return {
    server,
    listen,
    close,
    snapshot: () => health(),
  };
}

const USAGE = `big_rig bridge

Usage: node scripts/bridge.mjs [options]

Options:
  --host <host>       Bind host (default ${DEFAULT_BRIDGE_HOST})
  --port <port>       Bind port (default ${DEFAULT_BRIDGE_PORT}; 0 = ephemeral)
  --timeout <ms>      Ack timeout in milliseconds (default ${DEFAULT_ACK_TIMEOUT_MS})
  --help              Print this help and exit

Environment:
  BIG_RIG_BRIDGE_HOST
  BIG_RIG_BRIDGE_PORT
  BIG_RIG_BRIDGE_TIMEOUT_MS
`;

function readCliValue(args, index, flag) {
  const token = args[index];
  if (token === undefined) return { error: `${flag} requires a value` };
  if (token.startsWith('--')) return { error: `${flag} requires a value` };
  return { value: token };
}

function parseCliArgs(args) {
  const result = { help: false };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--help') {
      result.help = true;
      continue;
    }
    const [flag, inline] = arg.includes('=') ? arg.split('=', 2) : [arg, undefined];
    if (!['--host', '--port', '--timeout'].includes(flag)) {
      return { error: `Unknown argument: ${arg}` };
    }
    let value = inline;
    if (value === undefined) {
      const next = readCliValue(args, index + 1, flag);
      if (next.error !== undefined) return { error: next.error };
      value = next.value;
      index += 1;
    }
    if (value === undefined || value === '') return { error: `${flag} requires a value` };
    result[flag.slice(2)] = value;
  }
  return result;
}

function resolveCliOptions(parsed) {
  const host = parsed.host ?? process.env['BIG_RIG_BRIDGE_HOST'] ?? DEFAULT_BRIDGE_HOST;
  const portRaw = parsed.port ?? process.env['BIG_RIG_BRIDGE_PORT'] ?? String(DEFAULT_BRIDGE_PORT);
  const timeoutRaw =
    parsed.timeout ??
    process.env['BIG_RIG_BRIDGE_TIMEOUT_MS'] ??
    String(DEFAULT_ACK_TIMEOUT_MS);

  if (typeof host !== 'string' || host.trim() === '') {
    return { error: 'Host must be a non-empty string' };
  }
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    return { error: `Port must be an integer between 0 and 65535, received "${portRaw}"` };
  }
  const timeout = Number(timeoutRaw);
  if (!Number.isInteger(timeout) || timeout <= 0) {
    return { error: `Timeout must be a positive integer, received "${timeoutRaw}"` };
  }
  return { host, port, ackTimeoutMs: timeout };
}

async function main() {
  const parsed = parseCliArgs(process.argv.slice(2));
  if (parsed.error !== undefined) {
    process.stderr.write(`bridge: ${parsed.error}\n\n${USAGE}`);
    process.exitCode = 2;
    return;
  }
  if (parsed.help === true) {
    process.stdout.write(USAGE);
    process.exitCode = 0;
    return;
  }
  const options = resolveCliOptions(parsed);
  if (options.error !== undefined) {
    process.stderr.write(`bridge: ${options.error}\n\n${USAGE}`);
    process.exitCode = 2;
    return;
  }

  const bridge = createBridgeServer({
    host: options.host,
    port: options.port,
    ackTimeoutMs: options.ackTimeoutMs,
    logger: (message) => console.log(`[bridge] ${message}`),
  });
  let address;
  try {
    address = await bridge.listen();
  } catch (error) {
    process.stderr.write(
      `bridge: could not listen on ${options.host}:${options.port}: ${
        error instanceof Error ? error.message : String(error)
      }\n`,
    );
    process.exitCode = 1;
    return;
  }

  const baseUrl = `http://${address.host}:${address.port}`;
  console.log(`big_rig bridge listening on ${baseUrl}`);
  console.log(`Open the editor with ?bridge=${baseUrl}`);

  const shutdown = () => {
    void bridge.close().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const direct =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;
if (direct) {
  await main();
}
