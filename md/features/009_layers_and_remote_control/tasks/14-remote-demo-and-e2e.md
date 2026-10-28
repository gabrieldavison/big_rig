# 14 — Remote demo script and bridge end-to-end test

Batch E · Depends on: 12, 13 · Blocks: 15.

**Status:** Not started.

## Goal

Prove the remote-control path end to end: a plain Node script drives a short animation through the
real HTTP bridge, and a Playwright test drives a real editor through the real bridge, asserting
pin motion plus the “no history, no dirty” contract.

---

## Read first

- [../plan.md](../plan.md) §3.6, §6.3–§6.4.
- [../investigation.md](../investigation.md) §3.6–§3.8.
- [entry.md](entry.md) decisions D11, D12, D20.
- `scripts/bridge.mjs`, `scripts/test/bridge.test.mjs` (task 12).
- `apps/editor/src/bridge/client.ts`, `apps/editor/src/state/remoteCommands.ts`,
  `apps/editor/src/state/editorState.ts` (`applyRemoteBatch`, `remoteState`) (task 13).
- `playwright.config.ts`, `apps/editor/test/editorHelpers.ts` (task 11).
- `fixtures/ink-gesture.rig.json` (v3; pins `Right Hand`, `Left Hand`, `Left Leg`, `Right Foot`,
  fixed `Torso`/`Chest`; groups `Hands`, `Lower Body`).

---

## Confirmed context

- Playwright boots the editor via a `webServer` entry on `24780` and reuses an existing server
  locally.
- The editor connects to the bridge only when the bridge is reachable; `?bridge=<url>` sets the URL
  and `?bridge=off` disables it.
- The status bar exposes `data-testid="status-bridge"`; pins expose `data-testid="pin-<id>"` with
  a `transform="translate(x y)"` in layer-local units.
- The bridge exposes `/health`, `/state`, `/commands`; a batch ack is synchronous with
  `wait:true` (default).
- Remote batches must not create undo entries or set `dirty`.

---

## Contract

### 1. `scripts/remote-demo.mjs`

Plain ESM Node script, `fetch` only, no dependencies.

Flags (all optional):

| Flag | Default | Meaning |
| --- | --- | --- |
| `--bridge <url>` | `http://127.0.0.1:4789` | Bridge base URL |
| `--layer <id\|name>` | active layer | Target layer |
| `--group <name>` | none | Target group |
| `--pin <name>` | none | Target single pin |
| `--frames <n>` | `30` | Number of animated frames |
| `--amplitude <n>` | `6` | Peak offset in layer-local units |
| `--converge` | off | Send `converge:true` on every batch |
| `--timeout <ms>` | `3000` | Per-request timeout |

Behaviour:

1. Poll `GET /health` for up to 10 s until `editorConnected` is true; on timeout print a hint
   (`npm run dev:editor` and `?bridge=<url>`) and exit `1`.
2. `GET /state`; select the layer by id or name (or the active layer); require at least one
   movable pin. Target selection order: `--pin` → `--group` → first group with a movable member →
   first movable pin. Print the chosen layer/pins.
3. Read rest positions from `/state`. For frame `i` in `0..frames-1`, with
   `t = 2π i / frames`:
   - send one `setOffset` command (`{dx: sin(t)*A, dy: cos(t)*A}`) for the target;
   - `wait:true` (default), `converge` from the flag;
   - assert every `moved` entry equals the expected `rest + offset` within `1e-6`, and that the
     ack `ok` is true and `seq` matches;
   - measure round-trip ms.
4. End on frame `0` so the last offset is `(0, 0)` (rest-relative, no drift).
5. Print a summary: frames, target, mean/p50/max latency, warnings count; exit `0`.
6. On any mismatch, HTTP error, non-ok ack, or extra `skipped` entries for the target, print the
   offending frame and exit `1`.

The script must not import editor code, mutate the project, or send unsupported ops.

### 2. Playwright bridge project

`playwright.config.ts`:

- Add a bridge port constant with env override, for example
  `BIG_RIG_BRIDGE_TEST_PORT ?? '24781'` and `BRIDGE_URL = http://127.0.0.1:<port>`.
- Add a second `webServer` entry:
  `node scripts/bridge.mjs --host 127.0.0.1 --port <port>`, `url: ${BRIDGE_URL}/health`,
  `reuseExistingServer: !process.env['CI']`, timeout `60_000`.
- Keep the existing editor entry and ports unchanged (`24780` / `BIG_RIG_EDITOR_PORT`).
- Export nothing new; document the test URL in a comment.

`apps/editor/test/editorHelpers.ts`:

- Extend `importFixture` (or add `openEditor(page, {bridgeUrl})`) so a spec can navigate to
  `/?bridge=<encoded url>` before importing.
- Add `expectBridgeConnected(page)` waiting for `status-bridge` to read `Bridge: connected`.
- Export `BRIDGE_TEST_URL` (read `BIG_RIG_BRIDGE_TEST_PORT` with the same default as
  `playwright.config.ts`) so the spec posts to the right bridge.

### 3. `apps/editor/test/bridge.spec.ts`

Steps and assertions:

1. Open the editor with `?bridge=<BRIDGE_URL>`, import `INK_GESTURE`, wait for artwork and
   `Bridge: connected`.
2. Read `/state`; confirm the project name and the ink layer’s pins/groups.
3. Capture `header-dirty`, the undo button’s `disabled` state, and the `transform` of the
   `Right Hand` pin.
4. `POST /commands` with `{"commands":[{"op":"translate","layer":"ink-gesture","pins":["Right Hand"],"by":{"dx":4,"dy":-2}}]}`
   → `200`, `ok:true`, one `moved` entry with `x`/`y` equal to the previous position plus the
   delta (read from `/state` before the call, not hard-coded).
5. Assert the pin’s `transform` reflects the new layer-local position and `/state` agrees.
6. Assert `header-dirty` is unchanged and undo is still disabled (remote edits are not history).
7. `translate` the fixed `Torso` → `ok:true` with `skipped[{pin:'Torso',reason:'fixed'}]` and no
   position change.
8. `translate` with `layer:"missing"` → per-command `error.code === 'unknown-layer'` and no state
   change.
9. `{"wait":false,...}` → `202` with a `seq`; poll `/state` until the position changes.
10. `setOffset` twice with the same offset → the second response position equals the first
    (rest-relative, idempotent).
11. With the UI hidden (`H`), a remote batch still moves the artwork and cannot re-show the UI
    (no UI-toggle op exists); `H` restores it locally.

Do not assert fixed millisecond latencies; assert ordering/values instead.

### 4. Demo verification

```bash
npm run dev:editor            # port 24780
npm run dev:bridge            # port 4789
node scripts/remote-demo.mjs --frames 20
```

- The demo prints `connected`, the chosen target, 20 frame results, and latency statistics; the
  editor shows the animation and remains `Clean` (remote edits do not set dirty).
- `node scripts/remote-demo.mjs --bridge http://127.0.0.1:1 --timeout 200` exits non-zero with a
  clear connection hint.

---

## Acceptance criteria

- The demo drives a real editor end to end and exits `0`; a mismatched expectation exits `1`.
- The Playwright bridge spec passes with the real bridge and real editor, including the
  no-history/no-dirty and fixed-pin assertions.
- `npm run test:e2e:editor` is green with the bridge server added; no port collisions with `24780`.
- No new dependencies; the demo and bridge are plain Node ESM.

---

## Stop conditions

- Playwright cannot reliably boot two servers on the chosen ports in this environment. Report the
  port conflict/logs; do not change the editor port silently.
- The editor connects before the project load and the first pushed state is stale in a way the spec
  cannot wait out deterministically. Report the timing; propose a readiness field rather than
  retrying blindly.
- A required assertion cannot be made without adding production test hooks beyond the agreed
  `status-bridge`/pin test ids. Report before adding hooks.

## Do not

- Change the bridge protocol, command semantics, or editor executor to satisfy the test.
- Add sleeps instead of waiting on observable state.
- Add CI-only skips for the bridge spec.
- Assert hard-coded pin coordinates or timings.
- Touch docs (task 15).

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[15](15-docs-and-final-gate.md).
