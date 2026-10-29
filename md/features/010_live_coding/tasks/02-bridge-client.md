# 02 — Bridge HTTP client

Batch B · Depends on: 01 · Blocks: 04, 05.

**Status:** Not started.
**Files expected to change:** `apps/live-coding/src/bridge.ts`,
`apps/live-coding/test/bridge.test.ts`.

## Goal

Implement the inline bridge HTTP client — URL resolution, `GET /health`, `GET /state`, and
`POST /commands` with `AbortSignal` support and typed errors — and cover it with unit tests using a
mocked `fetch`. This mirrors `scripts/remote-demo.mjs`'s `makeFetch`/`getJson` but as browser TS.

---

## Read first

- [../plan.md](../plan.md) §3 (Bridge client), §4.
- [../investigation.md](../investigation.md) §3.1–§3.6, §3.8.
- [entry.md](entry.md) decisions D1, D2, D10; assumption A2.
- `scripts/bridge.mjs` (`CORS_HEADERS`, `errorBody`, `/health`, `/state` GET, `/commands`,
  `enqueue`/`handleCommands`, stable error codes).
- `scripts/remote-demo.mjs` (`makeFetch`, `getJson`).
- `apps/live-coding/src/types.ts` (from task 01).

---

## Confirmed context

- Every bridge response carries `Access-Control-Allow-Origin: *`; `OPTIONS` is handled, so a
  browser app on another origin may call it directly (no SSE).
- `GET /health` → `{ ok, editorConnected, queued, inFlight, seq }`.
- `GET /state` → `{ ...lastState, ok: true, connected, seq }` or `503`
  `editor-not-connected` before any editor push.
- `POST /commands` accepts `{ wait?, converge?, commands[] }`; `wait` defaults to true (blocking
  ack), `wait:false` returns `202 { ok, seq, queued }`. A `wait:true` ack body is a
  `RemoteBatchResult` (`{ ok, seq, results[], error? }`).
- Error bodies are `{ ok:false, error:{ code, message } }`; stable codes include `invalid-json`,
  `invalid-batch`, `invalid-state`, `batch-too-large`, `editor-not-connected`, `ack-timeout`,
  `method-not-allowed`, `not-found`, `internal-error`. HTTP statuses: 400/404/405/413/503/504.

---

## Contract

### 1. `resolveBridgeUrl(search: string): string | null`

- Parse `search` (with or without a leading `?`) via `URLSearchParams`.
- Read `bridge`; trim it. `off`/`none`/`0` (case-insensitive) → `null`; empty → default; otherwise
  return the trimmed value with trailing `/` removed.
- Default is `http://127.0.0.1:4789`. No env var (D10). Export a `DEFAULT_BRIDGE_URL` constant.

### 2. `BridgeError`

```ts
export class BridgeError extends Error {
  readonly code: string;
  readonly status?: number;
}
```

### 3. Client functions

```ts
export interface Health {
  readonly ok: boolean;
  readonly editorConnected: boolean;
  readonly queued: number;
  readonly inFlight: number | null;
  readonly seq: number;
}

export interface BridgeState extends RemoteState {
  readonly ok: boolean;
  readonly connected: boolean;
  readonly seq: number;
}

export interface SendOptions {
  readonly wait?: boolean;
  readonly converge?: boolean;
}

export function getHealth(baseUrl: string, signal?: AbortSignal): Promise<Health>;
export function getState(baseUrl: string, signal?: AbortSignal): Promise<BridgeState>;
export function sendBatch(
  baseUrl: string,
  commands: readonly RemoteCommand[],
  options: SendOptions,
  signal?: AbortSignal,
): Promise<RemoteBatchResult>;
```

- All three `fetch` the given route with `headers: { 'Content-Type': 'application/json' }`, a JSON
  body where relevant, and the `signal` when provided. Strip trailing slashes from `baseUrl`.
- `sendBatch` bodies are `{ wait, converge, commands }` (omit `wait`/`converge` when undefined so
  the bridge's defaults apply).
- On a non-OK response, or an OK response whose parsed body has `ok === false`, throw a
  `BridgeError` carrying `body.error.code` / `body.error.message` (and the HTTP status). On
  non-JSON, throw a `BridgeError` with `code: 'bad-response'` and the status.
- `mapBridgeError(code: string): string` returns a human-readable sentence for each stable code
  (e.g. `editor-not-connected` → “No editor is connected to the bridge.”); unknown codes return the
  code verbatim.

---

## Validation

```bash
npx vitest run apps/live-coding/test/bridge.test.ts
npx tsc --project apps/live-coding/tsconfig.json --noEmit
```

- `resolveBridgeUrl` returns `null` for `off`/`none`/`0` (any case), the default for absent/empty,
  and the trimmed URL otherwise.
- `sendBatch` POSTs to `<base>/commands` with the exact body shape and parses a `RemoteBatchResult`.
- A `503 editor-not-connected` body and an `ok:false` ack both produce a `BridgeError` with the
  right `code`/`message`/`status`.
- The supplied `AbortSignal` is forwarded to `fetch` (assert `init.signal`).
- `getHealth`/`getState` parse and, on non-OK, throw.

Mock `fetch` with `vi.stubGlobal('fetch', …)` and restore it in `afterEach`; import
`describe`/`it`/`expect`/`vi` from `'vitest'` (no globals config — see `apps/editor/test/*.test.ts`).

---

## Stop conditions

- A stable bridge error code's real message differs from what this client assumes (report the code;
  do not guess the mapping).
- Node's global `fetch` is unavailable in the Vitest environment such that `vi.stubGlobal` cannot
  intercept it (report; propose a fetch-injection signature rather than adding a dependency).

## Do not

- Implement SSE or any editor-side subscription; this client is HTTP-only.
- Invent ops or command fields beyond the four ops and their documented shapes.
- Add a `RemoteBatch` (with `seq`) type; the client sends the unnumbered batch body.
- Touch `sketch.ts`, `resolve.ts`, or the IDE.

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[03](03-resolve-targets.md).
