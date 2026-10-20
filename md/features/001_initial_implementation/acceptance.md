# Final acceptance — big_rig initial implementation

Date: 2026-10-20  
Task: [24 — Final acceptance and performance pass](tasks/24-final-acceptance.md)  
Feature: [initial implementation](plan.md) · fixture: [`ink-gesture.svg`](../../../fixtures/ink-gesture.svg)  
Status: **accepted with documented caveats; no blocking failure found.**

This is the final validation artifact. It records what was run, what was observed, and what
remains unverified. It does not change production code, tests, fixtures, `plan.md`, or
`investigation.md`.

## Final verdict

**PASS WITH CAVEATS.**

All automated suites pass, every correctness/fidelity/security criterion in plan §11 and §15 is
supported by measured evidence, and the default product path meets all four performance targets.
The caveats are:

1. **Non-default ARAP is not interactive** on this fixture: ~135.8 ms per combined solve +
   preview versus the 33 ms target. This was already the approved M2 rationale for making MLS
   the default; the default path is ~4.7 ms (conservative benchmark sum ~12.6 ms). Routing:
   owning tasks **09 (ARAP solver) / 14 (M2 performance gate)** if an interactive ARAP mode is
   ever required; it is explicitly not the v1 default and is not an acceptance blocker here.
2. **Subjective visual judgement is headless.** Screenshots and quantitative geometry were
   inspected, but no physical human live-drag session was performed. “Recognizable” and
   “character preserved” are therefore marked pass-with-caveat, not human-certified.
3. **MLS remains global rather than shape-aware.** Fixed pins stay exact, but distant
   disconnected marks move with the group; this is documented and measured, not hidden.
4. **Documentation was refreshed after the acceptance run.** `README.md` now links this report
   and no longer describes task 24 as pending; that status-only edit was made during final
   integration and does not affect the validated implementation.

No failed criterion was waived. No test, tolerance, fixture, default, or contract was weakened
to obtain this result.

## Environment

| Item | Value |
| --- | --- |
| Machine | Apple Silicon MacBook Pro, macOS 27.0 (build 26A428), arm64 |
| Node / npm | 24.18.0 / 11.16.0 |
| TypeScript / Vite / Vitest | 7.0.2 / 8.3.4 / 5.0.5 |
| Playwright / Chromium | 1.64.1 / Chrome for Testing 156.0.8078.4 (headless) |
| Vector editor | Inkscape 1.3.2 (091e20e, 2023-11-25), command-line import/render |
| Raster cross-check | `@resvg/resvg-js` 2.6.2 + `pngjs` + `pixelmatch` (M3 helper) |
| Repository root | `/Users/gabriel/Code/faust/big_rig` |

No git repository was initialized and no commit was created. `npm ci` followed by
`npm install` reported **0 vulnerabilities**. Playwright Chromium was already present in the
local cache (build 1248), so `npx playwright install chromium` was not required.

## Commands and results

Run from the repository root on 2026-10-20. A fresh install was performed first (`npm ci`
removes and reinstalls `node_modules` from the lockfile); `npm install` then confirmed the
tree was up to date. Playwright Chromium was already installed, so no browser download was
needed.

| # | Command | Result |
| --- | --- | --- |
| 1 | `npm ci` | Pass — 64 packages added, 68 audited, 0 vulnerabilities |
| 2 | `npm install` | Pass — up to date, 0 vulnerabilities (npm warns that the optional `fsevents` install script is not allow-listed; no functional impact) |
| 3 | `npm run typecheck` | Pass — root + core + editor + runtime workspace checks |
| 4 | `npm test` | Pass — **34 files / 288 tests**, 2.45 s |
| 5 | `npm run test:e2e` | Pass — **39 tests** (32 editor + 7 runtime), 13.5 s |
| 6 | `npm run build` | Pass — core `tsc`, editor and runtime Vite builds; existing >500 kB chunk warning only (editor 639.87 kB / 199.54 kB gzip; runtime 574.53 kB / 150.05 kB gzip) |
| 7 | `npm run bench` | Pass — **2 files / 5 benchmarks**, 2.65 s |
| 8 | `npm run bench -- --reporter=verbose` | Pass — numbers in the performance section (Vitest reports the known MLS/preview module-getter warning, which makes those means slightly conservative) |
| 9 | Targeted visual/export/rig/session suite (`npx vitest run packages/core/test/visual packages/core/test/svg/fixture.test.ts packages/core/test/svg/export.test.ts packages/core/test/svg/reconstruct.test.ts packages/core/test/rig packages/core/test/session`) | Pass — **12 files / 112 tests**; emits no-op, pose, hole, transform, and preview/export measurements |
| 10 | Targeted mesh/solver/sanitizer suite (`npx vitest run packages/core/test/svg/sanitize.test.ts packages/core/test/svg/document.test.ts packages/core/test/mesh/generate.test.ts packages/core/test/solvers`) | Pass — **6 files / 55 tests** |
| 11 | Headless acceptance harness (Playwright, editor + runtime on 4780/4781; temporary script outside the repo) | Pass — import, mesh, pins, fixed/movable, continuity, reset, save/load, export, warnings, runtime API |
| 12 | Core acceptance harness (built `packages/core/dist/index.js`) | Pass — mesh/solve/preview/export timings, reset, round-trip, scale sweep, invalid input |
| 13 | Inkscape CLI import/render (`Inkscape.app/Contents/MacOS/inkscape`) | Pass — 8 editable path objects; render differs from resvg by 10 / 336,000 pixels with AA-tolerant pixelmatch |

### Test coverage relevant to acceptance

- Unit/visual tests: 288 tests cover transforms, flattening, rasterization, holes/fill rules,
  contours, triangulation/refinement, determinism, pin insertion, ARAP/MLS invariants, field
  mapping, reconstruction, export preservation, rig schema/validation/migration/round-trip,
  example fixtures, and raster comparisons.
- Browser tests: import (file picker and drag/drop), mesh toggle, zoom/pan, unsafe and
  malformed SVG recovery, missing-viewBox derivation, unsupported-content warnings, pins
  add/select/lock/delete/nudge, posed insertion, continuous drag, exact reset, undo/redo,
  inspector and mesh/solver controls, save/load paired and embedded, mismatch confirmation,
  invalid load with no document change, export download/parse, preview-vs-export canvas
  comparison, committed example rig reproduction, runtime load/setPin/setPins/reset/export,
  and runtime failure banners.
- No test was edited in this task.

## Manual acceptance checklist (plan §11.5)

Run headlessly in Chromium at 1440×960. Evidence screenshots are in the ephemeral Playwright
output directory `test-results/acceptance/` (gitignored; regenerated by the harness). The
committed reviews remain the durable evidence.

| Checklist item | Result | Evidence |
| --- | --- | --- |
| Import and render fidelity | **Pass** | All 8 imported `d` strings equal the source `d` strings exactly; status shows `ink-gesture.svg`, hash `68e26c4a…`, 1,371 vertices / 2,142 triangles, MLS, 0 warnings. No-op source-vs-identity-export raster diff is **0 / 336,000 pixels**. Screenshots `task-24-import-mesh.png`, `task-24-import-no-mesh.png`; M3 review. |
| Shape-following mesh, not a bounding rectangle | **Pass** | 2,142 triangles with mesh bounds `(13.445, 0.601)–(66.484, 79.323)`; summed triangle area is **922.47 units²** against a **4,175.34 units²** bounding box, i.e. **22.09% fill**, matching the dilated ink silhouette. Mesh toggle works. Screenshot `task-24-import-mesh.png`. |
| Arbitrary pins | **Pass** | Three pins added at independent triangle interiors near `(38.359, 36.482)`, `(62.333, 4.333)`, `(30.391, 55.758)`; status `Pins 3`. The committed rig adds six pins, including four movable limb pins; all insertions succeed. Screenshot `task-24-pins-rest.png`; fixture table in [`fixtures/README.md`](../../../fixtures/README.md). |
| Fixed vs movable behavior | **Pass** | Locked pin readout stayed exactly `38.359, 36.482`; dragging it changed **0 path values** and its screen position by `(0, 0)`. Dragging the movable hand pin changed all 8 paths and moved the pin, while the fixed pin stayed put. Screenshot `task-24-posed.png`. |
| Continuous, recognizable deformation | **Pass-with-caveat (continuous pass; recognizability headless)** | A 10-step drag changed all 8 paths at every step, with no `NaN`/`Infinity`; solve 0.9–3.1 ms and preview 2.7–6.8 ms per step (typically ~1 ms + ~3.3 ms). Final solve 1.0 ms / preview 4.2 ms. Visual inspection of `task-24-drag-mid.png`, `task-24-posed.png`, and `task-24-continuity-posed.png` shows a continuous, non-fractured pose; no physical human review was performed. |
| More controllable than a global distortion | **Pass-with-caveat** | With the torso fixed: torso-pin displacement `2.2e-14` units (MLS) vs right-hand pin `6.103` units; mean displacement in a 2-unit ring is **0.526** around the torso vs **6.089** around the hand. A global translation would move both equally. Caveat: MLS is global, so a sampled distant mark moved **4.922** units with the left-leg pin; ARAP moved it 4.338. This is the documented MLS trade-off, not a hidden failure. |
| Exact reset | **Pass** | 20/20 core pose→reset cycles produced byte-identical source `d` and source-identical export; browser reset restored all 8 `d` strings exactly (max delta 0) and pin/torso positions exactly. Screenshot `task-24-reset.png`. |
| Export opens in a browser | **Pass (headless)** | Downloaded `ink-gesture-deformed.svg` (19,918 bytes) parses as `<svg>` with 8 `<path>`, 0 `<image>`, 0 `<script>`, no `NaN`/`Infinity`, and the source viewBox; rendered in Chromium (`task-24-export-browser.png`). Preview and export `d` strings are identical (max delta 0). |
| Export opens in a vector editor | **Pass-with-caveat (CLI, not GUI/human)** | Inkscape 1.3.2 imported `fixtures/ink-gesture.posed.svg`: `--query-all` reports the root `svg8` plus **8 `path*` objects** with editable bounds. Inkscape’s 480×700 PNG differs from the resvg render by **10 / 336,000 pixels (0.0030%, AA-tolerant)**, so the vector document is not just parseable but renders consistently in a third-party editor engine. No human GUI editing session was performed. |
| Save/load reproduces the pose | **Pass** | Saved a 3-pin rig (1,374 vertices / 2,148 triangles, MLS), reloaded paired with the fixture: status `paired · hash match`, 3 pins, same mesh, **pose max token delta 0 / exact `d` match**, dirty Clean. The committed 6-pin example rig reloads with 1,377/2,154, 0 warnings, and its export equals `ink-gesture.posed.svg` byte-for-byte. Screenshot `task-24-loaded.png`, `task-24-committed-rig-editor.png`. |
| Runtime example reproduces the pose through the public API | **Pass** | `window.bigRig` loaded the paired fixtures: 6 pins, 1,377/2,154, 1 component, MLS, 0 warnings, `posed: true`; `exportSVG()` equals the committed posed fixture exactly (31,873 bytes). Runtime stage path data equals both the editor’s loaded committed-rig `d` strings and the committed export exactly. `setPin('pin-3', 61.5, 7.5)` changed the export and set `posed: true`; `reset()` set `posed: false` and restored source path data exactly. Screenshots `task-24-runtime-{saved-pose,programmatic-pose,reset}.png`. |
| Warnings and limitations are visible | **Pass** | Importing the unsupported fixture shows `Warnings 2` with two dismissible `unsupported-content` entries (text and filter) and the message that content is preserved but not deformed. Solver/fallback warnings are visible in the same inspector and were exercised by M2. The known limitations are documented in the README, technical approach, and reviews. Screenshot `task-24-warnings.png`. |
| Human live visual review | **Unverified** | No physical human interacted with a live drag in this environment. Headless screenshots and measured geometry are provided; subjective recognizability and character preservation are not human-certified. |
| Formal accessibility audit | **Unverified** | No WCAG/screen-reader audit was performed (also stated in task 23’s docs); UI semantics, focus states, and shortcuts are documented and tested at the DOM level only. |

## Definition of done (plan §15)

| # | Item | Status | Evidence |
| --- | --- | --- | --- |
| 1 | `ink-gesture.svg` imports and renders correctly | **Pass** | 8/8 source `d` strings equal after import; no-op raster diff 0/336,000; screenshots. |
| 2 | Mesh follows the artwork, not its bounding rectangle | **Pass** | 22.09% triangle-area fill of the mesh bounding box; silhouette-shaped wireframe screenshot. |
| 3 | Arbitrary pins can be placed | **Pass** | 3 independent pins in the manual check; 6 in the committed rig; pin insertion tests cover interior, edge, vertex, and posed clicks. |
| 4 | Fixed and movable pins behave distinctly | **Pass** | Fixed pin position/path delta exact zero under drag; movable pin changes the pose. |
| 5 | Dragging pins deforms the artwork continuously | **Pass** | 10/10 intermediate drag steps changed all 8 paths with finite output. |
| 6 | Deformation is meaningfully more controllable than a global distortion | **Pass-with-caveat** | Fixed torso displacement ~0 vs hand 6.10; local rings 0.53 vs 6.09. MLS global falloff moves a distant mark 4.92 (documented). |
| 7 | Shape and character are reasonably preserved | **Pass-with-caveat** | MLS max edge stretch 1.333×, area ratio 0.758–1.368, 0 inversions; screenshots inspected. No human qualitative review. |
| 8 | Reset restores the original exactly | **Pass** | 20/20 core byte-exact cycles; exact browser `d` restoration; identity export byte-identical to source. |
| 9 | Export produces genuine SVG paths, not an embedded raster | **Pass** | 8 `<path>` / 112 subpaths, 0 `<image>`, 0 script/event/external refs, no non-finite data; Inkscape sees 8 editable path objects. |
| 10 | A rig can be saved, reloaded, and reproduces the pose | **Pass** | Core field max diff 0; export byte-identical; browser pose max delta 0; committed rig export equals committed posed SVG. |
| 11 | A separate web page changes pins through the documented API | **Pass** | Runtime `setPin`/`setPins`/`reset`/`exportSVG`; runtime export/stage exactly equals editor and committed pose. |
| 12 | No-op, reset, holes, fill rules, disconnected subpaths, unsupported warnings are tested | **Pass** | No-op 0/336,000; reset exact; synthetic evenodd donut keeps 2 subpaths and 25/25 hole pixels background; 8 paths / 112 subpaths preserved; unsupported content warns and is preserved. See M3/M4 and the targeted suites. |
| 13 | Security checks and performance measurements are documented | **Pass** | Sanitizer tests and unsafe-fixture E2E (no script execution, no external requests); measurements and environment in this report and the reviews. |
| 14 | Installation, development, testing, and usage instructions are complete | **Pass-with-caveat** | README commands, ports, quick start, workflow, and scripts were re-run successfully. Caveat: the README “task 24 pending” status sentence is stale and needs a docs-owner edit. |
| 15 | Technical approach, limitations, and future improvements are documented | **Pass-with-caveat** | `docs/technical-approach.md`, `docs/rig-format.md`, `docs/ui-guidelines.md`, fixture/runtime READMEs. Caveat: the docs still label vector-editor validation as unverified; this acceptance pass adds an Inkscape CLI check, so that wording needs a docs-owner refresh. |

## Additional engineering criteria

| Criterion | Status | Evidence |
| --- | --- | --- |
| No-op fidelity | **Pass** | Identity export returns sanitized source exactly; raster diff **0 / 336,000**; import `d` exact. |
| No accumulated drift | **Pass** | 20/20 pose/reset cycles byte-identical; every solve starts from the immutable rest mesh; repeated bench pose/reset cycle mean 3.96 ms with no growth. |
| Holes and fill rules | **Pass** | M3 synthetic evenodd donut: 2 subpaths retained, 25/25 sampled hole pixels stay background, ring remains ink, `fill-rule` preserved; raster diff 9,222/90,000. Compound path/fill-rule tests pass. |
| Disconnected subpaths | **Pass** | Fixture remains 8 paths / 112 subpaths before and after deformation; all 8 paths changed during drag; the disconnected small marks remain independent path elements. |
| Preview/export consistency | **Pass** | Final preview `d` equals export `d` for all 8 paths (max delta 0); core raster diff 0/336,000; Chromium canvas diff 0/337,440; drag preview differs by only 35/336,000 (0.0104%) at the documented 0.05 tolerance. |
| Graceful invalid/unsupported input | **Pass** | Invalid JSON → `invalid-json`; version 2 → `unsupported-version`; out-of-range triangle/pin → `invalid-schema`; missing paired source → `missing-source`; strict hash mismatch → `source-hash-mismatch`; all with actionable messages. M4 separately verifies the live document, pins, warnings, and dirty flag remain unchanged after invalid loads. Unsupported content is preserved with warnings, never silently dropped. |
| Security | **Pass** | Sanitizer removes scripts, `on*` handlers, `javascript:` URLs, and external references; unsafe fixture E2E confirms no execution, dialog, or external request; export has no script/event/external references or raster fallback. Input limits (10 MiB / 10,000 paths / 200,000 elements) are enforced. |
| Determinism | **Pass** | Mesh generation byte-identical across runs; serialization deterministic with fixed `createdAt`; repeated fields/poses identical; no random IDs or unordered iteration. |
| Performance | **Pass-with-caveat** | Default path meets mesh, interactive, and export targets; ARAP (non-default) misses the interactive target and is documented below. |

## Performance measurements

All times are wall-clock, headless, on the environment above; they are measurements, not
guarantees. “Custom” = built-core Node harness in this task; “bench” = `npm run bench`; “browser”
= editor status/harness through Playwright.

| Measurement | Actual | Target | Status |
| --- | --- | --- | --- |
| Mesh generation, core (7 runs) | **median 110.6 ms**, min 80.7, max 147.0; 1,371 vertices / 2,142 triangles | < 1,000 ms | **Pass** |
| Mesh generation, bench (5 samples) | mean **116.1 ms** (106.1–133.5) | < 1,000 ms | **Pass** |
| Mesh generation, browser import | **130 ms** mesh step; 140 ms total import | < 1,000 ms | **Pass** |
| Default MLS interactive (solve + preview), custom | solve median **0.851 ms** (0.70–1.89); preview median **3.862 ms** (3.35–8.22); combined median **4.723 ms** (4.05–10.11) | < 33 ms | **Pass** |
| Default MLS interactive, conservative bench sum | solve+field **4.016 ms** + preview **8.619 ms** ≈ **12.6 ms** | < 33 ms | **Pass** |
| Default MLS interactive, browser drag | solve **0.9–3.1 ms**, preview **2.7–6.8 ms**; typical ~1 ms + ~3.3 ms; final 1.0 + 4.2 ms | < 33 ms | **Pass** |
| ARAP interactive (explicit, non-default) | solve median **130.8 ms**, combined median **135.8 ms** (133.8–162.1); bench mean 135.7 ms; 10 iterations, `arap-inverted-triangles`, `converged: false` at the absolute tolerance | < 33 ms | **Fail if selected; documented non-default caveat** |
| Export, posed, custom (12 runs) | median **5.68 ms** (4.67–11.42), 23,821 bytes | < 300 ms | **Pass** |
| Export, identity | median **0.385 ms**, 12,220 bytes, byte-identical source | < 300 ms | **Pass** |
| Reset/no drift | 20/20 byte-exact; 3-cycle bench mean 3.96 ms | no drift | **Pass** |
| Memory after default mesh + MLS/ARAP solves | heap used **43.8 MB**, RSS 254.1 MB, external 3.0 MB | not specified | Recorded |

### Mesh/solver scale

| Mesh (target edge) | Vertices / triangles | Mesh generation | MLS solve | Preview 8 paths | Combined |
| --- | --- | ---: | ---: | ---: | ---: |
| Coarse (1.5 u) | 935 / 1,270 | 89.9 ms | 0.542 ms | 2.664 ms | **3.2 ms** |
| Default (1.0 u) | 1,371 / 2,142 | 87.5 ms | 0.702 ms | 2.907 ms | **3.6 ms** |
| Dense (0.8 u) | 1,840 / 3,080 | 94.8 ms | 0.866 ms | 3.215 ms | **4.1 ms** |
| Dense (0.6 u) | 2,889 / 5,178 | 115.8 ms | 1.463 ms | 4.646 ms | **6.1 ms** |

Scale is close to linear in mesh size over this range; even the 2,889-vertex mesh remains well
inside one 60 fps frame for MLS. ARAP was measured only at the default mesh; its sparse solve
is roughly two orders of magnitude slower and is the reason it is not the default.

### Geometry and solver quality at the review pose

| Metric | MLS (default) | ARAP (raw, fallback none) |
| --- | ---: | ---: |
| Inverted/collapsed triangles | **0** | **1** (`arap-inverted-triangles`) |
| Warning codes | none | `arap-inverted-triangles` |
| Max edge stretch | **1.333×** | **1.633×** |
| Triangle area ratio min / median / max | **0.758 / 0.961 / 1.368** | **0.347 / 1.000 / 2.223** |
| Triangles below 0.5× rest area | **0** | **3** |
| Fixed torso-pin displacement | **2.2e-14** | **0** |
| Right-hand pin displacement | 6.103 | 6.103 |
| Mean displacement, 2-unit ring around torso vs hand | **0.526 vs 6.089** | **1.445 vs 5.832** |
| Distant mark displacement | 4.922 | 4.338 |

The ARAP result is finite but locally inverted; with the repository default
(`fallback: 'mls'`, `inversionPolicy: 'fallback'`) it is replaced by MLS with
`solver-fallback-mls`, at the cost of the ARAP solve time. This is the documented non-default
caveat, not a default-path failure.

## Fidelity, structure, and persistence evidence

- **No-op:** identity export equals sanitized source byte-for-byte; resvg diff 0/336,000;
  import `d` equal to source.
- **Structure:** fixture source and posed export both contain **8 `<path>` / 112 subpaths**;
  every output shape is a `<path>`, with no `<image>`, script, event handler, external
  reference, `NaN`, or `Infinity`; root viewBox preserved exactly
  `11.969478988647461 -0.8742710113525392 55.97249526977539 81.67250747680664`.
- **Holes/fill rules:** M3 evenodd donut remains 2 subpaths with `fill-rule="evenodd"`; 25/25
  sampled hole pixels stay background after a non-affine warp; ring sample remains ink.
- **Transformed group:** `translate(10 20) scale(2)` preserved; a root `(20,10)` translation
  lands at group-local `(10.000, 5.000)`; both subpaths retained.
- **Preview/export:** final preview and export `d` identical across all 8 paths; core raster
  diff 0/336,000; browser canvas diff 0/337,440 with max channel delta 0.
- **Output growth:** review-pose export 12,220 → 23,859 bytes (1.95×), 630 → 751 drawing
  segments (1.19×); task-15’s alternative count is 683 → 751 (1.10×). The counting baseline
  differs by method; both agree on the growth direction and magnitude.
- **Rig round-trip:** solved field max diff 0 across all vertices; exported SVG byte-identical
  before/after; paired and embedded modes identical; committed example rig reproduces
  `ink-gesture.posed.svg` exactly (31,873 bytes). Source hashes:
  fixture/canonical `68e26c4aef0382cfa66215069b18f3907c8bce9509cc8f3c129a64ae85776954`,
  committed rig `21a76bf0…53933f`, committed posed export `90a2da0d…f0b436`.
- **Invalid input:** six representative failures were reproduced in this pass with the codes
  `invalid-json`, `unsupported-version`, `invalid-schema` (out-of-range triangle),
  `invalid-schema` (out-of-range pin `meshVertex`), `missing-source`, and
  `source-hash-mismatch`; M4 records 17 cases, all rejected before session creation with the
  live document unchanged.
- **Unsupported input:** text/filter content is preserved and reported as
  `unsupported-content`; the manual warnings screenshot shows the visible warning list.
- **Security:** the unsafe fixture sanitizes to no script, no `on*` handler, no `javascript:`
  URL, and no external `href`/`src`; warnings are `removed-event-handler`,
  `removed-script`, and two `removed-external-reference`. Exported documents contain none of
  those constructs.

## Known limitations and residual risks

Carried forward from the M2/M3/M4 reviews and confirmed or refined here:

1. **ARAP is not interactive** at the default 10-iteration cap (~135.8 ms combined, 1 inversion,
   `converged: false`). MLS is the default for this reason. If ARAP becomes a first-class
   interactive mode, it needs an algorithm change, a coarser drag mesh, or a worker; route that
   follow-up to owning tasks **09 (ARAP solver) / 14 (M2 performance gate)**. It is not an
   acceptance blocker because it is not the default path.
2. **MLS is global.** No radius/region influence in v1; distant marks move together, and
   inverse-square weights can over-localize near a pin. Strength is the only influence control.
3. **Human/qualitative review remains unverified.** Headless Chromium, resvg, Inkscape CLI, and
   measured geometry are evidence of correctness, not a substitute for a human judging
   “recognizable” or “character preserved.” No physical live-drag session was performed.
4. **Vector-editor check is CLI-level.** Inkscape 1.3.2 imported and rendered the export with 8
   editable path objects, but no human opened it in a GUI or exercised editing operations.
5. **Thin-mark slivers and pin-near-vertex amplification.** 173 triangles below 5° exist in thin
   marks; a pin within a few thousandths of a vertex can create a very thin split triangle and
   amplify ARAP distortion (M2 control pose). MLS avoids inversion but does not remove slivers.
6. **Bézier growth.** Adaptive reconstruction increases segments (~1.19×) and bytes (~1.95×) on
   the review pose; nonlinear poses can grow more. Drag previews deliberately use tolerance
   0.05 until pointer-up.
7. **Unsupported/definition content is preserved but not deformed.** Text, images, filters,
   masks, clip paths, `<use>`, and `foreignObject` content do not follow the pose; definition
   paths are not deformed. This is the documented contract, not a regression.
8. **Coordinate edge cases.** Root-level `transform`/CSS geometry is not applied to the
   overlay; percentage/font-relative lengths are unresolved headlessly; a rig saved from a
   derived working viewBox can regenerate differently on a later remesh.
9. **Outside-mesh fallback.** `nearest` is continuous but folds at the boundary; `mls` is
   discontinuous there (~1.96-unit gap measured earlier). Posed clicks outside the deformed
   mesh are rejected.
10. **Warnings are diagnostics, not rig state.** Solver/generator warnings are not serialized;
    the warning list after a load can differ while the pose is exact.
11. **Stored meshes are validated, not quality-proven.** A hand-edited schema-valid mesh can
    still solve poorly.
12. **Bundle-size warning.** Core + Zod + DOMPurify produce Vite >500 kB chunks; no code
    splitting is included.
13. **Documentation status drift.** README’s “task 24 pending” sentence and the docs’ “vector
    editor unverified” wording are now behind this report; they are task-23-owned files and
    were intentionally not edited here.
14. **Ephemeral manual evidence.** Screenshots and the downloaded export are written under
    `test-results/acceptance/` (Playwright output, gitignored) and are not durable repository
    artifacts; the durable evidence is the measurements in this report plus the M2/M3/M4
    review assets.

## Traceability

- Plan: [`plan.md`](plan.md) §1, §10 Milestone 5, §11.5, §12, §15.
- Investigation: [`investigation.md`](investigation.md) §3 (artwork evidence), §9 (contract).
- Reviews: [`reviews/m2-review.md`](reviews/m2-review.md) (solver/default decision and
  performance), [`reviews/m3-review.md`](reviews/m3-review.md) (visual/export fidelity),
  [`reviews/m4-review.md`](reviews/m4-review.md) (persistence and invalid input).
- Docs: [`README.md`](../../../README.md), [`docs/technical-approach.md`](../../../docs/technical-approach.md),
  [`docs/rig-format.md`](../../../docs/rig-format.md), [`docs/ui-guidelines.md`](../../../docs/ui-guidelines.md).
- Fixtures: [`fixtures/README.md`](../../../fixtures/README.md),
  [`fixtures/ink-gesture.svg`](../../../fixtures/ink-gesture.svg),
  [`fixtures/ink-gesture.rig.json`](../../../fixtures/ink-gesture.rig.json),
  [`fixtures/ink-gesture.posed.svg`](../../../fixtures/ink-gesture.posed.svg).
- Runtime: [`apps/runtime-example/README.md`](../../../apps/runtime-example/README.md).
- Task backlog: [`tasks/entry.md`](tasks/entry.md).
- Ephemeral evidence: `test-results/acceptance/task-24-*.png`, `task-24-export.svg`,
  `task-24-saved.rig.json` (generated by the acceptance harness; not committed).

## Final statement

The initial implementation is accepted against the approved plan with the caveats above. The
default MLS editor/runtime path imports the supplied artwork faithfully, builds a
silhouette-following mesh, supports fixed and movable pins, deforms continuously, resets
exactly with no drift, exports genuine vector SVG that opens in Chromium and Inkscape, saves
and reloads the pose exactly, and reproduces the pose through the separate runtime API.
Performance targets are met on the default path (mesh ~111 ms, interactive ~4.7–12.6 ms, export
~5.7 ms); the non-default ARAP mode is explicitly documented as ~136 ms and is not claimed to
meet the interactive target. Human live-drag review and a formal accessibility audit remain
unverified and are recorded as such rather than assumed.
