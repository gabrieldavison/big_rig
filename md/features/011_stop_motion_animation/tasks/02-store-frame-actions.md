# 02 — Store animation slice and frame/transport actions

Batch B · Depends on: 01 · Blocks: 03, 04, 05.

**Status:** Not started.
**Files expected to change:** `apps/editor/src/state/editorState.ts`,
`apps/editor/test/animation-store.test.ts` (new).

## Goal

Add the `animation` slice to the editor store and implement the frame-list and transport actions
(add/duplicate/delete/select/step/setFps/play/pause). The active frame is the live session: pin
edits stay the normal undoable path, while frame *apply* is a non-history, dirty-marking,
multi-layer pose load. No UI yet.

---

## Read first

- [../plan.md](../plan.md) §3 (Store actions, Frame apply/undo/dirty policy), §4.
- [../investigation.md](../investigation.md) §3 (evidence 3–5, 8, 10, 12).
- [entry.md](entry.md) decisions D5, D6, D9; amendment A-1.
- [01](01-animation-state-and-helpers.md) (the helpers you import).
- `apps/editor/src/state/editorState.ts` — `EditorState` (L138), `initialEditorState` (L299),
  `EditorStore` (L164), `renderPose` (L723), `applyRenderedPose` (L779), `commitRigForLayer` (L601),
  `applyRemoteBatch` (L1049, the multi-layer non-history commit pattern), `projectFromState` (L348).

---

## Confirmed context

- `renderPose(rig, 'converge')` returns `RenderedPose { field, previewPaths, solveMs, previewMs,
  posed, error }` after one `session.solve({ converge: true })` + `previewPathsFor` (export
  tolerance). `applyRenderedPose(rig, rendered)` folds it back into a `RigEditorState`.
- `commitRig`/`commitRigForLayer` commit **one** layer via `setState`. Frame apply is **multi-layer**,
  so it must build the next `layers` array and call `setState(withHistory({...}))` once — mirror
  `applyRemoteBatch` (which plans per layer and commits all affected layers in one update), **not**
  `commitRig` (active-only).
- `applyRemoteBatch` guards on `transaction !== null` (busy) and never calls `pushEntry`/`captureEntry`
  or marks dirty. Frame apply follows the same non-history shape but **does** mark `dirty: true`
  (D6).
- The store is `createEditorStore()` (singleton in `App.tsx`); `useEditorStore` exposes
  `getState()`. Animation state is read via `state.animation`.

---

## Contract

### 1. State shape

- Add `readonly animation: AnimationState` to `EditorState` (L138) and `animation:
  initialAnimationState` to `initialEditorState` (L299). Import `AnimationState`,
  `initialAnimationState`, and the helpers from `./animation`.

### 2. `EditorStore` methods (add to the interface at L164 and implement in the store literal)

- `animationAddFrame(): void` — `const pose = captureFramePose(projectFromState(state))`; append
  `{ id: nextFrameId(state.animation.frames), pose }` after `activeIndex` (or as the sole frame when
  empty); set `activeIndex` to the new frame's index; `playing: false`.
- `animationDuplicateFrame(): void` — deep-copy the active frame's `pose` (structured clone or
  explicit map copy); insert the copy after the active frame; select it. No-op when no active frame.
- `animationDeleteFrame(index: number): void` — remove `frames[index]`; `playing: false`; repair
  `activeIndex`: if it was the deleted index, select the same index clamped to `length-1`, else
  `-1` when empty; otherwise shift down if it was after the deleted index. (No renumbering of ids.)
- `animationSelectFrame(index: number): void` — guard `transaction === null` and `state.busy ===
  null` (no-op otherwise); **capture the outgoing active pose** into `frames[activeIndex]` (when
  `activeIndex >= 0`); apply `frames[index].pose`; set `activeIndex = index`; `playing: false`.
  Applying a frame is the multi-layer path below.
- `animationStep(delta: -1 | 1): void` — `animationSelectFrame(activeIndex + delta)` clamped to
  `[0, frames.length - 1]`; no-op when empty.
- `animationSetFps(fps: number): void` — clamp to `1..60` (inclusive); set `fps`.
- `animationTogglePlay(): void` — if `playing`, pause; else start playback from the current
  `activeIndex`, restarting from `0` when `activeIndex >= frames.length - 1`. Playback advances
  `activeIndex` on a `setTimeout` chain at `1000 / fps` ms (guard `typeof setTimeout`), calling
  `animationSelectFrame(next)` each tick, and pauses when it reaches the last frame. Keep the timer
  id in the store closure; `animationPause()` clears it.
- `animationPause(): void` — clear the timer; `playing: false`.
- `animationGhostPose(): FramePose | null` — `ghostPoseFor(state.animation.frames,
  state.animation.activeIndex)`.
- Export action is **not** added here (task 04).

### 3. Multi-layer frame apply (store-internal)

A private helper (near `renderPose`) used by `animationSelectFrame`:

1. `const project = projectFromState(state)`.
2. `setFramePose(project, pose)` (resets + sets pins on every layer; no solve).
3. Build `nextLayers`: for each ready layer, `applyRenderedPose(layer.rig,
   renderPose(layer.rig, 'converge'))`.
4. Commit once:
   `setState(withHistory({ ...state, layers: nextLayers, dirty: true, warnings: allWarnings(nextLayers),
   statusMessage: 'Frame N of M.' }))`.

No `pushEntry`, no `captureEntry`, no `redoStack` reset. Fixed pins are skipped by `setPins`;
unknown pin/layer ids are ignored — so frames stale with respect to later pin/layer edits apply
safely. An empty/identity pose produces rest previews (`renderPose` returns `posed: false`).

---

## Validation

```bash
npx vitest run apps/editor/test/animation-store.test.ts
npx vitest run apps/editor/test
npx tsc --project apps/editor/tsconfig.json --noEmit
```

- New store tests pass; the full `apps/editor/test` suite stays green (no regressions from the
  store edit); editor typecheck clean.

Store test coverage (build the store via `createEditorStore` + `projectHelpers.importLayer` +
`artworkFor`):

- `animationAddFrame` on a pinned+posed layer captures the pose; moving the pin then adding a
  second frame yields two distinct poses.
- `animationSelectFrame` round-trips: selecting frame 0 re-applies frame 0's pin positions
  (`session.pins`), selecting frame 1 re-applies frame 1's; the outgoing frame is updated on switch.
- `animationDeleteFrame` clamps/repairs `activeIndex` across empty/middle/last deletions.
- `animationSetFps` clamps to `[1, 60]`; `animationGhostPose` returns the previous frame or null.
- Frame apply does **not** grow the undo stack (`canUndo` unchanged after `animationSelectFrame`)
  and does set `dirty`.

---

## Stop conditions

- The full `apps/editor/test` suite fails on a test unrelated to the animation slice (report the
  failing test; do not fix it here).
- `renderPose`/`applyRemoteBatch` do not behave as described (report the discrepancy).

## Do not

- Add the export action, onion-skin rendering, or any UI/component (tasks 03–05).
- Serialize `animation` into the rig or `projectFromState`.
- Let frame apply push undo history, or skip marking dirty.
- Edit files outside `editorState.ts` and the new test.

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[03](03-onion-skin-ghost.md).
