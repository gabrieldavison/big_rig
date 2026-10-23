# big_rig

`big_rig` is a locally runnable, browser-based **static pose editor for SVG vector artwork**.
It builds a shape-aware deformation mesh from the visible drawing, lets you place fixed and
movable pins, pose the artwork with live feedback, and exports genuine vector SVG. A saved,
versioned rig can be reloaded in the editor or driven from a separate runtime page through the
same framework-independent core.

The supplied reference artwork is [`fixtures/ink-gesture.svg`](fixtures/ink-gesture.svg); a
saved rig and posed export are included beside it.

## What it is and is not

**It is**

- a pose editor: move pins to produce one static, editable SVG pose;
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
- a vector pipeline: export rewrites real `<path>` data and preserves groups, transforms,
  fill rules, compound paths, styles, unsupported content, and the root viewBox (expanded
  only when the pose would otherwise be cropped);
- a portable engine: `@big-rig/core` has no React or editor-state dependency and is used by
  both the editor and the runtime example;
- deterministic: the same source, mesh options, pins, starting pose, and edit sequence produce the same geometry. A pointer-up that follows a live drag continues the preview with a small bounded budget; a commit with no continuation source (fresh load, reset, or a mesh change) runs the full convergence solve from rest. A warm-start pose survives pin-set and solver-option changes because it is just `x, y` per vertex, and full convergence still reaches the configured tolerance; a bare solver call with no warm start remains cold from rest. Export is **WYSIWYG**: it serializes exactly the visible pose, and a full-convergence refine is an explicit `session.solve({ converge: true })` call rather than a hidden export side effect.

**It is not**

- an animation tool — there are no timelines, keyframes, playback, or video export;
- a general-purpose SVG editor, illustration tool, or brush engine;
- automatic rigging or character recognition;
- a raster-to-vector converter — there is **no raster fallback**; temporary rasterization is
  only an internal meshing step;
- a cloud or collaborative product — everything runs locally;
- a deformer for text, images, filters, masks, or external resources. Those are preserved but
  left untouched, with warnings.

Implementation status: milestones 1–5 and the final acceptance pass (task 24) are complete.
The verdict is **pass with documented caveats** (see the
[acceptance report](md/features/001_initial_implementation/acceptance.md)); human live visual
review and a formal accessibility audit remain unverified (see
[Known limitations](#known-limitations)).

## Prerequisites

- **Node.js >= 22.12** (the repository was validated with Node 24.18.0 and npm 11.16.0).
- **npm** with the checked-in `package-lock.json` (workspaces are used; no separate package
  manager is configured).
- A modern desktop browser (Chrome, Safari, or Firefox) for the editor and runtime.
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
| `npm run dev:runtime` | Start the portable runtime example at <http://localhost:4781>. |
| `npm run dev:animation` | Start the standalone animation demo at <http://localhost:4782>. |
| `npm run build` | Build core (`tsc`), then the view package (`tsc`), then the editor, runtime example, and animation demo (Vite). |
| `npm run typecheck` | TypeScript check for the root configs and every workspace. |
| `npm test` | Run Vitest unit, fixture, rig, and read-only visual tests. |
| `npm run test:e2e` | Run all Playwright projects; starts all three dev servers (ports 24780/4781/4782). |
| `npm run test:e2e:editor` | Run only the editor Playwright project. |
| `npm run test:e2e:runtime` | Run only the runtime-example Playwright project. |
| `npm run bench` | Run the Vitest benchmarks (real mesh generation, ARAP solves, preview, pose/reset, and view paint). |

Notes:

- The dev servers use strict ports **24780** (editor), **4781** (runtime example), and **4782**
  (animation demo). Playwright starts the editor, runtime, and animation servers automatically;
  a normal `npm run dev:editor`, `npm run dev:runtime`, or `npm run dev:animation` is enough for
  manual use. Set `BIG_RIG_EDITOR_PORT` to override the editor port (for example to run two
  checkouts at the same time).
- `npm test` is read-only by default. M3 visual evidence can be regenerated explicitly with
  `M3_WRITE_EVIDENCE=1` (see the M3 review); ordinary test runs do not rewrite evidence.
- Playwright needs its Chromium download once per environment; browser installation is not
  stored in the repository.

## Quick start

```bash
npm install
npm run dev:editor
```

1. Open <http://localhost:24780>. The empty editor shows **Open SVG…** (primary), **Load Rig…**,
   and “or drop an .svg file anywhere”; the status bar is a compact one-line readout.
2. Choose **Open SVG…** (or the header **Import…**, or drag the file anywhere) and pick
   `fixtures/ink-gesture.svg`.
3. The artwork is sanitized, parsed, meshed, and rendered. The status bar shows a short status
   message, zoom, pin count, solver, and `Clean`/`Unsaved`; the **Details** popover holds the
   source hash, mesh counts, dilation, solver timings, and warning count.
4. Choose **Add Pin** (or press `P`) and click the artwork; Add Pin stays active for repeated
   placement. Switch to **Select** (`V`) and drag pins; press `Space` or use **Pan** to move the
   view. Use **Reset Pose** to return every pin to rest.
5. Choose **Export SVG** for a deformed vector file, or **Save Rig** for a `big-rig` v1 JSON
   file. The caret beside Save Rig opens **save options** with `Embed source`.

To open the included example pose instead:

1. Choose **Load Rig…**.
2. Select `fixtures/ink-gesture.rig.json` **and** `fixtures/ink-gesture.svg` (paired mode).
3. The saved mesh, six pins, solver settings, and pose are restored. Exporting reproduces
   [`fixtures/ink-gesture.posed.svg`](fixtures/ink-gesture.posed.svg) byte-for-byte. The pose is
   the real default behaviour rather than a warning-free demo: the whole-layer ARAP solve folds 5
   triangles and surfaces `arap-inverted-triangles`, and the posed export visibly shows the fold.

For the runtime proof, run `npm run dev:runtime` and open <http://localhost:4781>. It loads the
same paired fixtures and exposes `window.bigRig.setPin`, `setPins`, `reset`, and `exportSVG`;
see [`apps/runtime-example/README.md`](apps/runtime-example/README.md).

For an animation example, run `npm run dev:animation` and open <http://localhost:4782>. It mounts
the artwork once through `@big-rig/view`, then adds a keyframe timeline on top of the unchanged
core engine: pin offsets are interpolated, passed to `session.setPins()`/`session.solve()`, and
written back by `view.paint()` as path-only `d` updates. Each frame runs the non-interactive
solve from the changed pins: continuous playback may take the bounded continuation, while an
initial render, a paused render, a scrub/seek, a restart, or a clip change converges (or resets
the warm start) so the pose is a function of time alone. Playback paints at the shared preview
tolerance (`0.05`) and paused frames use the export tolerance (`0.01`). The demo also scrubs,
loops, changes speed, shows the pin overlay, and exports the current frame as SVG; see
[`apps/animation-demo/README.md`](apps/animation-demo/README.md).

## Editor workflow

1. **Shell** — the header holds the document name, `Clean`/`Unsaved` state, and the file
   commands (**Import…**, **Load Rig…**, **Save Rig** with a save-options caret, **Export
   SVG**). A 64px tool rail runs down the left (**Select**, **Add Pin**, **Pan**, **Help**),
   the artboard is the main region with a floating canvas toolbar (**Undo**, **Redo**,
   **Reset Pose**, **Mesh**, **Fit**, **100%**), and the docked inspector has `Pins` and
   `Document` tabs. The inspector can be collapsed from its tab header and restored with the
   floating **Inspector** button; its state is not persisted.
2. **Import** — use **Import…**, the empty state's **Open SVG…**, or drag-and-drop anywhere.
   Import runs core sanitization, path parsing, working-viewBox resolution, mesh generation,
   and a DOMPurify second boundary before mounting. Unsafe content is stripped; unsupported
   safe content is preserved and warns.
3. **Pins** — Add pins by clicking the artwork. A pin is inserted into the rest mesh at the
   inverse-mapped rest position, so constraints are exact and a posed click does not jump.
   The `Pins` tab shows the pin count and edits the selected pin: inline rename (double-click,
   `F2`, or **Rename**; `Enter`/blur commits, `Escape` reverts, empty names are rejected),
   **Fixed (locked at rest)**, a strength slider with a synchronized numeric value (`0–1`),
   numeric **Position X/Y** for movable pins, a rest readout, and **Delete Pin**. Select pins on
   the canvas: click selects one, `Shift`/`Ctrl`/`Cmd`+click toggles pins, and `Shift`+drag on
   empty canvas draws a marquee that adds every pin inside it. With several selected the Pins tab
   shows `N pins selected` instead of single-pin fields.
4. **Document tab** — **Artwork** (file, path count, working viewBox, source-space note),
   **Mesh** (vertices, triangles, Cage, dilation/density, last rebuild, advanced settings),
   **Solver** (advanced settings, disabled while rebuilding), and **Warnings** (severity, code,
   message, per-warning **Dismiss**). The **Cage** select rebuilds the mesh and reinserts pins;
   switching cage also restores that mode's default target edge (`Outer silhouette` 3.0 units,
   `Ink with holes` 1.0 unit), so a custom density is discarded by the switch. If a pin cannot be
   reinserted the rebuild aborts and the previous mesh and pins are kept. The mesh-overlay toggle
   lives on the canvas toolbar.
5. **Pose** — Drag movable pins. Dragging any selected pin moves the whole selected group by the
   same delta (fixed pins are skipped) as one undo step. The artwork deforms live from the
   immutable rest mesh; ARAP solves the whole layer globally by default, so the pose stays
   internally consistent while distant marks move, or the opt-in local radius mode when selected
   keeps the far side at rest. A folded finite ARAP result is kept and warned
   (`arap-inverted-triangles`); a non-finite result throws a `SolveError` instead of rendering a
   NaN pose. The status bar shows the live X/Y readout
   on wide layouts. Fixed pins stay at rest and cannot be dragged. Arrow keys nudge every
   selected movable pin by 1 unit, `Shift`+arrows by 5; `Escape` cancels a marquee or drag
   (restoring the drag-start pose) or clears the selection.
6. **Delete and recover** — `Delete`/`Backspace` or **Delete Pin** removes the pin and shows an
   undo toast with the pin name. Any other edit or a document replacement dismisses the toast
   so **Undo** can never revert the wrong action; toolbar **Undo** remains available.
7. **Reset** — **Reset Pose** (or `Cmd/Ctrl+Shift+R`) returns every pin to its rest position
   and restores the original path data exactly.
8. **Export / Save / Load** — **Export SVG** writes a structure-preserving vector document
   (identity pose returns the sanitized source unchanged). **Save Rig** downloads
   `<source-base>.rig.json`; paired source is the default, and **Embed source** in the
   save-options popover stores the canonical sanitized SVG inside the rig. **Load Rig…** accepts
   a rig JSON plus its SVG, or an embedded-only rig. A source-hash mismatch warns and requires
   confirmation; invalid rigs leave the current document untouched.
9. **Diagnostics** — the status bar shows only the essentials. **Details** opens a non-modal
   popover with document, mesh, solver, selected-pin, warnings-count, and About readouts
   (`Escape`, outside click, or the trigger closes it). A warnings badge appears only when
   warnings exist; activating it opens the Document tab and focuses the warnings list.
10. **Help** — press `?` or use the rail's **Help** button for the grouped shortcut dialog.

Cage, mesh density/dilation, and solver settings live in the **Document** tab; advanced sections
are collapsed by default. A fresh import uses the outer cage at 3.0 units, ARAP, and the
whole-layer influence default; the committed example rig keeps its stored ink cage, 1.0-unit
density, whole-layer default provenance, and the default ARAP options. Switching
cage re-defaults the target edge to the new mode's value (outer 3.0 / ink 1.0), replacing any
custom density. Undo/redo covers pin, mesh, and solver edits; loads start a fresh history.
The layout is reviewed at 1440px and supports down to 1024px with no horizontal overflow;
widths under 1024px are not a supported layout (see [Known limitations](#known-limitations)).

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Select tool | `V` |
| Add Pin tool (sticky) | `P` |
| Pan tool | `H` |
| Temporary pan | `Space` (hold, outside text fields and buttons) |
| Toggle pin in multi-selection | `Shift`/`Ctrl`/`Cmd` + click a pin |
| Marquee multi-selection | `Shift` + drag on empty canvas (Select tool) |
| Select focused pin | `Enter` / `Space` |
| Rename selected pin | `F2` (exactly one pin selected) |
| Nudge selected pins | Arrow keys (`1` viewBox unit) |
| Nudge ×5 | `Shift` + Arrow keys |
| Delete selected pin | `Delete` / `Backspace` |
| Lock / unlock selected pin | `L` |
| Toggle mesh overlay | `M` |
| Undo | `Cmd/Ctrl+Z` |
| Redo | `Cmd/Ctrl+Shift+Z` |
| Reset pose | `Cmd/Ctrl+Shift+R` |
| Fit artwork | `0` or `Cmd/Ctrl+0` |
| Zoom in / out | `+`/`=` / `-`/`_` |
| Cancel drag / clear selection / exit tool | `Escape` |
| Keyboard-shortcut help | `?` |

Shortcuts are supplementary and are listed in the **Help** dialog, not permanently in the shell.
Selection lives on the canvas: there is no pin row list, but native `Tab` navigation still
reaches each pin, then the tab list, inspector fields, and dialogs without interception.
`Enter`/`Space` selects the focused pin, `Shift`/`Ctrl`/`Cmd`+click toggles a pin in the
selection, and `Shift`+drag on empty canvas with the Select tool draws a marquee.
Focus is never wrapped or trapped, and the inline rename field is never hijacked. Global
shortcuts are suppressed while typing in an input, textarea, select, or contenteditable element,
and while a dialog or popover is open. Two-finger scroll pans the canvas and pinch or
Ctrl/Cmd+wheel zooms around the pointer; the canvas toolbar also provides Fit/100% controls.

## Repository layout

```text
big_rig/
├── packages/core/          # @big-rig/core: framework-independent, deterministic engine
├── packages/view/          # @big-rig/view: browser mount/paint render layer
├── apps/editor/            # @big-rig/editor: React + Vite document-first editor
├── apps/runtime-example/   # @big-rig/runtime-example: vanilla TS + Vite runtime proof
├── apps/animation-demo/    # @big-rig/animation-demo: keyframe timeline on top of core
├── fixtures/               # source SVG, saved rig, posed export, fixture README
├── docs/                   # technical approach, rig format, UI guidelines
├── scripts/                # deterministic example-fixture generator
├── md/features/            # planning artifacts, task backlog, review gates
├── package.json            # npm-workspaces scripts and root dev dependencies
├── playwright.config.ts    # editor, runtime, animation E2E projects and web servers
└── vitest.config.ts        # unit/visual test configuration
```

Package boundaries:

- **`packages/core`** — no React, no editor state, no DOM globals. It parses and sanitizes SVG,
  builds meshes, solves poses, maps the deformation field, reconstructs paths, exports SVG, and
  validates/serializes rigs. It is usable from Node tests, the editor, and the runtime. Browser
  APIs are used only behind documented boundaries (hashing uses standard `TextEncoder` +
  Web Crypto).
- **`packages/view`** — the browser render layer and the only workspace package with DOM libs,
  DOMPurify, and a mount lifecycle. It mounts a session's sanitized SVG once, pairs path
  records, and patches only `d`; it owns no mesh, solver, or deformation logic.
- **`apps/editor`** — owns the UI, viewport/camera, selection, history, and file I/O. It uses the
  shared view sanitizer and artwork-path policy, but keeps its own nested mount, working viewBox,
  ordinal map, and React paint. Editor-only state (zoom/pan, selection, mesh visibility) is not
  serialized into rigs.
- **`apps/runtime-example`** — a minimal vanilla TypeScript consumer that loads the included
  rig, mounts it once through `@big-rig/view`, renders a full solve, and exposes the typed
  `window.bigRig` API. It reimplements no mesh, solver, or export logic.
- **`apps/animation-demo`** — a standalone vanilla TypeScript timeline demo. It mounts once
  through `@big-rig/view`, owns keyframes, easing, playback, and scrubbing, and paints path-only
  `d` updates; all deformation and export still go through `@big-rig/core`.
- **`fixtures`** — canonical source artwork plus generated paired rig and posed SVG. They are
  generated through the public core pipeline, not hand-authored; see
  [`fixtures/README.md`](fixtures/README.md).

## Documentation

- [Technical approach](docs/technical-approach.md) — mesh pipeline, the ARAP solver, the
  deformation field, adaptive Bézier reconstruction, coordinate conventions, measured
  performance, limitations, and future work.
- [Rig format](docs/rig-format.md) — `big-rig` v1 schema, source hashing, paired vs embedded
  source, validation/migration, public loading API, and versioning policy.
- [UI guidelines](docs/ui-guidelines.md) — the implemented UI contract: document-first shell,
  tokens and controls, tools and pin states, keyboard map, Pins/Document inspector,
  status/Details/warnings, save/load/export/help, feedback and recovery, accessibility, and
  non-goals.
- [View layer](packages/view/README.md) — the public render API, invariants, solve modes and
  tolerance policy, artwork-path rule, warnings, and lifecycle.
- [Fixture guide](fixtures/README.md) — example rig pins, generation, and loading.
- [Runtime example](apps/runtime-example/README.md) — the portable `window.bigRig` API.
- [Animation demo](apps/animation-demo/README.md) — a keyframe timeline, path-only rendering,
  and what the engine does and does not provide for animation.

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

- **Thin bridges and ARAP inversion.** The default 0.5-unit dilation joins the fixture into one
  deformable component, and the outer cage reduces slivers (2 sub-5° triangles versus 173 in
  the ink cage). Thin regions can still invert under ARAP on aggressive poses; the solver keeps
  that finite folded ARAP result and surfaces `arap-inverted-triangles`. The committed example
  pose is the documented case: 5 inverted triangles under the default whole-layer solve.
  Non-finite output is never rendered as geometry — it throws a `SolveError`
  (`non-finite-solve`), which the editor shows as a status message.
- **Solver memory ceiling.** The direct sparse Cholesky solve is the only linear solver; it has a
  documented band-memory budget (`SPARSE_CHOLESKY_MAX_BAND_VALUES = 4_194_304` values, ~32 MB)
  and no iterative fallback. A rest mesh whose reduced system would exceed that budget raises a
  `SolveError` (`linear-system-too-large`); rebuild the mesh at a coarser Target edge length (or
  lower the mesh density) to solve it. The editor surfaces the failure as `solver-failed` and
  keeps the previous pose instead of throwing out of the event handler.
- **Whole-layer ARAP is global by default.** Whole layer is the Photopea-style default: it avoids
  the local region freeze and spikes, but distant marks move with the pose (measured mean 9.324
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
- **No built-in animation.** Static poses only. Named poses exist in the rig schema but have
  no editor UI in v1. The standalone [animation demo](apps/animation-demo/README.md) adds
  app-level keyframes and playback, but the core engine still has no timeline or playback API.
- **Bundle size.** The editor, runtime, and animation-demo bundles include core, Zod, and
  DOMPurify (through `@big-rig/view`) and trigger Vite's >500 kB chunk warning; no
  code-splitting optimization is included.
- **Editor layout width.** The editor targets desktop widths: 1440px is the review size and
  1024px is the narrow supported size. Widths **under 1024px are not a supported layout** — the
  1024px rules continue to apply, but no smaller layout is claimed or tested.

Verification that was **not** performed: physical human live-drag review, opening an export in a
third-party vector editor, a formal WCAG audit, or a screen-reader session. Accessibility was
checked with automated Playwright coverage, a headless keyboard pass, focus/geometry
measurements, and contrast spot checks, so it is not formally certified. The reviews are
headless (Chromium and/or resvg); see the M2/M3/M4 documents for the exact evidence and
remaining uncertainty.
