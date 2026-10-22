# Plan: big_rig — Coarse Cage and Interactive ARAP

**Feature:** `003_cage_and_interactive_arap`  
**Status:** Planning complete. P1/P0 approved in principle. P2–P5 are **not approved** (see §8).  
**Date:** 2026-10-21  
**Investigation:** `investigation.md`

---

## 1. Product outcome

After this feature:

1. New meshes use a **coarse, hole-spanning cage**: holes are covered, not subtracted; each outer silhouette is a component; no sliver-per-hole triangulation.
2. **ARAP is the default solver** and remains interactive: a drag frame performs one warm-started local/global iteration against a pre-factored system.
3. The pose no longer "swims": unpinned disconnected components stay at rest, and deformation reads as bending rather than a global rigid blend.
4. Pins can be placed anywhere inside the silhouette, including over holes and gaps.
5. The cage mode and density are **configurable and persisted**; the solver remains selectable.
6. Existing v1 rigs still load, pose, and rebuild exactly as before.
7. Vector export, the rig format, pin insertion, and determinism are unchanged in kind.

The feature is successful when a multi-pin pose on `fixtures/ink-gesture.svg` is judged qualitatively closer to Photopea in a side-by-side review, with the measured budgets below.

---

## 2. Scope

### In scope

**Core mesh (`@big-rig/core`)**
- `MeshOptions.cage?: 'ink' | 'outer'` with resolved default `'outer'`.
- Per-mode `targetEdgeLength` default: `1.0` for `'ink'`, `3.0` for `'outer'`; explicit values always win.
- `'outer'` path: outer contours only, `holes: []`, Steiner grid over the outer loop.
- `'ink'` path: unchanged output (regression guarantee).
- `components`/warnings/stats stay meaningful; no per-contour meshes.
- `MESH_GENERATOR_VERSION` bump to 2.

**Core solver**
- A prepared ARAP session: build edges, degrees, reduced matrix, and free-index once; `step()` runs one local/global iteration.
- Warm start from the previous positions for interactive steps; full solve from rest for commit/export.
- Cache the rest-mesh acceleration grid used by the deformation field.
- `DEFAULT_SOLVER_OPTIONS.type = 'arap'`; MLS stays selectable; `fallback: 'mls'` retained.

**Session and editor**
- `Session` caches the prepared solver and previous positions.
- Invalidation split: position-only pin moves keep the prepared system; mesh, solver-type, options, and pin-set changes drop it.
- Interactive vs commit solve options routed from the editor.
- Cage select in Document → Mesh, wired through `updateMeshOptions` / `rebuildMesh`.
- Persisted `cage` provenance with old-rig defaulting.

**Tests, benches, docs**
- Unit, visual, e2e, bench, and documentation updates listed in §5.

### Out of scope

- Raster/texture-warp preview (P2).
- Per-pin influence radius or `strength` semantics (P3).
- Unifying drag and commit curve tolerances (P4).
- Traced-source pre-simplification (P5).
- Ear clipping, per-contour meshes, pin-to-vertex snapping, pin depth ordering, pin rotation.
- Animation, keyframes, runtime changes, export rasterisation.
- New npm dependencies.
- Rig version bump (the schema change is additive and optional).
- Git commits.
- A task backlog; this plan stops at the approval gate.

---

## 3. Design constraints

### 3.1 Cage contract

```ts
export interface MeshOptions {
  // …existing fields…
  cage?: 'ink' | 'outer';
}
```

- `resolveMeshOptions()` validates `cage`, resolves it, and resolves `targetEdgeLength` as:
  1. caller value, if present;
  2. otherwise `3.0` for `'outer'`, `1.0` for `'ink'`.
- The resolved absolute `targetEdgeLength` and `cage` are recorded in `MeshData.generator.options`; provenance stays exact.
- `minHoleArea` is consulted only in the `'ink'` path.
- `dilation` stays `0.5` in both modes (the cage is deliberately generous around the ink).
- `generateMesh` in `'outer'` mode:
  - keep rasterisation, dilation, contour extraction, simplification, and `groupContours` unchanged;
  - for each group, clean the outer loop as today;
  - **skip `filterHoles` and the hole-inside-outer checks**;
  - call `buildSteinerPoints(outer, [], targetEdgeLength)`;
  - call `defaultTriangulator.triangulate({ outer, holes: [], steinerPoints })`;
  - accumulate each group as a separate component in the single `MeshData`.
- `'ink'` must produce byte-identical vertices/triangles to the current implementation for the same resolved options. This is the regression gate.
- Cage invariants to test, not assume:
  - every outer group yields ≥1 triangle or an explicit warning;
  - no hole constraint edges exist in `'outer'` output;
  - sampled ink pixels lie inside the cage;
  - output is deterministic across repeated runs.

### 3.2 Solver session contract

- Introduce a prepared ARAP object, created from `(restMesh, options, pins)`:
  - holds the unique edge list, degrees, reduced Laplacian, free-index mapping, hard targets, soft strengths, and the rest-mesh field grid;
  - exposes `step(pins, previousPositions?)` returning the same `SolveResult` shape.
- `solve()` (commit/export) always starts from the rest mesh and uses the configured `maxIterations`/`tolerance`/CG tolerance.
- `solve({ interactive: true })` uses `maxIterations: 1`, a loose CG tolerance (starting at `1e-3`), and the previous positions as the initial guess.
- Cache key: rest mesh identity + solver type + resolved options + **pin set** (`meshVertex`, `fixed`, `strength`). Pin positions are inputs to `step`, not part of the key.
- Invalidation:
  - field-only: pin position changes;
  - prepared-system: mesh rebuild, solver type/option change, pin add/remove/fix/strength change.
- `snapshot()`/`restore()` must not serialise warm-start state; the prepared cache may be dropped on restore.
- Repeated commit solves must remain byte-identical. Warm start is an acceleration, never a semantic change.
- If ARAP reports inversion or non-finite output, the existing `fallback: 'mls'` behaviour applies unchanged.

### 3.3 Editor contract

- `renderPose()` calls `session.solve({ interactive: transaction !== null })`.
- Pointer-up/commit path runs a non-interactive solve before flushing, so the exported pose is the fully converged one.
- Drag curve tolerance and the preview refit stay unchanged in this feature.
- The cage control rebuilds through the existing `updateMeshOptions` → `rebuildMesh` path; a failed pin reinsertion aborts and keeps the previous mesh, as today.
- Status/diagnostics continue to report solver type, iterations, and fallback.

### 3.4 Persistence and compatibility

- `rigMeshGeneratorOptionsSchema` gains `cage: z.enum(['ink', 'outer']).optional()`, following the `maxComponents` precedent.
- Loader fills `'ink'` when `cage` is absent, so rebuilding an old rig preserves its cage. The stored mesh remains authoritative.
- New rigs record `'outer'`.
- `MESH_GENERATOR_VERSION` becomes `2`; no `RIG_VERSION` bump.
- `DEFAULT_SOLVER_OPTIONS.type` changes to `'arap'`; old rigs keep their stored `solver.type` (`'mls'`) because solver options are persisted per rig.

### 3.5 UI

- Document → Mesh gains a **Cage** select: `Outer silhouette` (`'outer'`) and `Ink with holes` (`'ink'`), with one line of helper text.
- The existing density control remains; its default reflects the resolved mode (`3.0` vs `1.0`).
- The solver select remains; `ARAP` is now the default for new imports.
- Add a stable test id (`mesh-cage`) and keep keyboard/focus behaviour consistent with existing controls.

---

## 4. Workstreams

No ordered task backlog. Each workstream names touch points and its own exit condition.

### W1 — Core cage mode

Touch points: `packages/core/src/mesh/generate.ts`, `packages/core/src/mesh/triangulate.ts` (types only), mesh tests, mesh bench.

Done when `'ink'` is byte-identical, `'outer'` satisfies the invariants in §3.1, and the fixture generates a coarse single-component cage.

### W2 — Prepared ARAP

Touch points: `packages/core/src/solvers/arap.ts`, `packages/core/src/solvers/types.ts`, `packages/core/src/session/field.ts` (grid reuse).

Done when a prepared session can be stepped repeatedly with a warm start, produces the same result as a full solve when iterated to convergence, and the per-step cost is measured.

### W3 — Session and editor wiring

Touch points: `packages/core/src/session/session.ts`, `packages/core/src/rig/types.ts`, `apps/editor/src/state/editorState.ts`.

Done when invalidation is split correctly, interactive vs commit solves are routed, and repeated commit solves are byte-identical.

### W4 — Persistence and UI

Touch points: `packages/core/src/rig/schema.ts`, `packages/core/src/rig/load.ts`/`migrate.ts` (defaulting), `apps/editor/src/components/DocumentPanel.tsx`.

Done when old rigs load and rebuild as `'ink'`, new rigs persist `'outer'`, and the cage control rebuilds and preserves pins.

### W5 — Tests, benches, docs

Touch points: `packages/core/test/**`, `apps/editor/test/**`, `packages/core/bench/**`, `docs/technical-approach.md`, `docs/rig-format.md`, `README.md` (if defaults are stated).

Done when the suite passes, the baselines are refreshed with recorded numbers, and the docs state the new defaults and why the MLS default was reversed.

---

## 5. Validation

### 5.1 Unit and integration

- **Cage:** ink-coverage invariant, no hole constraints in `'outer'`, component count, determinism, `'ink'` regression, per-mode defaults, explicit override.
- **Solver:** prepared `step()` converges to the full solve over repeated iterations; `solve()` byte-identical across repeated calls; fallback unchanged; component freezing under a detached-mark fixture.
- **Session:** position-only moves reuse the prepared system; pin add/remove/fix/strength and mesh/solver changes invalidate it; snapshot/restore clears warm state.
- **Rig:** v1 rig without `cage` loads and rebuilds as `'ink'`; new rig round-trips `'outer'`; schema accepts/omits correctly.

### 5.2 Visual and raster

- Rasterise a multi-pin pose under `'ink'` and `'outer'`; confirm no ink is lost and record the difference.
- Confirm `'ink'` output against the current baselines.
- Re-baseline `packages/core/test/visual/*` where the cage legitimately changes.

### 5.3 Browser workflows

- Import → mesh stats shown; cage select rebuilds; pins preserved.
- Solver select shows ARAP by default and MLS still works.
- Save → load round-trip of a `'outer'` rig; load of the checked-in v1 rig.
- Drag remains responsive; no MLS fallback on the fixture.

### 5.4 Performance

- Mesh generation on the fixture within the existing <1 s budget, with the expected vertex/triangle reduction recorded.
- Interactive drag frame solve + field ≤ 33 ms (existing target); record prepare cost and step cost separately.
- Commit solve and export within the existing budgets.

### 5.5 Documentation

- `docs/technical-approach.md`: pipeline diagram, cage modes, new defaults, solver-session design, revised MLS-default rationale, updated limitations.
- `docs/rig-format.md`: optional `cage` provenance and old-rig defaulting.
- README: defaults and the cage control, if currently stated.

---

## 6. Risks and mitigations

| Risk | Mitigation |
|---|---|
| ARAP still inverts on the coarse cage | Coarse well-shaped triangles; keep `inversionPolicy: 'fallback'` and MLS fallback; measure on a multi-pin pose. |
| Interactive 1-iteration pose settles visibly at pointer-up | Bound the delta; run a short catch-up burst on release; record max vertex delta. |
| Warm start breaks determinism | Commit solves always start from rest; warm state is never serialised. |
| Old rigs silently change cage on rebuild | Loader fills `'ink'` when `cage` is missing; test explicitly. |
| Test/baseline blast radius | Re-baseline only what legitimately moves; keep `'ink'` as the regression gate. |
| Prepare cost on pin add | Coarser cage reduces vertices; measure prepare separately; cache the field grid. |
| Cage does not cover some ink | Explicit ink-pixel coverage test before re-baselining visuals. |
| Coarse cage makes the vector refit visibly faceted | Start at ≈4 % of the long side, not Photopea's 6.5 %; tune after visual review. |
| Rig provenance type churn (`Required<MeshOptions>`) | Add `cage` as an optional schema field and resolve it in one place; grep for narrowing sites. |

---

## 7. Definition of done

- `npm run typecheck`, `npm test`, and `npm run test:e2e` pass.
- `'ink'` mesh output is byte-identical to the pre-change baseline.
- Fixture at new defaults: one component, no hole triangles, ink fully covered, deterministic.
- ARAP is the default, no `solver-fallback-mls` on the fixture review pose, interactive frame ≤ 33 ms.
- Unpinned detached components remain at rest in a dedicated test.
- The checked-in v1 rig loads, poses, and rebuilds unchanged; new rigs round-trip `'outer'`.
- The cage control rebuilds the mesh and preserves pins; density and solver controls still work.
- Docs and benches updated with recorded numbers and the revised default rationale.
- No P2–P5 work has been started.

---

## 8. Possible future work (not approved)

Recorded for context only. **Not in scope; no commitment.**

- **P2 — Texture-warp drag preview.** Rasterise once per drag and draw the posed triangles; commit the vector refit on release. Would remove refit wobble and the drag-tolerance pop. Uncertain because it is a new rendering subsystem with seam/DPR/alpha edge cases, and may be unnecessary once P0 + P1 land.
- **P3 — Pin influence radius.** Per-pin radius with compact-support falloff, and/or a `strength` definition that does not cancel. Uncertain because Photopea has no such control and it adds schema and UI.
- **P4 — Preview/commit unification.** Remove `DRAG_PREVIEW_CURVE_TOLERANCE` or set it to the export tolerance. Cheap; worth revisiting with P2.
- **P5 — Traced-source cleanup.** Pre-simplify traced SVGs. Lower value once holes stop constraining the cage.
- **Deliberately not copied from Photopea:** ear clipping, one mesh per contour, pin-to-nearest-vertex snapping, pin depth ordering, pin rotation (unused by its solver).
- **Adjacent:** rotation around a pin, worker-based solving, shape-aware MLS.

---

## 9. Delivery approach and gate

- P1 (cage) and P0 (interactive ARAP) land as one coherent change set, but P1 can be reviewed first because `'ink'` is a byte-identical regression gate.
- No task backlog is generated here. Implementation starts only after explicit approval of this plan.
- Stop at this gate.
