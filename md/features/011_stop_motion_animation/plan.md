# Plan: big_rig — stop-motion animation

**Feature:** `011_stop_motion_animation`
**Status:** Contract approved by the user on 2026-12-10. Implementation not started.
**Date:** 2026-12-10
**Investigation:** [`investigation.md`](investigation.md)

---

## 1. Product outcome

1. A user can record a frame-by-frame stop-motion animation of a posed SVG scene: add frames,
   move pins a little per frame, and step through the timeline.
2. A new **Animation** inspector tab shows the frame timeline with transport controls
   (prev/next, play/pause, scrub) and an FPS knob.
3. The previous frame's pose renders as a faint onion-skin ghost behind the active frame while
   editing.
4. The animation previews in-app (playback + scrub) deterministically and WYSIWYG with export.
5. The user can export a **ZIP of numbered SVG frames** (`frame-001.svg` … `frame-NNN.svg`), each
   produced by the existing standard export pipeline.

## 2. Scope

### In scope

- Editor-only, **session-only** animation state: an ordered list of frames, each a whole-scene
  snapshot of every layer's pin positions. Not serialized into `.rig.json`.
- Animation inspector tab (frame list + transport controls + FPS + Export Frames…).
- Add / duplicate / delete / reorder frames; the active frame is the live editor session.
- Onion-skinning (previous-frame ghost).
- In-app preview via full-convergence solve per frame.
- ZIP export of numbered SVG frames.

### Out of scope

- Persistence of the animation into the project file (session-only, by decision).
- Any per-frame simplification/minification step (deferred to a separate later step, by decision).
- Video stitching/encoding, and any timeline interpolation/tweening (frames are discrete; the
  user stitches final video later).
- Per-layer timelines or multi-timeline scenes (one project-level timeline).
- Looping playback, thumbnails, and keyboard-shortcut transport (possible future enhancements).
- A "fast preview" mode using warm-started interactive solves (see §8).

## 3. Contract

### Decisions and rejected alternatives

| # | Decision | Reason | Rejected alternative |
| --- | --- | --- | --- |
| 1 | Session-only animation state (no `.rig.json` change) | Keeps the rig format untouched; the user chose not to persist the timeline | Optional `animation` block in v3 (additive) or a version bump |
| 2 | Export a ZIP of numbered SVGs | Cross-browser (Chrome/Safari/Firefox), single download | File System Access API (Chromium-only) or a Node batch script |
| 3 | No simplification step | Deferred by the user to a separate later step | SVGO pass or in-browser path decimation |
| 4 | Frames are whole-scene snapshots of pin positions | Matches the combined `exportProjectSVG` output | Per-layer pose lists |
| 5 | Frame apply = `resetPose → setPins → solve({converge:true})` | Deterministic and order-independent, WYSIWYG with export | Warm-started interactive steps (path-dependent, forbidden for seek/export) |
| 6 | ZIP via `fflate` (zero-dependency) | Tiny, sync `zipSync`, no Node builtins | `jszip`/`archiver` |

### Data shapes

```ts
// per frame, per layer, pin id -> [x, y] in layer-local viewBox units
type FramePose = Record<string /* layerId */, Record<string /* pinId */, [number, number]>>;

interface AnimationFrame {
  id: string;      // deterministic runtime id: "frame-1", "frame-2", …
  pose: FramePose; // all pins (fixed + movable) of every layer
}

interface AnimationState {
  frames: AnimationFrame[];
  activeIndex: number;  // index into frames; -1 when empty
  fps: number;          // playback frames/second; default 12
  playing: boolean;
}
```

The `AnimationState` is a new slice on the existing editor store (`apps/editor/src/state/editorState.ts`),
consumed through the same `useSyncExternalStore` binding. It is never written to the rig.

### Store actions

| Action | Behavior |
| --- | --- |
| `animationAddFrame()` | Capture the current session pose; insert a new frame after `activeIndex`; select it. Empty timeline adds `frame-1`. |
| `animationDuplicateFrame()` | Duplicate the active frame; select the copy. |
| `animationDeleteFrame(index)` | Remove the frame; clamp/repair `activeIndex`. |
| `animationSelectFrame(index)` (also `step`/`scrub`) | Capture the outgoing active pose; apply `frames[index]`; set `activeIndex`. |
| `animationSetFps(fps)` | Set playback rate (positive, clamped). |
| `animationTogglePlay()` / `animationPlay()` / `animationPause()` | Advance `activeIndex` on a timer at `1/fps`; stop at the last frame. |
| `animationExportFrames()` | See "Frame export" below. |
| `animationGhostPose()` | Return `frames[activeIndex - 1].pose` or `null` for onion skin. |

### Core helpers (`apps/editor/src/state/animation.ts`)

- `captureFramePose(state): FramePose` — read `session.pins[i].position` for every pin of every
  layer. Layers/pins with no movable pins still contribute their (rest) positions.
- `applyFramePose(sessions, pose, { converge })` — for each layer:
  `session.resetPose()` → `session.setPins(pose[layerId] ?? {})` → `session.solve({ converge: true })`.
  Reuses `setPins` semantics: fixed pins are skipped (`pin-fixed`), unknown pin/layer IDs are
  ignored (`pin-not-found`), so frames stale with respect to later pin/layer edits apply safely.
- `frameFileName(index, count): string` — `frame-` + zero-padded index, pad width
  `max(3, String(count).length)` (e.g. `frame-001.svg`, `frame-012.svg`).

### Frame apply, undo, and dirty policy

- **Pin dragging** on the active frame uses the existing flow: undoable, marks dirty.
- **Frame apply** (select/step/scrub/playback) reuses the non-history programmatic path that
  `applyRemoteBatch` already uses (`setPins`/`resetPose` + `renderPose({converge})` + `commitRig`):
  it **never pushes undo history**, and it **marks the project dirty** (the persisted pin
  positions have changed).
- **Onion skin** and **frame export** are read-only with respect to the live pose: they must not
  mutate the session, history, or dirty flag. They compute/restore the pose via
  `session.snapshot()` / `session.restore()` around a temporary solve (or an equivalent pure
  solve), then restore the original active pose.

### Frame export (ZIP)

1. Guard: `frames.length > 0`.
2. Capture the current active pose as the restore point.
3. For each frame in order: `applyFramePose` → rebuild the project (`projectFromState`) →
   `exportProjectSVG(project).svg` → collect `{ name: frameFileName(i, N), data: svg }`.
4. Restore the original active pose.
5. `fflate.zipSync` the entries → download `frame-<project-base>-frames.zip` through the existing
   Blob + anchor download pattern (generalized from `downloadSvgText` to arbitrary name/MIME).
6. No undo entry, no dirty change. Export uses the standard WYSIWYG pipeline (no new tolerance or
   simplification options).

## 4. Design constraints and invariants

- Frames are pure pin-position snapshots; a pose is reconstructed deterministically by
  `resetPose → setPins → solve({converge:true})`, so playback order does not affect any frame.
- Frame apply never creates undo history (it is a programmatic pose load, like remote edits).
- Onion-skin and export never leave the live session in a changed state.
- No changes to `@big-rig/core` or `@big-rig/view`; the feature composes existing core APIs
  (`setPins`, `resetPose`, `solve`, `exportProjectSVG`) and one new editor dependency (`fflate`).
- Deleted pins/layers referenced by older frames are ignored on apply (existing `setPins`
  semantics), so the timeline degrades gracefully instead of throwing.
- The inspector tab union stays typed; the `onChange` guard and `INSPECTOR_TABS` are extended, and
  panels remain mounted-but-hidden (existing pattern).

## 5. Implementation outline

1. **Store slice + helpers** — add `AnimationState` to `editorState.ts`; add the actions above and
   the `apps/editor/src/state/animation.ts` helpers (`captureFramePose`, `applyFramePose`,
   `frameFileName`). Wire frame apply through the existing non-history `renderPose` path.
2. **Inspector tab** — extend `InspectorTabId` with `'animation'`, add to `INSPECTOR_TABS`, widen
   the `onChange` guard in `Inspector.tsx`, and thread the tab in `App.tsx` (default unchanged).
3. **Animation panel** — new `AnimationPanel.tsx`: frame list (index + active highlight, add/
   duplicate/delete/reorder), transport controls (prev/play-pause/next, scrub slider, FPS), and
   **Export Frames…**.
4. **Onion skin** — render the previous frame's pose as a non-interactive faint ghost layer behind
   the active artwork, computed without mutating the live session (snapshot/restore around a
   temporary solve), at reduced opacity.
5. **ZIP export** — `fflate` dependency in `apps/editor`; generalize the download helper; implement
   `animationExportFrames()`.
6. **Tests** — unit tests for the pure helpers (capture/apply round-trip, stale pin/layer handling,
   `frameFileName` zero-padding); Playwright E2E for add-frame → move-pin → export-ZIP and onion-skin
   presence.
7. **Docs** — README, `docs/ui-guidelines.md`, `docs/technical-approach.md` (see §7).

## 6. Validation

Outcome-level acceptance:

- With a pinned project, a user can add N frames, move a pin a little each frame, and play back a
  smooth in-app preview.
- Scrub/playback of frame `i` reproduces the same geometry as exporting frame `i` (WYSIWYG).
- Onion-skin ghost appears behind the active frame when a previous frame exists, and never disturbs
  the active pose/selection.
- Export produces a ZIP whose entries are `frame-001.svg` … `frame-NNN.svg`, each a valid combined
  SVG identical to a normal Export SVG at that pose.

Commands and checks:

```bash
npm run typecheck
npm test                       # focused animation unit tests
npm run test:e2e:editor        # focused animation E2E spec
npm run build
```

Manual: open the editor, load `fixtures/ink-gesture.rig.json`, add frames, move a pin across
frames, preview, export frames, unzip, and confirm the SVG files open and differ as expected.

## 7. Documentation updates

- `README.md` — add an **Animation** workflow bullet/section; amend the "no animation timeline"
  limitation (still no video export/timeline persistence, but now has session-only stop-motion
  preview + frame export); note the `fflate` dependency in the repository-layout/package notes.
- `docs/ui-guidelines.md` — add the Animation tab contract (frame list, transport, FPS, export,
  onion skin, session-only note).
- `docs/technical-approach.md` — add a short "Stop-motion animation (session-only)" section
  documenting the frame-apply determinism invariant and the non-history apply path.

## 8. Risks and mitigations

- **Playback cost on large meshes.** Cold full-convergence solves are ~19 ms (default outer cage) to
  ~334 ms (large ink cage, 322 passes), so playback may not be realtime on large scenes. Mitigation:
  document it; a future "fast preview" (warm-started interactive) toggle is a separate enhancement.
- **Onion-skin double-solve cost while editing.** Mitigation: compute the ghost lazily (on frame
  change/commit, not every drag frame) and use the preview tolerance for the ghost.
- **Session-only state can be lost on reload.** Accepted by the user; add a small "animation is not
  saved" hint in the panel.
- **ZIP dependency.** `fflate` is zero-dependency and pinned exactly; low risk.
- **Frame apply changing dirty state during preview.** Intended (pin positions are persisted); the
  plan states it explicitly so it is not mistaken for a bug.
- Rollback: the feature is additive and editor-only with no core/schema changes; reverting the
  branch restores prior behaviour with no data-format impact.

## 9. Definition of done

- Animation tab present and wired; add/duplicate/delete/reorder frames work; active frame is the
  live session.
- Onion-skin ghost of the previous frame renders correctly and non-interactively.
- Play/pause/scrub preview is deterministic and WYSIWYG with export.
- Export produces a valid ZIP of correctly numbered SVG frames.
- Unit + E2E tests pass; `npm run typecheck` and `npm run build` are clean.
- Docs updated as in §7.

## 10. Approval gate

Contract approved by the user on 2026-12-10 (via the plan question gate). No implementation or
task-backlog work starts before this gate is met; it is now met.
