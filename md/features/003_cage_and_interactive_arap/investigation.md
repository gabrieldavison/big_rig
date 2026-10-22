# Investigation: big_rig — Coarse Cage and Interactive ARAP

**Feature:** `003_cage_and_interactive_arap`  
**Status:** Investigation complete. P1/P0 contract agreed. P2–P5 recorded as unapproved future work.  
**Date:** 2026-10-21  
**Artifacts:** `investigation.md`, `plan.md`

---

## 1. Aim

Close the two gaps that dominate the felt difference between `big_rig` and Photopea/Photoshop Puppet Warp:

1. **Cage shape.** The deformation cage should be a coarse envelope over the silhouette, not a triangulation of the artwork's internal topology.
2. **Solver cost and character.** ARAP should be the default and should stay interactive: a cheap warm-started update of a pre-factored system per frame.

Not in this feature: the raster texture preview (P2), per-pin influence radius (P3), preview/commit tolerance unification (P4), trace cleanup (P5). Those are recorded in §8 as possible future work and are **not approved**.

The vector pipeline, rig format, export behaviour, and pin-insertion model stay in place.

---

## 2. Repository and sources inspected

| Path / source | Finding |
|---|---|
| `docs/technical-approach.md` | Documents the current pipeline, the deliberate MLS default, ARAP cost/inversion, hole and sliver counts, and the "no radius/region influence" limitation. |
| `packages/core/src/mesh/generate.ts` | `DEFAULT_MESH_OPTIONS`, `resolveMeshOptions`, contour grouping, hole filtering, Steiner grid, triangulation call, mesh stats. |
| `packages/core/src/mesh/triangulate.ts` | `TriangulationInput.holes` is optional; the adapter already supports an empty hole list. |
| `packages/core/src/solvers/arap.ts` | Edge list, reduced Laplacian, CG, local/global loop, hard-pin elimination, component freezing. |
| `packages/core/src/solvers/mls.ts` | Rigid MLS; `strength` is a normalised weight; single-pin behaviour. |
| `packages/core/src/session/session.ts` | `solve()`, `rebuildMesh()`, `setSolverOptions()`, `invalidateField()`, `snapshot()`/`restore()`. |
| `packages/core/src/rig/types.ts` | `SolverOptions`, `DEFAULT_SOLVER_OPTIONS`, `MeshGenerator.options: Required<MeshOptions>`. |
| `packages/core/src/rig/schema.ts` | `rigMeshGeneratorOptionsSchema`; `maxComponents` is the precedent for an additive optional generator option. |
| `apps/editor/src/import/importSvg.ts` | `generateMesh(meshInput)` at import time, with no options. |
| `apps/editor/src/state/editorState.ts` | `renderPose()`, `schedulePreview()`, `DRAG_PREVIEW_CURVE_TOLERANCE`, `updateMeshOptions()`, solver-change path. |
| `apps/editor/src/components/Artboard.tsx` | Mounted artwork paths are mutated in place for preview; mesh overlay already exists. |
| `apps/editor/src/components/DocumentPanel.tsx` | Mesh numeric controls and a solver type select already exist. |
| `fixtures/ink-gesture.rig.json` | v1 rig; generator `silhouette-cdt` v1; solver `mls`; 1377 vertices / 2154 triangles. |
| Photopea bundle `code/pp/pp1792573386.js` (fetched 2026-10-21) | Minified; static reading only. See §3.5. |

---

## 3. Confirmed evidence

### 3.1 Current mesh is ink-shaped

Confirmed in `packages/core/src/mesh/generate.ts`:

- pipeline: rasterise → dilate → `extractContours` → `simplifyContours` → `groupContours` → per group: `cleanTriangulationLoop(outer)`, `filterHoles(group.holes)`, `buildSteinerPoints(outer, holes, targetEdgeLength)`, `defaultTriangulator.triangulate({ outer, holes, steinerPoints })`.
- defaults (`DEFAULT_MESH_OPTIONS`): `rasterResolution 2048`, `dilation 0.5`, `simplifyTolerance 0.08`, `targetEdgeLength 1.0`, `minHoleArea 0.02`, `maxComponents 128`.
- the fixture mesh has 1 component and 27 surviving holes at defaults (per `docs/technical-approach.md`), 173 triangles below 5°, median edge 1.000, and 1,371–1,377 vertices.

**Consequence:** the cage encodes every hole and every thinned mark. The deformation field has to bend around holes, and pins cannot be placed in gaps.

### 3.2 Solver path

Confirmed in `packages/core/src/solvers/arap.ts` and `packages/core/src/session/session.ts`:

- `Session.solve()` calls `createSolver(...)` and `solveWithFallback(...)` on every call, then `createDeformationField(...)`. No prepared state survives between calls.
- `arap.ts` rebuilds the unique edge list and the reduced Laplacian on every call. Its only warm start is *within* one solve (`extractFreeInitial` from the current iterates).
- ARAP defaults: `maxIterations: 10`, `tolerance: 1e-6`, CG relative tolerance `1e-10` (`docs/technical-approach.md`). Measured ~133 ms on the fixture.
- `DEFAULT_SOLVER_OPTIONS` is `type: 'mls'` (`packages/core/src/rig/types.ts:100`).

### 3.3 MLS has no locality control

Confirmed in `packages/core/src/solvers/mls.ts`:

- weights are `strength_i / (d_i² + ε²)` and then normalised by the total weight, so a uniform scaling of all strengths cancels. With one pin the transform is exactly `p + (pin.position − pin.rest)` — a rigid translation of every vertex.
- there is no radius, region, or falloff parameter.

This is consistent with the documented limitation *"distant marks move together"*.

### 3.4 Editor drag path

Confirmed in `apps/editor/src/state/editorState.ts` and `apps/editor/src/components/Artboard.tsx`:

- `renderPose()` runs `session.solve()` and then refits **every** path (`previewPathsFor`) once per animation frame.
- `DRAG_PREVIEW_CURVE_TOLERANCE = 0.05` during a transaction; pointer-up flushes `0.01`.
- the artboard mutates `d` on the mounted DOM paths.

### 3.5 Reference behaviour (Photopea), static reading

Fetched `https://www.photopea.com/code/pp/pp1792573386.js` and read the `rigidTransform` / `puppetShape` paths. Names are minified; semantics below are inferred from structure. Treat as evidence for *approach*, not as an API contract.

- **Cage generation** (`j.eL.aqO`): threshold alpha (`round(buf, 70)`) → dilate `meshExpansion` px (default 2) → marching-squares contours → per contour ear clipping (`j.R.aI1`) → longest-edge bisection to `[0.1, 0.065, 0.035][meshQuality] × maxDimension` plus Laplacian smoothing (`j.fT.a5s`). **Holes are not subtracted**; they become spanned/filled regions.
- **Solver** (`j.eL.aAn`, `j.eL.aPW`): ARAP. Rest-coordinate matrices and normal-equation factors are precomputed once per pin-set change; each drag frame runs one local step (per-triangle best-fit rotation) and two sparse solves. Pins are constraints with weight `1000`.
- **Pins** (`g.kS.rS`, `g.kS.aQa`): a click must fall inside a cage triangle; the pin snaps to the **nearest existing mesh vertex** and stores the click offset. Adding a pin re-runs the precompute.
- **Per-shape solving** (`g.kS.a4X`): only shapes that own a selected pin are re-solved.
- **Render** (`gO.a9G` → `j.eL.gV` → `j.eL.amO`): all shapes are concatenated; triangles are depth-sorted (`j.eL.aaG` using `PnDp`) and the source texture is resampled per triangle.
- `meshRigidity` and `PnRt` (pin rotation) are written into the descriptor but not read by the solve.

**Caveat:** the bundle is minified and changes hash per release. Exact control flow was traced, but this is not a specification.

### 3.6 Tests and baselines that will move

- `packages/core/test/mesh/generate.test.ts` asserts fixture `components === 1`, `vertexCount` between 400 and 5000, `triangleCount` between 500 and 5000, and hole presence in the contour pipeline.
- `packages/core/test/visual/*` and `packages/core/bench/*` encode current mesh/solver numbers.
- `apps/editor/test/*.spec.ts` exercise mesh controls, solver switching, save/load, and export.
- `packages/core/test/rig/example-fixtures.test.ts` validates the checked-in v1 rig and posed export.

---

## 4. Options considered

### 4.1 Cage scope

| Option | Trade-off |
| --- | --- |
| **A. Add `cage: 'ink' \| 'outer'`, default `'outer'`, keep `'ink'`, expose in UI** | Best behaviour by default, keeps a regression/comparison path, additive schema. Requires re-baselining fixture stats and adding UI. |
| B. Editor-only opt-in | No core default change, smallest blast radius, but core still ships the ink cage as its default and the two modes diverge between packages. |
| C. Replace `'ink'` entirely | Simplest code, but loses the hole-aware cage, its tests, and any ability to compare or fall back. |

**Decision: A, plus a UI control.** The user explicitly asked for configurability in the editor.

### 4.2 Solver default

| Option | Trade-off |
| --- | --- |
| **A. `type: 'arap'` default, MLS selectable, fallback `'mls'` retained** | Matches the target behaviour; reverses the documented MLS-default decision; requires perf work to stay interactive. |
| B. Keep MLS default, use ARAP only during drag | No default change, but stored rigs and the interactive path disagree about the deformation model. |
| C. Separate "interactive solver" setting | Most flexible, most new surface. |

**Decision: A.** Reverses the deliberate MLS default recorded in `docs/technical-approach.md`; that document must be updated with the reason.

### 4.3 Cage density default

| Option | Trade-off |
| --- | --- |
| A. Keep one absolute default (`1.0`) | No behaviour change, but a coarse cage would have to be requested explicitly everywhere. |
| **B. Per-mode default: `'ink' → 1.0`, `'outer' → 3.0`, both overridable** | Sensible defaults per mode; `resolveMeshOptions` gains one documented rule; provenance still records the resolved absolute value. |
| C. Fraction-of-viewBox option | Scale-independent and Photopea-like, but changes the meaning of an existing persisted field. |

**Decision: B.** 3.0 units is ≈4 % of the fixture's 81.67-unit long side, between the current 1.2 % and Photopea's default 6.5 %. It is a starting value for visual tuning, not a measured optimum.

### 4.4 Dilation

Photopea dilates the cage by a few pixels; the current 0.5 units also joins separated marks into one component. Reducing it would fragment the cage and lose the joined structure.

**Decision: keep `dilation: 0.5` for both cage modes.** The cage should be slightly generous around the ink, not tight to it.

---

## 5. Decisions

1. Add `MeshOptions.cage?: 'ink' | 'outer'`; resolved default `'outer'`.
2. `resolveMeshOptions` uses `targetEdgeLength 3.0` for `'outer'` when the caller does not specify one, and `1.0` for `'ink'`. The resolved absolute value is always recorded in `MeshData.generator.options`.
3. `'outer'` triangulates each outer contour with **`holes: []`** and `buildSteinerPoints(outer, [], targetEdgeLength)`. `minHoleArea` only applies to `'ink'`.
4. Each outer contour becomes a separate component inside one `MeshData`. No per-contour meshes.
5. Keep `poly2tri`; do **not** adopt Photopea's ear clipping. Empty-hole CDT gives better-shaped triangles for the same cage semantics.
6. `DEFAULT_SOLVER_OPTIONS.type` becomes `'arap'`; `'mls'` stays selectable; `fallback: 'mls'` and `inversionPolicy: 'fallback'` stay.
7. Introduce a prepared solver session: `prepare(restMesh, options, pins)` builds the edge list, reduced matrix, and rest-field acceleration grid once; `step(pins, previousPositions)` performs one local/global iteration with a warm start. Cache it on `Session`.
8. Cache key is the rest mesh plus the **pin set** (`meshVertex`, `fixed`, `strength`), not pin positions. Mesh rebuild, solver-type change, add/remove/fix/strength change invalidate it; position-only moves do not.
9. Interactive solve uses `maxIterations: 1` and a loose CG tolerance; commit/export solves use the configured full iterations and tight tolerance from rest.
10. Rig schema: add `cage` as an **optional** generator option (same precedent as `maxComponents`); the loader fills `'ink'` when absent so old rigs rebuild with their original cage. No rig version bump.
11. Bump `MESH_GENERATOR_VERSION` to 2 (generator output changes).
12. Editor: add a cage select to Document → Mesh (Outer silhouette / Ink with holes), keep the existing density control, keep the solver select. Changing the cage rebuilds the mesh and reinserts pins through the existing `rebuildMesh` path.

---

## 6. Assumptions

| # | Assumption | Why it is not yet confirmed |
|---|---|---|
| A1 | Empty-hole CDT reproduces the useful part of Photopea's cage without its ear-clipping artifacts. | Not measured against Photopea; judged from the screenshot and triangle shapes. |
| A2 | ≈4 % of the long side is a good default cage density. | Starting value only; needs visual review. |
| A3 | One warm-started local/global iteration per frame stays close enough to the full solve that pointer-up does not visibly settle. | Must be measured as max vertex delta on representative poses. |
| A4 | No existing rig contains a pin that relied on a hole boundary. | Reasoned from `pin-outside-mesh`; holes were never legal pin locations. |
| A5 | Disconnected outer components in one `MeshData` behave well with ARAP component freezing. | The freeze path exists; needs a fixture with genuinely detached marks. |

---

## 7. Unknowns, risks, and open points

- **ARAP inversion on the coarse cage.** Mitigations: coarse well-shaped triangles, `inversionPolicy: 'fallback'`, MLS fallback retained. Must be measured on a multi-pin fixture pose.
- **Pose settle at pointer-up.** Interactive 1-iteration results may differ from the committed full solve. Either accept a bounded settle or run a short catch-up burst without blocking the UI.
- **Warm-start determinism.** `step()` is deterministic given `(mesh, pins, previousPositions)`, but repeated `solve()` must always start from rest to stay byte-identical. Snapshots must not serialize warm-start state.
- **Cage coverage.** Removing holes can only add triangles, but the invariant "every ink pixel lies inside a cage triangle" should be tested explicitly, not assumed.
- **Old-rig rebuild semantics.** Missing `cage` must resolve to `'ink'` on load; otherwise a rebuild silently changes an old rig's cage.
- **Test blast radius.** Fixture stats, visual baselines, benches, and any e2e that asserts mesh counts will move.
- **`field` outside fallback.** With the cage spanning holes, fewer points fall outside; `outside: 'nearest'` remains for points beyond the silhouette.
- **Prepare cost.** Re-preparation happens on every pin add (which also splits a triangle). Must stay under the interactive budget.
- **Rig provenance.** `MeshGenerator.options` is typed `Required<MeshOptions>`; adding `cage` touches the schema and any code that narrows that type.

---

## 8. Possible future work (not approved)

These were discussed and are recorded for context. **None is in scope.**

- **P2 — Texture-warp drag preview.** Rasterise the artwork once per drag, draw the posed triangles as a texture warp, and commit the vector refit on pointer-up. Would remove mid-drag refit wobble and the 0.05 → 0.01 pop, and make drag cost independent of path count. Uncertain: new rendering subsystem, seam/DPR/alpha edge cases, and possibly unnecessary if P0 + P1 already feel right.
- **P3 — Pin influence radius.** Add a per-pin radius with a compact-support falloff, or redefine `strength` so it stops being a normalised weight that cancels. Uncertain: Photopea has no such control; adds a schema field and new UI.
- **P4 — Preview/commit unification.** Drop `DRAG_PREVIEW_CURVE_TOLERANCE` once a texture preview exists, or set it to the export tolerance. Cheap, but only worth doing with P2 or after measuring the refit cost again.
- **P5 — Traced-source cleanup.** Pre-simplify traced SVGs before meshing. Lower value once holes stop constraining the cage.
- **Deliberately not copied from Photopea:** ear clipping, one mesh per contour, pin-to-nearest-vertex snapping, pin depth ordering (`PnDp`), and pin rotation (stored there but unused by its solver).
- **Unrelated but adjacent:** rotation around a pin, worker-based solving, shape-aware MLS.

---

## 9. References

- `docs/technical-approach.md` — pipeline, MLS default rationale, measured performance, limitations.
- `docs/rig-format.md` — rig schema and coordinate conventions.
- `md/features/001_initial_implementation/plan.md` — original solver/mesh contract.
- `md/features/001_initial_implementation/reviews/m2-review.md` — ARAP/MLS measurements.
- Photopea bundle `code/pp/pp1792573386.js` (fetched 2026-10-21; hash changes per release).
