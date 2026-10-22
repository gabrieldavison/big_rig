# Investigation: big_rig — Render (view) layer

**Feature:** `005_render_api`
**Date:** 2026-10-22
**Status:** Investigation complete. Contract agreed with the user; see `plan.md`.
**Scope of this document:** evidence and decisions for a shared render/view layer. Animation
(clips, time, easing) is **not** part of this feature.

---

## 1. Aim

Today, getting a rig onto a screen and moving one pin takes ~45 lines of glue that every host
re-implements: sanitize, parse, mount, pair core path records with mounted `<path>` nodes, call
`session.setPins`, call `session.solve`, call `computeDeformedPathData`, write `d`.

The user's summary of the need (2026-10-22): *"this is a lot of code to get something rendering."*

The aim is a single small API that owns the browser side of that pipeline:

- mount a rig's artwork safely and once;
- apply pin poses and repaint;
- decide, in one place, which paths are deformed artwork and at what curve tolerance;
- expose the unposed state cheaply;
- optionally provide a display-only transform (pan / scale / translate the whole drawing).

The core engine is already complete for this: `solve`, `computeDeformedPathData`, `exportSVG` and
the identity fast path all exist. Nothing about mesh, solvers, or SVG reconstruction changes.

---

## 2. Repository and sources inspected

| Area | Paths |
| --- | --- |
| Core public surface | `packages/core/src/index.ts`, `session/session.ts`, `session/field.ts`, `svg/document.ts`, `svg/reconstruct.ts`, `svg/export.ts`, `rig/load.ts` |
| Core DOM-free invariant | `packages/core/src/index.ts:1-8`, `packages/core/tsconfig.json` (`"lib": ["ES2022"], "types": []`) |
| Editor render path | `apps/editor/src/import/importSvg.ts`, `import/mountArtwork.ts`, `state/editorState.ts`, `components/Artboard.tsx` |
| Runtime example | `apps/runtime-example/src/dom.ts`, `runtimeApi.ts`, `ui.ts` |
| Animation demo | `apps/animation-demo/src/artwork.ts`, `demo.ts` |
| Packaging and test config | root `package.json`, `vitest.config.ts`, `playwright.config.ts`, `tsconfig.base.json`, all `apps/*/vite.config.ts`, `apps/*/tsconfig.json` |
| Artwork under test | `fixtures/ink-gesture.svg` (8 paths), `fixtures/ink-gesture.rig.json`, `fixtures/sketch.svg` (214 paths), `apps/editor/test/fixtures/unsupported-content.svg` |
| Conventions | `README.md` (package boundaries, commands), `docs/technical-approach.md`, `docs/rig-format.md`, `md/features/004_localised_pin_influence/*` |

---

## 3. Confirmed evidence

### 3.1 The same pipeline is implemented three times

| Component | Editor | Runtime example | Animation demo |
| --- | --- | --- | --- |
| Sanitize (DOMPurify config) | `importSvg.ts:24-30` | `dom.ts:18-24` | `artwork.ts:13-19` |
| Parse + `parsererror` check | `importSvg.ts:50-60` | `dom.ts:41-48` | `artwork.ts:27-35` |
| Mount | `mountArtwork.ts:13-50` | `dom.ts:35-61` | `artwork.ts:24-47` |
| Record → DOM mapping | `pathOrdinals` (`editorState.ts:97`) | none (re-exports whole document) | `pairRenderedPaths` (`artwork.ts:98`) |
| Apply pose | `previewPaths` + React (`Artboard.tsx:294`) | `exportSVG()` + remount (`ui.ts:364`) | `setAttribute('d')` (`demo.ts:258`) |
| Timing capture | `solveMs`/`previewMs` (`editorState.ts:540`) | — | demo HUD |

Totals: `mountArtwork.ts` 54 lines, `dom.ts` 95 lines, `artwork.ts` 171 lines — **320 lines**, three
DOMPurify configurations (`dompurify` is a dependency in all three `apps/*/package.json`), and three
different mapping strategies.

### 3.2 The "which paths are artwork" rule has three different answers

- Exporter skips definition/reference containers: `isInsideNonRenderedContainer` and
  `NON_RENDERED_CONTAINERS` at `packages/core/src/svg/export.ts:141,211`.
- Animation demo skips them for preview: `isRenderedRecord` at `apps/animation-demo/src/artwork.ts:71`.
- Editor preview does **not** skip them: `pathRecords: prepared.artwork.parsed.paths`
  (`editorState.ts:788`), then `previewPathsFor` maps every record
  (`editorState.ts:328-353`), and `Artboard.tsx:294` writes them back by ordinal.

So on artwork containing `<clipPath>`/`<mask>`/`<marker>` paths, the editor's live preview and the
exported file apply different rules. This is a real (small) preview/export divergence and it is the
strongest argument for owning the rule in one function.

### 3.3 Identity is already a free, exact fast path

`computeDeformedPathData` returns `record.originalPathData` unchanged when `field.isIdentity`
(`reconstruct.ts:484`). Verified on the fixture: after `session.resetPose()`, `solve()` reports
`isIdentity: true` and every reconstructed `d` is byte-identical to the source path data.

The editor already encodes the same idea as a `null` convention: `rig.previewPaths[index] ?? record.originalPathData`
(`Artboard.tsx:294`), with `restPreviewPaths()` returning all `null` (`editorState.ts:327`).
That convention is a good public contract candidate because a host can skip work without knowing why.

### 3.4 The rig's saved pose is applied at load, not at rest

`fixtures/ink-gesture.rig.json` stores four movable pins away from their `rest` positions
(`pin-3 Right Hand` rest `[62.333, 4.333]` → position `[57.333, 7.833]`, etc.) and two fixed pins
(`pin-1 Torso`, `pin-2 Chest`). Consequently `session.isIdentity === false` immediately after
`loadRig`. "First paint" therefore shows the *saved pose*, not the raw source artwork. Hosts must
not assume a new session is unposed.

### 3.5 Measured costs

Measurements taken 2026-10-22 with Node 24.18.0 on the committed fixtures, using the public core API
(`loadRig`/`createSession`, `solve`, `computeDeformedPathData`, `exportSVG`). Single warm runs, not a
benchmark suite; treat as order-of-magnitude.

`fixtures/ink-gesture.svg` — 8 paths, 1377 vertices, 2154 triangles:

| Solver | `solve()` full | `solve({interactive:true})` | patch 8 paths @0.05 | `exportSVG()` |
| --- | --- | --- | --- | --- |
| MLS (rig default) | 2.0–8.1 ms | 1.7 ms | 2.4–7.3 ms | 7.5–13.1 ms (31 873 chars) |
| ARAP | 10.1–27.2 ms | 0.5–1.0 ms | — | — |

`fixtures/sketch.svg` — 214 paths, 524 vertices, 644 triangles, ARAP (mesh generated, 3 pins added):

| Operation | Cost |
| --- | --- |
| `createSession` (mesh generation) | 140 ms |
| `solve()` full | **154 ms** (stable over 4 repeats: 182.9 / 154.0 / 153.7 / 154.9) |
| `solve({interactive:true})` step | 0.4–2.3 ms |
| patch 214 paths @0.05 | 12.1 ms |
| `exportSVG()` | 31.6 ms |

Two conclusions:

1. **Solve mode cannot be hidden inside `render()`.** A full ARAP solve is up to ~300× the prepared
   interactive step. A `render()` that always full-solves would put `sketch.svg` at ~6 fps.
2. **Patching dominates full-solve only on cheap solvers.** On the 8-path fixture, patching costs
   about the same as the solve; on 214 paths patching (12 ms) is small next to a 154 ms ARAP solve.

The 154 ms figure on a 644-triangle mesh is unexpectedly high relative to the 2154-triangle fixture.
Cause is **not verified** (candidate explanations: per-component ARAP cost, influence-region handling,
CG iteration count at tolerance 1e-6). It is recorded as an open point, not explained away.

### 3.6 Packaging and test infrastructure already support a new workspace package

| Fact | Evidence |
| --- | --- |
| Workspaces glob already covers it | root `package.json` `"workspaces": ["packages/*", "apps/*"]` |
| Apps consume workspace packages from source by alias | `apps/editor/vite.config.ts:29`, `apps/runtime-example/vite.config.ts:23`, `apps/animation-demo/vite.config.ts:19` |
| Apps also need a `tsconfig` `paths` entry for typecheck | `apps/editor/tsconfig.json`, `apps/animation-demo/tsconfig.json` |
| Vitest already includes package tests | `vitest.config.ts` `include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.{ts,tsx}']` |
| Root `build` enumerates workspaces explicitly | root `package.json` `build` script |
| Core enforces DOM-freedom through the type system | `packages/core/tsconfig.json` sets `"lib": ["ES2022"], "types": []` against a DOM-including `tsconfig.base.json` |

### 3.7 Existing tests that constrain the change

- Editor `.spec.ts` suites are Playwright (`playwright.config.ts` projects `editor`, `runtime-example`);
  `apps/*/test/**/*.test.{ts,tsx}` are Vitest in a **node** environment.
- No Vitest DOM environment is installed (`jsdom`/`happy-dom` appear only as optional peer entries in
  `package-lock.json`).
- The animation demo has unit tests for its clip evaluator (`apps/animation-demo/test/animation.test.ts`)
  but **no** browser project and no coverage of `pairRenderedPaths`, `isRenderedRecord`, or in-place
  `d` patching.
- `apps/editor/test/fixtures/unsupported-content.svg` contains `<text>` and `<filter>` but no
  definition *paths*; no existing fixture covers a `<path>` inside `<clipPath>`/`<defs>`.

---

## 4. Options considered

### 4.1 Where the layer lives

| Option | Assessment |
| --- | --- |
| `@big-rig/core/dom` subpath | Rejected. Core is DOM-free by policy and by `tsconfig` (`lib: ES2022`), runs in Node tests/benchmarks, and has no DOMPurify dependency. A DOM subpath would break the invariant that makes core reusable headlessly. |
| App-level module (e.g. inside the animation demo) | Rejected. The editor could not import it without an upside-down dependency, so it would copy — which is the mechanism that produced §3.1. Extraction later is mechanically easy but organisationally unlikely once app-specific accretion starts. |
| New `packages/view` (`@big-rig/view`) | Chosen. 12-line `package.json`, two `tsconfig`s copied from core, one root `build` line, one alias + one `paths` entry per consumer, zero test-config changes. Also gives a compile-time DOM boundary. |

### 4.2 Imperative API vs data-returning API

The editor needs `(string | null)[]` per path record to drive React; non-React hosts want
`element.setAttribute('d', …)`. A single imperative API would exclude the editor; a single
data-returning API would make the demos write the pairing loop again. Both are small, so both exist:
a pure `deformedPathData()` and an imperative `paint()` built on it.

### 4.3 Who owns the solve

| Option | Assessment |
| --- | --- |
| View never solves | Forces every host to call `session.solve()` first — an extra line, but keeps the view a pure renderer. |
| View always solves | Simple, but hides solve mode (§3.5.1) and prevents evaluating one pose into two views. |
| Both (`render()` sugar + `paint(field)`) | Chosen. `render()` defaults to a full solve; `paint()` never solves. |

### 4.4 Editor adoption

| Option | Assessment |
| --- | --- |
| Full adoption (mount + paint) | Rejected for this feature. The editor's mount nests the artwork `<svg>` in an editor-owned `<g>` and rewrites `viewBox`/`x`/`y`/`width`/`height`/`preserveAspectRatio`/`overflow` to a *working* viewBox (`mountArtwork.ts:33-44`); its paint is a React render. Rewriting that data flow is the highest-risk change in the app for no policy gain. |
| Policy-only adoption (`purifySvg`, `deformedPathData`, tolerance constants) | Chosen. Two small edits, deletes a duplicated DOMPurify config, and makes preview/export agree on §3.2. |
| No editor change | Rejected. Leaves the divergence of §3.2 in place and keeps a fourth copy of the sanitize policy. |

### 4.5 The whole-drawing transform

| Option | Assessment |
| --- | --- |
| Defer | Cheapest, but "proportionally resize / translate the whole SVG" was in the original request and has no home elsewhere. |
| Display-only (`setTransform`) | Chosen. Applied to the mounted root; never mutates the session; never appears in `exportSVG()` output. Cheap, reversible, and composes with any pose. |
| Baked into export | Rejected for v1. Requires viewBox rewriting and inherits the documented limitation that text/images/filters are preserved but not transformed. |

---

## 5. Decisions

- **D1 (2026-10-22).** The render layer is a workspace package: `packages/view`, name `@big-rig/view`.
- **D2.** This feature covers the render layer only. Clips, time, easing, playback, and pin groups are
  a separate future feature.
- **D3.** `setTransform` ships in v1 as **display-only**: it never mutates the session and never
  appears in `exportSVG()` output. A baked transform is not part of this feature.
- **D4.** The editor adopts the **pure** layers now (`purifySvg`, `deformedPathData`, tolerance
  constants). It keeps its nested/working-viewBox mount, `pathOrdinals`, and React paint.
- **D5.** `RigView` provides both mutating sugar (`setPin`, `setPins`) and a pure paint path
  (`paint(field)`).
- **D6.** The default solve mode is `full`. `interactive` is opt-in and documented as
  history-dependent (warm start), so it must not be used for seek, export, or any frame that has to be
  reproduced from scratch.
- **D7.** "Which paths are artwork" is decided once, in the shared path function: descendants of
  `defs`/`clipPath`/`mask`/`filter`/`pattern`/`marker`/`symbol`/`foreignObject` are skipped, matching
  `export.ts:141,211`.
- **D8.** The shared path function returns `(string | null)[]` aligned with `parsed.paths`, where
  `null` means *leave the mounted node alone* (identity pose or non-artwork). This adopts the editor's
  existing `previewPaths` convention as the public contract.
- **D9.** The record→DOM pairing **algorithm** is pure and separately tested
  (`pairPathIndexes(mountedDValues, records)`); the DOM adapter that calls `querySelectorAll` stays thin.
- **D10.** No new npm dependencies. Browser coverage of the DOM adapters comes from a new Playwright
  project for the animation demo (port 4782), not from adding `jsdom`.

---

## 6. Assumptions

- The rig's stored mesh is authoritative and is always present when a view is mounted from a rig;
  hosts that start from a bare SVG pay mesh generation separately.
- Hosts mount the sanitized canonical source (`parsed.svgText`) and do not feed the view
  pre-decorated markup.
- Source SVG contains `<path>` elements as deformable artwork; text/images/filters stay untouched
  (existing, documented engine limitation).
- Coordinates are source-SVG viewBox units, y-down, as everywhere else in the repo.
- Fixtures may gain a small `defs`/`clipPath` path case for tests; that is additive.

---

## 7. Unknowns, risks and open points

1. **Full ARAP solve cost is unexplained on `sketch.svg`** (154 ms, §3.5). Not fixed here, but it caps
   what `render()` can promise and is a blocking input to any future animation feature.
2. **Skipping definition paths in the editor preview is a behaviour change.** It aligns preview with
   export, but no existing test asserts either behaviour, so it needs a new test and a documented note.
3. **Duplicate `d` values.** Pairing by `d` string is ambiguous when two paths share identical data;
   the queue order resolves it deterministically, but a document-order ordinal map would be stricter.
   The editor already uses ordinals. Worth revisiting if a real artwork breaks the queue.
4. **Presentation options.** The editor needs nested mounting plus working-viewBox rewriting and
   `overflow: visible`. v1 mount options are deliberately minimal; the editor keeps its own mount, so
   this is deferred rather than solved.
5. **`setTransform` overlap.** The editor has its own viewport (zoom/pan around the artboard). If the
   editor ever adopts `setTransform`, the two camera concepts must be reconciled; not in scope now.
6. **Tolerance drift.** Two tolerances exist (`0.01` core default, `0.05` in the editor's
   `DRAG_PREVIEW_CURVE_TOLERANCE` and `0.04` in the demo). Centralising the preview constant reduces
   but does not eliminate this; the demo's `0.04` should converge on the shared value.
7. **Warnings.** `session.setPins` appends a warning per fixed pin per call. A view that drives fixed
   pins from a loop would grow `session.warnings` without bound. The view must not silently filter
   them, but hosts need a documented rule: never drive fixed pins.

---

## 8. Out of scope

Animation (clips, keyframes, easing, playback, scrubbing, blending), pin groups and pose UI, camera or
viewport controls, pointer interaction and hit-testing, undo/history, baked transforms, video export,
worker-based solving, any change to mesh generation, solvers, reconstruction, or the rig format, and
any change to the editor's artboard data flow beyond D4.

---

## 9. References

- `packages/core/src/svg/reconstruct.ts:478` — `computeDeformedPathData` and the identity fast path.
- `packages/core/src/svg/export.ts:141,211` — non-rendered container rule.
- `packages/core/src/session/session.ts:483,514,662` — `setPinPosition`, `setPins`, `solve`.
- `packages/core/src/session/field.ts:163` — `createDeformationField`.
- `apps/animation-demo/src/artwork.ts:71,98` — `isRenderedRecord`, `pairRenderedPaths`.
- `apps/editor/src/state/editorState.ts:97,328,540,788` — ordinals, preview paths, timings, records.
- `apps/editor/src/import/mountArtwork.ts:13-50` — editor-specific nested mount.
- `README.md` "Package boundaries", "Commands"; `docs/technical-approach.md` §deformation field.
