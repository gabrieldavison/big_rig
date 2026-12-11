# Tasks: big_rig — stop-motion animation

**Feature:** `011_stop_motion_animation`
**Status:** Backlog written 2026-12-10. **Implementation not started.** Start with task 01 only
after a separate implementation instruction.
**Contract:** [../investigation.md](../investigation.md), [../plan.md](../plan.md)
**Baseline:** not required (additive, editor-only change). Task 01 records the pre-change root
gates in the progress log instead of a `baseline.md`.
**Versioning:** none. No core/view, rig-format, protocol, or workspace change; one new editor
dependency (`fflate`).

---

## Scope of this backlog

### In scope

- Editor-only, **session-only** animation state (not serialized into `.rig.json`): an ordered
  `frames` list, each frame a whole-scene snapshot of every layer's pin positions.
- A new **Animation** inspector tab with frame list, transport (prev/play-pause/next), scrub
  slider, FPS knob, and **Export Frames…**.
- Add / duplicate / delete frames; the active frame is the live editor session.
- Onion-skinning: the previous frame's pose rendered as a faint non-interactive ghost.
- In-app preview via full-convergence solve per frame (`resetPose → setPins →
  solve({converge:true})`).
- ZIP export of numbered SVG frames (`frame-001.svg` … `frame-NNN.svg`).
- Unit tests (helpers, store) and a Playwright E2E spec.

### Out of scope, do not start

- Persisting the animation into the project file (session-only, by decision).
- Any per-frame simplification/minification step (deferred by decision).
- Video stitching/encoding, tweening/interpolation, per-layer timelines, looping playback,
  thumbnails, keyboard transport.
- Frame reordering (see amendment A-4).
- Core/view changes.

---

## Decisions taken for this backlog

| # | Decision | Source |
|---|---|---|
| D1 | **Session-only** animation state: lives on `EditorState`, never written to the rig. | Plan §2, §3 decisions 1 |
| D2 | **ZIP of numbered frames** via `fflate` (zero-dependency). | Plan §3 decisions 2, 6 |
| D3 | **No simplification** step; export uses the standard WYSIWYG `exportProjectSVG`. | Plan §3 decision 3 |
| D4 | **Whole-scene frames**: each frame stores `{ [layerId]: { [pinId]: [x,y] } }`. | Plan §3 decision 4 |
| D5 | **Deterministic apply** = `resetPose → setPins → solve({converge:true})`; playback/scrub/export all use it. | Plan §3 decision 5, §4 |
| D6 | **Frame apply never creates undo history** (programmatic pose load, like remote edits); it **marks dirty**. | Plan §3 (undo/dirty policy), §4 |
| D7 | **Onion skin** = `frames[activeIndex-1]` ghost, non-interactive, never mutates the live session/history/dirty. | Plan §1, §3, §4 |
| D8 | **No core/view changes**; one new editor dependency (`fflate`). | Plan §4 |
| D9 | **FPS default 12**, user-settable, clamped. | Plan §3 `AnimationState` |

---

## A. Amendments during task breakdown (2026-12-10)

**A-1 — Helper decomposition (refines plan §3 "Core helpers").** The plan lists `applyFramePose`
as `resetPose → setPins → solve({converge:true})`. To avoid a redundant solve, the backlog splits
it: `setFramePose(project, pose)` does `resetPose` + `setPins` **only** (no solve) and is the
primitive the store's preview path uses before the internal `renderPose(rig, 'converge')` (which
solves once and regenerates previews). `applyFramePose(project, pose)` = `setFramePose` + per-layer
`session.solve({converge:true})`, used by export. Behavior is unchanged.

**A-2 — No `baseline.md`.** The change is additive and editor-only (mirrors feature 010 A-4):
no core/view/schema/workspace change. Task 01 captures the pre-change root gate results in the
progress log.

**A-3 — Test helper union.** `showInspectorTab` in `apps/editor/test/editorHelpers.ts` is typed
`'pins' | 'layers' | 'document'`; task 06 widens it to include `'animation'`.

**A-4 — Reorder is out of scope.** Plan §2 mentions "reorder frames", but §3's action table and
§9 DoD omit it. The action table governs: reorder is deferred. Frame IDs are monotonic
(`nextFrameId`), so deletion does not require renumbering.

---

## Tasks and dependencies

| # | Task | Depends on | Blocks | Batch |
|---|---|---|---|---|
| [01](01-animation-state-and-helpers.md) | Animation types + pure helpers + unit tests | — | 02, 03, 04 | A |
| [02](02-store-frame-actions.md) | Store `animation` slice + frame/transport actions | 01 | 03, 04, 05 | B |
| [03](03-onion-skin-ghost.md) | Onion-skin ghost compute + render | 01, 02 | 05 | C |
| [04](04-zip-frame-export.md) | ZIP frame export (`fflate`, `buildFrameEntries`) | 01, 02 | 05 | C |
| [05](05-animation-panel-ui.md) | Animation inspector tab + panel | 02, 03, 04 | 06 | D |
| [06](06-e2e-docs-final-gate.md) | E2E spec + docs + final gate | 01–05 | — | E |

Strict order: 01 → 02 → 03 → 04 → 05 → 06. 03 and 04 both depend only on 01+02 and are otherwise
independent, but work them sequentially (one writer at a time).

---

## Planned breaking window

None. The change is additive and editor-only: `npm run typecheck`, `npm test`, and `npm run build`
stay green throughout. The only cross-cutting risk is the store edit in task 02 (new `animation`
field on `EditorState`/`initialEditorState`, new methods on `EditorStore`) — keep the existing
editor unit/E2E suites green after it. If a root gate goes red, stop and attribute it before
proceeding.

---

## Batches and exit checks

Work one task at a time. Do not start a task until its dependencies are green and its progress
line is appended below.

### Batch A — helpers (01)

```bash
npx vitest run apps/editor/test/animation.test.ts
npx tsc --project apps/editor/tsconfig.json --noEmit
```

- Pre-change `npm run typecheck` and `npm test` are green (record file/test counts in the progress
  log; `git status --short` shows only the feature folder).
- `animation.test.ts` passes; editor typecheck clean.

### Batch B — store slice (02)

```bash
npx vitest run apps/editor/test/animation-store.test.ts
npx tsc --project apps/editor/tsconfig.json --noEmit
```

- Store tests pass; editor typecheck clean; existing editor unit tests still green
  (`npx vitest run apps/editor/test`).

### Batch C — onion skin + export (03 → 04)

```bash
npx vitest run apps/editor/test/ghost.test.ts apps/editor/test/frame-export.test.ts
npx tsc --project apps/editor/tsconfig.json --noEmit
```

- Ghost compute does not mutate the live session (pin positions unchanged after `compute`), returns
  per-layer path data.
- `buildFrameEntries` returns N entries named `frame-001.svg`…, each valid SVG, and restores the
  project pose afterward.

### Batch D — panel (05)

```bash
npx tsc --project apps/editor/tsconfig.json --noEmit
npm run build --workspace @big-rig/editor
```

- Editor builds (chunk-size advisory only). Manual `npm run dev:editor` shows the Animation tab and
  controls (manual check; not an automated gate).

### Batch E — E2E + docs + final gate (06)

```bash
npm run typecheck
npm test
npm run build
npx playwright test --project=editor apps/editor/e2e/animation.spec.ts
```

- Every root gate green; `npm test` includes the new editor animation test files.
- E2E spec passes; README/docs match shipped behavior (no stale claims).

---

## Execution rules

1. Read the task in full, plus the plan/investigation sections it cites and the decisions/amendments
   above. If code reality contradicts the approved contract, stop and report; do not re-decide.
2. One writer at a time; never let two agents edit the same files.
3. Respect the boundaries: session-only (no `.rig.json` change), no core/view edits, no
   simplification, no undo history from frame apply.
4. No commits unless the user asks; leave the working tree dirty.
5. Report only **Summary / Relevant files / Changes / Validation / Risks / uncertainties**.
6. Append one progress line to the log when a task completes.

---

## Assumptions

| # | Assumption | Status / where to resolve |
|---|---|---|
| A1 | `fflate@0.8.x` resolves from npm and its `zipSync`/`strToU8`/`unzipSync` work in Node and the browser build. | Task 04. |
| A2 | A store unit test can build a live session through the existing `projectHelpers` (`artworkFor` + `importLayer`) and `store.addPinAt`/`store.movePin`. | Task 01/02. |
| A3 | `deformedPathData(parsed, field)` is the correct shared selector for ghost paths (already imported in `editorState.ts` from `@big-rig/view`). | Task 03. |
| A4 | `session.snapshot()`/`restore()` round-trips pin positions so ghost/export can temporarily solve and restore without disturbing the live pose. | Task 03/04. |

No unresolved contract questions. Remaining choices inside a task (DOM test-ids, CSS class names,
exact copy) are bounded by that task. If an implementation detail would change the approved
contract, stop and report.

---

## Progress log

One line per completed task: number — date — validation summary — deviations.

01 — 2026-12-10 — pre-change root gates green (typecheck clean; npm test 68 files/728 tests passed; git status only the feature folder); `animation.test.ts` 8/8 passed; editor `tsc --noEmit` clean — no deviations.
02 — 2026-12-10 — `animation-store.test.ts` 9/9 passed; full `apps/editor/test` 8 files/84 tests passed; editor `tsc --noEmit` clean. Deviations: worker hit its step cap after the state/interface/private helpers, so the orchestrator finished the public methods + tests; playback uses an internal `applyFrameIndex` so the public select's `playing: false` does not stop the timer (contract's literal "calls animationSelectFrame each tick" was self-contradictory); frame actions no-op defensively while a layer is unready.
03 — 2026-12-10 — `ghost.test.ts` 1/1 passed; full `apps/editor/test` 9 files/85 tests passed; editor `tsc --noEmit` clean. Deviation: the ghost solve is memoized in `App.tsx` and passed down as `ghostPaths` (Artboard has no store/state access), rather than computed inside Artboard; rendering, non-interactivity, and non-mutation behaviour match the contract.
04 — 2026-12-10 — `fflate@0.8.4` added (lockfile only the fflate entries); `frame-export.test.ts` 3/3 passed; full `apps/editor/test` 10 files/88 tests passed; editor `tsc --noEmit` clean. Deviations: the ZIP name follows task 04 (`<base>-frames.zip`) rather than plan §3's `frame-<base>-frames.zip`; `buildFrameEntries` returns entries only (warnings stay unsurfaced), and the async download path is not unit-tested in Node.
05 — 2026-12-10 — editor `tsc --noEmit` clean; `npm run build --workspace @big-rig/editor` succeeded (existing chunk-size advisory only); full `apps/editor/test` 10 files/88 tests passed. Deviation: duplicate is per-row visually but calls the index-less `onDuplicateFrame()` (per contract), so it duplicates the active frame; no new unit test (task 05 is UI wiring, covered by the task 06 E2E).
06 — 2026-12-10 — `apps/editor/e2e/animation.spec.ts` 1/1 passed; root `npm run typecheck` clean; `npm test` 72 files/749 tests passed; `npm run build` succeeded (existing >500 kB chunk advisory only); docs grep confirms the shipped controls, session-only note, and `-frames.zip`. Deviation: the E2E adds the pin after the first frame and switches back to Animation because adding a pin intentionally selects the Pins tab; no source/store/export logic changed. Feature complete for independent review.

---

## First task

Start with [01 — Animation types + pure helpers + unit tests](01-animation-state-and-helpers.md).
It defines the `AnimationState`/`AnimationFrame`/`FramePose` shapes and the four helpers every later
task builds on, and records the pre-change root gates. Do not start [02](02-store-frame-actions.md)
until task 01 typechecks and its tests pass.
