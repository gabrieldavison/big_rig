# Investigation: big_rig — stop-motion animation

**Feature:** `011_stop_motion_animation`
**Date:** 2026-12-10
**Status:** Investigation complete; contract agreed 2026-12-10 (see [`plan.md`](plan.md))
**Scope of this document:** Evidence and options for adding frame-by-frame stop-motion
animation (pin-per-frame), in-app preview, and export of a folder of numbered SVG frames with a
per-frame simplification step. Built on a new branch off `main`.

---

## 1. Aim

Let a user record a frame-by-frame stop-motion animation of a posed SVG scene: each frame stores
the pin positions (pose) of the scene, the user steps through frames moving pins a little each
frame, previews the animation in-app, and exports a folder of numbered SVG frames. A simplification
step is applied to each exported frame to keep file sizes down. Final video stitching is explicitly
out of scope (user handles it later).

## 2. Repository and sources inspected

| Area | Paths / symbols |
| --- | --- |
| Core session API | `packages/core/src/session/session.ts` (`RigSession`, `SolveOptions`, `setPins`, `setPinPosition`, `resetPose`, `solve`, `getDeformationField`, `snapshot`/`restore`, `exportSVG`) |
| Pose representation | `packages/core/src/session/field.ts` (`DeformationField`), `packages/core/src/rig/types.ts` (`Pose`, `Pin`, `SolverOptions`) |
| Rig schema | `packages/core/src/rig/schema.ts` (`rigDocumentShapeSchema`, `rigLayerSchema`, `rigPoseSchema`, `parseRigDocument`), `packages/core/src/rig/serialize.ts` (`serializePoses`), `packages/core/src/rig/project.ts` (`RigProject`, `ProjectLayer`) |
| Export | `packages/core/src/svg/export.ts` (`exportSvg`, `ExportOptions`, `ExportResult`), `packages/core/src/svg/reconstruct.ts` (`computeDeformedPathData`, `RECONSTRUCT_DEFAULT_CURVE_TOLERANCE = 0.01`, precision 3, depth 8), `packages/core/src/rig/export.ts` (`exportProjectSVG`), `packages/core/src/svg/xml.ts` (`serializeXmlDocument`) |
| Preview tolerance split | `packages/view/src/tolerance.ts` (`CURVE_TOLERANCE = 0.01`, `PREVIEW_CURVE_TOLERANCE = 0.05`), `packages/view/src/paths.ts` |
| Editor store | `apps/editor/src/state/editorState.ts` (`createEditorStore`, `EditorState`, `RigEditorState`, `renderPose`, `movePin`/`movePins`, `exportSvg`, `applyRemoteBatch`, history) |
| Editor UI | `apps/editor/src/components/Inspector.tsx` (`InspectorTabId = 'pins'|'layers'|'document'`), `apps/editor/src/components/TabBar.tsx`, `apps/editor/src/App.tsx` (tab state), `apps/editor/src/components/AppHeader.tsx` (`export-svg`) |
| Editor download | `apps/editor/src/export/downloadSvg.ts` (`downloadSvgText`: Blob + anchor, single file), `apps/editor/src/export/downloadProject.ts` |
| Animation precedent | `apps/simple-animation/src/main.ts` (`translateGroup` + `view.render({mode:'interactive'})`), `apps/editor/src/state/remoteCommands.ts`, `apps/editor/src/bridge/protocol.ts` (`translate|setOffset|reset|selectLayer`) |
| Simplification precedent | `scripts/svg-prepare.mjs` (SVGO `optimizeSvg`, `cullSubpaths`, `--precision`), root `package.json` (`svgo` devDependency, `svg:prepare`) |
| Docs | `docs/rig-format.md`, `docs/technical-approach.md`, `README.md`, `apps/simple-animation/README.md` |

## 3. Confirmed evidence

1. **No animation/timeline exists anywhere.** Core has no keyframe/timeline/frame primitive; README
   §"It is not" states "an animation tool with a timeline — there are no keyframes, playback UI, or
   video export". (`README.md` L38–40, L380–381; `packages/core/src/rig/types.ts` has `Pose` but no
   animation type.)
2. **A per-layer `Pose` schema already exists but has no UI and no apply path.** `rigLayerSchema.poses`
   is `{ id, name, positions: Record<pinId, [x,y]> }[]`, optional (`rig/schema.ts` L161–172, L143).
   `serializePoses` drops stale pin IDs and sorts keys (`rig/serialize.ts` L149). The session carries
   poses (`_poses`, `get poses()`) but has **no** `applyPose`/`setPose`; applying means
   `session.setPins(pose.positions)` manually. Confirmed README: "Named poses exist in the layer
   schema but have no editor UI."
3. **A pose is applied deterministically via `setPins` + `solve({ converge: true })`.** `RigSession.solve`
   accepts `{ interactive?, converge? }` (`session.ts`). `interactive` = one warm-started step (drag);
   non-converge commit = 2 continuation steps from warm start; `converge: true` = full solve to the
   configured tolerance, cold from rest when no warm start exists (`session.ts`, `SOLVE_COMMIT_CONTINUATION_STEPS = 2`).
   Solver determinism is "for a given rest mesh, pin set, options, and starting pose"
   (`solvers/arap.ts` `solveArap` doc). Reproducible frames therefore require
   `resetPose()` → `setPins(framePose)` → `solve({ converge: true })`, independent of playback order.
4. **Current pin positions live on `session.pins[i].position`** (`Vec2`), with immutable `rest`
   (`rig/types.ts` `Pin`). `session.getDeformationField().positions` is the solved per-vertex `Float64Array`.
5. **Export is `exportProjectSVG(project, { includeHidden? }) → { svg, warnings }`**, which composes
   layers via `exportSvg(parsed, field, options?)` and passes **no** `ExportOptions` today
   (`rig/export.ts` L201, L168). `exportSvg` supports `precision` (default 3), `curveTolerance`
   (default 0.01), `maxSubdivisionDepth` (default 8); identity returns `parsed.svgText` byte-for-byte
   (`svg/export.ts`).
6. **There is no simplification/minification in the core export path.** `serializeXmlDocument` is a
   plain `XMLSerializer` (`svg/xml.ts` L87). SVGO is used **only** by `scripts/svg-prepare.mjs` (an
   import-time fixture tool), as a root **devDependency** (`svgo@^4.1.0`), not a workspace runtime dep.
   Core deps are `@xmldom/xmldom`, `poly2tri`, `svg-pathdata`, `zod` (`packages/core/package.json`).
7. **Export vs preview tolerance split is cross-package**: core has only `0.01` (export/full);
   `@big-rig/view` defines `PREVIEW_CURVE_TOLERANCE = 0.05` for interactive drags
   (`packages/view/src/tolerance.ts`). The view docs state interactive mode "is for live/continuous
   frames only — never seek, export, or any frame that must be reproduced".
8. **The editor store is hand-rolled**, not Zustand: `createEditorStore()` consumed via
   `useSyncExternalStore` (`editorState.ts`, `useEditorStore.ts`, `App.tsx` L72). Programmatic posing is
   fully supported via `movePin(id,x,y)`/`movePins(positions)` (no mouse needed), the same path
   `applyRemoteBatch` uses.
9. **Editor export is a single-file Blob+anchor download.** `store.exportSvg()` →
   `projectFromState(state)` → `exportProjectSVG` → `downloadSvgText` (`editorState.ts` L2409,
   `export/downloadSvg.ts`). No File System Access API, no directory writing, no ZIP anywhere.
10. **Inspector tabs are a closed union** `'pins'|'layers'|'document'` with an explicit `onChange`
    guard, and tab state is local `useState` in `App.tsx` (default `'pins'`, L95) — not in the store
    (`Inspector.tsx` L16–18, L169–178).
11. **The v3 top-level schema strips unknown keys** (plain `z.object`, not `.strict()`), so an
    additive optional `animation` field would be read by new readers and silently dropped by old v3
    readers — consistent with the documented "additive optional fields may stay within the current
    version" policy (`rig/schema.ts` L175–181; `docs/rig-format.md` versioning policy).
12. **History is session snapshots** on `undoStack`/`redoStack` (per-layer `SessionSnapshot`), coalesced
    during drags via `PendingTransaction` (`editorState.ts` L481, L488). Structural layer edits clear
    history; pin/mesh/solver edits are undoable.

## 4. Options considered

| Option | Tradeoffs | Status |
| --- | --- | --- |
| **Frames as a project-level `animation` block** in the v3 rig (`{ frames: [{ id, layerPoses: { layerId: { pinId: [x,y] } } }], fps? }`), persisted additively | Survives save/load; additive optional field (old readers strip it); reuses the pin-ID-reference + drop-stale-entries pattern of `serializePoses` | Leading candidate |
| Reuse the existing per-layer `poses[]` + a project-level frame index referencing pose names | No new per-pin duplication, but adds two-level indirection and still needs a new top-level field | Rejected: more complex, no benefit for a flat stop-motion list |
| Session-only animation state (not serialized, like selection/zoom) | No schema change; but the timeline is lost on reload | Fallback if user declines persistence |
| **Frame apply = `resetPose()` → `setPins(framePose)` → `solve({converge:true})`** | Deterministic, order-independent, WYSIWYG, matches export | Chosen |
| Frame apply = warm-started interactive steps | Fast, but path-dependent and drifts; forbidden for seek/export by view docs | Rejected |
| **Simplification: in-browser deterministic path decimation + precision reduction** (reuse `curveTolerance`/`precision` knobs + an RDP pass, like `svg-prepare.mjs`'s `convertPathData`/`cleanupNumericValues`) | No new runtime deps; deterministic; directly targets the stated Bézier-growth byte blow-up | Leading candidate |
| Simplification: run SVGO per frame in the editor build | Best minification, but SVGO is Node-oriented and currently import-time-only; adds runtime dep; risk of path-count changes vs core's re-parse validation | Rejected as the primary path |
| Simplification: Node-side batch script (`scripts/export-frames.mjs`) mirroring `svg-prepare.mjs` | Writes a real folder on disk; SVGO already available; but requires a Node hand-off outside the browser | Alternative delivery |
| **Frame output: ZIP of numbered SVGs** (e.g. `fflate`) | Cross-browser (Chrome/Safari/Firefox, matching README), single download | Leading candidate |
| Frame output: File System Access API (`showDirectoryPicker`) | Real folder, but Chromium-only; breaks the documented Safari/Firefox support | Alternative |
| Frame output: sequential individual anchor downloads | No new dep, but clunky for many frames | Fallback |

## 5. Decisions agreed with the user

| # | Decision | Date / source |
| --- | --- | --- |
| 1 | Animation is **session-only** (not serialized into `.rig.json`); no schema change, timeline lost on reload. | 2026-12-10 / user |
| 2 | Frame export delivers a **ZIP of numbered SVGs**. | 2026-12-10 / user |
| 3 | **No simplification step** in this feature; the user will handle simplification as a separate later step if needed. Export uses the standard WYSIWYG pipeline. | 2026-12-10 / user |
| 4 | **Onion skinning** of the previous frame is included (ghost behind the active frame). | 2026-12-10 / user |

## 6. Assumptions

| # | Assumption | Status / where to resolve |
| --- | --- | --- |
| 1 | Frames are **whole-scene** (capture all layers' pin positions), matching combined export. | Confirmed in contract |
| 2 | No tweening/interpolation — true stop-motion, frame-at-a-time (user stitches video later). | Confirmed in contract |
| 3 | Playback FPS is a user-settable knob with a sane default (12). | Confirmed in contract |
| 4 | Playback/preview uses full-convergence solve per frame (WYSIWYG, matches export). | Proposed in contract |

## 7. Unknowns and risks

- Whether SVGO can be bundled into the editor build without Node builtins (likely needs shims); if
  so, it would be the most powerful simplification — but it is not required to meet the stated goal.
- `exportProjectSVG` currently passes no `ExportOptions`; a frame exporter must thread `precision`/
  `curveTolerance` (and any new simplification options) through or call `Session.exportSVG` per layer.
- SVG content that is preserved-but-not-deformed (text, images, filters, masks, `<use>`) will appear
  identical in every frame; this is fine for stop-motion but means "moving a piece" requires the piece
  to be deformable `<path>` artwork (already the app's core model).
- Per-frame full-convergence solve cost: cold solves are ~19 ms (outer cage, 81 passes) to ~334 ms
  (large ink cage, 322 passes). Playback at 12 fps of a large-ink-cage scene may not be realtime; this
  is an acceptable trade-off for WYSIWYG preview (can be documented, or mitigated by previewing with
  warm-start between adjacent frames and only full-solving on scrub/export).

## 8. Open questions

All resolved (see §5 decisions). No open questions remain.
