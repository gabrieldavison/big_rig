# Plan: big_rig — Live-coding app (bridge-driven sketch IDE)

**Feature:** `010_live_coding`
**Status:** Contract approved by the user on 2026-10-28. Implementation not started.
**Date:** 2026-10-28
**Investigation:** [`investigation.md`](investigation.md)

---

## 1. Product outcome

1. A new browser app, `apps/live-coding`, opens at a local dev URL and shows a CodeMirror editor, a Run/Stop control, an auto-run toggle, and a status pane.
2. A user writes a snippet with a `draw(t)` loop and calls ergonomic message-builder functions (`move`, `nudge`, `reset`, `select`); the app batches those into one `POST /commands` per frame and drives the running editor over the bridge — no hand-written command JSON required.
3. `Run` (Cmd/Ctrl+Enter) evaluates the snippet; the auto-run toggle re-evaluates on a short debounce while editing. Re-running stops the old loop and starts the new one **without changing the editor pose**.
4. The status pane reports bridge connection state, per-frame errors, and skipped/invalid targets, so a bad pin/group name fails visibly instead of silently.
5. The editor (open in another window, optionally with hidden UI via `H`) is the display; the app itself has no render engine.

## 2. Scope

### In scope

- New npm workspace app `apps/live-coding` (Vite + vanilla TS, CodeMirror 6), strict dev port **4784**.
- An inline bridge HTTP client (mirrors the existing duplication in `scripts/remote-demo.mjs`): `getHealth`, `getState`, `sendBatch`, plus minimal duplicated wire types for the four ops and the state snapshot.
- The sketch runtime: compile the snippet, expose bare-identifier bindings, run a `requestAnimationFrame` loop around `draw(t)`, buffer per-frame commands, and send one batch after `draw` resolves.
- The ergonomic message builders and state/frame accessors defined in §3.
- Run/Stop controls, auto-run toggle, and a Reset-pose button (resets the active layer).
- A minimal status pane for bridge state, eval errors, and batch errors.
- Root `package.json` wiring: `dev:live-coding` script and a `build` step addition; `typecheck` covers the new workspace.
- Focused Vitest unit tests for the pure logic (name resolution, command buffer, draw capture), and an `apps/live-coding/README.md`.

### Out of scope

- Local render preview in the app (no `@big-rig/core`/`@big-rig/view`); the editor is the display.
- A shared `@big-rig/bridge-client` package; the client stays inline in the app.
- p5.js parity: no `setup()`, no mouse/keyboard callbacks, no color/transform APIs, no noise/random helpers.
- Remote pin/group creation, deletion, or per-pin `setPosition` (fixed by feature 009).
- Timeline/keyframes, persistence of sketches, multi-sketch tabs, or project file I/O.
- A Playwright E2E suite for the app (manual integration is sufficient for the first cut; E2E is a possible follow-up).
- Capturing `console.log` from the sketch into the pane (a possible follow-up; the pane shows errors and bridge status only).

## 3. Contract

### Decisions and rejected alternatives

| # | Decision | Reason | Rejected alternative |
| --- | --- | --- | --- |
| 1 | Remote-only: the app POSTs commands to the bridge; editor window renders. | Matches "send messages to the editor"; no render engine needed. | Embed a local `@big-rig/core`+`view` preview in the IDE. |
| 2 | One new `apps/` app with an inline bridge client; duplicate wire types. | Simplest; mirrors how `remote-demo.mjs` already reimplements the fetch layer. | Shared `@big-rig/bridge-client` package. |
| 3 | Sketch = a `draw(t)` loop + message builders; no `setup()`. | User asked for "just a draw loop"; top-level statements cover one-time setup. | Full p5 lifecycle (`setup`+`draw`). |
| 4 | Default batch `{ wait:true, converge:false }`. | `wait:true` self-paces the loop to editor solve throughput and surfaces errors; interactive solve is cheap. | `wait:false` (202) for throughput — risks FIFO backlog with no bridge queue cap. |
| 5 | Recommended per-frame primitive is `move` → `setOffset` (rest-relative, drift-free). | Deterministic; matches the remote demo. | `translate` as the primary primitive (accumulates drift). |
| 6 | Re-run keeps the editor pose, stops the old loop, evaluates fresh. | User-selected; reset is explicit via API/button. | Reset all layers to rest on every run. |
| 7 | Bare names resolve group-first, then pin. | Pin and group namespaces are independent per layer; a stable rule avoids ambiguity. Explicit `{layer, group|pin}` is the unambiguous form. | Error on ambiguous names. |

### Sketch lifecycle

- The evaluated snippet runs once, top-level, as `async` (may `await`).
- If it defines `draw(t)`, that is called once per `requestAnimationFrame` frame with `t` = elapsed seconds since the run started.
- Re-run: increment a run generation counter (which ends the previous loop), abort any in-flight `sendBatch` via `AbortController`, evaluate the fresh snippet, and start its loop. Editor pose is not reset.
- Bare identifiers are bound by compiling the snippet as a function that destructures a single `sketch` API object, then returns `draw` via `return typeof draw === "function" ? draw : undefined` (never throws for a missing `draw`).

### Message builders

Each call appends one command object to the current frame's buffer; the buffer is cleared at the start of each `draw` call. After `draw` resolves, if the buffer is non-empty, the app sends one batch `{ wait:true, converge:false, commands }`.

| Helper | Signature | Emitted command |
| --- | --- | --- |
| `move` | `move(target, dx, dy)` | `{ op:'setOffset', layer?, ...target, offset:{dx,dy} }` (rest-relative) |
| `nudge` | `nudge(target, dx, dy)` | `{ op:'translate', layer?, ...target, by:{dx,dy} }` (current-relative) |
| `reset` | `reset(layer?)` | `{ op:'reset', layer? }` (omitted layer → active layer) |
| `select` | `select(layer)` | `{ op:'selectLayer', layer }` |

`target` is either a name string (resolved group-first then pin against the latest `/state`) or an explicit `{ layer, group }` / `{ layer, pin }` object. A name that resolves to nothing appends a no-op warning to the status pane (not a command); it never throws inside `draw`. `dx`/`dy` must be finite numbers (non-finite values are dropped with a warning, never sent).

### State and frame accessors

Populated from `GET /state` (fetched once on run and on demand; the pane can refresh it):

- `layers` — array of `{ id, name, visible, pins, groups }` (group/pin detail as in `RemoteState`).
- `layer(name)` / `pin(name)` / `group(name)` — resolve against the latest state (undefined if absent).
- `activeLayer` — the active layer name/id from the snapshot.

Frame helpers (recomputed per frame):

- `frameCount` — number of `draw` calls since the run started.
- `millis()` — milliseconds since the run started.
- `time` — seconds since the run started (same value passed as `t`).
- `delta` — seconds since the previous `draw` call.

### Bridge client

- URL resolution: `?bridge=` query param → default `http://127.0.0.1:4789`; `off`/`none`/`0` disables (mirrors the editor's `resolveBridgeUrl` semantics, simplified, no env var).
- `sendBatch(commands, { wait, converge })` POSTs to `/commands`, returns the parsed ack body (or a typed error).
- Errors map to readable status messages using the bridge's stable codes (`editor-not-connected`, `invalid-batch`, `ack-timeout`, …).

## 4. Design constraints and invariants

- The app must not import `@big-rig/core`, `@big-rig/view`, or any file under `apps/editor`; wire types are duplicated in `apps/live-coding/src/`.
- Only the four ops are ever emitted; the client never invents new ops.
- One batch per frame, sent only when the buffer is non-empty.
- The loop is single-flight: a new run fully supersedes the previous run's loop and in-flight request.
- Non-finite coordinates and unresolvable targets are dropped with a visible warning, never sent, and never throw the loop.
- `draw` is optional: a snippet without `draw` runs its top-level statements once and stops.
- Arbitrary user JS runs unsandboxed in the browser (local, self-authored — the same trust model as the p5 web editor); no server-side eval.

## 5. Implementation outline

1. Scaffold `apps/live-coding/`: `package.json` (deps `codemirror`, `@codemirror/lang-javascript`; dev `vite`, `typescript`), `vite.config.ts` (strict port 4784), `tsconfig.json`, `index.html` (two-pane layout: editor left, controls + status right).
2. `src/types.ts` — minimal duplicated wire types (`RemoteCommand`, `RemoteBatchResult`, `RemoteState`, `RemoteStateLayer/Pin/Group`).
3. `src/bridge.ts` — `resolveBridgeUrl`, `getHealth`, `getState`, `sendBatch` with `AbortSignal` support and typed errors.
4. `src/sketch.ts` — `compileSketch(source)` returning `{ draw, dispose }`; the `runSketch(...)` controller with generation counter, command buffer, rAF loop, single-flight batch send, and the API object (`move`, `nudge`, `reset`, `select`, `layers`, `layer`, `pin`, `group`, `activeLayer`, `frameCount`, `millis`, `time`, `delta`).
5. `src/resolve.ts` — pure name-resolution (`resolveTarget(name, state)`) and coordinate validation, extracted for unit testing.
6. `src/ide.ts` + `src/main.ts` — CodeMirror setup (JS language, dark theme), Run/Stop/Reset buttons, auto-run toggle (debounced ~500 ms), status pane rendering, and wiring to the bridge client + sketch runtime.
7. Root `package.json`: add `"dev:live-coding": "npm run dev --workspace @big-rig/live-coding"` and append the workspace to the `build` script.
8. Tests: `src/resolve.test.ts` and `src/sketch.test.ts` (Vitest) covering name resolution, buffer/emit shape, draw capture, and re-run generation semantics.
9. `apps/live-coding/README.md` plus `README.md` updates (Commands table, repository layout, a short live-coding note under Remote control).

## 6. Validation

Outcome-level acceptance:

1. With `npm run dev:bridge` and the editor open at `http://localhost:24780/?bridge=http://127.0.0.1:4789` (a project loaded), `npm run dev:live-coding` at `http://localhost:4784` lets a sketch like `function draw(t) { move("Right Hand", Math.sin(t)*10, Math.cos(t)*10) }` visibly animate the pin in the editor.
2. Re-running an edited sketch swaps the loop without snapping the pose; `reset()`/Reset restores rest.
3. An unknown pin/group name shows a warning in the status pane and does not crash the loop or throw out of `draw`.

Commands and manual checks:

```bash
npm run typecheck                      # root + all workspaces pass
npm test                               # existing suite stays green
npm test -- apps/live-coding           # new unit tests pass (resolve + sketch)
npm run build                          # builds core, view, editor, simple-animation, live-coding
npm run dev:live-coding                # manual integration against bridge + editor (above)
```

## 7. Documentation updates

- `apps/live-coding/README.md` — how to run, the sketch API, the four ops, and the re-run/auto-run semantics.
- `README.md` — add `dev:live-coding` to the Commands table, the new app to the repository layout, and a short note in the Remote control section pointing at the live-coding app.
- No changes to `docs/rig-format.md` or the bridge protocol itself (the protocol is unchanged; the app is a new client).

## 8. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| `wait:true` rAF loop outruns nothing but is bounded by solve speed; a slow converge could stall frames. | Default `converge:false` (interactive step); expose `converge` opt-in later; the single-flight loop never stacks batches. |
| FIFO backlog if `wait:false` is ever used. | `wait:false` is out of scope for the first cut; default is `wait:true`. |
| Ambiguous pin/group names. | Deterministic group-first resolution; explicit `{layer, group|pin}` form available. |
| Dangling in-flight request after re-run. | Generation counter + `AbortController`; old loop exits and its fetch is aborted. |
| Arbitrary user JS. | Local, self-authored code only (documented); no persistence or server eval. |

No destructive operations: the app only issues motion/reset/select commands and never touches project files or history (remote edits already bypass history/dirty by design). Rollback is a `reset()` or the editor's Reset Pose; no data migration.

## 9. Definition of done

- The app builds, typechecks, and its unit tests pass.
- Manual integration: a sketch drives the editor over the bridge; re-run swaps the loop and preserves pose; errors surface in the status pane.
- Root scripts and documentation are updated as in §7.
- The four-op contract is respected; no new ops, no engine dependency, no cross-app import.

## 10. Approval gate

- Contract and scope approved by the user on 2026-10-28 (Q&A + explicit "Approve as proposed").
- No implementation, `tasks/`, or worker launch begins until the user approves this plan to proceed.
