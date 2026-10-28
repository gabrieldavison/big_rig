# Investigation: big_rig — Scale-aware mesh defaults on load

**Feature:** `008_scale_aware_mesh_defaults`
**Date:** 2026-10-28
**Status:** Investigation complete. Contract approved with the user on 2026-10-28; see
[`plan.md`](plan.md). Implementation has not started.
**Scope of this document:** evidence for making the initial mesh options scale with the loaded
document instead of using absolute viewBox-unit values tuned to the reference fixture.

---

## 1. Aim

A freshly imported SVG should be usable without manually increasing Dilation, Target edge, and
Simplify first. In particular, importing `fixtures/big_test.svg` should:

- build a mesh quickly (well under one second on the development machine);
- produce a mesh that ARAP can prepare and solve;
- avoid `mesh-refinement-capped`, `mesh-component-limit`, and `linear-system-too-large`;
- show the chosen values in Document → Mesh so the user can inspect and adjust them.

The reference fixtures (`fixtures/ink-gesture.svg`, `fixtures/sketch.svg`) must keep their current
defaults and mesh output. Saved rigs must keep their stored mesh and options unchanged.

---

## 2. Repository and sources inspected

| Area | Paths / symbols |
| --- | --- |
| Mesh defaults and option resolution | `packages/core/src/mesh/generate.ts` (`DEFAULT_MESH_OPTIONS`, `resolveMeshOptions`, `generateMesh`, `MAX_STEINER_POINTS`, `MAX_GRID_CANDIDATES`) |
| Raster scale | `packages/core/src/raster/mask.ts` (`DEFAULT_RASTER_RESOLUTION`, `MAX_RASTER_RESOLUTION`, `pixelSize`) |
| Dilation and simplification | `packages/core/src/raster/dilate.ts`, `packages/core/src/mesh/simplify.ts` |
| Contour boundary | `packages/core/src/mesh/contours.ts`, `packages/core/src/mesh/classify.ts` |
| Solver limit | `packages/core/src/solvers/sparse.ts` (`SPARSE_CHOLESKY_MAX_BAND_VALUES = 4_194_304`), `packages/core/src/solvers/arap.ts` (`prepareArap`, `linear-system-too-large`) |
| Session rebuild | `packages/core/src/session/session.ts` (`rebuildMesh`, `createSessionFromParsed`) |
| Editor import | `apps/editor/src/import/importSvg.ts` (`generateMesh(meshInput)`) |
| Editor mesh controls | `apps/editor/src/state/editorState.ts` (`updateMeshOptions`), `apps/editor/src/components/DocumentPanel.tsx` (`cagePatch`, default drafts) |
| Rig persistence | `packages/core/src/rig/schema.ts` (`rigMeshGeneratorOptionsSchema`), `packages/core/src/rig/serialize.ts` (`generator.options`), `docs/rig-format.md` (§`mesh`, "stored mesh is authoritative") |
| Tests and benches | `packages/core/test/mesh/generate.test.ts`, `apps/editor/test/{editor,status-details,mesh-cage}.spec.ts`, `packages/core/bench/mesh.bench.ts` |
| Living docs | `README.md`, `docs/technical-approach.md`, `docs/rig-format.md`, `fixtures/README.md` |
| Conventions | `md/features/001`–`007` investigation/plan structure |

There is no repository-level `AGENTS.md`; the applicable instructions are the global agent rules.

---

## 3. Confirmed evidence

### 3.1 Defaults are absolute and tuned to the reference fixture

`packages/core/src/mesh/generate.ts` defines:

```ts
DEFAULT_MESH_OPTIONS = {
  rasterResolution: 2048,
  dilation: 0.5,
  simplifyTolerance: 0.08,
  targetEdgeLength: 3.0,   // outer cage; 1.0 for the legacy ink cage
  minHoleArea: 0.02,
  maxComponents: 128,
  cage: 'outer',
}
```

The raster always maps the longest viewBox side to `rasterResolution` pixels. Therefore:

| Fixture | Longest side | One raster pixel | 0.5-unit dilation | 0.08-unit simplify |
| --- | ---: | ---: | ---: | ---: |
| `ink-gesture.svg` | 81.7 units | 0.0399 units | **12.5 px** | **2.0 px** |
| `big_test.svg` | 3501 units | 1.7095 units | **0.29 px** | **0.047 px** |

On `big_test.svg`, the default Dilation and Simplify are effectively no-ops. This is the root
scale mismatch.

### 3.2 The editor provides no options on import

`apps/editor/src/import/importSvg.ts` calls `generateMesh(meshInput)` with no option object.
`createSessionFromParsed` also falls back to `generateMesh(parsed, options.meshOptions)` when no
prebuilt mesh is supplied. Both inherit the absolute defaults above.

### 3.3 The measured failure mode

On `fixtures/big_test.svg` at the defaults:

- 974 `<path>` elements, 3,006 subpaths, one path with 1,621 subpaths / 25,001 commands;
- raster: 2,249 contours and 1,305 ink components at 2048 px;
- mesh: **105,131 vertices / 184,039 triangles** in **~18.3 s**;
- warnings: `mesh-component-limit` and `mesh-refinement-capped`;
- ARAP prepare fails with `linear-system-too-large`: the reduced system has **181,128 unknowns**
  and its banded factor exceeds the 4,194,304-value (~32 MB) budget.

The mesh generator's `MAX_STEINER_POINTS = 100_000` cap is therefore far above what the solver can
factor. The cap bounds mesh generation, not solver feasibility.

### 3.4 Target edge alone cannot fix the boundary

`targetEdgeLength` controls only interior Steiner points. The silhouette boundary is controlled by
Dilation and Simplify. Boundary-only measurements (interior disabled) on `big_test.svg`:

| Settings | Boundary vertices |
| --- | ---: |
| Defaults (d=0.5, s=0.08) | **25,967** |
| Dilation 2 only | 18,519 |
| Simplify 2 only | 20,062 |
| Dilation 2 + Simplify 2 | **4,727** |
| Dilation 10 + Simplify 2 | 1,762 |

Consequently, raising Target edge alone still fails: at Dilation/Simplify defaults, even an
infinite target edge leaves ~26k boundary vertices. Dilation and Simplify are load-bearing.

### 3.5 Measured calibration candidates

A document-aware formula using the raster pixel size and the shorter viewBox side:

```ts
pixel      = max(viewBox.width, viewBox.height) / rasterResolution;
shortSide  = min(viewBox.width, viewBox.height);

dilation          = max(0.5,  6 * pixel);
simplifyTolerance = max(0.08, 2 * pixel);
targetEdgeLength  = max(modeFloor, shortSide / 60);  // 3.0 outer, 1.0 ink
```

For `big_test.svg` this is **d=10.2568, s=3.4189, e=40.45**. Measured with two pins, layer ARAP:

- 2,957 vertices / 5,268 triangles;
- 16 components, no mesh warnings;
- mesh build **~327 ms**;
- ARAP prepare **~82 ms**, band 104;
- full solve **~190 ms** (44 iterations, converged, no inversions);
- interactive step **~2.2 ms**.

Other candidates, for comparison:

| Profile | Vertices | Components | Mesh time | ARAP prepare |
| --- | ---: | ---: | ---: | --- |
| 2 px dilation, short/50, 2 px simplify | 3,621 | 128 | 402 ms | OK, band 88 |
| 2 px dilation, short/60, 2 px simplify | 4,215 | 128 | 319 ms | OK, band 108 |
| 6 px dilation, short/50, 2 px simplify | 2,207 | 16 | 235 ms | OK, band 81 |
| **6 px dilation, short/60, 2 px simplify** | **2,957** | **16** | **327 ms** | **OK, band 104** |
| 2 px dilation, short/80, 2 px simplify | 5,758 | 128 | 356 ms | OK, band 122 |

The chosen profile reproduces the user's manual `d=10 / e=40 / s=2` behaviour closely while being
derived from document scale.

### 3.6 Reference fixtures remain unchanged

Applying the same formula to `fixtures/ink-gesture.svg` (viewBox 56 × 81.7) and
`fixtures/sketch.svg` (viewBox 46 × 83) resolves to:

- `dilation = 0.5` (6 px = 0.24 / 0.24 units, below the floor);
- `simplifyTolerance = 0.08` for ink and `0.081` for sketch (2 px = 0.0798 / 0.0810 units; see
  plan §9A);
- `targetEdgeLength = 3.0` (short/60 = 0.93 / 0.77, below the 3.0 floor).

The ink fixture meshes and the assertions in
`packages/core/test/mesh/generate.test.ts`, `apps/editor/test/editor.spec.ts:48`,
`apps/editor/test/status-details.spec.ts:53`, and `apps/editor/test/mesh-cage.spec.ts` are
therefore unaffected; sketch's simplify moves to `0.081` (plan §9A).

### 3.7 Rig files already persist the resolved values and the mesh

`docs/rig-format.md` and `packages/core/src/rig/schema.ts` show that `mesh.generator.options`
contains `rasterResolution`, `dilation`, `simplifyTolerance`, `targetEdgeLength`, `minHoleArea`,
optional `maxComponents`, and optional `cage`. The mesh vertices and triangles are also stored.

`docs/rig-format.md:22`: "The stored mesh is authoritative. Loading reuses it verbatim and never
regenerates it." The generator options are provenance, not a regeneration recipe. Therefore a
core-wide calibration affects only fresh imports and fresh sessions without a prebuilt mesh; it
does not rewrite existing rigs or trigger recalculation on load.

`RigSessionImpl.rebuildMesh` merges the stored concrete options with the requested patch, so
calibrated numbers carry forward when the user changes one setting later.

### 3.8 Interaction points that are not automatic

- `DocumentPanel.tsx` `cagePatch` resets `targetEdgeLength` to the mode floor (3.0 outer / 1.0 ink)
  when the cage changes. This is existing behaviour; the approved scope does not add an auto flag,
  so a later cage switch discards the calibrated density and restores the mode floor.
- Changing Raster after import does not re-derive Dilation/Simplify. The approved scope is
  import-only.
- Rig loads bypass generation and therefore never re-calibrate.

---

## 4. Options considered

| Decision | Options | Choice and reason |
| --- | --- | --- |
| Where calibration lives | Core-wide; editor import only; core helper with editor opt-in | **Core-wide.** Fresh `generateMesh`/`createSession` calls benefit everywhere; stored rigs and prebuilt meshes are untouched. |
| Dilation profile | 2 px; 6 px; expose both | **6 px.** Merges the traced marks into 16 components on `big_test.svg`, gives 100% ink coverage, and reproduces the user's manual cage closely. Keeps the 0.5-unit floor for small documents. |
| Simplify profile | 1 px; 2 px | **2 px.** Removes the raster staircase; 1 px is below the raster noise scale. |
| Target-edge scale | short/50; short/60; short/80 | **short/60.** On `big_test.svg` this is 40.45 units, matching the user's chosen 40, with solver headroom. |
| Safety net | Formula only; vertex guard; exact ARAP capacity check | **Formula + conservative vertex guard.** Catches gross over-budget cases with little new machinery; an exact band estimator is deferred. |
| Recalculation | Import only; on Raster/Cage change; explicit Auto control | **Import only.** The user does not want a new auto-mode state; rig loads and later edits keep concrete values. |
| Rounding | Raw floats; 3 decimals | **3 decimals.** Keeps rig files and the Document panel readable while remaining deterministic. |
| Ink-cage floor | 3.0 for both; 1.0 for ink | **Per-mode floor (ink 1.0).** Preserves the legacy ink cage on the reference fixture and only coarsens large ink documents. |
| Versioning | Bump `MESH_GENERATOR_VERSION`; keep 2 | **Keep 2.** The generator algorithm is unchanged; only the resolved default values differ. Existing rigs store concrete options. |
| Warning surface | Always warn; warn only on guard coarsening | **Warn only on guard coarsening.** Formula-derived values are visible in Document → Mesh; routine calibration should not add warning noise. |

---

## 5. Decisions agreed with the user (2026-10-28)

1. **Core-wide** calibration: fresh `generateMesh`/`createSession` calls derive document-aware
   defaults; rig loads and prebuilt meshes are unaffected.
2. **Connected/performance profile:** `d = max(0.5, 6 px)`, `s = max(0.08, 2 px)`,
   `e = max(modeFloor, shortSide / 60)`.
3. **Formula + conservative vertex guard:** if an auto-resolved mesh exceeds 12,000 vertices,
   coarsen and regenerate for up to three coarsening retries (initial generation plus up to three
   regenerations), then record one warning.
4. **Import only:** no auto flag, no reset control, no recalculation on Raster/Cage changes.
5. **Feature docs:** `md/features/008_scale_aware_mesh_defaults/`.

---

## 6. Assumptions

| # | Assumption | Why it is not yet confirmed |
| --- | --- | --- |
| A1 | 6 px dilation and 2 px simplify are good general defaults for large traced artwork. | Validated on `big_test.svg` and two reference fixtures, not a broad corpus. Dense but differently shaped artwork may prefer 2 px dilation. |
| A2 | `shortSide / 60` is a good target-edge scale. | It matches the user's manual 40 units on this document and keeps the solver band small, but it is a tuned constant, not a derived optimum. |
| A3 | 12,000 vertices is a safe conservative guard. | The observed solver ceiling is geometry-dependent: 15,047 vertices prepared successfully in one configuration while 13,947 failed in another. The guard is a gross safety net, not an exact feasibility test. |
| A4 | Reference fixture meshes remain byte-identical. | **Superseded by plan §9A and the user decision of 2026-10-28:** fixture output is not frozen; it must stay valid and deterministic. Sketch resolves to simplify `0.081`. |
| A5 | `fixtures/big_test.svg` remains a local, untracked verification fixture. | **Corrected in plan §9C:** the file is tracked (610,850 bytes). It remains a manual asset; automated tests use an inline synthetic large-viewBox SVG. |

---

## 7. Unknowns, risks, and open points

- **Post-generation guard cost.** The approved guard checks the generated mesh's vertex count and
  regenerates if needed. On a pathological document the first generation could still be expensive.
  A pre-triangulation estimate is deliberately deferred.
- **Guard is not exact.** Vertex count is a proxy for the reduced-system bandwidth. A mesh below
  12,000 vertices can still fail to factor in extreme aspect ratios; a mesh above it can succeed.
- **Cage switch and Raster edits.** Changing either after import does not re-derive calibrated
  values. This is a documented consequence of the import-only decision, not an accidental omission.
- **Warning noise.** The `mesh-auto-coarsened` warning should be actionable and singular; the plan
  must specify its final options and avoid repeating one warning per retry.
- **No visual review yet.** The chosen profile has not been compared side-by-side against the
  reference fixture or the manual settings in the editor. Validation should include a visual spot
  check, not only counts and timings.
- **Untracked fixture.** `fixtures/big_test.svg` is not part of the repository. The plan should add a
  small synthetic large-viewBox test fixture rather than make CI depend on the local file.
