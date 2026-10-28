#!/usr/bin/env node
/**
 * Drive a running big_rig editor through the local bridge.
 *
 * Plain Node ESM, `fetch` only. The demo polls `/health`, selects a layer and
 * movable pin/group from `/state`, sends rest-relative `setOffset` frames, and
 * verifies every acknowledged position. Remote edits never touch editor history
 * or the dirty flag.
 */

const DEFAULTS = {
  bridge: 'http://127.0.0.1:4789',
  frames: 30,
  amplitude: 6,
  timeout: 3000,
};

function usage() {
  return `big_rig remote demo

Usage: node scripts/remote-demo.mjs [options]

Options:
  --bridge <url>       Bridge base URL (default ${DEFAULTS.bridge})
  --layer <id|name>    Target layer (default active layer)
  --group <name>       Target group (default: first group with a movable pin)
  --pin <name>         Target single pin
  --frames <n>         Number of animated frames (default ${DEFAULTS.frames})
  --amplitude <n>      Peak layer-local offset (default ${DEFAULTS.amplitude})
  --converge           Request converging solves
  --timeout <ms>       Per-request timeout (default ${DEFAULTS.timeout})
  --help               Print this help
`;
}

function parseArgs(argv) {
  const options = { ...DEFAULTS, converge: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help') return { help: true };
    if (arg === '--converge') {
      options.converge = true;
      continue;
    }
    const [flag, inline] = arg.includes('=') ? arg.split('=', 2) : [arg, undefined];
    let value = inline;
    if (value === undefined) {
      value = argv[index + 1];
      index += 1;
    }
    if (!['--bridge', '--layer', '--group', '--pin', '--frames', '--amplitude', '--timeout'].includes(flag)) {
      return { error: `Unknown argument: ${arg}` };
    }
    if (value === undefined || value === '' || value.startsWith('--')) {
      return { error: `${flag} requires a value` };
    }
    const key = flag.slice(2);
    if (['frames', 'amplitude', 'timeout'].includes(key)) {
      const number = Number(value);
      if (!Number.isFinite(number) || number <= 0) {
        return { error: `${flag} must be a positive number` };
      }
      options[key] = number;
    } else {
      options[key] = value;
    }
  }
  if (!Number.isInteger(options.frames)) return { error: '--frames must be an integer' };
  return { options };
}

function makeFetch(timeoutMs) {
  return async (url, init = {}) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      return response;
    } finally {
      clearTimeout(timer);
    }
  };
}

async function getJson(request, url) {
  const response = await request(url);
  const text = await response.text();
  let body = null;
  try {
    body = text === '' ? null : JSON.parse(text);
  } catch {
    body = null;
  }
  if (!response.ok) {
    throw new Error(
      `${url} returned ${response.status}: ${
        body?.error?.message ?? response.statusText
      }`,
    );
  }
  return body;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function errorExit(message, bridgeUrl) {
  console.error(message);
  console.error(
    `Hint: start the editor with "npm run dev:editor" and open it with ?bridge=${bridgeUrl}, then start the bridge with "npm run dev:bridge".`,
  );
  process.exitCode = 1;
}

function findLayer(state, reference) {
  const layers = Array.isArray(state.layers) ? state.layers : [];
  if (reference !== undefined) {
    return (
      layers.find((layer) => layer.id === reference) ??
      layers.find((layer) => layer.name === reference.trim())
    );
  }
  return layers.find((layer) => layer.id === state.activeLayer) ?? layers[0];
}

function chooseTarget(layer, options) {
  const pins = Array.isArray(layer.pins) ? layer.pins : [];
  const byName = new Map(pins.map((pin) => [pin.name, pin]));

  if (options.pin !== undefined) {
    const pin = byName.get(options.pin);
    if (pin === undefined) throw new Error(`Unknown pin “${options.pin}”.`);
    if (pin.fixed) throw new Error(`Pin “${pin.name}” is fixed; choose a movable pin.`);
    return { command: { pins: [pin.name] }, pins: [pin] };
  }

  const movable = (names) =>
    names.map((name) => byName.get(name)).filter((pin) => pin !== undefined && !pin.fixed);

  if (options.group !== undefined) {
    const group = (layer.groups ?? []).find((entry) => entry.name === options.group);
    if (group === undefined) throw new Error(`Unknown group “${options.group}”.`);
    const chosen = movable(group.pins ?? []);
    if (chosen.length === 0) {
      throw new Error(`Group “${group.name}” has no movable pins.`);
    }
    return { command: { groups: [group.name] }, pins: chosen };
  }

  for (const group of layer.groups ?? []) {
    const chosen = movable(group.pins ?? []);
    if (chosen.length > 0) {
      return { command: { groups: [group.name] }, pins: chosen };
    }
  }

  const first = pins.find((pin) => !pin.fixed);
  if (first === undefined) throw new Error(`Layer “${layer.name}” has no movable pins.`);
  return { command: { pins: [first.name] }, pins: [first] };
}

function percentile(sorted, fraction) {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.floor(sorted.length * fraction));
  return sorted[index];
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.help === true) {
    process.stdout.write(usage());
    return;
  }
  if (parsed.error !== undefined) {
    console.error(parsed.error);
    process.stderr.write(usage());
    process.exitCode = 2;
    return;
  }
  const options = parsed.options;
  const bridgeUrl = options.bridge.replace(/\/+$/, '');
  const request = makeFetch(options.timeout);

  const healthDeadline = Date.now() + 10_000;
  let health = null;
  while (Date.now() < healthDeadline) {
    try {
      health = await getJson(request, `${bridgeUrl}/health`);
      if (health?.editorConnected === true) break;
    } catch {
      // Keep polling until the deadline.
    }
    await sleep(250);
  }
  if (health?.editorConnected !== true) {
    errorExit(`No editor connected to the bridge at ${bridgeUrl}.`, bridgeUrl);
    return;
  }
  console.log(`connected: ${bridgeUrl}`);

  let state = null;
  const stateDeadline = Date.now() + 10_000;
  while (Date.now() < stateDeadline) {
    try {
      state = await getJson(request, `${bridgeUrl}/state`);
      if (state !== null) break;
    } catch {
      await sleep(100);
    }
  }
  if (state === null) {
    errorExit('The bridge is connected but has no editor state yet.', bridgeUrl);
    return;
  }

  const layer = findLayer(state, options.layer);
  if (layer === undefined) {
    errorExit(
      options.layer === undefined
        ? 'No layer is available.'
        : `Unknown layer “${options.layer}”.`,
      bridgeUrl,
    );
    return;
  }

  let target;
  try {
    target = chooseTarget(layer, options);
  } catch (error) {
    errorExit(error instanceof Error ? error.message : String(error), bridgeUrl);
    return;
  }

  const rest = new Map(target.pins.map((pin) => [pin.name, { ...pin.rest }]));
  console.log(`layer: ${layer.name} (${layer.id})`);
  console.log(
    `target: ${target.command.groups?.[0] ?? target.command.pins?.join(', ')} — ${target.pins
      .map((pin) => pin.name)
      .join(', ')}`,
  );

  const latencies = [];
  let seq = null;

  const sendFrame = async (label, offset, expected) => {
    const started = performance.now();
    const response = await request(`${bridgeUrl}/commands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        converge: options.converge,
        commands: [
          {
            op: 'setOffset',
            layer: layer.id,
            ...target.command,
            offset,
          },
        ],
      }),
    });
    const text = await response.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      throw new Error(`Frame ${label}: bridge returned non-JSON HTTP ${response.status}.`);
    }
    if (!response.ok) {
      throw new Error(
        `Frame ${label}: HTTP ${response.status} ${body?.error?.code ?? ''} ${
          body?.error?.message ?? ''
        }`,
      );
    }
    if (body.ok !== true) {
      throw new Error(`Frame ${label}: editor ack was not ok.`);
    }
    if (seq !== null && body.seq !== seq + 1) {
      throw new Error(`Frame ${label}: expected seq ${seq + 1}, received ${body.seq}.`);
    }
    seq = body.seq;
    const result = body.results?.[0];
    if (result?.skipped?.length > 0) {
      throw new Error(
        `Frame ${label}: unexpected skipped entries ${JSON.stringify(result.skipped)}.`,
      );
    }
    const moved = new Map((result?.moved ?? []).map((entry) => [entry.pin, entry]));
    for (const pin of target.pins) {
      const entry = moved.get(pin.name);
      const want = expected.get(pin.name);
      if (entry === undefined || want === undefined) {
        throw new Error(`Frame ${label}: missing moved position for ${pin.name}.`);
      }
      if (Math.abs(entry.x - want.x) > 1e-6 || Math.abs(entry.y - want.y) > 1e-6) {
        throw new Error(
          `Frame ${label}: ${pin.name} expected (${want.x}, ${want.y}), got (${entry.x}, ${entry.y}).`,
        );
      }
    }
    const elapsed = performance.now() - started;
    latencies.push(elapsed);
    console.log(`${label}: ${elapsed.toFixed(1)} ms`);
  };

  try {
    for (let frame = 0; frame < options.frames; frame += 1) {
      const t = (2 * Math.PI * frame) / options.frames;
      const offset = {
        dx: Math.sin(t) * options.amplitude,
        dy: Math.cos(t) * options.amplitude,
      };
      const expected = new Map(
        target.pins.map((pin) => [
          pin.name,
          { x: rest.get(pin.name).x + offset.dx, y: rest.get(pin.name).y + offset.dy },
        ]),
      );
      await sendFrame(`frame ${frame}`, offset, expected);
    }

    // Finish exactly at rest; setOffset is rest-relative and therefore drift-free.
    const finalExpected = new Map(
      target.pins.map((pin) => [pin.name, { ...rest.get(pin.name) }]),
    );
    await sendFrame('rest', { dx: 0, dy: 0 }, finalExpected);
  } catch (error) {
    errorExit(error instanceof Error ? error.message : String(error), bridgeUrl);
    return;
  }

  const sorted = [...latencies].sort((a, b) => a - b);
  const mean = latencies.reduce((sum, value) => sum + value, 0) / latencies.length;
  console.log(
    `summary: ${options.frames} frames, mean ${mean.toFixed(1)} ms, p50 ${percentile(
      sorted,
      0.5,
    ).toFixed(1)} ms, max ${Math.max(...latencies).toFixed(1)} ms`,
  );
  console.log(`warnings: ${state.warnings ?? 'n/a'}`);
  process.exitCode = 0;
}

await main();
