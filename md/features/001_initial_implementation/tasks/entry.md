# Initial implementation — task backlog

Feature: browser-based SVG puppet-warp editor (`big_rig`).  
Parent artifacts: [../investigation.md](../investigation.md) · [../plan.md](../plan.md).  
Status: **all tasks complete — implementation accepted with documented caveats** (see
[acceptance.md](../acceptance.md)).

## Repository facts (confirmed at planning time; superseded by implementation)

> Historical planning snapshot. As of task 24 the repository is a full npm-workspaces
> monorepo with `packages/core`, `apps/editor`, `apps/runtime-example`, `fixtures/`,
> `docs/`, source, tests, and review/acceptance artifacts. The bullets below describe the
> pre-implementation state and are kept for traceability.

- `/Users/gabriel/Code/faust/big_rig` currently contains only
  `md/features/001_initial_implementation/{investigation.md,plan.md}`.
- No git repository, `package.json`, `tsconfig`, source, tests, fixtures, or project-level
  `AGENTS.md` exists yet.
- The reference artwork is at `/Users/gabriel/Downloads/ink-gesture.svg`; task 01 copies it
  into `fixtures/`.
- Node and npm are available (Node 24 / npm 11 observed during planning). Task 01 verifies
  and records the exact versions.

## Global contracts

These apply to every task; do not change them without reporting a contradiction.

- Coordinates are source-SVG **viewBox user units**, `y` down. Screen pixels are never
  serialized into rigs or geometry.
- `packages/core` has no React or editor-state dependency, is browser-compatible, and is
  deterministic. No random IDs, unordered iteration, or nondeterministic triangulation.
- Deformation always starts from immutable rest geometry. Never solve from a previously
  deformed pose.
- An identity pose must take a fast path that leaves the source artwork unchanged.
- Working defaults from `plan.md` (not immutable; tune only with evidence and report):
  raster resolution 2048 px, dilation 0.5 viewBox units, simplification tolerance 0.08,
  target edge length 1.0, minimum hole area 0.02, ARAP max 10 iterations / tolerance
  1e-6, export precision 3 / curve tolerance 0.01 / max subdivision depth 8.
- Pins store `rest`, `position`, `fixed`, `strength`, and `meshVertex`. IDs are stable and
  deterministic (`pin-1`, `pin-2`, …) unless loaded from a rig.
- Rig format is `big-rig` version 1. Paired SVG + rig JSON is the default; embedded source
  is optional.
- No commits, git initialization, or history rewriting unless the user explicitly asks.

## Task index

| # | Task | Batch | Depends on | Status |
| --- | --- | --- | --- | --- |
| [01](01-workspace-scaffold.md) | Workspace scaffold and tooling | A (M1) | — | Done |
| [02](02-geometry-and-path-data.md) | Geometry, affine transforms, path data, flattening | A (M1) | 01 | Done |
| [03](03-svg-parse-sanitize-ctm.md) | SVG parsing, sanitization, CTM accumulation | A (M1) | 01, 02 | Done |
| [04](04-rasterization-and-dilation.md) | Rasterization, fill rules, dilation | A (M1) | 02 | Done |
| [05](05-contours-and-simplification.md) | Contour extraction and simplification | A (M1) | 04 | Done |
| [06](06-triangulation-and-mesh.md) | CDT, refinement, mesh validation | A (M1) | 03, 05 | Done |
| [07](07-editor-shell-import-mesh.md) | Editor shell, import, artboard, mesh overlay | A (M1) | 01, 03, 06 | Done |
| [08](08-pins-and-session.md) | Pin model, mesh insertion, session skeleton | B (M2) | 02, 06, 07 | Done |
| [09](09-arap-solver.md) | 2D ARAP solver | B (M2) | 08 | Done |
| [10](10-mls-solver.md) | Rigid MLS solver and solver registry | B (M2) | 08, 09 | Done |
| [11](11-deformation-field.md) | Deformation field, point location, posed insertion | B (M2) | 08, 09, 10 | Done |
| [12](12-editor-pin-interactions.md) | Pin tools and live deformation preview | B (M2) | 07, 11 | Done |
| [13](13-editor-inspector-history.md) | Inspector, history, mesh/solver controls | B (M2) | 12 | Done |
| [14](14-m2-review-gate.md) | M2 evaluation and solver decision gate | B (M2) | 09–13 | Done |
| [15](15-bezier-reconstruction.md) | Adaptive Bézier reconstruction and vector preview | C (M3) | 03, 11, 12, 14 | Done |
| [16](16-export-preservation.md) | Export structure preservation and validation | C (M3) | 03, 15 | Done |
| [17](17-m3-review-gate.md) | M3 visual/export review gate | C (M3) | 13, 15, 16 | Done |
| [18](18-rig-schema-persistence.md) | Rig schema, validation, serialization, migration | D (M4) | 08, 09, 16, 17 | Done |
| [19](19-editor-save-load.md) | Editor save/load and history completeness | D (M4) | 13, 18 | Done |
| [20](20-m4-review-gate.md) | M4 persistence review gate | D (M4) | 18, 19 | Done |
| [21](21-example-rig-fixtures.md) | Saved example rig and posed SVG | E (M5) | 19 | Done |
| [22](22-runtime-example.md) | Portable runtime example | E (M5) | 16, 18, 20, 21 | Done |
| [23](23-documentation.md) | README and technical documentation | E (M5) | 18, 21, 22 | Done |
| [24](24-final-acceptance.md) | Final acceptance and performance pass | E (M5) | 01–23 | Done |

## Dependency graph

Each layer may start only after the previous layer's gate passes. Only one writing agent
may work at a time; parallel markers are advisory, not permission to edit the same files.

```text
layer 1   01
layer 2   02
layer 3   03 ∥ 04
layer 4   05
layer 5   06
layer 6   07
layer 7   08
layer 8   09
layer 9   10
layer 10  11
layer 11  12
layer 12  13
layer 13  14
layer 14  15
layer 15  16
layer 16  17
layer 17  18
layer 18  19
layer 19  20
layer 20  21
layer 21  22
layer 22  23
layer 23  24
```

The graph places task 21 after the M4 gate to preserve the batch-D exit check, even though
its file-level dependency is only task 19.

## Suggested batches and exit checks

| Batch | Tasks | Exit check |
| --- | --- | --- |
| A — foundation and M1 | 01 → 02 → 03/04 → 05 → 06 → 07 | Editor imports `ink-gesture.svg`, renders it, shows a shape-following mesh, toggles the mesh, and reports deterministic mesh stats. |
| B — deformation and M2 | 08 → 09 → 10 → 11 → 12 → 13 → 14 | Pins add/lock/drag/delete; artwork deforms live; reset is exact; ARAP vs MLS comparison and performance are recorded; default solver decision is explicit. |
| C — vector export and M3 | 15 → 16 → 17 | Exported SVG is genuine vector geometry, preserves compound paths/holes/transforms/styles, matches the preview within tolerance, and no-op export matches the source. **Human review gate.** |
| D — persistence and M4 | 18 → 19 → 20 | Rig save/load round-trips, reproduces the pose, validates bad input, and undo/redo restores mesh and pin state. |
| E — runtime, docs, acceptance | 21 → 22 → 23 → 24 | Runtime example loads the saved rig and changes pins via the public API; fixtures and docs are complete; all acceptance criteria are verified. |

Each batch exit check is a hard gate. Report and stop rather than working around a failure.

## Execution rules

- Read the task's **Read first** list and the relevant sections of `investigation.md` and
  `plan.md` before editing anything.
- Implement one task per worker session. Do not pull later tasks forward.
- If a task and the approved plan disagree, stop and report; do not silently change the
  contract.
- Add or update focused tests with each task. Run the checks named in the task from the
  repository root.
- Use the scripts established in task 01. Do not introduce an alternative build/test
  runner without reporting it.
- Keep `packages/core` free of React and browser-only assumptions. Browser APIs may be used
  only behind a documented, test-friendly boundary.
- Do not modify `investigation.md` or `plan.md` except in the review tasks, and then only
  to record results and decisions.
- Do not commit, initialize git, or rewrite history unless the user explicitly asks.
- Tasks 14, 17, 20, and 24 are review gates. They produce evidence and stop for a
  human/orchestrator decision; they must not silently waive a failed gate.
- Update the task's status in this entry only after its validation passes. Add a short
  progress note (date, commands, deviations, open risks).
- Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
  **Risks / uncertainties** (global policy).

## Assumptions and unresolved decisions

These are **not confirmed facts**. Executors must treat them as assumptions and stop
rather than extend them.

| # | Item | Status | Resolution path |
| --- | --- | --- | --- |
| A1 | The repo is greenfield and the planning artifacts are the only convention. | Confirmed 2026-10-20 | Task 01 records the actual tree and tool versions. |
| A2 | The plan's mesh/solver/export defaults are good starting values, not immutable constants. | Assumption | Tune only with measurements; record the change and its reason in the review task. |
| A3 | ARAP remains the default solver unless the M2 review shows MLS is materially better for this artwork. | **Unresolved** | Task 14 produces evidence and a recommendation; changing the default requires explicit approval. |
| A4 | `poly2tri` is the first CDT implementation; `delaunator` + `@kninnug/constrainautor` is the fallback. | **Unresolved** | Task 06 validates on the fixture and records the choice. |
| A5 | Pin influence is a 0–1 strength value in v1; radius/region influence is future work. | Assumption (plan §5.4) | Task 13 exposes strength; report if the UI needs more. |
| A6 | Named poses are supported by the rig schema; editor UI for them is optional in v1. | **Unresolved** | Task 18 implements the schema; task 19 decides whether to expose UI. |
| A7 | Missing-`viewBox` SVGs can be given a derived stable coordinate space and a warning. | **Unresolved** | Task 07 resolves and documents the behavior; no earlier task assumes it. |
| A8 | Changing mesh density/expansion rebuilds the mesh and reinserts pins, or aborts safely if insertion fails. | **Unresolved** | Task 13 defines, tests, and documents the behavior. |
| A9 | M2 live preview may use dense flattened polylines; M3 replaces it with adaptive Bézier output. | Assumption | Task 12 labels the preview; tasks 15–17 align preview and export. |
| A10 | Playwright browsers may need a one-time install; visual/manual checks may need a human. | Environment assumption | Task 01 notes the install; tasks 14/17/24 stop and report if visual verification is unavailable. |
| A11 | No git repository exists and tasks must not create commits. | Confirmed policy | Task 01 may add `.gitignore` but must not `git init` or commit. |

## Progress

- [x] 01 Workspace scaffold
- [x] 02 Geometry and path data
- [x] 03 SVG parse, sanitize, CTM
- [x] 04 Rasterization and dilation
- [x] 05 Contours and simplification
- [x] 06 Triangulation and mesh
- [x] 07 Editor shell and mesh overlay
- [x] 08 Pins and session
- [x] 09 ARAP solver
- [x] 10 MLS solver
- [x] 11 Deformation field
- [x] 12 Editor pin interactions
- [x] 13 Inspector, history, settings
- [x] 14 M2 review gate
- [x] 15 Bézier reconstruction
- [x] 16 Export preservation
- [x] 17 M3 review gate
- [x] 18 Rig schema and persistence
- [x] 19 Editor save/load
- [x] 20 M4 review gate
- [x] 21 Example rig fixtures
- [x] 22 Runtime example
- [x] 23 Documentation
- [x] 24 Final acceptance

## Progress notes

Append one short note per completed task: date, commands/checks, deviations, and open risks.
Do not mark a task complete until its validation passes.

### 2026-10-20 — 01 Workspace scaffold

- Scaffolded npm-workspaces monorepo: `packages/core` (`@big-rig/core`), `apps/editor` (React + Vite),
  `apps/runtime-example` (vanilla TS + Vite); copied `fixtures/ink-gesture.svg` byte-identically
  (sha256 `68e26c4a…76954`, 8 `<path>`, expected root `viewBox`).
- Versions: Node 24.18.0, npm 11.16.0, TypeScript 7.0.2, Vite 8.3.4, React/ReactDOM 19.3.1,
  Vitest 5.0.5, Playwright 1.64.1, `@vitejs/plugin-react` 6.1.2.
- Commands: `npm install`, `npm run typecheck`, `npm test`, `npm run build`, `npm run bench`,
  `npx playwright install chromium`, `npm run test:e2e` (editor smoke passes); `dev:editor`
  (:4780) and `dev:runtime` (:4781) started, curled 200, then stopped.
- Deviations: app ports are 4780/4781 (5173 was occupied by an unrelated local dev server);
  `engines.node` is `>=22.12.0` because Vite 8 requires it; Vitest 5 benchmarks are registered
  through the test context (`({ bench }) => bench(…).run()`), so `bench` is a fast no-op
  placeholder until task 14.
- Risks: core build uses `moduleResolution: Bundler`, so later core modules that are imported
  internally need explicit `.js` specifiers for the emitted ESM to load in Node; core
  `tsconfig` has `lib: ["ES2022"]` with no DOM types (add them deliberately if a task needs
  DOM types); Playwright browsers installed locally (one-time, not in the repo).

### 2026-10-20 — 02 Geometry and path data

- Added `packages/core/src/geometry/{point,affine,bezier,pathData,flatten}.ts`, exported from the
  core index. `svg-pathdata@7.2.0` is a core-only dependency (pinned below its Node-24-only latest
  release so the repo's Node >=22.12 engine range stays valid).
- Transform convention verified with Chromium 156 `SVGElement.getCTM()` across 10 lists (max
  component error 0): functions compose left-to-right as `result = result * next`, so the
  rightmost function is applied to a point first; `translate(10 20) scale(2)` maps `(1,1)` to
  `(12,22)`. `rotate(a cx cy)` is `T(cx,cy) * R(a) * T(-cx,-cy)`.
- Commands: `npm run typecheck`, `npx vitest run packages/core/test/geometry` (45 tests),
  `npm test` (46 tests), `npm run build`, and a temporary Playwright/reference comparison against
  the built core (not committed).
- Fixture: 8 paths / 112 subpaths; bounds match the investigated ~`(13.92,1.07)`–`(65.99,78.83)`;
  adaptive flattening at tolerance `0.002` yields 3,927 points (~the investigated 4k scale) and is
  deterministic. Closed subpaths repeat their first point as the final polygon point unless the
  flattened polyline already ends there. Flattening accepts a section when control-to-chord-
  segment distance is <= tolerance, which bounds curve-to-polyline deviation by that tolerance
  (depth cap 64 is only a floating-point safety net).
- Parser limitations/decisions: normalization is absolute `M/L/C/Q/Z`; H/V become L, S/T are
  expanded, non-positive-radius arcs become straight cubics, and arcs split at <=90 degrees.
  `A` bounds are derived from the cubic approximation. `transformPath` maps geometry but keeps
  `original` as source provenance; use `serializePathData` for the transformed `d`.
- Risks: later tasks must not leak `svg-pathdata` command types; the fixture test uses Node's fs
  behind a file-level `/// <reference types="node" />` while core source remains Node/DOM-free.

### 2026-10-20 — 03 SVG parse, sanitize, CTM

- Added `packages/core/src/types.ts` (`Warning`), `svg/{errors,xml,units,ctm,sanitize,document,index}.ts`,
  exported from the core index. `@xmldom/xmldom@0.9.12` is a core dependency; no browser DOM,
  `getCTM`, or DOMPurify is used in core.
- Sanitizer rules (each removal warns; safe inert content is preserved): remove `<script>`
  (including a script root), `on*` event attributes, `javascript:`/`vbscript:` URLs, non-fragment
  `href`/`xlink:href`/`src`/`srcset` references, and XML processing instructions; inside
  `<foreignObject>` remove executable/loading elements (`script`, `iframe`, `object`, `embed`,
  `link`, `meta`, `base`, forms/controls, audio/video, etc.) while keeping inert markup; in
  `<style>` and style-like attributes remove `@import`, replace non-fragment CSS `url(...)` with
  `url(#big-rig-blocked-resource)`, and blank escaped/obfuscated active CSS. Limits are errors:
  10 MiB / 10,000 paths / 200,000 elements by default, overridable via `limits`. XML parser
  warnings are treated as malformed input so unquoted attributes do not slip through.
- Unsupported but preserved content, one warning per kind: text (incl. `tspan`/`textPath`), image,
  filter, mask, clip-path, `<use>`, and sanitized `<foreignObject>`. Invalid path data/`viewBox`
  and invalid fill rules warn rather than dropping the document.
- CTM convention (verified against Chromium 156 `SVGElement.getCTM()` and mapped back through the
  root viewport transform): `ctm` maps raw path-local `d` coordinates to root viewBox user space,
  includes the element's own and ancestor transforms, and for a nested `<svg>` applies
  `transform * translate(x,y) * viewBoxMap(preserveAspectRatio)`. The root viewBox→viewport
  transform and a root `transform` attribute are deliberately not applied. Negative viewBox
  origins are preserved.
- Commands: `npm run typecheck`, `npx vitest run packages/core/test/svg` (25 tests), `npm test`
  (71 tests), `npm run build`, plus a Node import of the emitted `dist/index.js` to confirm ESM
  `.js` specifiers resolve. Fixture: 8 paths / 112 subpaths / zero warnings.
- Risks: xmldom DOM types are intentionally separate from browser DOM types; percentage and
  font-relative lengths are unresolved headlessly; CSS sanitization is rule-based (with an
  obfuscation fallback that may blank an otherwise safe style); paths inside `defs`/`clipPath`
  are still returned in document order for later tasks to filter; SMIL animation elements are
  preserved (their event/URL attributes are sanitized).

### 2026-10-20 — 04 Rasterization and dilation

- Added `packages/core/src/raster/{mask,scanline,distance,dilate,index}.ts`, exported from the
  core index. `rasterizePaths` fills each flattened path with its own `nonzero`/`evenodd` rule
  and unions elements; masks sample pixel centers (`origin + (index + 0.5) * pixelSize`) with
  half-open edge crossings, no anti-aliasing. Distance is a two-pass chamfer (orthogonal 1,
  diagonal `sqrt(2)`, approximate Euclidean). Resolution defaults to 2048 longest-side pixels
  (cap 4096); dilation defaults to 0.5 viewBox units and 0 is a no-op.
- Commands: `npm run typecheck`; `npx vitest run packages/core/test/raster` (29 tests);
  `npm test` (100 tests); `npm run build`. All pass.
- Fixture at default 2048 using `parseSvg` + flatten tolerance 0.002 (3,927 points): mask
  1404x2048, pixel size 0.039879, ink coverage **10.73%**, **42** 8-connected raw components
  (largest holds 99.78% of ink). Dilation 0.5 units = 12.538 px: coverage **20.21%**, **1**
  component. Built-dist timings over 3 runs: raster 3.3–7.2 ms, dilation 34.9–40.2 ms.
- Deviation/risk: the raw component count (42, 8-connected at 2048) differs from the
  investigation's 168 (1120 px analysis); component counts are connectivity/resolution
  sensitive, but the required 0.5-unit result matches as one dominant component. No defaults
  were changed. Chamfer distance is approximate, and contour/mesh consumers should not expect
  exact Euclidean offsets.

### 2026-10-20 — 05 Contours and simplification

- Added `packages/core/src/mesh/{contours,simplify,classify,index}.ts`, exported from the core
  index. `extractContours` is a deterministic marching-squares level set at 0.5 with logical
  background padding (so every loop closes) and a documented saddle rule: diagonal ink corners
  are split into two segments, i.e. ink is 4-connected and background 8-connected, so no loop
  pinches or self-crosses. Points land on pixel boundaries for straight runs, chamfer by up to
  half a pixel at corners, and are clamped to the mask rectangle. Orientation: outer loops are
  `cw` (positive shoelace area in y-down space), holes `ccw`. `simplifyContour` splits the loop
  at the vertex farthest from the first point, runs iterative RDP on both halves, and returns
  the original loop when the result would drop below three points, flip orientation, or
  self-intersect. `classifyContours` decides outer/hole by nesting depth sampled just *outside*
  each loop (so islands inside holes classify correctly) with orientation as the degenerate
  fallback; `groupContours` attaches each filtered hole to the smallest containing outer.
- Commands: `npm run typecheck`, `npx vitest run packages/core/test/mesh/contours.test.ts`
  (20 tests), `npm test` (120 tests), `npm run build`, plus a Node import of the emitted
  `dist/index.js` to confirm the new exports resolve.
- Fixture (2048 raster, 0.5-unit dilation, flatten tolerance 0.002): **41 contours = 1 outer +
  40 holes**, one group; after `minHoleArea` 0.02 the family keeps **27 holes**; contour points
  **16,823 → 719** at simplification tolerance 0.08 (dominant outer 9,710 → 257 points; family
  after hole filtering 652 points), dominant outer area 1208.92 → 1206.98 units² (−0.16%), no
  contour eliminated or dropped, all points inside the fixture viewBox. Extraction 52 ms,
  simplification 5.7 ms, grouping 1.0 ms for the whole fixture. Synthetic masks: rectangle →
  1 outer (area 7.995 for an 8.0 target), donut → 1 outer + 1 hole, two rectangles → 2 outers,
  0.06-unit stroke survives, 8x8 checkerboard → 32 simple diamond loops of area 0.5.
- Deviations: contours are the 0.5 level set between ink and background pixel centres, so a
  straight edge is exact but corners are chamfered (mask of 4x4 all-ink pixels → area 15.5, not
  16); no rasterizer change was needed. `extractContours` drops exactly collinear points by
  default (`dropCollinear: false` keeps them). Simplification keeps the original loop for the
  few sliver holes thinner than the tolerance (e.g. one 0.18-unit² hole stays at 223 points)
  rather than collapsing or flipping them; those extra points are below the mesh-relevant scale
  but task 06 should expect a handful of dense thin loops.
- Risks: saddle rule is a policy choice (4-connected ink), so 8-connected ink features that touch
  only at a corner become separate loops; pinch-free but they may look split. Classification
  relies on non-coincident loop boundaries, so a future extractor that lets two loops share a
  lattice point could mis-nest. Hole filtering uses |signedArea| and assumes contours are already
  simplified or small enough that RDP slivers do not distort area.

### 2026-10-20 — 06 Triangulation and mesh

- Added `packages/core/src/mesh/{triangulate,quality,generate}.ts`, exported through the core index. `generateMesh(parsed, options?)` runs flatten → rasterize → dilate → contours → simplify → group/filter → constrained Delaunay → deterministic grid refinement → degenerate/duplicate cleanup → validation. Public defaults are exactly `rasterResolution 2048, dilation 0.5, simplifyTolerance 0.08, targetEdgeLength 1.0, minHoleArea 0.02`; `maxComponents` defaults to 128 (safety limit, not specified by the plan). `MeshData.generator.name` is `silhouette-cdt`, version 1, with the effective options recorded.
- Triangulator decision: **poly2tri 1.5.0** behind the `Triangulator`/`defaultTriangulator` adapter. It succeeded on the fixture on the first run (no fallback needed), so `delaunator` + `@kninnug/constrainautor` was not installed or evaluated. The adapter cleans duplicate/collinear loop points, normalizes outer/hole orientation, rejects self-touching loops with `TriangulationError`, and hides all poly2tri types.
- Fixture at defaults: **1 component, 1,371 vertices / 2,142 triangles**, **27 filtered holes** (41 contours → 1 outer + 27 kept holes). Grid refinement accepted 719 Steiner points; 5 measured full generations took **104–137 ms** (target < 1 s). Output is byte-identical across repeated runs.
- Quality caveat: no degenerate/inverted triangles (min area 3.98e-4); median edge 1.000, p90 1.475, max 9.508. Boundary slivers remain in thin marks: min angle 0.50°, **173 triangles below 5°**. This is reported as a risk, not silently “fixed”; removing them would create holes. Hole filtering and validation are applied, and a fallback coarse mesh is used if Steiner refinement fails.
- Commands: `npm run typecheck`, `npx vitest run packages/core/test/mesh` (36 tests), `npm test` (136 tests), `npm run build`, `npx vitest bench packages/core/bench/mesh.bench.ts --run`. Added `packages/core/test/mesh/generate.test.ts` and `packages/core/bench/mesh.bench.ts`; `poly2tri@^1.5.0` is a core dependency.
- Risks: poly2tri is old (2017) and its sweep can fail on inputs where holes touch/intersect constraints; the generator catches that per component and skips/retries with a warning. Grid refinement is not full Ruppert refinement, so thin geometry still produces sub-5° slivers. Extreme aspect ratios/tiny target edge lengths are capped by the refinement safety limits.

### 2026-10-20 — 07 Editor shell, import, artboard, mesh overlay

- Added the editor shell (`App`, toolbar/tool palette/artboard/inspector/status bar), typed `EditorState`
  store (`state/editorState.ts`, `state/viewport.ts`), import pipeline (`import/importSvg.ts`,
  `import/viewBox.ts`, `import/mountArtwork.ts`), and mesh overlay path builder. Import is file-picker and
  window-wide drag/drop; Save/Load/Export/Undo/Redo/Reset and Add Pin remain disabled placeholders. No
  pin/deformation/solver/save/export/history code was added.
- Security/import order: `sanitizeSvgText` canonical source → `parseSvg`/`generateMesh` on canonical →
  `DOMPurify` on canonical → re-parsed and mounted nested `<svg>`; the source is never mutated. The
  Playwright unsafe fixture verifies no script execution, no dialog, no requests to `example.invalid`, and
  stripped `script`/`onload`/external `href`.
- Fixture render: 8 paths on a white page, black artwork with the mesh wireframe following the dilated
  ink silhouette (screen bbox 381×565 px vs page 403×587 px at fit); fit zoom 717%, wheel zoom, drag pan,
  and Fit/100% work. Mesh stats: **1,371 vertices / 2,142 triangles**, 1 component, dilation 0.5 units,
  density 1.0 unit, raster 2048; no warnings. Headless dev-server import timing: **146 ms total**
  (sanitize 2.6, parse 3.8, mesh 136, DOMPurify 2.5); e2e runs observed 163–179 ms. Evidence:
  `test-results/task-07-ink-gesture.png`, `test-results/task-07-manual-dev-server.png`.
- Missing viewBox decision: prefer numeric width/height → working viewBox `0 0 w h`; otherwise filled path
  bounds in root space plus 1% padding. The choice is stored in `ArtworkState.viewBoxDecision`, shown in
  the inspector, and reported as warning `derived-viewbox`; the canonical source is unchanged.
- Deviations: added `dompurify@^3.4.17` to the editor only; added Vite `define: { global: 'globalThis' }`
  because poly2tri's UMD wrapper references `global` in the dev server (the production build was already
  green); restored a `core-version` status node in the title bar to keep the task-01 smoke spec passing;
  widened the Playwright `testDir`/`testMatch` to run both `apps/editor/e2e` and `apps/editor/test`. Core
  mesh defaults were not changed.
- Commands: `npm run typecheck`, `npm test` (143 tests), `npm run build`, `npm run test:e2e` (10 tests,
  including the task-01 smoke suite), plus the headless dev-server import above.
- Risks: root-level CSS geometry or a root `transform` on the source could offset the nested artwork
  relative to the overlay; path-bounds fallback may include paths inside `defs`/`clipPath`; DOMPurify may
  drop inert unsupported markup as a second boundary (core still reports its warnings); mesh generation is
  synchronous (~136–170 ms at defaults) and blocks the main thread, though the loading state paints and the
  fixture is well under the 1 s target. The editor bundle is ~445 kB (145 kB gzip) with core + DOMPurify.

### 2026-10-20 — 08 Pins and session

- Added `rig/types.ts` (Pin/PinInput/Patch, source/pose/state types, `SolverOptions`),
  `session/pins.ts`, `session/session.ts`, plus an internal `session/immutable.ts` copy-on-write helper.
  Exported from the core index. No solver, field, serialization, editor UI, or export code was added;
  `solve`/`getDeformationField`/`addPinAtCurrent`/`exportSVG`/`serializeRig` are stubs naming tasks 09/11/16/18.
- **SolverOptions ownership:** defined once in `rig/types.ts` with `DEFAULT_SOLVER_OPTIONS` (arap, 10,
  1e-6, uniform, mls, fallback) and `resolveSolverOptions`; tasks 09/10 must import this shape rather than
  redefine it. Snapshots store the fully resolved options.
- **Insertion/split behavior:** point location tries vertex (within epsilon) → nearest triangle edge
  (within epsilon) → containing triangle. An interior triangle becomes three (`+2` triangles); a shared
  edge splits both adjacent triangles (`+2` overall), a boundary edge splits one (`+1`); an existing vertex
  is reused with no topology change. New vertices append to the array so all existing indices stay valid;
  deleted pins leave an unreferenced vertex. The new vertex coordinate is also stored as pin `rest`/`position`.
- **IDs:** `pin-1`, `pin-2`, … from the highest existing `pin-N` + 1; loaded pins keep stored IDs. Deleting
  the highest pin can reuse that number in the same state, which is deterministic and snapshot-restorable.
- **Epsilon/point-location limits:** absolute `PIN_POINT_EPSILON = 1e-6` viewBox units, with an edge/vertex
  snap only inside that tolerance; no nearest-point fallback for outside clicks (they throw and add a
  `pin-outside-mesh` warning). Barycentric containment uses a `1e-12` tolerance after snapping. Very thin
  slivers can still produce small split triangles; the insertion validates positive winding and rejects a
  degenerate split rather than emitting it.
- Commands: `npm run typecheck`, `npx vitest run packages/core/test/session/pins.test.ts` (14 tests),
  `npm test` (157 tests), `npm run build`, plus a Node import of `packages/core/dist/index.js` confirming the
  new exports resolve. Fixture checks use the real 1,371-vertex/2,142-triangle mesh; exact split counts use a
  synthetic two-triangle square.
- Deviations/risks: no mesh defaults or fixtures changed; `createSession` is async to match plan §5.1 while
  `createSessionFromParsed` is the synchronous factory for prebuilt meshes. Edge epsilon is absolute rather
  than scale-relative, and pin deletion reuses IDs from the current maximum rather than a monotonic counter.

### 2026-10-20 — 09 ARAP solver

- Added `packages/core/src/solvers/{types,sparse,arap}.ts`, exported from the core index. `solveArap`
  and the `arapSolver` object share task 08's `SolverOptions` unchanged: `type` arap/mls, max
  iterations 10, tolerance 1e-6, uniform weights. Sparse storage is a deterministic CSR graph
  Laplacian over unique uniform-weight mesh edges; conjugate gradients uses fixed relative tolerance
  1e-10 and iteration cap 1000 (no dense fallback).
- ARAP: per-triangle proper rotation from cyclic rest/current edge vectors; each unique edge target is
  the mean of its adjacent triangle rotations applied to the rest edge; hard pins (`strength = 1`) are
  eliminated from the reduced system (fixed pins target `rest`, movable pins `position`); soft pins
  (`0 < strength < 1`) add diagonal `strength * degree` and matching RHS penalty. Components with no
  hard/soft constraint are frozen at rest so the reduced matrix stays SPD. Non-finite rest/pin
  coordinates throw `RangeError`; deformed triangles with sign change or |area| ≤ 1e-12 return warning
  `arap-inverted-triangles` plus sorted indices, and non-finite output returns `arap-non-finite` with
  the computed positions.
- Commands: `npm run typecheck`, `npx vitest run packages/core/test/solvers/arap.test.ts` (11 tests),
  `npm test` (20 files / 168 tests), `npm run build`. All pass.
- Measured (built core): identity pose max error 0, 1 iteration; uniform translation max error
  8.9e-16, 2 iterations; 6x6 grid fixed + moved corner 10 iterations, `converged: false` at the absolute
  1e-6 tolerance, hard-pin residual 0, max edge stretch 1.633, no inversion; soft pin at strength 0.8
  moved 0.876 of a 1.0-unit target displacement and kept a 0.124 residual. Fixture (1,371 vertices /
  2,142 triangles, three pins) 10 iterations, hard-pin residual 0, max edge stretch 1.216, no inversion,
  median solve 126.6 ms (119–150 ms over 5 runs), warning `arap-not-converged`. Sparse CG test:
  12 iterations, relative residual 1.7e-16.
- Deviations: the default 10-iteration cap does not meet the absolute 1e-6 position tolerance on
  nontrivial grid/fixture poses; the result reports `converged: false` and `arap-not-converged` rather
  than loosening the contract. No mesh/options/fixture defaults changed.
- Risks: fixture convergence at the default cap is not proven, and ~127 ms for 10 iterations is above a
  single 60 fps frame (performance/quality review belongs to task 14); thin slivers could still invert
  for larger poses (inversion reporting works, no fallback/MLS yet). No field, UI, MLS, or export code
  was added.

### 2026-10-20 — 10 Rigid MLS solver and registry

- Added `packages/core/src/solvers/mls.ts` and `solvers/index.ts`, exported through the core index.
  Rigid MLS uses `w_i = strength_i / (||p - rest_i||² + ε²)` with `ε = 1e-6` viewBox units
  (`MLS_FALLOFF_EPSILON`), weighted rest/current centroids, and the optimal proper rotation from
  the weighted covariance. Fixed pins use `current = rest`; `strength = 0` pins do not contribute;
  no contributing pins is the exact identity. Every mesh vertex is mapped independently, so the
  result has the same `SolveResult` shape as ARAP with `iterations: 0`; collapsed/inverted and
  non-finite output are reported through `invertedTriangles`/warnings.
- Registry: `createSolver('arap' | 'mls', options?)` fixes the selected type (constructor options
  are defaults, call options override them) and exposes `solve`/`solveWithFallback`; top-level
  `solveWithFallback(input)` selects from `input.options.type`. ARAP non-finite/inverted results are
  replaced by MLS only when the effective `fallback` is `'mls'`, and the MLS result is returned with
  warning code `solver-fallback-mls`. With `fallback: 'none'` the ARAP result is returned unchanged;
  selecting MLS never silently switches to ARAP. `SolverOptions` and the default solver were not
  changed; no field, UI, or export code was added.
- Commands: `npm run typecheck`, `npx vitest run packages/core/test/solvers` (23 tests),
  `npm test` (22 files / 180 tests), `npm run build`. All pass.
- Timings (built core, fixture 1,371 vertices / 2,142 triangles, three pins): MLS 3.6 ms with no
  warnings/inversions (test run 2.6 ms), versus ARAP ~183 ms in the same process. MLS is a direct
  O(vertices × pins) solve and is well inside a frame budget at this size.
- Deviations/risks: inverse-distance falloff was chosen over a Gaussian with configurable radius, so
  no new option field was added to the task-08-owned `SolverOptions`; MLS is global and not
  shape-aware like ARAP; inverse-square weights may over-localize very near a pin and extreme pin
  configurations can still invert triangles (reported, not repaired); point location/outside-mesh
  evaluation remains task 11.

### 2026-10-20 — 11 Deformation field, point location, posed insertion

- Added `packages/core/src/mesh/pointLocation.ts` and `packages/core/src/session/field.ts`, exported
  through the core index. Session integration: `solve()` runs the task-10 registry
  (`createSolver(type, options).solveWithFallback`) **from the immutable rest mesh**, merges its
  deduped warnings into `session.warnings`, and caches the field; `getDeformationField()` solves on
  demand and returns the cached field; `isIdentity` exposes the exact-rest fast path. Any pin or
  mesh edit (and `restore`) invalidates the cache; old field values are never mutated.
- **Point location:** deterministic uniform grid (`createTriangleGrid`) stored as CSR cell → triangle
  lists in ascending triangle-index order. Fixture (1,371 vertices / 2,142 triangles): **38 × 57
  cells**, cell size 1.396 units, 6,669 cell→triangle entries. Tolerance is barycentric
  `POINT_LOCATION_BARYCENTRIC_EPSILON = 1e-12`, i.e. a point may sit up to ≈1e-12 × triangle height
  outside an edge and still be located — measured max **4.0e-12 viewBox units** on the fixture
  (23 sampled edges: 19 located at +1e-12, none additional at +1e-11). Shared edges/vertices resolve
  to the first containing triangle in ascending index order and produce identical interpolated
  points from both adjacent triangles (max 1e-12); corner points give one-hot weights.
- **Outside mesh:** default `'nearest'` = closest surface point of the closest rest triangle, mapped
  with its clamped edge barycentrics (continuous, finite, piecewise-linear fold at the boundary;
  ring search verified against an exhaustive edge scan for 120 probes, max distance difference
  < 1e-9). `'mls'` evaluates the same rigid MLS point transform the solver uses (additive
  `createMlsPointTransform` in `solvers/mls.ts`; `solveMls` now calls it, MLS output/tests unchanged).
  Without contributing pins the MLS fallback is the identity. Measured a **1.96-unit gap** between
  the `'nearest'` and `'mls'` results at a point just outside the fixture mesh — the MLS outside
  field does not meet the boundary interpolation, reported as a risk, not hidden.
- **Inverse mapping:** grid over the **deformed** triangles (built lazily); current barycentrics are
  mapped back onto the rest triangle; posed points outside the deformed mesh return `null` (no
  extrapolation). Round-trip over 127 interior fixture probes: max error **1.5e-13** (MLS pose) and
  **6.1e-14** (ARAP pose).
- **Posed pin insertion:** `addPinAtCurrent(x, y)` inverse-maps the posed click to rest, inserts the
  pin there (normal task-08 insertion/snapping), sets the pin `position` to the click, then extends
  the previous solved positions with the inserted vertex's forward image instead of re-solving, so
  the pose does not jump: immediate max vertex shift **0** (field is the identical mapping).
  Measured rest error 0 (MLS) / 1.5e-14 (ARAP); after an explicit re-solve the pose shift is
  2.9e-14 (MLS) / 4.5e-9 (ARAP) and the new hard pin is honored within 1e-6. Clicks outside the posed
  mesh throw `PinInsertionError('outside-mesh')` with warning `pin-outside-posed-mesh` and leave the
  session unchanged. Identity poses take the exact fast path (raw click = rest).
- Determinism: identical input gives identical grid CSR arrays, batched/scalar results, inverse
  results, and session positions across sessions. Batched 4,000 interior transforms = 4.2 ms and
  equals repeated scalar calls exactly (0 error). Fixture solve+field build: MLS 5.3 ms, ARAP 35.5 ms.
- Commands: `npm run typecheck`, `npx vitest run packages/core/test/session/field.test.ts`
  (19 tests), `npm test` (23 files / 199 tests), `npm run build`, plus a Node import of
  `packages/core/dist/index.js` confirming the new exports resolve.
- Deviations: (1) the task-08 stub test in `test/session/pins.test.ts` was narrowed to the remaining
  `exportSVG`/`serializeRig` stubs because task 11 replaces the `solve`/`getDeformationField`/
  `addPinAtCurrent` stubs; (2) `solvers/mls.ts` gained the shared point-transform helper (behavior
  preserved, MLS tests unchanged); (3) `SessionInitOptions.field` (outside fallback) is
  construction-time configuration, deliberately not part of `SessionSnapshot`/rig state.
- Risks: `outside: 'mls'` is discontinuous at the mesh boundary (nearest is continuous but not
  smooth); `mlsPins` are validated against the rest mesh vertex count, so pins from a different mesh
  revision throw `RangeError`; identity is a bit-for-bit comparison, so a solver returning rest
  within 1e-16 would count as non-identity (ARAP and MLS return exact rest for unconstrained poses);
  the grid caps total entries (4M) by enlarging cells, which only coarsens point location; per-point
  mapping still allocates a `Vec2` (MLS outside evaluation is O(pins) per point).

### 2026-10-20 — 12 Editor pin tools and live deformation preview

- Added `packages/core/src/svg/preview.ts` (`computePreviewPathData(record, field, options?)`, exported
  from the core index) and `apps/editor/src/components/PinLayer.tsx`; extended the typed editor store
  (`state/editorState.ts`) with a `rig` slice holding the `RigSession`, parsed document/path records,
  current field, selected pin, preview `d` strings, solve/preview durations, pose state, and session
  warnings. Import now keeps the parsed document and path ordinals; the artboard writes preview `d`
  onto the mounted paths (outside React) and restores `originalPathData` byte-for-byte.
- Tools/interactions: Select/Move click-select and movable-pin drag; Add Pin at click (rest insert or
  `session.addPinAtCurrent` inverse-map when posed, with outside-mesh rejection warning); background
  drag/space/middle-button pan (existing); wheel zoom around cursor + Fit/100%; Delete/Backspace;
  arrow nudge (Shift = 5 units); Escape cancels a drag (restores drag-start position) or clears
  selection; L/selected-pin buttons lock/unlock and delete; Toolbar Reset Pose and Cmd/Ctrl+Shift+R
  return pins to rest. Movable pins are target rings, fixed pins are squares with a cross; selected
  pins get a dashed focus ring. Radii are `pixels / zoom` and strokes use `non-scaling-stroke`, so pin
  size is visually constant across zoom.
- Coordinate conversion: client pixels → root viewBox via `artboard-svg.getScreenCTM().inverse()`
  (camera fallback only when no CTM); preview maps path-local → root with the record `ctm`, applies
  the field in root space, then inverse-`ctm` back to path-local before writing `d`. This keeps the
  `fill-rule`, subpath boundaries, and the element's own transform intact. Pins are stored/rendered in
  root coordinates. Preview defaults: flatten tolerance `0.02` local units, precision 3; identity
  fields return the original `d` untouched (the reset fast path). Preview is explicitly labeled
  preview-only in code/UI and does not claim export fidelity.
- Live update: one pending `requestAnimationFrame` at most; rapid pointer moves only update the
  session pin position and coalesce to the latest pose before one solve + preview regeneration. Any
  edit invalidates the session field; solves always start from the immutable rest mesh.
- Measured on the fixture at default mesh (1,371 vertices / 2,142 triangles), built core, 7 runs:
  **ARAP solve median 135.1 ms (127.4–197.5), preview all 8 paths median 1.5 ms (1.3–3.6), combined
  ~136.6 ms**; browser drag status showed **solve 140 ms, preview 1.2 ms**. MLS (not the default):
  solve median 1.4 ms (1.0–3.8), preview 1.7 ms, combined ~3.1 ms. Preview at tolerance 0.02 emits
  1,649 commands (vs 3,926 flattened points at 0.002; 1,244 at 0.05). The plan's <33 ms interactive
  target is **missed with default ARAP** and met by MLS; no solver/mesh contract or default was
  changed. Mitigation applied: rAF coalescing plus a documented drag-time preview tolerance; the
  final export contract remains untouched for task 15/16.
- Posed insertion: the e2e test adds a pin on the currently posed artwork and compares every numeric
  path token before/after; max delta < 0.01 (preview rounding) and pin count/selection update. Manual
  headless check (screenshot evidence): torso pin fixed at root `(38.02, 37.38)`, wrist pin at
  `(61.93, 3.58)` dragged `(-36, +26)` px — local bend remained recognizable; ARAP inverted a few
  thin-hand triangles and the registry fell back to MLS (warnings shown, finite output). Reset was
  verified byte-identical to a fresh import's path data, and the e2e reset suite compares exact `d`
  strings.
- Commands: `npm run typecheck`, `npm test` (24 files / 207 tests), `npm run build`,
  `npm run test:e2e` (18 tests: task-01 smoke, task-07 shell, 8 task-12 pin tests). Added
  `packages/core/test/svg/preview.test.ts` and `apps/editor/test/pins.spec.ts`; updated the task-07
  placeholder assertions for the now-enabled Add Pin and Reset Pose buttons. Evidence screenshots:
  `test-results/task-12-imported.png`, `task-12-manual-rest.png`, `task-12-manual-drag.png`,
  `task-12-torso-wrist-*.png`.
- Deviations/risks: lock/delete live in the tool palette (needed to exercise fixed pins; inspector is
  still task 13); `ImportedArtwork` now carries `parsed` + `pathOrdinals`; pinned DOM mapping assumes
  DOMPurify does not drop direct `<path>` elements (ordinal mismatch would target the wrong path);
  root-level SVG transforms remain unaccounted for per task 03; ARAP at the default 10-iteration cap
  is well above one frame and reports `arap-not-converged`, and thin wrist poses can invert and fall
  back to MLS; session solver warnings can accumulate one entry per solve (unique messages are shown
  in the inspector, but warning/history coalescing belongs to task 13).

### 2026-10-20 — 13 Inspector, history, mesh/solver controls

- Added the inspector pin list (select/rename/lock/delete, fixed/movable + strength state), selected-pin
  name/fixed/strength/position readouts, mesh show/hide + dilation/density with simplify/raster under
  progressive disclosure, advanced ARAP/MLS + max-iterations + fallback/inversion settings, and warnings
  with stable codes. Toolbar Undo/Redo and Cmd/Ctrl+Z / Cmd/Ctrl+Shift+Z are live; Save/Load/Export remain
  disabled placeholders. Status now shows current mesh counts, solver type/duration, mesh rebuild time,
  selected pin, warning count, and an unsaved-changes flag.
- History is snapshot-based in the editor store around `RigSession.snapshot()`/`restore()` (mesh + pins +
  pose + solver + warnings). Every pin add/delete/rename/lock/strength/position edit, nudge, reset, mesh
  change, and solver change pushes one entry; redo invalidates on a new edit. A pointer drag pushes at drag
  start and commits at drag end (no per-move entries); Escape cancels the drag by restoring the exact
  drag-start snapshot and dropping the pending entry. Undo/redo restores mesh/pins/pose, re-solves and
  re-renders, and keeps the selected pin only when it still exists. Dirty is set by the first real edit and
  is deliberately not cleared by undo/redo (only a future save/load will clear it).
- Mesh regeneration lives in core: `RigSession.rebuildMesh(options)` regenerates from the parsed source,
  reinserts every pin at its rest position in pin order while preserving IDs/names/rest/current positions/
  fixed/strength, and is atomic. If generation or any insertion fails, the previous mesh and pins stay
  active and warning `mesh-rebuild-aborted` explains the fix. The editor shows a one-frame busy/disabled
  state, measures the rebuild (observed 100–151 ms headless for the fixture at density 1.5–1.6), then
  re-solves/re-renders; a solve failure keeps the new mesh and adds `mesh-solve-failed`. One rebuild is one
  undo entry. Core additions (contracts preserved): `RigSession.setSolverOptions`, `rebuildMesh`,
  `SessionInitOptions.meshSource`, `MeshRebuildError`, `MeshRebuildResult`. No core defaults or solver
  semantics changed.
- Resolved §14/A8: mesh changes either preserve all pins or abort with the old mesh/pins and an actionable
  warning. §14.2 remains unresolved but strength 0–1 is exposed (no radius/region control). §14.4 exposes
  the wireframe only (no original-silhouette comparison). §14.1/§14.3/§14.6 stay open for tasks 14/06/19;
  §14.5 is unchanged from task 12; §14.7 remains task 07's recorded derived-viewBox behavior. No named-pose,
  export, save/load, or runtime UI was added.
- Commands: `npm run typecheck`, `npm test` (25 files / 211 tests), `npm run build`, `npm run test:e2e`
  (23 tests: 5 new task-13 inspector/history specs). Manual headless check: advanced mesh/solver sections
  collapsed by default and open on demand, disabled actions visibly dimmed, three-pane widths unchanged
  before/after opening details and adding a pin, no console errors; evidence
  `test-results/task-13-manual-inspector.png`.
- Risks: mesh regeneration is synchronous after one paint yield (above a 60 fps frame but under the 1 s
  target; controls are disabled meanwhile). Solver warnings are coalesced for display by code, but core
  session warning arrays can still accumulate per solve/snapshot. Pin rest values are preserved exactly;
  if reinsertion snaps to a nearby vertex/edge, `meshVertex` can differ by <= `PIN_POINT_EPSILON`. History is
  in-memory only; no persistence until task 19. ARAP remains the default and may still fall back on thin
  poses pending task 14.

### 2026-10-20 — 14 M2 review gate

- Review: `md/features/001_initial_implementation/reviews/m2-review.md` (screenshots under
  `reviews/assets/`). Pose: fixed `Torso` at `(38.359, 36.482)`; movable `Right Hand` rest
  `(62.333, 4.333)` → `(57.333, 7.833)`; movable `Left Leg` rest `(30.391, 55.758)` →
  `(27.891, 60.758)`, next to the disconnected thin marks. Pins were inserted through the headless
  editor and the pose was reproduced in core and Playwright (actual browser pin coords within `5e-6`
  of the requested values).
- Benchmarks added: `packages/core/bench/m2.bench.ts` (ARAP/MLS solve + field, preview regeneration,
  repeated pose/reset) and real mesh generation at defaults; the task-01 `scaffold.bench.ts` placeholder
  was removed. `npm run bench` runs 5 benchmarks in ~4.1 s. Measured means: mesh **110.3 ms**;
  ARAP solve+field **137.7 ms**; MLS solve+field **4.4 ms**; preview 8 paths **3.6 ms**; 3 pose/reset
  cycles **401.7 ms** (~133.9 ms/cycle). Browser status: ARAP 132–133 ms solve, MLS 0.8 ms, preview
  ~1 ms. Core medians: ARAP solve 131.5 ms, MLS 1.18 ms, field ~1.2–1.5 ms, preview ~1.3 ms.
- ARAP raw: 10 iterations, not converged, **1 inverted triangle (index 823)**, max edge stretch 1.633×,
  area ratio 0.347–2.223. MLS: 0 inversions, max stretch 1.333×, area ratio 0.758–1.368. Default ARAP
  falls back to MLS (`solver-fallback-mls`) but still pays ~133 ms; the fallback field is bit-identical to
  MLS. Reset was byte-exact 10/10 core and 5/5 browser cycles; warnings were visible in the UI. A control
  with the left-leg pin 0.005 units from a rest vertex amplified ARAP to 3 inversions and 67.9× stretch.
- Validation: `npm run typecheck`, `npm test` (25 files / 211 tests), `npm run test:e2e` (23 tests),
  `npm run bench` (5 benchmarks), and `npm run build` all pass. No production defaults or fixture were
  changed; no M3 work was started.
- **Recommendation (flagged, not applied):** switch the default solver to **MLS** for interactive editing
  because ARAP misses the < 33 ms target by ~4× and inverts on this pose, while MLS is ~0.8 ms and
  inversion-free. The current default remains ARAP + MLS fallback pending explicit approval. Residual
  risks: ARAP fallback cost/is noisy warnings, `inversionPolicy` is not consulted by the registry (UI/contract
  mismatch), pin-near-vertex slivers, MLS global falloff, and headless-only visual review.
- **Approved decision (post-gate):** the user approved the M2 recommendation. Applied
  `DEFAULT_SOLVER_OPTIONS.type = 'mls'` (all other defaults unchanged; ARAP remains selectable).
  The registry now honours `inversionPolicy`: inverted ARAP falls back only with `'fallback'`;
  `'warn'` returns the ARAP result with its warning; non-finite ARAP still falls back whenever
  `fallback: 'mls'`, and every substitution emits `solver-fallback-mls`. Added an MLS exact-rest
  identity fast path so reset stays byte-exact. Updated default assertions, editor/e2e expectations,
  and the bench label. Validation: `npm run typecheck`, `npm test` (25 files / 216 tests),
  `npm run build`, `npm run test:e2e` (23 tests), `npm run bench` (5 benchmarks) all pass. Browser
  default drag: MLS 0.7 ms solve + 1.5 ms preview; ARAP remains selectable. Follow-up risk: MLS is
  global rather than shape-aware, and `inversionPolicy: 'warn'` deliberately exposes finite inverted
  ARAP geometry for visual inspection; live/human visual review is still advisable. No M3 work started.

### 2026-10-20 — 15 Bézier reconstruction

- Added `packages/core/src/svg/reconstruct.ts` (`ReconstructOptions`, `reconstructSubPath`,
  `computeDeformedPathData`, documented 3/0.01/8 defaults) and exported it from the core index.
  The normalized path is mapped local → root with the record CTM, adaptively reconstructed in posed
  root space (de Casteljau at 0.5, candidate controls transformed, error checked at t=0.25/0.5/0.75),
  then inverse-mapped back to local. Lines stay `L` when the transformed midpoint is within tolerance
  of the chord, otherwise become a cubic; quadratics remain `Q` unless subdivided; arcs arrive as
  cubics from task 02. Subpaths stay separate, explicit `Z` survives, and a deformed `Z` closing line
  is reconstructed explicitly before `Z` rather than shortcutting it. The depth cap emits the current
  candidate (no invalid geometry or loop); at max depth the error may exceed tolerance but is capped.
- Identity is byte-exact before option validation and before any round-trip; reset remains exact.
  Numeric output is rounded/trimmed and throws on non-finite coordinates. `preview.ts` is now a thin
  deprecated wrapper over `computeDeformedPathData` (same function, no divergence). The editor imports
  the shared reconstruction directly. Drag-time previews use `curveTolerance: 0.05`; pointer-up and
  `endPinStrengthEdit` cancel any pending frame and flush the export tolerance `0.01`.
- Measured on the M2 review pose (default MLS, fixture 8 paths / 112 subpaths): export-tolerance
  reconstruction emits **683 → 751 drawing segments (1.10×)**, dense source-sample error
  **≤ 0.0088 root units**; drag tolerance 0.05 emits **650 segments (13.4% fewer than 751)**.
  Built core preview for all 8 paths: **3.6 ms median** at 0.01 (2.97 ms at 0.05) vs task 12's
  polyline ~1.5 ms, still well inside an interactive frame for MLS. Every output parses as absolute
  `M/L/C/Q/Z` with no `NaN`/`Infinity`; `maxSubdivisionDepth` 0/2 caps were verified on a hostile
  tolerance with bounded segment counts and no hang.
- Commands: `npm run typecheck`, `npx vitest run packages/core/test/svg/reconstruct.test.ts`
  (8 tests), `npm test` (26 files / 225 tests), `npm run build`, `npm run test:e2e` (23 tests).
  Added `packages/core/test/svg/reconstruct.test.ts`; updated `preview.test.ts` for the shared
  reconstruction API, and the editor store for drag/final tolerances. No solver, field, fixture,
  mesh defaults, or export-structure behavior changed.
- Risks: the error check samples only three points per candidate, so between-sample deviation can
  slightly exceed the nominal tolerance (measured fixture dense error stayed below it); the depth cap
  is silent because the string API has no warning channel; explicitly reconstructing `Z` closures and
  line bending adds segments versus the source; drag-time output can visibly differ by up to the
  0.05 tolerance until pointer-up; preview cost rose from the polyline baseline. Options validate
  precision 0–12 and max depth 0–16; the existing M2 bench label still says tolerance 0.02 although the
  deprecated preview wrapper now uses the shared 0.01 default.

### 2026-10-20 — 16 Export structure preservation

- Added `packages/core/src/svg/export.ts` (`ExportOptions`, `ExportResult`, `exportSvg`, `SvgExportValidationError`,
  documented 3/0.01/8 defaults) and exported it from the core index. Export deep-clones the sanitized document,
  deforms rendered `<path>` records in root space through task 15, inverse-maps to local space with the record CTM,
  and sets only `d`; groups/transforms/nested `<svg>`, root `viewBox`/`width`/`height`, styles/classes, fill/clip
  rules, filters/masks/clip paths, comments, and element order are preserved. Paths inside `defs`, `clipPath`, `mask`,
  `filter`, `pattern`, `marker`, `symbol`, and `foreignObject` are preserved but not deformed. Identity returns
  `parsed.svgText` exactly.
- Unsupported content is preserved with one `unsupported-content` warning per kind (text/image/filter/mask/
  clip-path/use/foreignObject); `preserveUnsupported: false` is rejected rather than dropping content. Every export
  is validated: raw XML parses, core re-parses it, all/supported path counts and 112-fixture subpath count match, no
  script/event handler/external href/new raster `<image>`, and no `NaN`/`Infinity` in path data.
- Evidence: transformed group `translate(10 20) scale(2)` kept its transform and the path moved by the expected
  CTM-inverse `(10,5)` in group-local space; nonzero/evenodd compound paths kept both subpaths and fill rules;
  donut fixture kept its evenodd hole (inner bounds stayed strictly inside the translated outer); unsupported
  fixture kept text/image/filter/mask/clipPath/use, skipped the clipPath definition path, and reported 6 warnings.
  Fixture translation export: **15,864 bytes**, 8 paths / 112 subpaths, segments **630 → 631**; identity output is
  byte-identical to the sanitized source. Added deterministic, re-parse, no-raster/no-external, and defaults tests.
- Editor: enabled Export SVG (disabled until an artwork is ready), exports the current parsed document plus
  `session.getDeformationField()`, downloads `<source>-deformed.svg`, reports size/status, and surfaces failures as a
  status message plus `export-failed` warning. Playwright imports the fixture, adds/drags a pin, downloads the SVG,
  and verifies browser parsing, 8 vector paths, preserved viewBox, and no script/image/event/external refs.
- Implemented the task-08 `RigSession.exportSVG(options?)` wrapper (returns the exported string) and narrowed the
  remaining session-stub test to `serializeRig`. Deviations/risks: export validation adds a second parse per export;
  definition/reference paths are deliberately not deformed (so `<use>`/clip/mask definitions do not follow the pose);
  identity still returns unsupported-content warnings; nonlinear poses can grow path segments/output beyond the small
  translation measurement; `preserveUnsupported: false` is an explicit error under the never-drop contract.
- Commands: `npm run typecheck`, `npx vitest run packages/core/test/svg/export.test.ts` (12 tests), `npm test`
  (27 files / 237 tests), `npm run build`, `npm run test:e2e` (24 tests).

### 2026-10-20 — 17 M3 visual/export review gate

- Review: `md/features/001_initial_implementation/reviews/m3-review.md`; PNG/SVG evidence under
  `reviews/assets/m3-*`. **Gate decision: pass-with-caveats** (all automated/structural checks pass;
  human and vector-editor inspection remain unverified). No export contract, fixture, or default changed.
- Added root dev deps `@resvg/resvg-js` 2.6.2, `pngjs` 7.0.0, `pixelmatch` 8.0.0, `@types/pngjs` 6.0.5;
  deterministic helper `packages/core/test/visual/raster.ts` (same renderer, fixed width/background,
  `includeAA: false`) and six tests in `packages/core/test/visual/m3-visual.test.ts`. Evidence generation is
  opt-in with `M3_WRITE_EVIDENCE=1` so normal `npm test` stays read-only.
- Metrics (480×700 fixture raster): no-op source vs identity export **0/336,000 pixels (0.0000%)**; M2 review
  pose **30,474/336,000 (9.0696%)**, ink centroid delta 36.85 px; final preview vs export **0/336,000
  (0.0000%)**; drag preview 0.05 vs export 0.01 **35/336,000 (0.0104%)**; Chromium preview vs downloaded
  export **0/337,440, max channel delta 0**. Synthetic transform 4,608/90,000 (5.1200%); donut 9,222/90,000
  (10.2467%).
- Structure: fixture **8 paths / 112 subpaths before and after** export, all output shapes `<path>`, no
  `<image>`/script/event/external reference/`NaN`; `viewBox` preserved. Evenodd donut retains 2 subpaths and
  a 25/25-background hole patch under a non-affine warp (ring sample remains ink); `translate(10 20) scale(2)`
  group is preserved and a root `(20,10)` translation lands at local `(10.000, 5.000)`. Export size 12,220 →
  23,859 bytes (1.95×), segments 630 → 751 (1.19×), built-core export median 5.63 ms.
- Commands: `npm run typecheck`, `npm test` (28 files / 243 tests), `npm run test:e2e` (25 tests),
  `npx vitest run packages/core/test/visual`, `M3_WRITE_EVIDENCE=1` visual/e2e runs, `npm run build` (pass;
  editor bundle 522.67 kB / 165.94 kB gzip with Vite chunk warning). Added
  `apps/editor/test/m3-visual-export.spec.ts` for the browser preview/export canvas comparison.
- Limitations/risks: visual review is headless (resvg + Chromium screenshot); no human live drag or vector
  editor opening was performed, so those remain unverified for task 24. Hole/transform cases are synthetic
  because the fixture has neither; pixel ratios are render-scale dependent; drag preview intentionally differs
  by tolerance 0.05 until pointer-up; definition/reference content is preserved but not deformed (task 16
  behavior). MLS global falloff and the Vite bundle-size warning are carried forward. No persistence/runtime
  work started.

### 2026-10-20 — 18 Rig schema and persistence

- Added `packages/core/src/rig/{schema,errors,hash,serialize,load,migrate}.ts` and a leaf
  `version.ts` (`CORE_VERSION` moved there so serialization can record `meta.appVersion` without an
  index cycle), all exported through the rig/core indexes. `zod@^4.6.7` is a new core dependency.
  No pin/solver/export semantics changed.
- **Schema surface** (Zod is the source of truth; `RigDocument`/`RigSource`/`RigMesh`/`RigPin`/
  `RigSolver`/`RigPose`/`RigMeta` are inferred): `{ format: "big-rig", version: 1, source: { fileName,
  sha256 (64 lowercase hex), viewBox: [x,y,w,h] with positive w/h, embeddedSvg: string|null }, mesh:
  { generator: { name, version, options: { rasterResolution, dilation, simplifyTolerance,
  targetEdgeLength, minHoleArea, maxComponents? } }, vertices: [x,y][], triangles: [i,i,i][] }, pins:
  [{ id, name, rest, position, fixed, strength 0–1, meshVertex }], solver: { type: "arap"|"mls",
  options: { maxIterations, tolerance, weights: "uniform", fallback: "mls"|"none",
  inversionPolicy: "warn"|"fallback" } }, poses?: [{ id, name, positions: { pinId: [x,y] } }],
  meta: { createdAt (ISO-8601), appVersion } }`. The schema carries no defaults (solver settings must
  be stated), and one parse rejects non-finite/NaN coordinates (including `1e999` JSON), unknown format,
  unsupported versions, out-of-range triangle indices, duplicate pin/pose IDs, missing pin `meshVertex`,
  stale pose pin references, invalid solver options, and meshes that fail `validateMesh` (with `field.path:`
  readable issues).
- **Hash target:** the canonical source is the task-03 sanitizer output (`parsed.svgText` for a session).
  `sha256Hex`/`hashCanonicalSource` SHA-256 the canonical UTF-8 text via `globalThis.crypto.subtle`
  behind `hashSvgSource`/`canonicalRigSource` helpers (same path in browsers and Node; no Node-only
  fallback). `serializeRig` always recomputes the hash and stores that same canonical string when
  `embedSource: true`; it never hashes pre-sanitization or DOMPurify output. On the fixture the canonical
  source is byte-identical to the file and hashes to `68e26c4a…76954` (the recorded fixture hash).
- **Serialization:** `serializeRig(session, { embedSource?, fileName?, viewBox?, createdAt?, appVersion? })`
  → `Promise<RigDocument>`, paired files by default (`embeddedSvg: null`), deterministic for identical state
  plus a fixed `createdAt` (`createdAt` otherwise defaults to now), poses emitted only when non-empty with
  sorted pin keys. `RigSession.serializeRig` is now a thin wrapper (the task-16 stub test was replaced).
- **Loading:** `loadRig({ svg?, rig, allowSourceMismatch?, field? })` accepts an object or JSON text, uses
  the embedded canonical source when `svg` is omitted (errors clearly when neither exists), sanitizes the
  supplied SVG before hashing, reuses the stored mesh verbatim (**never regenerates**), restores pins,
  positions, solver options, and poses, and re-derives `MeshData.stats` (bbox + triangle-connectivity
  component count). Hash policy is three-state: omitted → load with `rig-source-mismatch` warning,
  `true` → same warning, `false` → `RigSourceMismatchError`. A `rig-viewbox-mismatch` warning flags a rig
  viewBox that disagrees with the SVG. Fixture (default mesh + 2 pins): 1,373 vertices / 2,146 triangles,
  serialize 15 ms, load 14 ms, paired 62,994 bytes / embedded 75,262 bytes, solved field and exported SVG
  bit-equal after load, byte-identical deterministic output, no warnings.
- **Migration:** `migrateRig(raw)` normalizes object/JSON text, checks `format`/`version`, applies registered
  ascending steps (`RIG_MIGRATION_STEPS` is empty for v1), then schema-validates and mesh-validates. v1 is
  current; newer versions (`> 1`), non-integer/missing versions, versions `< 1`, and unknown formats fail
  with explicit `RigError` codes/messages (upgrade or re-save guidance). Round-trip tests cover v1.
- **Validation relaxations / deviations:** (1) `mesh.generator.options.maxComponents` is optional (it was
  added after plan §6.2) and defaults on load; the five documented options are required. (2) `MeshData.stats`
  and mesh-generation warnings are derived diagnostics and are not serialized; stats are recomputed on load
  and mesh warnings are empty after loading. (3) Poses are serialized only for pins that still exist (stale
  entries dropped), while loading rejects unknown pose pin IDs and duplicate pose IDs. (4) Serialization
  requires a source viewBox/fileName; the editor session does not yet carry them, so `fileName`/`viewBox`
  options let task 19 supply the imported file name and task-07 derived/working viewBox. (5) Added
  `packages/core/src/version.ts` and turned `index.ts`'s `CORE_VERSION` into a re-export (public name
  unchanged).
- Commands: `npm run typecheck`, `npx vitest run packages/core/test/rig` (37 tests), `npm test` (32 files /
  280 tests), `npm run build`; plus a Node check of the built core against the fixture (hash, round-trip,
  determinism, embedded load) and a `dist` export listing. Added `packages/core/test/rig/{helpers,roundtrip,
  hash,validation,migrate}.test.ts`.
- Risks: Zod grows the editor bundle from 522.67 kB (165.94 gzip) to 622.41 kB (194.64 gzip); the Vite
  chunk warning is unchanged. Stored hashes depend on the sanitizer's serialized output being stable — a
  sanitizer change that rewrites canonical text will make existing rigs report a source mismatch (warn by
  default, error with `allowSourceMismatch: false`). Hashing needs `TextEncoder` + Web Crypto (documented
  error otherwise). Determinism requires passing `createdAt`. Loading trusts the stored generator options
  as provenance (the mesh is reused as-is, never regenerated), and a derived-viewBox session still needs
  task 19 wiring. Named-pose UI remains out of scope.

### 2026-10-20 — 19 Editor save/load and history completeness

- Added editor rig I/O (editor/tests only; core untouched): toolbar Save Rig / Load Rig… / an
  `Embed source` toggle, a multi-file rig picker (`.json` + optional `.svg`,
  `application/json`/`image/svg+xml`), accessible in-app dirty/mismatch dialogs, and a status bar
  source file + SHA-256 prefix + rig file (`paired|embedded · hash match|mismatch`). New modules:
  `editor/src/import/rigIO.ts` (file selection, core `loadRig`, DOMPurify boundary, path ordinals,
  hash status), `editor/src/export/downloadRig.ts`, `editor/src/components/Dialog.tsx`, and a leaf
  `editor/src/state/editorWarnings.ts` (breaks the store↔import cycle). No schema, solver, mesh, or
  fixture changes.
- Save format: `<source-base>.rig.json`, `big-rig` v1 via `serializeRig` with the imported file name
  and task-07 working viewBox. Paired mode is the default (`source.embeddedSvg: null`); `Embed
  source` stores the canonical sanitized SVG (`parsed.svgText`) and the matching SHA-256. Saving
  downloads immediately, clears dirty on success, shows the file name/size/mode, and adds **no**
  undo entry. Save failures leave dirty set and show an actionable banner.
- Load format: one rig JSON plus an optional paired SVG, or an embedded-only rig. Validation is
  entirely core `loadRig`/`migrateRig`: schema, version, mesh (no regeneration — the stored mesh is
  reused verbatim), pin `meshVertex` references, solver options. Success replaces the session and
  restores mesh/pins/pose/solver/poses, re-solves/re-renders, resets history, selection, viewport,
  warnings and dismissed warnings, then marks clean. Failure (bad JSON/schema/version/mesh, missing
  embedded source, wrong file type) leaves the artwork, pins, pose, warnings, and dirty flag
  untouched and shows a `rig-load-failed` error banner + status. Paired loads are preflighted with
  `allowSourceMismatch: false`; a hash mismatch opens a confirmation dialog with both hashes and
  does not apply until "Load anyway". Embedded-only loads use the core warning path (no separate
  file to confirm against).
- Dirty behavior: every pin/mesh/solver edit and undo/redo marks dirty; import or load while dirty
  gates the action behind an in-app Save / Discard / Cancel prompt (Save awaits a successful
  download before continuing; Discard proceeds; Cancel keeps the document). A failed load or a
  cancelled mismatch keeps both the document and dirty state. Dirty clears only on successful
  import, save, or load.
- Undo after save/load: loading resets the undo/redo stacks (document-scoped history), so no
  pre-load document is reachable; saving does not push or clear entries. Undo/redo after a save
  re-marks dirty (conservative: the in-memory document may no longer match the saved file). All
  task-13 pin/mesh/solver edits remain one entry each, with drags coalesced.
- Named poses (A6) resolved as **schema-only**: the v1 rig reads/writes `poses`, but no named-pose
  UI was added.
- Commands: `npm run typecheck`, `npm test` (32 files / 280 tests), `npm run build` (editor bundle
  639.69 kB / 199.47 kB gzip, chunk warning unchanged), `npm run test:e2e` (31 tests, 6 new in
  `apps/editor/test/rig-save-load.spec.ts`). Manual headless check (save paired rig with an ARAP
  pose, reload it): path `d` strings, 1,372 vertices / 2,144 triangles, 1 pin, and ARAP settings
  matched exactly, dirty cleared, undo disabled; evidence `test-results/task-19-manual-save-load.png`.
  Updated the task-13/07 tests that asserted Save/Load placeholders and the old immediate re-import.
- Risks/deviations: a rig saved from a derived viewBox loads with the rig viewBox (status/inspector
  explain it), but a later manual mesh rebuild inside the loaded session uses the parsed SVG (core
  `LoadRigOptions` has no `meshSource`), so derived-viewBox rigs could regenerate differently.
  Mismatch-confirmed loads intentionally place rig-space pins/mesh over the supplied artwork and
  keep both `rig-source-mismatch` and `rig-viewbox-mismatch` warnings. Dirty is conservatively true
  after undo/redo even when the state equals the saved file. Stored hashes depend on sanitizer
  output stability (task-18 risk). Import timing readout for loaded rigs only has load/purify time,
  since the mesh is not regenerated.

### 2026-10-20 — 20 M4 review gate

- Review: `md/features/001_initial_implementation/reviews/m4-review.md`; evidence under
  `reviews/assets/m4-*` (core + browser JSON results, pose/load screenshots, zero-diff images).
  **Gate decision: pass** — no schema, fixture, default, or production code changed.
- Round-trip evidence (built core, fixture): 3-pin ARAP-custom and MLS-default sessions, paired and
  embedded. Mesh vertices/triangles/generator/bounds, pins, positions, and solver options compare
  equal; solved field max diff `0` (all vertices and a 40-point sample); exported SVG byte-identical
  pre/post load, and paired vs embedded exports identical. 1,374 vertices / 2,148 triangles;
  paired 195,839 / 195,844 bytes, embedded 208,107 / 208,112 bytes; serialize 16.3 ms, load 13.9 ms
  (2-pin 62,994-byte rig). Source hash `68e26c4a…76954` matches fixture, canonical, and embedded.
- Determinism: identical state + fixed `createdAt` byte-identical; a new timestamp changes only
  `meta.createdAt`; load + re-save is byte-identical with the same timestamp and meta-only otherwise.
- Invalid input (17 cases): invalid JSON, envelope/format/version, schema, out-of-range triangle and
  pin indices, duplicate pin IDs, non-finite/NaN coordinates, degenerate mesh, stale pose refs,
  invalid solver options, missing source, and strict hash mismatch all fail with actionable codes;
  the live session/document is unchanged. Hash mismatch defaults/confirmed loads warn with
  `rig-source-mismatch` (+ `rig-viewbox-mismatch`).
- Browser manual check (headless Chromium): 2 pins (1 fixed), ARAP 7 iterations / fallback none /
  inversion warn; save paired (195,573 bytes) and embedded (207,841 bytes); reloads match path data
  exactly (max delta `0`) and artboard pixels `0 / 466,384` in both modes and after invalid loads.
  Load clears dirty and history; post-load edits undo/redo exactly to the loaded pose; save keeps
  history but undo/redo after save re-marks dirty; mismatch dialog applies nothing until confirmed.
- Commands: `npm run typecheck`, `npm test` (32 files / 280 tests), `npm run test:e2e` (31 tests),
  `npm run build`, plus the review's core and Playwright harnesses.
- Residual risks: solver/generation warnings are diagnostics and not persisted, so the warning list
  can differ after a load while the pose is exact; stored hashes depend on sanitizer stability;
  derived-viewBox rigs can regenerate differently on a later remesh; stored meshes are validated
  but not quality-proven; viewport/selection/mesh visibility are intentionally editor-only.

### 2026-10-20 — 21 Example rig fixtures

- Generated `fixtures/ink-gesture.rig.json` (paired mode, `embeddedSvg: null`, 197,013 bytes,
  SHA-256 `21a76bf0…53933f`) and `fixtures/ink-gesture.posed.svg` (31,873 bytes, SHA-256
  `90a2da0d…f0b436`) with the real core pipeline: `createSession` (sanitize → parse → default
  mesh) → `addPin`/`setPinPosition` → `solve` → `serializeRig`/`exportSVG`, via the retained
  one-off `scripts/generate-example-fixtures.mjs` (`npm run build && node
  scripts/generate-example-fixtures.mjs`, fixed `createdAt 2026-10-20T00:00:00.000Z`). No core,
  editor, solver, mesh-default, source-artwork, or planning behavior changed.
- Six pins on mesh 1,371 + 6 insertions = **1,377 vertices / 2,154 triangles**, default MLS,
  no solver warnings: `pin-1 Torso` fixed `(38.359,36.482)`; `pin-2 Chest` fixed `(34.5,31.5)`;
  `pin-3 Right Hand` `(62.333,4.333)→(57.333,7.833)`; `pin-4 Left Hand` `(16.5,5)→(26,3)`;
  `pin-5 Left Leg` `(30.391,55.758)→(27.891,60.758)`; `pin-6 Right Foot`
  `(35.5,68.5)→(38,66)`. All six inserted as triangle interiors (no vertex/edge snap).
- Source metadata matches the fixture exactly: `fileName ink-gesture.svg`, SHA-256
  `68e26c4a…76954`, viewBox `11.969478988647461 -0.8742710113525392 55.97249526977539
  81.67250747680664`. Posed export is genuine vector: 8 `<path>` / 112 subpaths, no
  `<image>`, script, event handler, `NaN`/`Infinity`, or external `href`/`src`.
- Added `fixtures/README.md` (pin table, generation/loading instructions, sizes) and
  `packages/core/test/rig/example-fixtures.test.ts` (regenerates both files byte-for-byte,
  loads the committed rig against the source, restores pins/field/exact export, checks metadata
  and 8/112 vector structure, and raster-compares editor preview vs export
  (0/336,000 pixels at 480×700; identical path data)). Added
  `apps/editor/test/example-fixtures.spec.ts`: the headless editor loads the paired files, shows
  6 pins at the saved coordinates, 1,377/2,154 mesh, 0 warnings, path data within `1e-9` of the
  committed posed geometry, and downloads an export byte-identical to `ink-gesture.posed.svg`.
- Validation: `npm run typecheck`; `npm test` (33 files / 286 tests); `npm run test:e2e` (32
  tests). A built-core Node check loaded the saved rig with `allowSourceMismatch: false` and
  exported `exportEqualsCommittedPosed: true`, 31,873 bytes, source/hash/viewBox matching,
  6 pins, 1,377/2,154 mesh, MLS, no warnings. Re-running the generator was byte-identical.
- Deviations/risks: the rig is pretty-printed (197 kB, driven by the stored 1,377-vertex mesh)
  to stay human-readable; the committed pin coordinates/mesh counts are coupled to the current
  deterministic mesh defaults, so any future mesh-default change requires regenerating the
  fixtures and updating the test constants. Runtime reproduction is deliberately left to task
  22; no runtime code was touched.

### 2026-10-20 — 22 Portable runtime example

- Replaced the task-01 runtime scaffold with a vanilla TS + Vite page (`apps/runtime-example/src/{main,fixtures,dom,runtimeApi,ui}.ts`, `README.md`). It loads the paired example rig through core `loadRig` with `allowSourceMismatch: false`, renders after core sanitize + DOMPurify, shows source/rig identity and warnings, and generates live X/Y slider + numeric controls for all four movable pins. Reset and Export use core `resetPose`/`exportSVG`; the mounted preview and the download are the same core export call.
- **Fixture loading:** direct Vite `?raw` imports from `../../../fixtures/ink-gesture.{svg,rig.json}` — no copy and no duplicate fixture. Runtime `vite.config.ts` allows the workspace root and mirrors the editor's `global: 'globalThis'` poly2tri dev shim. `apps/runtime-example/test/fixtures.test.ts` asserts both imported strings are byte-identical to the repository files.
- **Public API:** `window.bigRig` (`BigRigRuntimeApi`) exposes `version`, read-only `source` (fileName/sha256/recordedSha256/hashStatus/viewBox), `rig`, `pins` (id/name/fixed/strength/meshVertex/rest/position), `mesh` (vertices/triangles/components/generator/bbox), `solver`, `posed`, `warnings`, `snapshot`, and `setPin(id,x,y)`, `setPins(record)`, `reset()`, `exportSVG(options?)`. Metadata and nested positions are frozen; the surface is typed and documented in code comments and the app README.
- **Programmatic demo (headless Chromium, dev server):** identity `ink-gesture.svg` / `68e26c4a…76954` / `big-rig v1 · paired · SHA-256 match`; 1,377 vertices / 2,154 triangles / 1 component; 6 pins (4 movable); 0 warnings; saved pose rendered. `setPin('pin-3', 61.5, 7.5)` moved the right hand to `(61.5, 7.5)` and changed rendered numeric tokens `4174,8,8,18,14,14,10,8 → 4030,8,8,18,14,14,10,8`; export/download was 30,843 bytes, 8 paths, byte-identical to the API export; reset reported `posed: false` and path data exactly equal to the source SVG. Playwright `setPin('pin-4', 23, 6.5)` evidence: 8 paths, numeric tokens 4254 → 4110. Screenshots `test-results/task-22-runtime-{saved-pose,programmatic-pose,rest}.png`.
- **Error handling:** production loads always use `allowSourceMismatch: false`. Documented test-only hooks `?rig=missing` and `?rig=mismatch` render `runtime-error` (`missing-source` / `source-hash-mismatch`) with the page header and an actionable message instead of a blank stage; unknown `rig` values are ignored. `apps/runtime-example/test/runtime.spec.ts` covers both paths.
- **Playwright:** root config now has `editor` and `runtime-example` projects with separate `testDir`/`baseURL` plus a two-entry `webServer` array (4780/4781); added `test:e2e:editor` / `test:e2e:runtime` scripts. Seven new specs cover fixture load without console errors, control-driven geometry changes, programmatic `setPin`/`setPins`, read-only metadata, reset to the original artwork, downloadable/valid SVG, and missing/mismatched rigs.
- Commands: `npm run typecheck`; `npm test` (34 files / 288 tests); `npm run build`; `npm run test:e2e` (39 tests: 32 editor + 7 runtime); `npm run test:e2e:runtime` (7 tests); manual dev-server check above. No core, editor, fixture, or planning behavior changed.
- Deviations/risks: the runtime bundle is 574.53 kB (150.05 kB gzip) with the existing Vite >500 kB warning (core + Zod + DOMPurify); `?rig=missing`/`?rig=mismatch` are deliberate documented test hooks whose production path is unchanged; every pose update re-exports and re-sanitizes the full SVG (8 paths, millisecond-scale headless — acceptable for an example, not an animation loop); both Playwright webServers start for either project because Playwright has no per-project `webServer`, although the test suites select independently; no animation, pin editing, mesh controls, or save-to-rig UI were added.

### 2026-10-20 — 23 Documentation

- Added root `README.md` and `docs/{technical-approach,rig-format,ui-guidelines}.md`, covering
  what the tool is/is not, install/commands/quick start/workflow, package boundaries, mesh and
  solver internals, coordinate conventions, measured ARAP-vs-MLS performance with the
  interactive caveat, limitations/future work, the v1 rig schema/validation/migration/API,
  HIG mappings, visual tokens, pin states, history/progressive disclosure, shortcuts, and
  accessibility notes. Linked the M2/M3/M4 reviews and planning artifacts.
- Checked **34 relative links across README, the three docs, and the fixture/runtime READMEs**
  with a temporary script; 0 missing. Re-read the docs against current scripts, ports, package
  names, schema, session API, editor shortcuts, and UI tokens; confirmed current behavior
  (MLS default, drag preview tolerance, dev ports). No source, fixture, plan,
  investigation, or other task files changed.
- Commands run from the repo root: `npm run typecheck` (pass), `npm test` (34 files / 288
  tests), `npm run build` (pass; Vite >500 kB warning on both apps), `npm run bench` (2 files /
  5 benchmarks), `npm run test:e2e` (39 tests: 32 editor + 7 runtime), and `npm run dev:editor` /
  `npm run dev:runtime` returning HTTP 200 on 4780/4781 (then stopped).
- Unverified claims are marked in the docs: physical human live-drag review, opening an export
  in a third-party vector editor, and a formal WCAG/screen-reader audit were not performed.
  Performance numbers are cited from the reviews as environment-specific, not guarantees. The
  task-15 vs M3 segment-count baseline differs by counting method; the docs state that
  explicitly rather than presenting a false single baseline.
- Residual risks carried into task 24: MLS global falloff/no radius control, thin-mark slivers,
  Bézier size growth, unsupported/definition content not deforming, root-transform/derived-
  viewBox edge cases, outside-mesh discontinuity, and the bundle-size warning.

### 2026-10-20 — 24 Final acceptance and performance pass

- Wrote [`acceptance.md`](../acceptance.md). **Verdict: pass with caveats; no blocking failure.**
  Fresh install (`npm ci`, then `npm install`), `npm run typecheck`, `npm test` (34 files / 288
  tests), `npm run test:e2e` (39 tests: 32 editor + 7 runtime), `npm run build` (existing >500 kB
  Vite warning only), and `npm run bench` (2 files / 5 benchmarks) all pass. No test, fixture,
  default, or production code was changed.
- Headless manual checklist (Playwright, 1440×960): 8/8 source `d` strings exact on import;
  mesh is silhouette-shaped (22.09% triangle-area fill of its bounding box); 3 arbitrary pins
  added; fixed pin readout/path/screen delta exactly 0 under drag while the movable pin changed
  all 8 paths at every one of 10 drag steps with finite output; 20/20 core pose/reset cycles and
  the browser reset byte-exact; save/load paired pose max delta 0; downloaded export parses with
  8 `<path>`, 0 raster/script/external, source viewBox; unsupported content shows 2 visible
  warnings; committed 6-pin rig reloads with 1,377/2,154 and 0 warnings.
- Runtime example reproduces the committed pose through `window.bigRig`: `exportSVG()` equals
  `ink-gesture.posed.svg` byte-for-byte, stage path data equals the editor-loaded committed rig
  exactly, `setPin('pin-3', 61.5, 7.5)` changes the export, and `reset()` restores source paths.
- Vector-editor check is no longer wholly unverified: Inkscape 1.3.2 CLI imports the committed
  posed SVG as 8 editable path objects and renders 10/336,000 pixels differently from resvg
  (0.0030%, AA-tolerant). No human GUI editing session was performed.
- Performance vs plan targets: mesh **110.6 ms** median (bench 116.1 ms; browser 130 ms) < 1 s;
  default MLS interactive combine **4.7 ms** median (solve 0.85 + preview 3.86; conservative
  bench sum ~12.6 ms; browser ~1 ms + ~3.3 ms) < 33 ms; export **5.68 ms** median < 300 ms;
  scale 935/1,270 → 2,889/5,178 vertices/triangles gives 3.2 → 6.1 ms combined. ARAP remains
  the documented non-default caveat at **135.8 ms** combined with 1 inversion and
  `converged: false`; it does not meet 33 ms and is not claimed to. If interactive ARAP is ever
  required, route it to owning tasks 09/14; it is not the v1 default and not an acceptance
  blocker. Reset: 20/20 byte-exact;
  memory after solves ~43.8 MB heap / 254.1 MB RSS.
- Verification: no-op export 0/336,000 pixels and byte-identical source; preview/export `d`
  identical (core 0/336,000, Chromium 0/337,440); holes/fill rules and 8 paths / 112 subpaths
  preserved; invalid rigs rejected with actionable codes while the document is unchanged;
  sanitizer strips scripts/events/external refs; deterministic mesh/rigs. Evidence screenshots
  are under the gitignored `test-results/acceptance/` (ephemeral, not committed).
- Unverified/residual: physical human live-drag and subjective “recognizable” judgement; formal
  WCAG audit; human GUI vector-editor editing; MLS global falloff (distant marks move ~4.9 units;
  no radius control); thin-mark slivers and ARAP cost; Bézier growth; unsupported/definition
  content not deformed; root-transform/derived-viewBox edge cases; bundle-size warning. README’s
  “task 24 pending” status sentence (task-23 file) is now stale and needs a docs-owner refresh;
  it was intentionally not edited here.

## First task

Start with [01-workspace-scaffold.md](01-workspace-scaffold.md) only. Do not begin task 02
until task 01's validation passes and its status is updated here.
