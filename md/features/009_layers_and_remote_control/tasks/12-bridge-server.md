# 12 — Bridge server and protocol tests

Batch E · Depends on: 00 · Blocks: 13, 14.

**Status:** Not started.

## Goal

Add the standalone local bridge: a zero-dependency Node process that accepts HTTP command batches,
forwards them to the connected editor over SSE, waits for the editor’s acknowledgement, and exposes
the last reported editor state. The protocol is fully tested with a fake editor before the real
editor client exists.

---

## Read first

- [../plan.md](../plan.md) §3.6 (protocol, ordering, limits), §4, §6.4.
- [../investigation.md](../investigation.md) §3.7–§3.9.
- [entry.md](entry.md) decisions D11, D12, D16, D20.
- `package.json` (scripts, node engines), `vitest.config.ts` (include patterns),
  `playwright.config.ts` (port conventions, `BIG_RIG_EDITOR_PORT` env pattern).
- `scripts/generate-example-fixtures.mjs` (script conventions: ESM, shebang, no deps).
- Existing editor test port: `24780`.

---

## Confirmed context

- There is no HTTP/WS/SSE layer in the repository today; Vite dev servers are the only processes.
- Node >= 22.12 is required; global `fetch` is available in tests.
- The browser cannot listen for HTTP, so the bridge must be out-of-process and the editor must
  connect to it.
- `vitest.config.ts` includes `packages/*/test/**/*.test.ts` and
  `apps/*/test/**/*.test.{ts,tsx}`; a `scripts/test/*.test.mjs` file needs an include addition.
- The editor will use `EventSource` for `/events` and `fetch` for `/ack`, `/state`, and `/health`.

---

## Contract

### 1. `scripts/bridge.mjs`

Plain ESM, shebang, no dependencies. Export for tests and run as a CLI:

```js
export const BRIDGE_VERSION = 1;
export const DEFAULT_BRIDGE_HOST = '127.0.0.1';
export const DEFAULT_BRIDGE_PORT = 4789;
export const DEFAULT_ACK_TIMEOUT_MS = 2000;
export const MAX_BODY_BYTES = 1_048_576;
export const MAX_COMMANDS = 1000;

/**
 * @returns {{ server: import('node:http').Server, listen: () => Promise<{host:string, port:number}>,
 *             close: () => Promise<void>, snapshot: () => object }}
 */
export function createBridgeServer(options = {});
```

`options`: `{ host, port, ackTimeoutMs, maxBodyBytes, logger }`. `port: 0` must work (ephemeral).
`listen()` resolves with the bound address. `close()` closes SSE clients, clears timers, and
resolves after `server.close`.

### 2. Routes

All JSON responses set `Content-Type: application/json; charset=utf-8` and
`Access-Control-Allow-Origin: *`. `OPTIONS` returns `204` with
`Access-Control-Allow-Methods: GET,POST,OPTIONS`, `Access-Control-Allow-Headers: Content-Type`,
`Access-Control-Max-Age: 600`. Unknown routes return `404`; other methods `405`.

| Route | Behaviour |
| --- | --- |
| `GET /health` | `200 {ok:true, editorConnected, queued, inFlight, seq}`; `inFlight` is the seq or `null`. |
| `GET /state` | `200 {...lastState, ok:true, connected, seq}` or `503 editor-not-connected` when no state has ever been reported. |
| `POST /state` | Editor push: body is a state object; store it as `lastState`; `204`. Reject non-object with `400 invalid-state`. |
| `GET /events` | SSE stream: `retry: 1000`, `event: hello` with `{bridgeVersion, seq}`, then `event: commands` frames, plus `: ping` comments every 15 s. Register the client; on close unregister. |
| `POST /ack` | `{seq, ok, results, state?}`; match `seq` to the in-flight batch, store `state` when present, resolve the waiting request, pump the queue, `204`. Unknown/stale `seq` → `204` and ignore. |
| `POST /commands` | Batch below. |

### 3. Batch request

```json
{
  "wait": true,
  "converge": false,
  "commands": [
    { "op": "translate", "layer": "body", "pins": ["hand_L"], "groups": ["Hands"], "by": {"dx": 4, "dy": 0} },
    { "op": "setOffset", "groups": ["Hands"], "offset": {"dx": 0, "dy": -12} },
    { "op": "reset" },
    { "op": "selectLayer", "layer": "body" }
  ]
}
```

Validation (shape only; semantics belong to the editor):

- object with `commands` array, length 1..`MAX_COMMANDS`;
- `wait`/`converge` optional booleans;
- each command is an object with `op` in `translate|setOffset|reset|selectLayer`;
- optional `layer` is a non-empty string;
- optional `pins`/`groups` are arrays of non-empty strings;
- `translate` requires `by: {dx:number, dy:number}` (finite);
- `setOffset` requires `offset: {dx:number, dy:number}` (finite);
- `reset`/`selectLayer` take no numeric payload; `selectLayer` requires `layer`;
- unknown extra keys are ignored (forward compatibility), but wrong types are rejected.
- Body over `maxBodyBytes` → `413 batch-too-large`; malformed JSON → `400 invalid-json`; other
  violations → `400 invalid-batch` with a message naming the failing command index.

Semantics:

- No SSE client connected → `503 editor-not-connected` (even for `wait:false`).
- Assign `seq = ++counter`; enqueue.
- At most one in-flight batch. Later batches wait FIFO.
- `wait !== false`: hold the HTTP response open until `/ack` (success → `200` with the ack payload)
  or timeout (`504 ack-timeout`) or editor disconnection (`503 editor-not-connected`).
- `wait === false`: respond `202 {ok:true, seq, queued:true}` immediately; the batch still runs and
  updates `lastState`.
- Forward the batch to every connected SSE client as:
  `event: commands` / `data: {"seq":N,"commands":[...],"converge":false}`.
- If an SSE client disconnects while it is the only client, fail the in-flight and queued `wait:true`
  requests with `503`; keep `lastState` as reported.
- Do not merge or reorder batches; never drop a command.

Success response (the editor’s ack payload, passed through):

```json
{
  "ok": true,
  "seq": 12,
  "results": [
    { "op": "translate", "layer": "layer-1",
      "moved": [{ "layer": "layer-1", "pin": "hand_L", "x": 118.4, "y": 62 }],
      "skipped": [] }
  ],
  "state": { "…": "editor state snapshot" }
}
```

Error body: `{ok:false, error:{code, message}}` with codes `invalid-json`, `invalid-batch`,
`invalid-state`, `batch-too-large`, `editor-not-connected`, `ack-timeout`, `method-not-allowed`,
`not-found`.

### 4. CLI

- Flags `--host`, `--port`, `--timeout`, `--help`; env `BIG_RIG_BRIDGE_HOST`,
  `BIG_RIG_BRIDGE_PORT`, `BIG_RIG_BRIDGE_TIMEOUT_MS`; flags win over env.
- Invalid values print usage and exit `2`; `--help` exits `0`.
- On start print:
  `big_rig bridge listening on http://<host>:<port>` and
  `Open the editor with ?bridge=http://<host>:<port>`; print each received batch size and ack
  outcome with timing, but never log pin payloads.
- SIGINT/SIGTERM close the server and exit `0`.
- Only start the server when executed directly (`process.argv[1]` resolves to this module).

### 5. Wiring

- `package.json`: add `"dev:bridge": "node scripts/bridge.mjs"`.
- `vitest.config.ts`: include `'scripts/test/**/*.test.mjs'` in `test.include`.

---

## Tests (`scripts/test/bridge.test.mjs`)

Use Vitest (`describe/it/expect`). Start each server on port `0`. Build a tiny fake editor:

- `openEditor(baseUrl)` opens `fetch(baseUrl + '/events')`, parses the SSE stream incrementally,
  exposes `nextEvent({timeoutMs})`, and `close()`.
- `ack(baseUrl, seq, payload)` posts `/ack`.

Cases:

1. `/health` reports `editorConnected:false` before an editor connects, `true` after, and
   `queued`/`inFlight` transitions.
2. `POST /commands` with no editor → `503 editor-not-connected`.
3. `wait:true` success: the fake editor receives one `commands` event with the exact batch and seq,
   posts an ack, the HTTP response is `200` with the ack payload, and `/state` returns the pushed
   state with `connected:true`.
4. `wait:false` → `202` immediately; the batch is still delivered; a later ack updates `/state`.
5. Ack timeout (`ackTimeoutMs: 50`) → `504 ack-timeout`; the server remains usable for a later
   batch.
6. Editor disconnect with an in-flight `wait:true` request → `503`; reconnecting a new fake editor
   allows the next batch.
7. Invalid JSON (`400 invalid-json`), oversized body (`413 batch-too-large`), unknown `op`
   (`400 invalid-batch` with the command index), wrong `by` types (`400`).
8. Unknown/stale `/ack` seq is ignored with `204` and does not resolve the real in-flight batch.
9. FIFO: two concurrent `wait:true` batches are delivered one at a time in order; acking the first
   delivers the second; both responses match their seqs.
10. `OPTIONS /commands` → `204` with CORS headers; `GET /` → `404`; `PUT /commands` → `405`.
11. `/state` before any report → `503`; `POST /state` with a non-object → `400 invalid-state`.
12. `close()` while an editor is connected resolves and closes the SSE stream.

Tests must not leak servers or open handles; use `afterEach` cleanup.

---

## Validation

```bash
node --check scripts/bridge.mjs
npx vitest run scripts/test/bridge.test.mjs
node scripts/bridge.mjs --port 4799 --help
```

- All protocol tests pass.
- `--help` exits 0 without binding; an invalid `--port` exits 2.
- `git status --short` shows only `scripts/`, `vitest.config.ts`, `package.json`, and the feature
  folder.

---

## Stop conditions

- Node’s `http.Server` cannot hold a response open while an SSE ack arrives without leaking a
  socket/timer. Report the failure and the measured behaviour.
- The SSE framing cannot be parsed by a streaming `fetch` in Node with the chosen test approach.
  Report the parser/framing mismatch.
- A required CORS/preflight header cannot be set for the chosen route shape.

## Do not

- Add a dependency (`ws`, `express`, `cors`, `zod`, …).
- Implement command semantics, editor state, or the editor client here.
- Bind to `0.0.0.0` by default.
- Accept, reorder, or drop commands silently; reject with a code instead.
- Add the Playwright bridge project (task 14).

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[13](13-editor-remote-executor.md).
