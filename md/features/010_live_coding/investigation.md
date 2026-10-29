# Investigation: big_rig — Live-coding app (bridge-driven sketch IDE)

**Feature:** `010_live_coding`
**Date:** 2026-10-28
**Status:** Investigation in progress; contract proposed, awaiting user approval
**Scope of this document:** Evidence for a new browser app that lets a user write a draw loop and message-builder calls, evaluated live in a CodeMirror editor, driving the running big_rig editor through the local bridge.

---

## 1. Aim

Add a small, exploratory live-coding application. The user writes a snippet with a `draw` loop and ergonomic function calls that build remote command messages; the app batches those messages each frame and POSTs them to the bridge, which drives the running editor. No `setup()` function and no attempt at p5.js parity — "just a draw loop and functions for constructing messages that are easier than writing the JSON directly". A web-based IDE (CodeMirror) evaluates the code on demand (Run button, optional auto-run on edit) and hot-swaps the draw loop while leaving the editor pose untouched.

## 2. Repository and sources inspected

| Area | Paths / symbols |
| --- | --- |
| Bridge server | `scripts/bridge.mjs` (`createBridgeServer`, routes `/health` `/state` `/events` `/ack` `/commands`, `OPS`, `validateBatch`, `MAX_COMMANDS`, `MAX_BODY_BYTES`) |
| Remote demo (event-loop model) | `scripts/remote-demo.mjs` (`sendFrame`, `setOffset`, `/health` polling, `/state` target discovery, ack verification) |
| Editor bridge client (editor-side only) | `apps/editor/src/bridge/client.ts` (`connectBridge`, EventSource `/events`, POST `/ack`, `/state` push), `apps/editor/src/bridge/protocol.ts` (`RemoteCommand`, `RemoteBatch`, `RemoteState`, `RemoteOp`) |
| Editor remote executor | `apps/editor/src/state/remoteCommands.ts` (`findLayer`, `resolveCommandPins`, `targetPosition`), `apps/editor/src/state/editorState.ts` (`applyRemoteBatch`) |
| Local render example | `apps/simple-animation/src/main.ts` (`loadProject`, `mountRig`, `requestAnimationFrame` loop, `session.translateGroup`, `view.render({mode:'interactive'})`) |
| Remote-control feature scope | `md/features/009_layers_and_remote_control/plan.md` (§1, §2 In/Out of scope, §3.6/W5) |
| Public core API | `docs/rig-format.md` (§Public API example, `loadProject`, `RigSession`) |
| Repo/workspace conventions | `package.json` (workspaces, scripts), `apps/simple-animation/{package.json,vite.config.ts,index.html}` (Vite app pattern), `README.md` (ports, commands, Remote control section) |

## 3. Confirmed evidence

1. The bridge is a zero-dependency Node HTTP server; external clients drive the editor by `POST /commands` with a batch `{ wait?, converge?, commands[] }` and read `GET /state` + `GET /health`. (`scripts/bridge.mjs` lines 366-408, 465-531.)
2. Exactly four ops exist: `translate`, `setOffset`, `reset`, `selectLayer` (`OPS`, `scripts/bridge.mjs` line 30; `RemoteOp`, `apps/editor/src/bridge/protocol.ts` line 3). Feature 009 fixed this set; remote pin/group creation, deletion, and per-pin `setPosition` are explicitly out of scope (`md/features/009_layers_and_remote_control/plan.md` §2).
3. Command shape: `{ op, layer?, pins?[], groups?[], by?{dx,dy}, offset?{dx,dy} }`; `translate` requires `by`, `setOffset` requires `offset`, `selectLayer` requires `layer`. (`scripts/bridge.mjs` `validateCommand`.)
4. `GET /state` returns the editor snapshot `{ project, artboard, activeLayer, layers[{id,name,visible,posed,placement,pins[{id,name,rest,position,fixed}],groups[{id,name,pins[]}]}], warnings }`, merged with `{ ok, connected, seq }`. (`apps/editor/src/bridge/protocol.ts` `RemoteState`; `scripts/bridge.mjs` `/state` GET handler.)
5. `GET /health` returns `{ ok, editorConnected, queued, inFlight, seq }`. (`scripts/bridge.mjs` `health()`.)
6. Every response carries `Access-Control-Allow-Origin: *`, and `OPTIONS` is handled, so a browser app on another origin/port can call the bridge directly without SSE (SSE `/events` is the editor-side subscription). (`scripts/bridge.mjs` `CORS_HEADERS`, `sendOptions`.)
7. `setOffset` is rest-relative and drift-free; `translate` is current-position-relative. The remote demo uses `setOffset` for every frame for determinism. (`apps/editor/src/state/remoteCommands.ts` `targetPosition`; `scripts/remote-demo.mjs` lines 245-321.)
8. The bridge serializes one batch at a time (FIFO); `wait:false` returns 202 immediately, `wait:true` (default) blocks until the editor acks after solve+paint. (`scripts/bridge.mjs` `pump`/`enqueue`/`handleCommands`.)
9. There is currently no live-coding, sketch, p5, REPL, or CodeMirror code anywhere in the repo (grep across the tree found only unrelated hits).
10. Feature directories use three-digit numbering; highest existing is `009_layers_and_remote_control`, so the next slug is `010_*`. Artifacts per feature: `investigation.md`, `plan.md`, `tasks/`, `reviews/`. (`md/features/`.)
11. Vite apps live under `apps/`, use strict dev ports (editor 24780, simple-animation 4783), and alias `@big-rig/*` to source. The bridge binds 4789; Playwright test bridge uses 24781. (`apps/simple-animation/vite.config.ts`, `README.md` Commands section.)

## 4. Options considered

| Option | Tradeoffs | Decision |
| --- | --- | --- |
| **A. Drive the editor via bridge (remote-only)** | Result visible only in the editor window; no render engine needed in the app; exactly matches "send messages to the editor". | **Chosen** (user-selected). |
| B. Also embed a local preview via `@big-rig/core` + `@big-rig/view` | Same-page result; adds engine deps + mount lifecycle + duplicate state; heavier. | Rejected for now; can be added later without changing the bridge client. |
| C. Local preview only (no bridge) | No editor; contradicts the stated goal of messaging the editor. | Rejected. |
| **New app + inline client** | One self-contained `apps/` app; duplicates a small wire-type/client file (mirrors how `remote-demo.mjs` reimplements fetch). | **Chosen** (user-selected). |
| New app + shared `@big-rig/bridge-client` package | Reusable, but adds a package + cross-cutting refactor of the editor client; not needed for a first exploratory cut. | Rejected for now. |
| Node script only (no IDE) | No web IDE; user explicitly wants CodeMirror evaluation. | Rejected. |
| **Run button + auto-run toggle** | Cmd/Ctrl+Enter to run; debounced auto-run toggleable. | **Chosen** (user-selected). |
| **Sketch = draw loop + message builders (no `setup`, no p5 parity)** | Single `draw` entry point; helpers buffer per-frame commands. | **Chosen** (user-selected). |
| **Keep pose, restart loop on re-run** | Old loop stopped, new snippet evaluated; editor pose left as-is; reset only via API/button. | **Chosen** (user-selected). |

## 5. Decisions agreed with the user

| # | Decision | Date / source |
| --- | --- | --- |
| 1 | Render target: drive the editor via the bridge; editor window is the display. | 2026-10-28 (Q&A) |
| 2 | Packaging: one new `apps/` app with an inline bridge client (no shared package). | 2026-10-28 (Q&A) |
| 3 | Evaluation: Run button (Cmd/Ctrl+Enter) + auto-run toggle (debounced). | 2026-10-28 (Q&A) |
| 4 | API surface: draw loop + ergonomic message builders; no `setup`, not p5-parity. | 2026-10-28 (Q&A) |
| 5 | Re-run: keep editor pose, stop old loop, start new snippet's loop. | 2026-10-28 (Q&A) |

## 6. Assumptions

| # | Assumption | Status / where to resolve |
| --- | --- | --- |
| 1 | The app is a pure HTTP client of the bridge (no SSE, no `@big-rig/core`/`view` dependency). | Resolve in plan §Contract. |
| 2 | One sketch targets one bridge URL (default `http://127.0.0.1:4789`, overridable). | Resolve in plan §Contract. |
| 3 | The draw loop paces to editor throughput (default `wait:true`), keeping the deterministic `setOffset` primitive as the recommended per-frame call. | Resolve in plan §Contract (frame pacing). |
| 4 | Arbitrary user JS runs unsandboxed in the browser (local, self-authored; same trust model as the p5 web editor). | Resolve in plan §Risks. |
| 5 | Wire types are duplicated in the new app rather than imported from `apps/editor`. | Resolve in plan §Contract. |

## 7. Unknowns and risks

- Frame pacing: `wait:true` in a rAF loop is self-throttling but caps rate at solve speed; `wait:false` risks FIFO backlog (no queue cap in the bridge). Needs a default and, ideally, a lightweight guard.
- Name resolution ambiguity: pin and group namespaces are independent per layer, so a bare name could match both a pin and a group; the helper must resolve deterministically (group-first is proposed).
- CodeMirror 6 adds dev dependencies and a JS-bundling step (existing repo uses Vite; fine).
- Live re-evaluation must cancel an in-flight batch cleanly (avoid a dangling `wait:true` POST blocking the next loop).

## 8. Open questions

- Exact helper names/signatures for the message builders (proposed in plan §Contract, pending approval).
- Whether the IDE should capture `console.log` from the sketch into a visible log pane (proposed as a small optional addition).
- Default dev-server port for the new app (proposed `4784`).
