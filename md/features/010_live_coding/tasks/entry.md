# Tasks: big_rig — Live-coding app (bridge-driven sketch IDE)

**Feature:** `010_live_coding`
**Status:** Backlog written 2026-10-28. **Implementation not started.** Start with task 01 only
after a separate implementation instruction.
**Contract:** [../investigation.md](../investigation.md), [../plan.md](../plan.md)
**Baseline:** not required (additive change). Task 01 records the pre-change root gates in the
progress log instead of a `baseline.md`.
**Versioning:** none. No protocol, format, or existing-workspace change; the bridge protocol is
unchanged.

---

## Scope of this backlog

### In scope

- New npm workspace `apps/live-coding` (Vite + vanilla TS, CodeMirror 6), strict dev port **4784**.
- Inline bridge HTTP client (`getHealth`, `getState`, `sendBatch`) plus duplicated wire types for
  the four ops and the state snapshot.
- The sketch runtime: compile the snippet, expose bare-identifier bindings, run a
  `requestAnimationFrame` loop around `draw(t)`, buffer per-frame commands, and send one batch
  after `draw` resolves.
- The ergonomic message builders (`move`, `nudge`, `reset`, `select`) and state/frame accessors.
- Run/Stop controls, auto-run toggle, and a Reset-pose button (resets the active layer).
- A minimal status pane for bridge state, eval errors, and batch errors.
- Root `package.json` wiring: `dev:live-coding` script and a `build`-step addition; `typecheck`
  already covers the workspace via `--workspaces --if-present`.
- Focused Vitest unit tests (name resolution, command buffer, draw capture) and an
  `apps/live-coding/README.md`.

### Out of scope, do not start

Local render preview (`@big-rig/core`/`view`), a shared bridge-client package, p5 parity
(`setup`, mouse/keyboard, color/transform, noise/random), remote pin/group creation or deletion,
timeline/keyframes, sketch persistence or multi-sketch tabs, project file I/O, a Playwright E2E
suite, and capturing `console.log` from the sketch into the pane.

---

## Decisions taken for this backlog

| # | Decision | Source |
|---|---|---|
| D1 | **Remote-only:** the app POSTs commands to the bridge; the editor window renders. No `@big-rig/core`/`view` import, no import of any file under `apps/editor`. | Plan §3 decisions 1–2, §4 |
| D2 | **One new app, inline client.** Wire types are duplicated in `apps/live-coding/src/types.ts` (mirrors `scripts/remote-demo.mjs` reimplementing fetch). | Plan §3 decision 2, §4 |
| D3 | **Sketch = `draw(t)` + builders, no `setup`.** Top-level statements cover one-time setup; `draw` is optional. | Plan §3 decision 3, §4 |
| D4 | **Default batch `{ wait:true, converge:false }`**, one batch per frame, only when the buffer is non-empty, single-flight. | Plan §3 decision 4, §4 |
| D5 | **`move` → `setOffset`** (rest-relative, drift-free) is the recommended per-frame primitive; **`nudge` → `translate`** (current-relative). | Plan §3 decision 5 |
| D6 | **Re-run keeps pose**, increments a run-generation counter (ends the old loop), aborts any in-flight batch, evaluates fresh. Reset is explicit via `reset()` / the Reset button. | Plan §3 decision 6 |
| D7 | **Bare names resolve group-first, then pin**, against the active layer of the latest `/state`; explicit `{layer, group}` / `{layer, pin}` is the unambiguous form. Unresolvable targets warn and are dropped (never throw). | Plan §3 decision 7 |
| D8 | **Only the four ops are ever emitted** (`translate`, `setOffset`, `reset`, `selectLayer`); non-finite `dx`/`dy` are dropped with a warning. | Plan §3 (Message builders), §4 |
| D9 | **Frame accessors** (`frameCount`, `millis()`, `time`, `delta`) are live per frame; `layers`/`layer`/`pin`/`group`/`activeLayer` come from a `/state` snapshot fetched on run and refreshed on demand. | Plan §3 (State and frame accessors) |
| D10 | **Bridge URL:** `?bridge=` query param → default `http://127.0.0.1:4789`; `off`/`none`/`0` (case-insensitive) disable; no env var. | Plan §3 (Bridge client) |
| D11 | **Port 4784 strict**, no env override (may be added later). | Plan §2 |

---

## A. Amendments during task breakdown (2026-10-28)

**A-1 — Test files live under `apps/live-coding/test/`, not `src/`.** Plan §5.8 named
`src/resolve.test.ts` and `src/sketch.test.ts`, but the repo Vitest `include` glob
(`vitest.config.ts`) only matches `apps/*/test/**/*.test.{ts,tsx}` and `packages/*/test/**`.
The new tests therefore live at `apps/live-coding/test/{bridge,resolve,sketch}.test.ts`, matching
the editor convention and the `npm test -- apps/live-coding` filter. No `vitest.config.ts` change.

**A-2 — Live frame values use `with(sketch)` + getters, and `draw` must be a `function`
declaration.** Plan §3 says the snippet is compiled as a function that "destructures a single
`sketch` API object". Destructuring reads getters once, so `frameCount`/`time`/`delta` would be
frozen at compile time and could not be "recomputed per frame". The compiler therefore wraps the
source in a `with (sketch) { … }` block (sloppy mode, so `with` is legal and a `function draw(t){}`
declaration is visible to the trailing `return`), and the three live values are getter properties
on `sketch`. A snippet that declares `const draw = () => {}` is **not** detected as a draw loop;
`draw` must be a `function` declaration. See task 04 for the exact factory shape.

**A-3 — Dark theme via a custom `EditorView.theme` extension, no third dependency.** Plan §5.1
lists exactly two CodeMirror deps (`codemirror`, `@codemirror/lang-javascript`); the dark theme is
a small custom `EditorView.theme({…})` (no `@codemirror/theme-one-dark`).

**A-4 — No `baseline.md`.** The feature is additive (a new workspace plus root script/doc edits);
no existing source, test, or fixture changes. Task 01 captures the pre-change root gate results in
the progress log instead.

---

## Tasks and dependencies

| # | Task | Depends on | Blocks | Batch |
|---|---|---|---|---|
| [01](01-workspace-scaffold.md) | Workspace scaffold, wire types, root wiring | — | 02–06 | A |
| [02](02-bridge-client.md) | Bridge HTTP client (`bridge.ts`) + tests | 01 | 04, 05 | B |
| [03](03-resolve-targets.md) | Target/name resolution + command emission + tests | 01 | 04 | B |
| [04](04-sketch-runtime.md) | Sketch compile + run controller + API object + tests | 02, 03 | 05 | C |
| [05](05-ide-and-entrypoint.md) | CodeMirror IDE, controls, status pane, wiring | 02, 04 | 06 | D |
| [06](06-docs-and-final-gate.md) | `apps/live-coding/README.md`, root README, final gate | 01–05 | — | E |

Strict order: 01 → 02 → 03 → 04 → 05 → 06. 02 and 03 both depend only on 01 and are otherwise
independent, but work them sequentially (one writer at a time).

---

## Planned breaking window

None. The change is additive: root `npm run typecheck`, `npm test`, and `npm run build` stay green
throughout (the new workspace only adds tests to `npm test` and one step to `npm run build`). If a
root gate goes red, stop and attribute it before proceeding.

---

## Batches and exit checks

Work one task at a time. Do not start a task until its dependencies are green and its progress
line is appended below.

### Batch A — scaffold (01)

```bash
npm run typecheck
npm test
npx tsc --project apps/live-coding/tsconfig.json --noEmit
npm run build --workspace @big-rig/live-coding
```

- Pre-change `npm run typecheck` and `npm test` are green (record file/test counts in the progress
  log).
- The new workspace typechecks and its `vite build` succeeds from a stub `main.ts`.

### Batch B — pure logic (02 → 03)

```bash
npx vitest run apps/live-coding/test/bridge.test.ts
npx vitest run apps/live-coding/test/resolve.test.ts
```

- Bridge client tests pass (URL resolution, POST shape, ack parse, typed errors, abort pass-through).
- Resolution tests pass (group-first, pin fallback, explicit forms, unknown/fixed/non-finite
  handling, layer id vs name matching).

### Batch C — sketch runtime (04)

```bash
npx vitest run apps/live-coding/test/sketch.test.ts
```

- Compile produces a `draw` only for a `function draw(t){}` declaration; top-level code runs once.
- Buffer clears per frame; one batch emits only when non-empty; re-run ends the old loop and aborts
  the in-flight batch; frame accessors are live.

### Batch D — IDE (05)

```bash
npx tsc --project apps/live-coding/tsconfig.json --noEmit
npm run build --workspace @big-rig/live-coding
```

- The app builds; manual `npm run dev:live-coding` shows the editor/controls/status panes (manual
  check; not an automated gate).

### Batch E — docs + final gate (06)

```bash
npm run typecheck
npm test
npm run build
```

- Every root gate green; `npm test` includes the three new `apps/live-coding` test files.
- README updates match the command/layout actually shipped; no stale claims.

---

## Execution rules

1. Read the task in full, plus the plan/investigation sections it cites and the decisions/amendments
   above. If code reality contradicts the approved contract, stop and report; do not re-decide.
2. One writer at a time; never let two agents edit the same files.
3. Respect the four-op contract and the "no `@big-rig/*` / no `apps/editor` import" boundary.
4. No commits unless the user asks; leave the working tree dirty.
5. Report only **Summary / Relevant files / Changes / Validation / Risks / uncertainties**.
6. Append one progress line to the log when a task completes.

---

## Assumptions

| # | Assumption | Status / where to resolve |
|---|---|---|
| A1 | `new Function` with a `with (sketch){…}` block works in the target browsers (no `"use strict"` in the generated wrapper), and `function draw` inside it is visible to the trailing `return`. | Task 04 tests compile/return; if a browser rejects it, stop and report. |
| A2 | Node 22's global `fetch` is available in the Vitest node environment, so `vi.stubGlobal('fetch', …)` is sufficient for `bridge.test.ts`. | Task 02. |
| A3 | A name that matches both a pin and a group resolves to the group (D7); the app does not attempt to detect ambiguity. | Encoded in task 03 tests. |
| A4 | `activeLayer` is the layer **id** (string, nullable), matching `RemoteState.activeLayer`; `pin(name)`/`group(name)` search the active layer. | Task 03/04. |

No unresolved contract questions. Remaining choices inside a task (DOM ids, helper file names,
status-pane copy) are bounded by that task. If an implementation detail would change the approved
contract, stop and report.

---

## Progress log

One line per completed task: number — date — validation summary — deviations.

- 01 — 2026-10-28 — Baseline pre-change: typecheck green, `npm test` 64 files / 635 tests passed; `git status --short` showed only `md/features/010_live_coding/`. After: workspace typecheck clean, `npm run build --workspace @big-rig/live-coding` succeeded, root typecheck green. Deviations: `package-lock.json` updated by `npm install` for the new workspace/deps (expected generated artifact).
- 02 — 2026-10-28 — `npx vitest run apps/live-coding/test/bridge.test.ts` 17/17 passed; workspace typecheck clean. Deviations: none.
- 03 — 2026-10-28 — `npx vitest run apps/live-coding/test/resolve.test.ts` 32/32 passed; workspace typecheck clean. Deviations: none.
- 04 — 2026-10-28 — `npx vitest run apps/live-coding/test/sketch.test.ts` 13/13 passed; workspace typecheck clean. Deviations: `CompiledSketch` gained an optional additive `error?: string` so `run()` can report syntax-error messages (required by the task's "reports via the run controller" clause; listed fields unchanged).
- 05 — 2026-10-28 — Workspace typecheck clean; `npm run build --workspace @big-rig/live-coding` succeeded (chunk-size advisory only). Manual dev-server check not performed. Deviations: `codemirror@6.0.2` does not re-export `keymap`, and direct imports of transitive `@codemirror/state`/`view` would violate the no-new-dependency rule, so Mod-Enter uses a capture-phase `keydown` listener on `editor.dom` instead of a `keymap` extension; auto-run defaults off. No dependency changes.
- 06 — 2026-10-28 — `apps/live-coding/README.md` + root `README.md` updated to match shipped behavior; doc check `rg` unavailable on this machine, so `grep -nE "live-coding|dev:live-coding|4784"` used and matched; boundary check (grep for `@big-rig/core|view` / cross-app imports in `apps/live-coding/src`) found no matches. Final gate: root typecheck green (all 5 workspaces), `npm test` 67 files / 697 tests passed (includes the three live-coding test files: bridge 17, resolve 32, sketch 13), `npm run build` green (chunk-size advisories only). Manual bridge+editor integration and `remote-demo.mjs` not performed. Deviations: utility agent hit its step cap after the app README and two root README edits; orchestrator finished the remaining four root README edits. Docs record that top-level sketch commands are not flushed (only `draw` frames send batches), matching task 04's contract.
- Follow-up (post-gate) — 2026-10-28 — Manual integration exposed `ack-timeout` every 2 s and ~0.5 fps motion when the editor tab/window was not foregrounded: `apps/editor/src/bridge/client.ts` waited for two `requestAnimationFrame` paints before POSTing `/ack`, and background/occluded rAF throttling pushed each ack to ~1.5–2 s. Fixed in the editor bridge client (immediate ack while `document.visibilityState === 'hidden'`, otherwise a 250 ms paint-wait cap) with regression tests 16–17. Validation: `bridgeClient.test.ts` 5/5, editor typecheck clean, root typecheck green, `npx vitest run --exclude scripts/test/bridge.test.mjs` 66 files / 686 tests green. The bridge protocol suite cannot run while the user's bridge occupies 4789 (`EADDRINUSE`; it passed in the pre-fix gate). Live-coding app unchanged; reload the editor page to activate the fix.
- Follow-up 2 — 2026-10-28 — Remaining jerkiness traced to the live-coding tab's own `requestAnimationFrame` loop being paused/throttled while the editor is foregrounded (~1 fps), on top of the editor's measured ~566 ms per non-zero pose (~1.8 fps ceiling). Implemented option A: `apps/live-coding/src/sketch.ts` is now a visibility-aware single-flight loop — plain rAF while visible, `MessageChannel` wakes while hidden, `performance.now()` frame timestamps clamped for monotonic `t`/`delta`, a 30-frame hidden idle budget that falls back to a 250 ms timeout, token-guarded wakes (no double frames across mode switches or after Stop), and a best-effort `big-rig-live-coding` Web Lock to reduce Chrome freezing the hidden tab. Added `RunStats`/`stats()` and a `#stats` readout (`1.8 fps · batch 566 ms · raf`, polled 250 ms) via the new `apps/live-coding/src/stats.ts`; `apps/live-coding/README.md` documents the scheduler, idle budget, lock, and readout. Review found no real defects; hardening applied after review: loop teardown/idle bookkeeping now happens before `report()` so a throwing reporter cannot stall or leave the loop running. Tests: 66 files / 696 tests green (live-coding 72, including hidden-mode MessageChannel scheduling, mode-switch/stale-wake races, hidden-idle fallback, monotonic time, stats, Web Lock lifecycle and failure tolerance, and a visibility switch with a batch in flight); app + root typecheck and `npm run build` green. Bridge protocol suite still unrunnable while the user's bridge holds 4789. Deferred: `stats().scheduler` reports `message` during the hidden idle-timer fallback (cosmetic); `resetPose()` can overlap an in-flight frame batch (pre-existing). Reload the live-coding tab, then Run, to activate.

---

## First task

Start with [01 — Workspace scaffold, wire types, root wiring](01-workspace-scaffold.md). It creates
the `apps/live-coding` workspace and the root wiring every later task depends on, and records the
pre-change root gates. Do not start [02](02-bridge-client.md) until the scaffold typechecks and
builds.
