# Baseline — task 00

**Status:** Measured 2026-10-28 at commit `d3ad9da` (node v24.18.0, vitest 5.0.5, darwin-arm64),
**before** any task 01 change. Baseline capture only: no production code, test, fixture,
benchmark, or living doc was modified.

**Rule:** numbers here are measured **before** task 01. Do not rewrite them after calibration
changes; later tasks compare against them. They are diagnostics, not byte-identity gates.

---

## Fixture rows (pre-change)

`npm run build --workspace @big-rig/core` succeeded, then the task-00 measurement script ran
against `packages/core/dist/index.js`. Hash input is `JSON.stringify(mesh.vertices) +
JSON.stringify(mesh.triangles)`, SHA-256.

| Fixture | Cage | Vertices | Triangles | Components | Warning codes | SHA-256 (vertices + triangles) |
| --- | --- | ---: | ---: | ---: | --- | --- |
| `ink-gesture.svg` | outer | 357 | 455 | 1 | — (none) | `e8f7057e05070ffebf56ae4e3cd954143c9dd95ce28c7a93252ea13d3cc31c8e` |
| `ink-gesture.svg` | ink | 1371 | 2142 | 1 | — (none) | `3932f5f9dd5bea2e5e8b9a72d6f352ecafa8dd154e2639f63851318a4fa67a24` |
| `sketch.svg` | outer | 524 | 644 | 3 | — (none) | `b56ef472ceeaad1673a6a309883a43c0709d2d5060f906ab9f2851adf12df9e5` |
| `sketch.svg` | ink | 1597 | 2467 | 3 | — (none) | `83fdd3cd5dac22a59970e21ad31a2a7dcfbedde940dfd4e6584acf53c581ac33` |

`generator.options` recorded by the script for each row:

```text
ink-gesture | outer
{"rasterResolution":2048,"dilation":0.5,"simplifyTolerance":0.08,"targetEdgeLength":3,"minHoleArea":0.02,"maxComponents":128,"cage":"outer"}

ink-gesture | ink
{"rasterResolution":2048,"dilation":0.5,"simplifyTolerance":0.08,"targetEdgeLength":1,"minHoleArea":0.02,"maxComponents":128,"cage":"ink"}

sketch | outer
{"rasterResolution":2048,"dilation":0.5,"simplifyTolerance":0.08,"targetEdgeLength":3,"minHoleArea":0.02,"maxComponents":128,"cage":"outer"}

sketch | ink
{"rasterResolution":2048,"dilation":0.5,"simplifyTolerance":0.08,"targetEdgeLength":1,"minHoleArea":0.02,"maxComponents":128,"cage":"ink"}
```

Comparison with the current test constants (diagnostic only):

- Ink-cage hash matches `INK_FIXTURE_HASH`
  (`packages/core/test/mesh/generate.test.ts:152`) exactly, and the measured 1371 vertices /
  2142 triangles match the hard-coded expectations in the same file. **No mismatch.**
- Ink-outer row: the test only asserts ranges (`100 < vertices < 1000`,
  `100 < triangles < 1500`) plus `components === 1`; measured 357 / 455 / 1 is inside them.
- `sketch.svg` has no count or hash expectation anywhere in the repository today, so the
  `0.081` simplify change (plan §9A) breaks no existing constant.

What the approved formula (D2) will resolve for these documents (recomputed from the parsed
viewBox, not measured through a resolver):

| Fixture | viewBox w × h | pixel | dilation | simplify | target (outer / ink) |
| --- | --- | ---: | ---: | ---: | --- |
| `ink-gesture.svg` | 55.97249526977539 × 81.67250747680664 | 0.039879 | 0.5 (floor) | 0.08 (floor, 0.07976) | 3 / 1 (floor) |
| `sketch.svg` | 46.050839233398435 × 82.96749572753906 | 0.040511 | 0.5 (floor) | **0.081** (0.08102) | 3 / 1 (floor) |

Expected after calibration: ink rows **unchanged** (both outer and ink); sketch rows **move**
(only `simplifyTolerance` 0.08 → 0.081, so counts/hashes move slightly). Fixture bytes are not
frozen (plan §9A, D6, D12).

---

## Test baseline

```text
npx vitest run packages/core/test/mesh        → 4 files passed, 43 tests passed, 0 failed
                                                vitest duration 1.22 s (wall 1.82 s)
npx vitest run packages/core/test             → 45 files passed, 437 tests passed, 0 failed
                                                vitest duration 2.95 s (wall 3.35 s)
npm run typecheck --workspace @big-rig/core   → pass (exit 0)
npm run build --workspace @big-rig/core       → pass (tsc, tsconfig.build.json)
```

Mesh-suite wall time: **1.82 s** (vitest-reported duration 1.22 s). No skips, no retries, no
unhandled warnings relevant to meshing. `packages/core/dist` is gitignored, so the build leaves
`git status` clean apart from `md/features/008_scale_aware_mesh_defaults/`.

---

## `generateMesh` / session call-site audit

Audit command (task 00 step 3):

```bash
rg -n "generateMesh\(|createSessionFromParsed\(|createSession\(" packages apps \
  --glob '!**/node_modules/**' --glob '!**/dist/**'
```

Classification: `unchanged` (floors dominate — output identical), `pinned` (a test would need an
explicit option to keep its intent), `moves` (auto-resolved values change the output or the
recorded options legitimately). Every synthetic document in the audit has a viewBox longest side
below 83 units, so only documents at or above ~82 units (sketch) can leave the simplify floor,
above ~171 units the dilation floor, and above 180 units the outer target-edge floor; no synthetic
document in the repository crosses any of these thresholds.

### Production call sites

| `file:line` | Document | Explicit options | Omitted options | Expected after calibration |
| --- | --- | --- | --- | --- |
| `packages/core/src/mesh/generate.ts:517` | definition of `generateMesh` (replacement point) | — | all | `moves` — resolution switches to the document-aware resolver; ink/outer fixture rows stay at the floors, sketch simplify becomes 0.081 |
| `packages/core/src/session/session.ts:1275` | `createSessionFromParsed`: `generateMesh(parsed, options.meshOptions)` when no mesh supplied | whatever `meshOptions` the caller passes (often `{cage:'ink'}` or nothing) | depends on caller | `moves` — this is the session-side calibration point; callers that supply `mesh` never reach it |
| `packages/core/src/session/session.ts:1299` | `createSession` → `createSessionFromParsed` | forwards `options.mesh` as `meshOptions` | depends on caller | `moves` for fresh generation on large documents; unchanged for the 10×10 test squares |
| `packages/core/src/session/session.ts:850` | `RigSessionImpl.rebuildMesh` | merges stored concrete `generator.options` with the patch, then `generateMesh` | nothing (all fields concrete) | `unchanged` — must **not** calibrate or run the guard (D1, D5, A8) |
| `packages/core/src/rig/load.ts:259` | `loadRig` → `createSessionFromParsed` | `mesh: meshFromRig(document.mesh)` | — (mesh supplied) | `unchanged` — stored mesh reused verbatim, no generation (D5) |
| `apps/editor/src/import/importSvg.ts:130` | imported document with the editor's derived working viewBox | none | all | `moves` — the primary calibration consumer; large-viewBox imports get calibrated values, ink/sketch imports keep the floors |
| `apps/editor/src/state/editorState.ts:929` | `completeImport` → `createSessionFromParsed(artwork.parsed, { mesh: artwork.mesh, ... })` | mesh already generated by `importSvg.ts` | — | `unchanged` — bypasses generation, so no double calibration and no guard |

### Core tests

| `file:line` | Document | Explicit options | Omitted options | Expected after calibration |
| --- | --- | --- | --- | --- |
| `packages/core/test/mesh/generate.test.ts:145` (`meshForSvg`) | helper; used at :188, :216 with `exactingOptions` | `exactingOptions` = `rasterResolution 512, dilation 0, simplifyTolerance 0, targetEdgeLength 1, minHoleArea 0.02, cage 'ink'` | `maxComponents` | `unchanged` — every calibrated field is explicit; `maxComponents` is not calibrated |
| `.../generate.test.ts:162` | `ink-gesture.svg` | none | all | `unchanged` (floors; ink outer row identical) |
| `.../generate.test.ts:164` | `ink-gesture.svg` | `cage: 'ink'` | dilation, simplify, target (mode default 1.0) | `unchanged` |
| `.../generate.test.ts:410-411` | `ink-gesture.svg` determinism loop (`{}` and `{cage:'ink'}`) | see above | all / density | `unchanged` |
| `.../generate.test.ts:455` | sub-pixel sliver, `viewBox="0 0 10 10"` | `rasterResolution: 128, dilation: 0` | simplify, targetEdgeLength, minHoleArea, maxComponents | `moves` — auto simplify becomes `max(0.08, 2·10/128) = 0.156` and target edge stays `max(3, 10/60) = 3.0`; verify the `empty-mesh` expectation still holds, pin `simplifyTolerance: 0.08` + note only if it does not |
| `.../generate.test.ts:469` | five 1×1 squares, `viewBox="0 0 25 4"` | `rasterResolution: 256, dilation: 0.2, maxComponents: 1` | simplify, targetEdgeLength, minHoleArea | `moves` — auto simplify becomes `max(0.08, 2·25/256) = 0.195`, target edge `max(3, 4/60) = 3.0`; verify `components === 1` and `mesh-component-limit` still hold, otherwise pin `simplifyTolerance: 0.08` with a comment (A6) |
| `packages/core/test/mesh/cage-warnings.test.ts:53-54` | 10×8 rectangle | `rasterResolution 128, dilation 0, simplifyTolerance 0, targetEdgeLength 1, minHoleArea 0`, plus `cage` | `maxComponents` | `unchanged` — all calibrated fields explicit |
| `packages/core/test/session/rebuild.test.ts:60-61` | 10×10 square | `targetEdgeLength: 1` | dilation, simplify, minHoleArea, maxComponents (=floors) | `unchanged` |
| `packages/core/test/session/rebuild.test.ts:104` | 1×1 square + hand-built mesh | mesh supplied (`largeSquareMesh`) | — | `unchanged` (no generation) |
| `packages/core/test/session/rebuild.test.ts:134-135` | 10×10 square | `targetEdgeLength: 1` | floors | `unchanged` |
| `packages/core/test/session/rebuild.test.ts:155-156` | 10×10 square | none (floors) | all | `unchanged` |
| `packages/core/test/session/influence-region.test.ts:77-78` | 20×20 square | `targetEdgeLength: 1` | floors | `unchanged` (asserts influence radius 4 from density 1.0) |
| `.../influence-region.test.ts:102-103` | 20×20 square | `targetEdgeLength: 3` | floors | `unchanged` (asserts radius 12) |
| `.../influence-region.test.ts:112-113` | 20×20 square | `targetEdgeLength: 2` | floors | `unchanged` |
| `.../influence-region.test.ts:208-209` | 20×20 square | `targetEdgeLength: 2` | floors | `unchanged` |
| `packages/core/test/session/pins.test.ts:170` | `ink-gesture.svg` | none | all | `unchanged` |
| `.../pins.test.ts:271, :272, :295, :328, :346, :393, :418, :444, :460, :512, :528` | ink fixture or synthetic document | `mesh:` (generated earlier or `syntheticMesh()`) | — | `unchanged` (no generation) |
| `packages/core/test/session/field.test.ts:244` | `ink-gesture.svg` | none | all | `unchanged` |
| `.../field.test.ts:247, :639` | synthetic document | `{ mesh }` supplied | — | `unchanged` |
| `packages/core/test/session/groups.test.ts:22, :40, :53, :67, :87, :107, :112, :385, :388, :419, :433, :444, :457, :468, :476` | 10×10 square | `mesh:` (`syntheticMesh()` / source mesh) | — | `unchanged` (no generation) |
| `.../groups.test.ts:123` | 10×10 `SQUARE_SVG` | `groups: []` only | all density fields | `unchanged` (floors dominate at 10 units) |
| `packages/core/test/session/interactive.test.ts:181` | `ink-gesture.svg` | none | all | `unchanged` |
| `.../interactive.test.ts:191, :205, :575, :608` | ink fixture / synthetic | `mesh:` supplied (`fixtureMesh`, `gridMesh(5,5)`, `mesh`) | — | `unchanged` |
| `packages/core/test/session/names.test.ts:30, :36, :51, :63, :77, :85, :98, :105, :113` | 10×10 square | `mesh: syntheticMesh()` | — | `unchanged` |
| `packages/core/test/svg/reconstruct.test.ts:198` | `ink-gesture.svg`, no mesh supplied | none | all | `unchanged` (floors; fixture outer output identical) |
| `packages/core/test/visual/m3-visual.test.ts:130` (`fixturePoseField`, used at :239, :430, :480) | `ink-gesture.svg` | none | all | `unchanged` |
| `packages/core/test/solvers/arap.test.ts:230` | `ink-gesture.svg` | none | all | `unchanged` |
| `packages/core/test/solvers/arap-region.test.ts:34` | `ink-gesture.svg` | none | all | `unchanged` |
| `packages/core/test/rig/groups.test.ts:24, :33, :51` | 10×10 square | `mesh: source.mesh`, pins, groups | — | `unchanged` (no generation) |
| `packages/core/test/rig/helpers.ts:65` (`syntheticSession`) | 10×10 square | `mesh: syntheticMesh()` | — | `unchanged` |
| `packages/core/test/rig/helpers.ts:73` (`generatedSession`) | 10×10 square | fully explicit `mesh` options (`rasterResolution 32, dilation 0.25, simplifyTolerance 0.05, targetEdgeLength 2, minHoleArea 0.02, maxComponents 8`) | nothing | `unchanged` (also a good "explicit wins" regression probe) |
| `packages/core/test/rig/roundtrip.test.ts:252` | no-viewBox 10×10 (`width`/`height` root) | `mesh: syntheticMesh()` | — | `unchanged` (no generation; also exercises the §9B root width/height fallback path only if a mesh were generated) |
| `.../roundtrip.test.ts:276` | 10×10 square | `mesh: syntheticMesh()` | — | `unchanged` |
| `packages/core/test/rig/example-fixtures.test.ts:83` | `ink-gesture.svg` | `mesh: { cage: 'ink' }` | dilation, simplify (floors), target (mode default 1.0) | `unchanged` — counts stay 1377/2154 for the posed rig comparison |
| `packages/core/test/rig/hash.test.ts:21, :108, :121, :134` | 10×10 square / hostile 10×10 | fully explicit `mesh` options | nothing | `unchanged` |

### View package and benchmarks

| `file:line` | Document | Explicit options | Omitted options | Expected after calibration |
| --- | --- | --- | --- | --- |
| `packages/view/test/paths.test.ts:116` | `sketch.svg` | none | all | **`moves`** — simplify 0.08 → 0.081; path-export counts/tolerances must be re-checked (this is one of the two known movers) |
| `packages/view/bench/paths.bench.ts:58` | `sketch.svg` | none | all | **`moves`** — same 0.081 simplify; benchmark numbers shift slightly |
| `packages/core/bench/mesh.bench.ts:19` | `ink-gesture.svg`, outer | none | all | `unchanged` (floors) |
| `packages/core/bench/mesh.bench.ts:23` | `ink-gesture.svg`, ink | `cage: 'ink'` | density (floors) | `unchanged` |
| `packages/core/bench/m2.bench.ts:69` | `ink-gesture.svg`, no mesh | `solver` only | all mesh density | `unchanged` |

### Editor unit test

| `file:line` | Document | Explicit options | Omitted options | Expected after calibration |
| --- | --- | --- | --- | --- |
| `apps/editor/test/editorState.test.ts:60` (`artworkFor`) | 10×10 `SQUARE_SVG` / `DEFINITION_PATHS_SVG` | none | all | `unchanged` (floors dominate) |
| `apps/editor/test/editorState.test.ts:340` | `ink-gesture.svg` | none | all | `unchanged` (outer fixture row identical, options still record `cage: 'outer'`) |

### Calls task 02 must re-check (summary)

1. `packages/core/test/mesh/generate.test.ts:455` — sub-pixel sliver: auto simplify moves
   0.08 → 0.156 (pin only if the `empty-mesh` intent moves).
2. `packages/core/test/mesh/generate.test.ts:469` — component-limit test: auto simplify moves
   0.08 → 0.195; `components === 1` and `mesh-component-limit` must still hold (pin
   `simplifyTolerance: 0.08` with a comment if not).
3. `packages/core/test/mesh/generate.test.ts:162, :164, :410-411` plus the `INK_FIXTURE_HASH` /
   1371 / 2142 assertions — expected unchanged; re-assert after wiring the resolver.
4. `packages/view/test/paths.test.ts:116` and `packages/view/bench/paths.bench.ts:58` — sketch
   simplify 0.081; re-measure path counts/bench numbers (no stored expectation to update as of
   this audit).
5. `packages/core/src/session/session.ts:850` (`rebuildMesh`) — verify it still calls the plain
   `resolveMeshOptions` path with concrete stored options and never calibrates or guards.
6. `packages/core/src/rig/load.ts:259` and `apps/editor/src/state/editorState.ts:929` — verify
   supplied-mesh paths bypass calibration entirely (task 03 locks this with tests).
7. `apps/editor/src/import/importSvg.ts:130` — the only production fresh-import generation point;
   confirm the editor's derived working viewBox is what calibration reads.
8. `packages/core/test/rig/helpers.ts:73` — fully explicit options must be recorded unrounded and
   untouched by the guard.

---

## Editor expectations

- `apps/editor/test/editor.spec.ts:48-51` — fresh ink import: "A fresh import uses the core
  defaults: the outer cage at 3.0-unit density", `mesh-cage` = `Outer silhouette`,
  `mesh-dilation` = `0.5 units`, `mesh-density` = `3.0 units`; vertex/triangle counts asserted
  only as `> 0` and triangles > vertices. **Stays valid** — ink resolves to `0.5 / 3.0`.
- `apps/editor/test/status-details.spec.ts:53` — `status-dilation` = `0.5 u`, generator
  `silhouette-cdt v2`; vertices/triangles only "not `—`". **Stays valid.**
- `apps/editor/test/mesh-cage.spec.ts:27-30` — measured constants `OUTER_VERTICES 357` /
  `OUTER_TRIANGLES 455` / `INK_VERTICES 1371` / `INK_TRIANGLES 2142`; `mesh-density` assertions
  `3.0 units` (outer) and `1.0 units` (ink) at :75, :104, :126, :137, :143; loaded-rig counts
  1377/2154 at :194 and :218; cage switch still resets density to the mode floor. **Stays valid**
  for the ink fixture under calibration — the existing cage-switch reset remains explicitly out
  of scope (D10).
- `apps/editor/test/example-fixtures.spec.ts:129-138` — loaded committed rig: 1377 vertices /
  2154 triangles, `Ink with holes`, `mesh-density` `1.0 units`, `inspector-mesh-build-time` `—`
  (no rebuild on load). **Stays valid** — loading reuses the stored mesh (D5).
- `fixtures/ink-gesture.rig.json`, `fixtures/simple/first.rig.json`, `fixtures/simple/tree.rig.json`
  store meshes and concrete `generator.options`; loading them must not regenerate or
  recalibrate (A8, D5). `apps/simple-animation/src/main.ts` loads `fixtures/simple/*.rig.json`
  only.
- Sketch-based editor/Playwright specs: **none**. `rg` finds `sketch.svg` only in
  `packages/view/test/paths.test.ts` and `packages/view/bench/paths.bench.ts`, so no browser
  assertion depends on the sketch mesh.
- `fixtures/big_test.svg` has no automated test consumer; it is the manual task-06 asset
  (§9C). No editor spec references it.

---

## Open questions / discrepancies

- **No mismatch** between the measured ink-cage row and `INK_FIXTURE_HASH` / 1371 / 2142; the
  fixture suite is green at baseline (43 mesh tests, 437 core tests).
- No `pinned` call site is identified at baseline. Two call sites are `moves` *inside* the mesh
  suite (`generate.test.ts:455`, `:469`) because they omit `simplifyTolerance` on small synthetic
  documents whose `2 px` value now exceeds the `0.08` floor; task 02 decides from measurement
  whether a documented pin is required (A6). Pinning is allowed; loosening an assertion is not.
- Only sketch-derived call sites are expected to change actual geometry
  (`packages/view/test/paths.test.ts:116`, `packages/view/bench/paths.bench.ts:58`), and only via
  simplify 0.08 → 0.081 (plan §9A).
- `fixtures/big_test.svg` is tracked, correcting Investigation §6 A5 (plan §9C). Not touched by
  this task.
- Editor import has exactly one generation point (`importSvg.ts:130`) and the session then
  re-uses that mesh (`editorState.ts:929`); if task 02 also calibrates inside
  `createSessionFromParsed` there is no double generation, but task 04 must confirm the panel
  values come from the single resolved option set.
