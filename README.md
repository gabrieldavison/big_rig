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
- a shape-aware warp: the rest mesh follows the ink silhouette, not its bounding box;
- a vector pipeline: export rewrites real `<path>` data and preserves groups, transforms,
  fill rules, compound paths, styles, unsupported content, and the root viewBox;
- a portable engine: `@big-rig/core` has no React or editor-state dependency and is used by
  both the editor and the runtime example;
- deterministic: the same source, mesh options, pins, and pose produce the same geometry.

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
| `npm run dev:editor` | Start the editor with Vite at <http://localhost:4780>. |
| `npm run dev:runtime` | Start the portable runtime example at <http://localhost:4781>. |
| `npm run build` | Build core (`tsc`), then the editor and runtime example (Vite). |
| `npm run typecheck` | TypeScript check for the root configs and every workspace. |
| `npm test` | Run Vitest unit, fixture, rig, and read-only visual tests. |
| `npm run test:e2e` | Run all Playwright projects; starts both dev servers (ports 4780/4781). |
| `npm run test:e2e:editor` | Run only the editor Playwright project. |
| `npm run test:e2e:runtime` | Run only the runtime-example Playwright project. |
| `npm run bench` | Run the Vitest benchmarks (real mesh generation, ARAP/MLS solves, preview, pose/reset). |

Notes:

- The dev servers use strict ports **4780** (editor) and **4781** (runtime example). Playwright
  starts them automatically; a normal `npm run dev:editor` or `npm run dev:runtime` is enough
  for manual use.
- `npm test` is read-only by default. M3 visual evidence can be regenerated explicitly with
  `M3_WRITE_EVIDENCE=1` (see the M3 review); ordinary test runs do not rewrite evidence.
- Playwright needs its Chromium download once per environment; browser installation is not
  stored in the repository.

## Quick start

```bash
npm install
npm run dev:editor
```

1. Open <http://localhost:4780>.
2. Choose **Import…** and pick `fixtures/ink-gesture.svg` (or drag the file onto the window).
3. The artwork is sanitized, parsed, meshed, and rendered. The status bar shows the source
   hash, mesh counts, dilation, solver, timings, and warning count.
4. Choose **Add Pin**, click the artwork, then switch to **Select / Move** and drag pins.
   Use **Reset Pose** to return every pin to rest.
5. Choose **Export SVG** for a deformed vector file, or **Save Rig** for a `big-rig` v1 JSON
   file.

To open the included example pose instead:

1. Choose **Load Rig…**.
2. Select `fixtures/ink-gesture.rig.json` **and** `fixtures/ink-gesture.svg` (paired mode).
3. The saved mesh, six pins, solver settings, and pose are restored. Exporting reproduces
   [`fixtures/ink-gesture.posed.svg`](fixtures/ink-gesture.posed.svg) byte-for-byte.

For the runtime proof, run `npm run dev:runtime` and open <http://localhost:4781>. It loads the
same paired fixtures and exposes `window.bigRig.setPin`, `setPins`, `reset`, and `exportSVG`;
see [`apps/runtime-example/README.md`](apps/runtime-example/README.md).

## Editor workflow

1. **Import** — Import an SVG with the toolbar or drag-and-drop. Import runs core
   sanitization, path parsing, working-viewBox resolution, mesh generation, and a DOMPurify
   second boundary before mounting. Unsafe content is stripped; unsupported safe content is
   preserved and warns.
2. **Pins** — Add pins by clicking the artwork. A pin is inserted into the rest mesh at the
   inverse-mapped rest position, so constraints are exact and a posed click does not jump.
   Pins can be selected, renamed, locked (fixed at rest), unlocked, assigned a strength
   (`0–1`), nudged with the arrow keys, and deleted. Adding a pin while posed locates the
   click in the deformed mesh and maps it back to rest.
3. **Pose** — Drag movable pins. The artwork deforms live from the immutable rest mesh; the
   preview and status bar show solve/preview timings. Fixed pins stay at rest and cannot be
   dragged. `Escape` cancels a drag (restoring the drag-start pose) or clears selection.
4. **Reset** — **Reset Pose** (or `Cmd/Ctrl+Shift+R`) returns every pin to its rest position
   and restores the original path data exactly.
5. **Export / Save / Load** — **Export SVG** writes a structure-preserving vector document
   (identity pose returns the sanitized source unchanged). **Save Rig** downloads
   `<source-base>.rig.json`; paired source is the default, and **Embed source** stores the
   canonical sanitized SVG inside the rig. **Load Rig…** accepts a rig JSON plus its SVG, or
   an embedded-only rig. A source-hash mismatch warns and requires confirmation; invalid
   rigs leave the current document untouched.

Mesh density/dilation and solver type/advanced settings live in the right-hand inspector.
Advanced sections are collapsed by default. Undo/redo covers pin, mesh, and solver edits;
loads start a fresh history.

## Repository layout

```text
big_rig/
├── packages/core/          # @big-rig/core: framework-independent, deterministic engine
├── apps/editor/            # @big-rig/editor: React + Vite three-pane editor
├── apps/runtime-example/   # @big-rig/runtime-example: vanilla TS + Vite runtime proof
├── fixtures/               # source SVG, saved rig, posed export, fixture README
├── docs/                   # technical approach, rig format, UI guidelines
├── scripts/                # deterministic example-fixture generator
├── md/features/            # planning artifacts, task backlog, review gates
├── package.json            # npm-workspaces scripts and root dev dependencies
├── playwright.config.ts    # editor + runtime E2E projects and web servers
└── vitest.config.ts        # unit/visual test configuration
```

Package boundaries:

- **`packages/core`** — no React, no editor state, no DOM globals. It parses and sanitizes SVG,
  builds meshes, solves poses, maps the deformation field, reconstructs paths, exports SVG, and
  validates/serializes rigs. It is usable from Node tests, the editor, and the runtime. Browser
  APIs are used only behind documented boundaries (hashing uses standard `TextEncoder` +
  Web Crypto).
- **`apps/editor`** — owns the UI, viewport/camera, selection, history, file I/O, and the
  DOMPurify rendering boundary. Editor-only state (zoom/pan, selection, mesh visibility) is not
  serialized into rigs.
- **`apps/runtime-example`** — a minimal vanilla TypeScript consumer that loads the included
  rig, renders through core, and exposes the typed `window.bigRig` API. It reimplements no
  mesh, solver, or export logic.
- **`fixtures`** — canonical source artwork plus generated paired rig and posed SVG. They are
  generated through the public core pipeline, not hand-authored; see
  [`fixtures/README.md`](fixtures/README.md).

## Documentation

- [Technical approach](docs/technical-approach.md) — mesh pipeline, solvers, deformation field,
  adaptive Bézier reconstruction, coordinate conventions, measured performance, limitations,
  and future work.
- [Rig format](docs/rig-format.md) — `big-rig` v1 schema, source hashing, paired vs embedded
  source, validation/migration, public loading API, and versioning policy.
- [UI guidelines](docs/ui-guidelines.md) — HIG principles, classic-Mac-inspired visual tokens,
  pin states, feedback, undo/reset, progressive disclosure, shortcuts, and accessibility.
- [Fixture guide](fixtures/README.md) — example rig pins, generation, and loading.
- [Runtime example](apps/runtime-example/README.md) — the portable `window.bigRig` API.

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

- **Thin bridges and disconnected marks.** The default 0.5-unit dilation joins the fixture into
  one deformable component; thin regions can still produce sub-5° boundary triangles, and ARAP
  can invert them. MLS is the default for this reason.
- **MLS is global, not shape-aware.** Distant/disconnected marks move as a group; inverse-square
  falloff can be very localized near a pin. There is no radius/region influence in v1.
- **Bézier growth.** Adaptive reconstruction increases segment count and file size (measured
  ~1.19× segments / ~1.95× bytes on the review pose). Drag-time previews intentionally use a
  looser tolerance (`0.05`) than export (`0.01`).
- **Unsupported content is preserved, not deformed.** Text, images, filters, masks, clip paths,
  `<use>`, and `foreignObject` content are left untouched and warned about. Definition/reference
  paths (clip/mask/filter/use) are not deformed.
- **Transforms and coordinate edge cases.** Nested SVG/group CTMs are handled and tested, but a
  root-level `transform` or root-level CSS geometry is not applied to the overlay. Percentage and
  font-relative lengths are unresolved headlessly. Rigs saved from a derived working viewBox can
  regenerate differently on a later remesh.
- **Outside-mesh mapping.** The default nearest-triangle fallback is continuous but not smooth;
  the MLS outside fallback is discontinuous at the mesh boundary (measured ~1.96-unit gap on the
  fixture).
- **No animation.** Static poses only. Named poses exist in the rig schema but have no editor UI
  in v1.
- **Bundle size.** The editor/runtime bundles include core, Zod, and DOMPurify and trigger Vite's
  >500 kB chunk warning; no code-splitting optimization is included.

Verification that was **not** performed: physical human live-drag review, opening an export in a
third-party vector editor, and a formal WCAG audit. The reviews are headless (Chromium and/or
resvg); see the M2/M3/M4 documents for the exact evidence and remaining uncertainty.
