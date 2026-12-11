# 01 — Animation types and pure helpers

Batch A · Depends on: — · Blocks: 02, 03, 04.

**Status:** Not started.
**Files expected to change:** `apps/editor/src/state/animation.ts` (new),
`apps/editor/test/animation.test.ts` (new).

## Goal

Define the session-only animation data types and the pure pin-pose helpers that the store slice
(task 02), onion skin (03), and export (04) all build on. No store, no UI. Changes no existing
source/test file; records the pre-change root gates.

---

## Read first

- [../plan.md](../plan.md) §3 (Data shapes, Core helpers, Frame apply), §4.
- [../investigation.md](../investigation.md) §3 (evidence 2–5, 7).
- [entry.md](entry.md) decisions D4, D5, D8; amendment A-1.
- `packages/core/src/rig/project.ts` (`RigProject`, `ProjectLayer`, `session`).
- `packages/core/src/rig/types.ts` (`Pin`: `position`/`rest` are `Vec2` with `.x`/`.y`).
- `packages/core/src/session/session.ts` (`setPins`, `resetPose`, `solve`, `snapshot`, `restore`).
- `apps/editor/test/projectHelpers.ts` (`artworkFor`, `importLayer`) and
  `apps/editor/src/state/editorState.ts` (`projectFromState`, `createEditorStore`).

---

## Confirmed context

- `Pin` has `rest: Vec2` and `position: Vec2` (`packages/core/src/rig/types.ts`).
- `session.setPins(positions: Record<string, [number, number]>)` bulk-sets movable pin target
  positions by pin id, skips fixed pins (`pin-fixed`), warns and ignores unknown ids
  (`pin-not-found`). `session.resetPose()` returns every pin to `rest` and clears the warm start.
  `session.solve({ converge: true })` runs the full solve to tolerance.
- `projectFromState(state): RigProject` already exists in `editorState.ts` (line 348) and maps each
  ready layer to `{ id, name, visible, placement, fileName, viewBox, session }`.
- Tests run under Vitest `environment: 'node'`; `@big-rig/core` is aliased to `src`. The editor's
  `test/` glob is `apps/*/test/**/*.test.{ts,tsx}` (`vitest.config.ts`), so the new test lives at
  `apps/editor/test/animation.test.ts`.
- The helpers must stay framework-free and DOM-free (no React, no Blob/document), so they are
  unit-testable against a `RigProject`.

---

## Contract

### 1. `apps/editor/src/state/animation.ts`

Export the following (use `import type` for type-only imports, per `verbatimModuleSyntax`):

```ts
export type FramePose = Record<string, Record<string, [number, number]>>;
export interface AnimationFrame { id: string; pose: FramePose; }
export interface AnimationState {
  frames: AnimationFrame[];
  activeIndex: number; // -1 when empty
  fps: number;
  playing: boolean;
}
export const initialAnimationState: AnimationState = {
  frames: [], activeIndex: -1, fps: 12, playing: false,
};
```

Helpers (all take `project: RigProject`, imported as a type from `@big-rig/core`):

- `captureFramePose(project: RigProject): FramePose` — for each layer in project order, map
  `session.pins` to `{ [pin.id]: [pin.position.x, pin.position.y] }` (all pins, fixed included),
  keyed by `layer.id`. Result: `{ [layerId]: { [pinId]: [x, y] } }`.
- `setFramePose(project: RigProject, pose: FramePose): void` — for each layer:
  `session.resetPose(); session.setPins(pose[layer.id] ?? {})`. **No solve** (A-1).
- `applyFramePose(project: RigProject, pose: FramePose): void` — `setFramePose(project, pose)` then
  for each layer `session.solve({ converge: true })`.
- `nextFrameId(frames: readonly AnimationFrame[]): string` — `frame-${maxN + 1}` where `maxN` is
  the largest numeric suffix of existing `frame-<n>` ids, or 0 when none (monotonic; ids are never
  reused after deletion).
- `frameFileName(index: number, count: number): string` — `frame-` +
  `String(index + 1).padStart(Math.max(3, String(count).length), '0')` + `.svg`. Examples:
  `(0, 5) → "frame-001.svg"`, `(0, 123) → "frame-001.svg"`, `(99, 100) → "frame-100.svg"`.
- `ghostPoseFor(frames: readonly AnimationFrame[], activeIndex: number): FramePose | null` —
  `frames[activeIndex - 1]?.pose ?? null` (return `null` when `activeIndex <= 0`).

### 2. `apps/editor/test/animation.test.ts`

Pure cases first (no session needed):

- `frameFileName` zero-padding across `(index, count)` = `(0,1)`, `(9,10)`, `(0,100)`, `(99,100)`,
  `(0,1000)`.
- `ghostPoseFor`: empty frames → null; one frame → null at index 0; two frames at index 1 returns
  frame 0's pose; index beyond range → null.
- `nextFrameId`: `[] → "frame-1"`, `[frame-1, frame-2] → "frame-3"`, and monotonic after deleting
  the highest (`[frame-2] → "frame-3"`).

Session-backed round-trip (reuse `projectHelpers`):

- Build `store = createEditorStore()`, `importLayer(store, artworkFor('<svg … viewBox="0 0 10 10">
  <path d="M1 1 H9 V9 H1 Z"/></svg>'))`, add a pin with `store.addPinAt(5, 5)`, move it with
  `store.movePin(id, 6, 6)`.
- `const project = projectFromState(store.getState())`; `captureFramePose(project)` returns the
  moved position; `setFramePose(project, { [layerId]: { [pinId]: [8, 8] } })` then
  `project.layers[0].session.pins` shows `[8,8]`; `applyFramePose(project, …)` leaves
  `session.getDeformationField()` non-identity. Assert `resetPose()` restores rest.
- Assert `captureFramePose` → `setFramePose` → `captureFramePose` is the same pose (round-trip).

---

## Validation

```bash
npx vitest run apps/editor/test/animation.test.ts
npx tsc --project apps/editor/tsconfig.json --noEmit
```

- All tests pass; editor typecheck clean.

Baseline capture (record the two results in the progress log, **before** editing any file):

```bash
npm run typecheck
npm test
```

- Both green pre-change. Record the `npm test` file/test count and note `git status --short` shows
  only the feature folder.

---

## Stop conditions

- A pre-change root gate is red for a reason unrelated to this feature (report, do not fix here).
- `session.setPins`/`solve` behave differently than documented here (report the discrepancy).

## Do not

- Touch the store (`editorState.ts`), any component, `package.json`, or the rig format.
- Add a solve to `setFramePose` (it is the no-solve primitive — A-1).
- Write `animation.ts` helpers against `EditorState` instead of `RigProject`.
- Make commits.

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[02](02-store-frame-actions.md).
