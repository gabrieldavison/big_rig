# big_rig

`big_rig` is a locally runnable, browser-based **multi-layer static pose editor for SVG vector
artwork**. It builds shape-aware deformation meshes from each visible drawing, lets you place fixed
and movable pins per layer, pose layers independently, save one versioned project with every source
embedded, and export one combined vector SVG. A running editor can also be driven remotely through
a local HTTP/SSE bridge.

The supplied reference artwork is [`fixtures/ink-gesture.svg`](fixtures/ink-gesture.svg); a v3
project and combined posed export are included beside it.

## What it is and is not

**It is**

- a layered pose editor: import several SVGs as scene layers, select a layer, and pose it independently;
- a shape-aware warp: the rest mesh follows the outer silhouette (holes are covered by
  default), not its bounding box;
- configurable: new documents use the coarse outer cage (3.0-unit target edge); the legacy
  ink-with-holes cage (1.0 unit) stays selectable;
- one solver: ARAP owns deformation — there is no solver selection, no second solver, and no
  substitution path;
- whole layer by default: ARAP solves the whole layer mesh globally (Photopea-style), so the
  pose stays smooth and distant marks move with the drag; the Document → Solver advanced
  **Influence** select can switch ARAP to **Local radius** (auto `4 ×` target edge, with a smooth
  falloff band) to restrict the solve to the posed pins' region and keep the far side at rest;
- a project format: one artboard plus ordered embedded-source layers, saved as `big-rig` v3;
- remotely drivable: a local bridge moves pins/groups by delta or rest-relative offset and
  acknowledges after the solve and paint;
- a vector pipeline: export rewrites real `<path>` data and preserves groups, transforms,
  fill rules, compound paths, styles, unsupported content, and the root viewBox (expanded
  only when the pose would otherwise be cropped);
- a portable engine: `@big-rig/core` has no React or editor-state dependency and is used by
  both the editor and the simple-animation example;
- session-only stop-motion: the Animation inspector tab captures frames of whole-scene pin poses,
  previews the previous frame as an onion-skin ghost, plays them back at 1–60 fps (with an optional
  session-only Loop), and exports every frame as a numbered SVG inside one ZIP; moving a pin while
  a frame is selected writes that pin into every later frame (on by default, toggleable), and frames
  are never written to the project;
- deterministic: the same source, mesh options, pins, starting pose, and edit sequence produce the same geometry. A pointer-up that follows a live drag continues the preview with a small bounded budget; a commit with no continuation source (fresh load, reset, or a mesh change) runs the full convergence solve from rest. A warm-start pose survives pin-set and solver-option changes because it is just `x, y` per vertex, and full convergence still reaches the configured tolerance; a bare solver call with no warm start remains cold from rest. Export is **WYSIWYG**: it serializes exactly the visible pose, and a full-convergence refine is an explicit `session.solve({ converge: true })` call rather than a hidden export side effect.

**It is not**

- an animation tool with keyframes, easing, or video export — the Animation tab offers a
  session-only stop-motion frame list (capture, step, scrub, play, onion skin, ZIP frame export)
  and nothing is saved; the bridge remains the external real-time animation interface;
- a general-purpose SVG editor, illustration tool, or brush engine;
- automatic rigging or character recognition;
- a raster-to-vector converter — there is **no raster fallback**; temporary rasterization is
  only an internal meshing step;
- a cloud or collaborative product — everything runs locally;
- a deformer for text, images, filters, masks, or external resources. Those are preserved but
  left untouched, with warnings.

Implementation status: feature 001–009 are implemented. Feature 009 replaces the single-document
v2 rig with `big-rig` v3 projects, the Layers inspector, hidden-UI presentation mode, and the
local remote bridge. Historical acceptance evidence remains under the feature folders.

## Prerequisites

- **Node.js >= 22.12** (the repository was validated with Node 24.18.0 and npm 11.16.0).
- **npm** with the checked-in `package-lock.json` (workspaces are used; no separate package
  manager is configured).
- A modern desktop browser (Chrome, Safari, or Firefox) for the editor and simple-animation.
- For Playwright E2E only: the Chromium browser installed once with
  `npx playwright install chromium`.

## Install

```bash
# from the repository root
npm install
npx playwright install chromium   # one-time, only needed for npm run test:e2e
```

## Commands

Run all commands from the repository root.

| Command | What it does |
| --- | --- |
| `npm run dev:editor` | Start the editor with Vite at <http://localhost:24780>. |
| `npm run dev:bridge` | Start the local remote-control bridge at <http://127.0.0.1:4789>. |
| `npm run dev:simple-animation` | Start the simple-animation example with Vite at <http://localhost:4783>. |
| `npm run dev:live-coding` | Start the live-coding sketch IDE with Vite at <http://localhost:4784> (see [Live coding](apps/live-coding/README.md)). |
| `npm run build` | Build core (`tsc`), then the view package (`tsc`), then the editor, simple-animation, and live-coding (Vite). |
| `npm run typecheck` | TypeScript check for the root configs and every workspace. |
| `npm test` | Run Vitest unit, fixture, rig, and read-only visual tests. |
| `npm run test:e2e` | Run the editor Playwright project; starts the editor dev server (24780) and test bridge (24781). |
| `npm run test:e2e:editor` | Run only the editor Playwright project. |
| `npm run bench` | Run the Vitest benchmarks (real mesh generation, ARAP solves, preview, pose/reset, and view paint). |
| `node scripts/remote-demo.mjs` | Drive a short animation through the bridge (see [Remote control](#remote-control)). |

Notes:

- The dev servers use strict ports **24780** (editor), **4783** (simple-animation), **4784**
  (live-coding), and **4789** (bridge). Playwright starts the editor and a test bridge on port
  **24781**. Set `BIG_RIG_EDITOR_PORT` or `BIG_RIG_BRIDGE_TEST_PORT` to override test ports.
- `npm test` is read-only by default. M3 visual evidence can be regenerated explicitly with
  `M3_WRITE_EVIDENCE=1` (see the M3 review); ordinary test runs do not rewrite evidence.
- Playwright needs its Chromium download once per environment; browser installation is not
  stored in the repository.

## Quick start

```bash
npm install
npm run dev:editor
```

1. Open <http://localhost:24780>. The empty editor shows **Open SVG…**, **Load Project…**, and
   “or drop an .svg file anywhere”.
2. Choose **Open SVG…**, the header **Add layer…**, or drag an SVG onto the canvas. The first
   import defines the project artboard; later imports are contain-fitted and centered as new
   layers.
3. Select a layer in the **Layers** inspector tab. Double-click its artwork to add pins, drag pins
   to pose it, and use the Pins/Document tabs for pin, group, mesh, and solver editing. Only the
   active layer's pins and mesh are interactive; every visible layer renders.
4. Use **Save Project** for one `big-rig` v3 JSON with every layer source embedded. Use
   **Export SVG** for one combined vector document with a placement group per visible layer.
5. To reopen a saved project, choose **Load Project…** and select one `.rig.json` file. There is no
   separate SVG selection, hash confirmation, or save-time options flow.

To open the included example:

1. Choose **Load Project…** and select `fixtures/ink-gesture.rig.json`.
2. The embedded source, mesh, six pins, groups, solver settings, and saved pose are restored.
   The whole-layer ARAP solve reports `arap-inverted-triangles`; exporting reproduces
   [`fixtures/ink-gesture.posed.svg`](fixtures/ink-gesture.posed.svg).

For a minimal animation example, run `npm run dev:simple-animation` and open
<http://localhost:4783>. It loads two v3 projects, mounts every visible layer in its own placement
group, and animates named groups; see [`apps/simple-animation/README.md`](apps/simple-animation/README.md).

## Editor workflow

1. **Shell** — the header shows the project name, layer count, `Clean`/`Unsaved` state, and
   project commands (**Add layer…**, **Load Project…**, **Save Project**, **Export SVG**). The
   artboard has a floating toolbar (**Undo**, **Redo**, **Reset Pose**, **Mesh**, **Fit**,
   **100%**, **Help**, **Hide editor UI**). The inspector has **Pins**, **Layers**,
   **Document**, and **Animation** tabs and can be collapsed/restored; its state is not persisted.
2. **Layers** — importing adds a layer; the first import defines the artboard. The Layers tab lists
   rows top-first with visibility, active selection, inline rename, placement `x`/`y`/`scale`,
   up/down reorder, delete (with confirmation), and **Add layer…**. Structural layer changes
   (import, rename, visibility, placement, reorder, delete) clear undo/redo. Removing the last layer
   returns to the empty project.
3. **Pins and groups** — operations are scoped to the active layer. Double-click the active
   artwork to add a pin; inline rename, fixed/strength/position fields, multi-selection, marquee,
   group membership, and group deletion behave as before. Group names are runtime addresses within
   that layer. See the Pins tab and [UI guidelines](docs/ui-guidelines.md).
4. **Document** — the Document tab shows the active layer's artwork, mesh, solver, and warnings.
   Cage, mesh density/dilation, and solver settings are edited here; stored projects keep their
   concrete recorded values. The canvas mesh toggle controls the active layer's overlay.
5. **Pose** — drag movable pins on the active layer. The artwork deforms live from the immutable
   rest mesh; ARAP solves the whole artwork mesh of that layer by default. A folded finite result is
   warned (`arap-inverted-triangles`); a non-finite result throws a `SolveError` instead of
   rendering NaN. Arrow keys nudge selected pins; `Escape` cancels a marquee/drag or clears the
   selection.
6. **Animation** — the Animation tab captures the whole scene's pin poses as frames (session-only;
   never saved). Add, duplicate, delete, step, and scrub frames; play/pause at 1–60 fps, with a
   session-only **Loop** checkbox that wraps playback from the last frame back to the first when
   enabled (playback stops at the last frame when off); the previous frame renders as a faint
   onion-skin ghost behind the artwork. **Export Frames…** writes `frame-001.svg` … into one
   `<project-base>-frames.zip`. Applying a frame is a full convergence solve, so playback and export
   reproduce the captured pose deterministically. Press `K` to add a frame, and `[` / `]` to step to
   the previous or next frame.
7. **Hidden UI** — press `H` or the toolbar hide button to hide the header, inspector, status bar,
   toolbar, pins, and mesh, leaving only the artwork and a floating **Show UI** button. `H` or the
   button restores the UI. Pan/zoom remain active; pin editing and marquee are disabled. Hidden mode
   is local-only and never saved.
8. **Save, load, export** — **Save Project** writes `<project-base>.rig.json` with every layer
   embedded and marks the project clean. **Load Project…** accepts exactly one v3 project JSON and
   leaves the current project untouched on failure. **Export SVG** writes the combined visible-layer
   document; hidden layers are excluded by default. See [Rig format](docs/rig-format.md).
9. **Diagnostics and help** — the status bar shows the active layer, layer count, active pin count,
   bridge state, zoom, solver, dirty state, warnings, and a Details popover. A warnings badge opens
   the Document tab. Press `?` or use **Help** for shortcuts.

Cage, mesh density/dilation, and solver settings live in **Document**; advanced sections start
collapsed. Fresh imports derive scale-aware defaults, while stored projects keep the concrete
values recorded with their meshes. Structural layer operations clear history; pin/mesh/solver edits
remain undoable per layer. The layout targets 1440px and supports down to 1024px without horizontal
overflow; widths under 1024px are not a supported layout.

## Remote control

Start the bridge and open the editor connected to it:

```bash
npm run dev:bridge
# then open http://localhost:24780/?bridge=http://127.0.0.1:4789
```

`?bridge=off` disables the connection. The editor shows `Bridge: off|connecting|connected|error`
in the status bar and pushes project state to the bridge. For a browser-based way to drive the
editor, run `npm run dev:live-coding` and write a sketch that sends commands through the same bridge
(see [Live coding](apps/live-coding/README.md)).

Commands move pins/groups on a layer. `translate` uses current positions; `setOffset` uses rest
positions and is drift-free. `reset` resets a layer; `selectLayer` changes the batch target for
later commands. `wait:false` returns immediately; `converge:true` requests a full solve instead of
the default interactive ARAP step. Every batch is announced over SSE and acknowledged after the
solve and paint. Remote edits never create undo history or set the project dirty.

```json
POST /commands
{
  "wait": true,
  "converge": false,
  "commands": [
    { "op": "translate", "layer": "ink-gesture", "pins": ["Right Hand"], "by": { "dx": 4, "dy": -2 } }
  ]
}
```

```json
{
  "ok": true,
  "seq": 12,
  "results": [
    { "op": "translate", "layer": "layer-1",
      "moved": [{ "layer": "layer-1", "pin": "Right Hand", "x": 61.333, "y": 5.833 }],
      "skipped": [] }
  ]
}
```

`GET /health` reports connection/queue state; `GET /state` returns the last editor snapshot;
`POST /state` is an editor push. Stable errors include `invalid-json`, `invalid-batch`,
`invalid-state`, `batch-too-large`, `editor-not-connected`, `ack-timeout`, `method-not-allowed`,
and `not-found`.

Drive a short demo with:

```bash
node scripts/remote-demo.mjs --frames 20
```

The demo polls `/health`, selects a layer/target from `/state`, sends rest-relative frames, verifies
acknowledged positions, finishes at rest, and prints latency statistics. It exits non-zero with a
connection hint if no editor is connected.

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Temporary pan | Hold `Space` while dragging |
| Add pin | Double-click artwork |
| Toggle pin in multi-selection | `Shift` + click a pin |
| Marquee multi-selection | `Shift` + drag on empty canvas |
| Select focused pin | `Enter` / `Space` |
| Rename selected pin | `F2` (exactly one pin selected) |
| Nudge selected pins | Arrow keys (`1` viewBox unit) |
| Nudge ×5 | `Shift` + Arrow keys |
| Delete selected pin | `Delete` / `Backspace` |
| Lock / unlock selected pin | `L` |
| Toggle mesh overlay | `M` |
| Hide / show editor UI | `H` |
| Hide / show editor UI | `H` |
| Undo | `Cmd/Ctrl+Z` |
| Redo | `Cmd/Ctrl+Shift+Z` |
| Reset pose | `Cmd/Ctrl+Shift+R` |
| Pan viewport | Middle-drag, right-drag, or two-finger scroll |
| Fit artwork | `0` or `Cmd/Ctrl+0` |
| Zoom in / out | `+`/`=` / `-`/`_` |
| Cancel drag / clear selection | `Escape` |
| Keyboard-shortcut help | `?` |

Shortcuts are supplementary and are listed in the **Help** dialog, not permanently in the shell.
Selection lives on the canvas: there is no pin row list, but native `Tab` navigation still
reaches each pin, then the tab list, inspector fields, and dialogs without interception.
`Enter`/`Space` selects the focused pin (`Shift`+`Enter`/`Space` toggles), `Shift`+click toggles a
pin in the selection, and `Shift`+drag on empty canvas draws a marquee. Double-click the artwork
to add a pin; double-clicking an existing pin selects it without adding another. Pan by holding
`Space` and left-dragging, with a middle-drag, with a right-drag, or with two-finger scroll; the
artboard suppresses its context menu so a right-drag is never interrupted.
Focus is never wrapped or trapped, and the inline rename field is never hijacked. Global shortcuts are suppressed while typing in an input, textarea, select, or contenteditable
element, and while a dialog or popover is open. `H` is suppressed in those cases too. Over the artboard, holding `Space` and left-dragging,
a middle-drag, a right-drag, or two-finger scroll pans the canvas, while pinch or Ctrl/Cmd+wheel
zooms around the pointer. The canvas toolbar also provides Fit/100% controls.

## Repository layout

```text
big_rig/
├── packages/core/          # @big-rig/core: framework-independent, deterministic engine
├── packages/view/          # @big-rig/view: browser mount/paint render layer
├── apps/editor/            # @big-rig/editor: React + Vite document-first editor
├── apps/simple-animation/  # @big-rig/simple-animation: minimal vanilla TS + Vite example
├── apps/live-coding/       # @big-rig/live-coding: CodeMirror sketch IDE driving the bridge
├── fixtures/               # source SVGs, v3 projects, combined posed export, fixture README
├── docs/                   # technical approach, rig format, UI guidelines
├── scripts/                # fixture generator, bridge, remote demo, bridge tests
├── md/features/            # planning artifacts, task backlog, review gates
├── package.json            # npm-workspaces scripts and root dev dependencies
├── playwright.config.ts    # editor E2E project and web server
└── vitest.config.ts        # unit/visual test configuration
```

Package boundaries:

- **`packages/core`** — no React, no editor state, no DOM globals. It parses and sanitizes SVG,
  builds meshes, solves poses, maps the deformation field, reconstructs paths, exports SVG, and
  validates/serializes projects. It is usable from Node tests, the editor, and the runtime. Browser
  APIs are used only behind documented boundaries (hashing uses standard `TextEncoder` +
  Web Crypto).
- **`packages/view`** — the browser render layer and the only workspace package with DOM libs,
  DOMPurify, and a mount lifecycle. It mounts a session's sanitized SVG once, pairs path
  records, and patches only `d`; it owns no mesh, solver, or deformation logic.
- **`apps/editor`** — owns the UI, viewport/camera, selection, history, file I/O, and the
  session-only animation timeline; it uses `fflate` to ZIP exported frame SVGs. It uses the
  shared view sanitizer and artwork-path policy, but keeps its own nested mount, working viewBox,
  ordinal map, and React paint. Editor-only state (zoom/pan, selection, mesh visibility, animation
  frames) is not serialized into projects.
- **`apps/simple-animation`** — a minimal vanilla TypeScript/Vite consumer that loads two v3
  projects, mounts every visible layer through `@big-rig/view` inside a placement group, and
  animates named groups. It reimplements no mesh, solver, or export logic.
- **`apps/live-coding`** — a vanilla TypeScript/Vite + CodeMirror sketch IDE and pure bridge HTTP
  client. It sends the four remote ops to a running editor; it imports no `@big-rig/*` package,
  keeps no local render engine, and duplicates its small wire-type/client layer.
- **`fixtures`** — canonical source artwork plus generated v3 projects and a combined posed SVG.
  They are generated through the public core pipeline, not hand-authored; see
  [`fixtures/README.md`](fixtures/README.md).

## Documentation

- [Technical approach](docs/technical-approach.md) — mesh pipeline, the ARAP solver, the
  deformation field, adaptive Bézier reconstruction, coordinate conventions, measured
  performance, limitations, and future work.
- [Project format](docs/rig-format.md) — `big-rig` v3 schema, artboard/layers/placement,
  embedded sources, validation, combined export, public API, and versioning policy.
- [UI guidelines](docs/ui-guidelines.md) — the implemented UI contract: project shell, tokens and
  controls, layer/pin states, keyboard map, Pins/Layers/Document inspector, hidden UI, bridge
  status, save/load/export/help, feedback and recovery, accessibility, and non-goals.
- [View layer](packages/view/README.md) — the public render API, invariants, solve modes and
  tolerance policy, artwork-path rule, warnings, and lifecycle.
- [Fixture guide](fixtures/README.md) — v3 project pins/groups, generation, and loading.
- [Simple animation](apps/simple-animation/README.md) — a minimal `requestAnimationFrame`
  animation example driving the view render API.
- [Live coding](apps/live-coding/README.md) — the CodeMirror sketch IDE, its `draw(t)`/builder API,
  and how it drives the editor through the remote bridge.

Planning and review artifacts:

- [Plan](md/features/001_initial_implementation/plan.md)
- [Investigation](md/features/001_initial_implementation/investigation.md)
- [Task backlog and status](md/features/001_initial_implementation/tasks/entry.md)
- [M2 review — pins, deformation, solver decision](md/features/001_initial_implementation/reviews/m2-review.md)
- [M3 review — vector deformation and export](md/features/001_initial_implementation/reviews/m3-review.md)
- [M4 review — rig persistence and history](md/features/001_initial_implementation/reviews/m4-review.md)
- [Final acceptance report](md/features/001_initial_implementation/acceptance.md)

## Known limitations

These are documented in detail in the technical approach and reviews:

- **Thin bridges and ARAP inversion.** On the 82-unit reference fixture the 0.5-unit dilation
  floor joins the ink into one deformable component, and the outer cage reduces slivers (2
  sub-5° triangles versus 173 in the ink cage); large documents get a larger, scale-derived
  dilation instead of the 0.5 floor. Thin regions can still invert under ARAP on aggressive
  poses; the solver keeps
  that finite folded ARAP result and surfaces `arap-inverted-triangles`. The committed example
  pose is the documented case: 5 inverted triangles under the default whole-layer solve.
  Non-finite output is never rendered as geometry — it throws a `SolveError`
  (`non-finite-solve`), which the editor shows as a status message.
- **Solver memory ceiling.** The direct sparse Cholesky solve is the only linear solver; it has a
  documented band-memory budget (`SPARSE_CHOLESKY_MAX_BAND_VALUES = 4_194_304` values, ~32 MB)
  and no iterative fallback. A rest mesh whose reduced system would exceed that budget raises a
  `SolveError` (`linear-system-too-large`); rebuild the mesh at a coarser Target edge length (or
  lower the mesh density) to solve it. Fresh imports are additionally protected by a conservative
  12,000-vertex auto-coarsening guard, but that guard is a gross safety net, not a feasibility
  proof: a mesh under the vertex budget can still produce a system the band-memory ceiling
  rejects, so `linear-system-too-large` remains possible and authoritative. The editor surfaces
  the failure as `solver-failed` and
  keeps the previous pose instead of throwing out of the event handler.
- **Whole-layer ARAP is global by default.** "Whole layer" means the whole artwork mesh of one
  scene layer, not the project layer list. It is the Photopea-style default: it avoids the local
  region freeze and spikes, but distant marks within that layer move with the pose (measured mean 9.324
  units, 46.62% of a one-pin 20-unit drag, versus exactly 0 in local mode). Select
  **Local radius** to opt into the region-restricted solve; it is never substituted silently.
- **Bézier growth.** Adaptive reconstruction increases segment count and file size (measured
  ~1.56× segments / ~2.65× bytes on the current-default review pose). Drag-time editor previews
  and animation playback intentionally use a looser tolerance (`0.05`) than export (`0.01`).
- **Unsupported content is preserved, not deformed.** Text, images, filters, masks, clip paths,
  `<use>`, and `foreignObject` content are left untouched and warned about. Definition/reference
  paths (clip/mask/filter/use) are not deformed.
- **Transforms and coordinate edge cases.** Nested SVG/group CTMs are handled and tested, but a
  root-level `transform` or root-level CSS geometry is not applied to the overlay. Percentage and
  font-relative lengths are unresolved headlessly. Rigs saved from a derived working viewBox can
  regenerate differently on a later remesh.
- **Outside-mesh mapping.** Points outside the mesh take the nearest-point mapping, which is
  continuous but not smooth (it folds at the mesh boundary). That nearest mapping is the only
  outside-mesh behaviour, and posed clicks outside the deformed mesh are rejected rather than
  extrapolated.
- **No built-in animation timeline.** Static poses only. Named poses exist in the layer schema but
  have no editor UI. The bridge is the remote animation interface; the core engine has no timeline
  or playback API.
- **Remote commands are motion-only.** `translate`, `setOffset`, `reset`, and `selectLayer` are the
  only remote operations; layer structure and UI toggles stay local.
- **Structural layer operations clear history.** Import, rename, visibility, placement, reorder,
  and delete are not undoable; pin/mesh/solver edits are per-layer undoable.
- **Stop-motion animation is session-only.** Frames, the active frame, playback rate, the loop
  setting, and playback state live in editor memory, are not written to `.rig.json`, and are cleared
  on reload. Frame
  application adds no undo entry, and there is no video, GIF, or sprite-sheet export.
- **Hidden mode hides errors.** The error banner lives in the header, so while the UI is hidden
  errors are still recorded in state but not visible until the UI is restored.
- **No v2 migration.** v1/v2 rigs are rejected with an actionable version error; re-save them with
  the current editor. There is no separate rig+SVG companion workflow.
- **Bundle size.** The editor and simple-animation bundles include core, Zod, and DOMPurify
  (through `@big-rig/view`) and trigger Vite's >500 kB chunk warning; no code-splitting
  optimization is included.
- **Editor layout width.** The editor targets desktop widths: 1440px is the review size and
  1024px is the narrow supported size. Widths **under 1024px are not a supported layout** — the
  1024px rules continue to apply, but no smaller layout is claimed or tested.

Verification that was **not** performed: physical human live-drag review, opening an export in a
third-party vector editor, a formal WCAG audit, or a screen-reader session. Accessibility was
checked with automated Playwright coverage, a headless keyboard pass, focus/geometry
measurements, and contrast spot checks, so it is not formally certified. The reviews are
headless (Chromium and/or resvg); see the M2/M3/M4 documents for the exact evidence and
remaining uncertainty.
