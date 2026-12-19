# big_rig

`big_rig` is a local, browser-based **multi-layer pose editor and SVG puppet-warp tool**. Import
one or more SVGs as layers, place pinned control points on each layer, and drag them to deform the
vector artwork through a shape-aware ARAP (as-rigid-as-possible) mesh. Everything runs on your
machine with no cloud service or account: projects are plain JSON files, exports are
combined vector SVGs, and a local HTTP/SSE bridge lets scripts and tools drive a live editor. It
is aimed at illustrators, animators, and toolmakers who want precise, editable warps of existing
SVG artwork and a small, embeddable engine to build on.

## Features

- **Layered pose editing** — import SVGs as ordered layers, pose each layer independently with
  fixed and movable pins organised into named groups, and control layer visibility, ordering, and
  placement.
- **Shape-aware ARAP deformation** — each layer gets a triangle mesh that follows its outer
  silhouette rather than its bounding box. ARAP is the sole solver, solving the whole layer mesh
  globally by default; a local-radius influence mode restricts the solve to the posed pins'
  region with a smooth falloff.
- **Vector in, vector out** — export is WYSIWYG: real `<path>` data is rewritten with groups,
  transforms, fill rules, styles, and unsupported content preserved, and the root viewBox is
  expanded only when needed. Projects save as self-contained `big-rig` v3 `.rig.json` files with
  every layer's source embedded.
- **Stop-motion animation panel** — the Animation inspector tab captures whole-scene poses as
  frames, shows the previous frame as an onion-skin ghost, plays them back at 1–60 fps, and
  exports numbered frame SVGs in one ZIP. Frames are session-only and never saved to the project.
- **Remote control bridge** — a local HTTP/SSE bridge (`scripts/bridge.mjs`) accepts JSON command
  batches that move pins or groups, with acknowledgements after the solve and paint.
- **Reusable engine and renderer** — `@big-rig/core` is a framework-independent, deterministic
  engine for parsing, meshing, solving, reconstruction, export, and project validation;
  `@big-rig/view` mounts and repaints a session's SVG in the browser.
- **Companion apps** — a minimal `simple-animation` example and a `live-coding` sketch IDE that
  sends commands through the bridge.

## Quick start

Prerequisites: **Node.js >= 22.12**, **npm** (workspaces; the checked-in `package-lock.json` is
the lockfile), and a modern desktop browser.

```bash
npm install
npx playwright install chromium   # one-time, only needed for npm run test:e2e
npm run dev:editor                # http://localhost:24780
```

Open <http://localhost:24780>, choose **Load Project…**, and select
[`fixtures/ink-gesture.rig.json`](fixtures/ink-gesture.rig.json) to inspect a rigged, posed
example. It demonstrates the saved mesh, pins, groups, and solver settings; its exported pose is
included as [`fixtures/ink-gesture.posed.svg`](fixtures/ink-gesture.posed.svg).

To run the minimal animation example, start `npm run dev:simple-animation` and open
<http://localhost:4783>.

## Commands

Run all commands from the repository root.

| Command | What it does |
| --- | --- |
| `npm run dev:editor` | Start the editor dev server at <http://localhost:24780>. |
| `npm run dev:bridge` | Start the local remote-control bridge at <http://127.0.0.1:4789>. |
| `npm run dev:simple-animation` | Start the simple-animation example at <http://localhost:4783>. |
| `npm run dev:live-coding` | Start the live-coding sketch IDE at <http://localhost:4784>. |
| `npm run build` | Build core and view (`tsc`), then the editor, simple-animation, and live-coding (Vite). |
| `npm run typecheck` | TypeScript check for the root config and every workspace. |
| `npm test` | Run the Vitest unit, fixture, rig, and visual tests. |
| `npm run test:e2e` | Run the Playwright editor project (starts the editor and a test bridge). |
| `npm run test:e2e:editor` | Run only the editor Playwright project. |
| `npm run bench` | Run the Vitest benchmarks for meshing, ARAP solves, preview, and paint. |
| `npm run svg:prepare -- <input.svg>` | Optimise and simplify a large or traced SVG for import (see `scripts/svg-prepare.mjs`). |
| `node scripts/remote-demo.mjs --frames 20` | Drive a short animation through the bridge (see [Remote control](#remote-control)). |

Ports are strict: **24780** (editor), **4783** (simple-animation), **4784** (live-coding), and
**4789** (bridge). Playwright uses the editor port and a test bridge on **24781**. Set
`BIG_RIG_EDITOR_PORT` or `BIG_RIG_BRIDGE_TEST_PORT` to override the editor/test ports, and
`BIG_RIG_BRIDGE_HOST`, `BIG_RIG_BRIDGE_PORT`, or `BIG_RIG_BRIDGE_TIMEOUT_MS` (or `--host`,
`--port`, `--timeout`) for the bridge.

## Using the editor

1. **Open artwork.** Choose **Open SVG…**, **Add layer…**, or drop an `.svg` file on the canvas.
   The first import defines the artboard; later layers are contain-fitted and centred.
2. **Select a layer.** Use the **Layers** tab to pick the active layer and adjust visibility,
   renaming, placement, order, or deletion.
3. **Add and drag pins.** Double-click the active artwork to add a pin, then drag movable pins to
   pose the layer. Edit pins, groups, mesh options, and solver settings in the **Pins** and
   **Document** tabs.
4. **Save and export.** **Save Project** writes `<name>.rig.json`; **Load Project…** reopens one;
   **Export SVG** writes the combined visible-layer document. Imported SVG can also be prepared
   beforehand with `npm run svg:prepare -- <input.svg>`.
5. **Animate.** The **Animation** tab captures frames, scrubs and plays them back, and exports a
   ZIP of frame SVGs.
6. **Hide the UI.** Press `H` or the toolbar button to hide all controls, leaving only the
   artwork; press `H` or **Show UI** to restore. Pan and zoom stay available.

| Action | Shortcut |
| --- | --- |
| Add pin | Double-click artwork |
| Select focused pin / toggle in selection | `Enter` or `Space` / `Shift`+click |
| Marquee multi-selection | `Shift`+drag on empty canvas |
| Rename selected pin | `F2` |
| Nudge selected pins | Arrow keys (1 unit); `Shift`+arrows (5 units) |
| Lock / unlock selected pin | `L` |
| Delete selected pin | `Delete` or `Backspace` |
| Add animation frame | `K` |
| Previous / next frame | `[` / `]` |
| Toggle mesh overlay | `M` |
| Hide / show editor UI | `H` |
| Temporary pan | Hold `Space` while dragging |
| Pan / zoom canvas | Middle-drag, right-drag, two-finger scroll / pinch or `Cmd/Ctrl`+wheel |
| Fit artwork | `0` or `Cmd/Ctrl+0` |
| Zoom in / out | `+`/`=` / `-`/`_` |
| Undo / Redo | `Cmd/Ctrl+Z` / `Cmd/Ctrl+Shift+Z` |
| Reset pose | `Cmd/Ctrl+Shift+R` |
| Cancel drag / clear selection | `Escape` |
| Keyboard-shortcut help | `?` |

## Remote control

The bridge receives JSON command batches over HTTP and forwards them to a connected editor over
SSE.

```bash
npm run dev:bridge                                  # http://127.0.0.1:4789
# then open http://localhost:24780/?bridge=http://127.0.0.1:4789
```

`?bridge=off` disables the connection. Commands are motion-only: `translate` (delta from current
positions), `setOffset` (rest-relative, drift-free), `reset`, and `selectLayer`. `wait` holds the
response until acknowledgement; `converge` requests a full solve. Batches are broadcast over SSE
and acknowledged after solve and paint.

```json
POST /commands
{
  "wait": true,
  "commands": [
    { "op": "translate", "layer": "ink-gesture", "pins": ["Right Hand"], "by": { "dx": 4, "dy": -2 } }
  ]
}
```

`GET /health` reports bridge and queue state, `GET /state` returns the last editor snapshot. Drive
a short demo with:

```bash
node scripts/remote-demo.mjs --frames 20
```

## Repository layout

```text
big_rig/
├── packages/core/          # @big-rig/core: framework-independent engine
├── packages/view/          # @big-rig/view: browser mount and paint render layer
├── apps/editor/            # @big-rig/editor: React + Vite pose editor
├── apps/simple-animation/  # @big-rig/simple-animation: minimal animation example
├── apps/live-coding/       # @big-rig/live-coding: CodeMirror sketch IDE for the bridge
├── fixtures/               # source SVGs, v3 projects, posed export
├── docs/                   # technical approach, rig format, UI guidelines
├── scripts/                # bridge, remote demo, SVG preparation, fixture generator
├── package.json            # npm-workspaces scripts
├── playwright.config.ts    # editor E2E project and dev servers
└── vitest.config.ts        # unit and visual test configuration
```

Package boundaries:

- **`packages/core`** — framework-independent: no React, editor state, or DOM globals. Parses and
  sanitises SVG, builds meshes, solves poses, maps deformation, reconstructs paths, exports SVG,
  and validates and serialises projects.
- **`packages/view`** — browser render layer; mounts a session's SVG once and patches path data,
  with no mesh, solver, or deformation logic.
- **`apps/editor`** — owns the UI, viewport, selection, history, file I/O, and session-only
  animation frames; built on `@big-rig/view` and `@big-rig/core`.
- **`apps/simple-animation`** — minimal vanilla TypeScript/Vite host that loads two v3 projects
  and animates named groups through `@big-rig/view`.
- **`apps/live-coding`** — vanilla TypeScript/Vite + CodeMirror sketch IDE; a pure HTTP client of
  the bridge that imports no `@big-rig/*` package.
- **`fixtures`** — generated example artwork and projects; see [`fixtures/README.md`](fixtures/README.md).

## Documentation

- [Technical approach](docs/technical-approach.md) — pipeline, mesh generation, ARAP solver,
  deformation field, reconstruction, performance, and limitations.
- [Project format](docs/rig-format.md) — `big-rig` v3 schema, validation, export, and public API.
- [UI guidelines](docs/ui-guidelines.md) — editor shell, controls, keyboard map, inspector, and
  accessibility.
- [View layer](packages/view/README.md) — render API, invariants, solve modes, and lifecycle.
- [Fixture guide](fixtures/README.md) — example assets, pins, and generated projects.
- [Simple animation](apps/simple-animation/README.md) — a minimal `requestAnimationFrame` example.
- [Live coding](apps/live-coding/README.md) — the sketch IDE, its builder API, and the bridge
  workflow.

## Testing

`npm test` runs the Vitest suite (read-only by default). `npm run test:e2e` runs the Playwright
browser tests against a local dev server and test bridge (install Chromium once with
`npx playwright install chromium`); `npm run bench` runs the benchmarks.

## Known limitations

- **ARAP folding.** Thin geometry can invert under aggressive poses: the solver keeps the finite
  folded result and warns with `arap-inverted-triangles` (the bundled ink example demonstrates
  this); non-finite output raises a solve error instead of rendering.
- **Solver size ceiling.** The direct sparse-Cholesky linear solver has a fixed memory budget with
  no iterative fallback; a dense mesh raises `linear-system-too-large` — rebuild with a coarser
  target edge length or lower mesh density.
- **Unsupported SVG content.** Text, images, filters, masks, clip paths, `<use>`, and
  `foreignObject` are preserved but not deformed, with warnings.
- **No keyframe or video timeline.** There is no keyframe/easing editor or video/GIF export.
  Stop-motion frames are session-only and never saved; the bridge is the external animation
  interface.
- **Whole-layer solve is global by default.** Distant marks on the same layer move with a drag
  unless you switch **Influence** to **Local radius**.
- **No v2 migration.** Older v1/v2 rigs are rejected with an actionable error.
- **Desktop layout.** The editor supports widths from 1024px and wider; smaller layouts are not
  supported.

## License

This repository is currently unlicensed (`UNLICENSED` in `package.json`); all rights are reserved.
