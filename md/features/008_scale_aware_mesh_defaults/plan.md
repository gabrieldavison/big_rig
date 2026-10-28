# Plan: big_rig — Scale-aware mesh defaults on load

**Feature:** `008_scale_aware_mesh_defaults`
**Status:** Contract approved by the user on 2026-10-28. Implementation not started.
**Date:** 2026-10-28
**Investigation:** [`investigation.md`](investigation.md)

---

## 1. Product outcome

After this feature, a fresh SVG import derives its initial mesh options from the document's
viewBox scale and raster pixel size instead of using absolute units tuned to the 82-unit reference
fixture.

For `fixtures/big_test.svg`, importing with no manual adjustments should produce:

- a mesh of roughly 3,000 vertices and 5,000 triangles;
- a mesh build well under one second on the development machine;
- 16 connected components with no `mesh-component-limit` or `mesh-refinement-capped` warnings;
- an ARAP system that prepares and solves without `linear-system-too-large`;
- Document → Mesh showing the calibrated Dilation, Target edge, and Simplify values.

For `fixtures/ink-gesture.svg` and `fixtures/sketch.svg`, the current defaults and test
expectations must remain valid (see §9A: sketch's auto simplify is `0.081`; fixture output is not
frozen byte-for-byte). Saved rigs must keep their stored mesh and options.

---

## 2. Scope

### In scope

- A document-aware mesh-option resolver in `@big-rig/core` used by `generateMesh`.
- Scale-aware defaults for Dilation, Simplify, and Target edge, with explicit caller values
  always winning.
- A conservative post-generation vertex guard for auto-resolved options.
- Core-wide behaviour: fresh `generateMesh`, `createSession`, and `createSessionFromParsed` calls
  that generate a mesh receive calibrated defaults.
- Unit, integration, persistence, benchmark, and documentation updates.
- A small synthetic large-viewBox fixture for automated tests.

### Out of scope

- Pin-drag preview LOD, path caching, or any other drag-performance work.
- Changes to the ARAP solver, the mesh pipeline algorithm, or `SPARSE_CHOLESKY_MAX_BAND_VALUES`.
- Rig format changes, new generator-option fields, or `MESH_GENERATOR_VERSION` changes.
- An “Auto” provenance flag, a reset-to-auto control, or recalculation when Raster or Cage changes.
- Pre-triangulation vertex estimation.
- New UI beyond the Document panel already showing the resolved numbers.
- Changing the existing cage-switch re-default behaviour (`outer` 3.0 / `ink` 1.0).

---

## 3. Contract

### 3.1 Document-aware resolver

Add a core helper, for example in `packages/core/src/mesh/generate.ts` or a small adjacent module:

```ts
/**
 * Resolve mesh options for a document. Explicit fields always win; omitted
 * fields are derived from the document's viewBox scale and raster pixel size.
 */
export function resolveMeshOptionsForDocument(
  parsed: ParsedSvg,
  options: MeshOptions = {},
): Required<MeshOptions>;
```

Rules:

1. Resolve `rasterResolution` first: caller value, else `DEFAULT_RASTER_RESOLUTION`, clamped by
   `normalizeResolution`.
2. Determine document bounds exactly as `generateMesh` does today: valid `viewBox`, else root
   `width`/`height` (fallback clarified in §9B). Missing or degenerate bounds fall back to the
   absolute floors.
3. Compute:
   ```ts
   pixel     = max(boundsWidth, boundsHeight) / rasterResolution;
   shortSide = min(boundsWidth, boundsHeight);
   ```
4. Resolve the cage mode first (`options.cage ?? 'outer'`). The target-edge floor is **3.0 for
   `outer`** and **1.0 for `ink`**.
5. Apply auto values only where the caller omitted the field:
   ```ts
   dilation          = options.dilation          ?? round3(max(0.5,  6 * pixel));
   simplifyTolerance = options.simplifyTolerance ?? round3(max(0.08, 2 * pixel));
   targetEdgeLength  = options.targetEdgeLength  ?? round3(max(modeFloor, shortSide / 60));
   ```
   `round3` is decimal rounding to three places, applied only to auto-derived values.
6. Keep `minHoleArea`, `maxComponents`, and `cage` resolving exactly as today.
7. Reuse `resolveMeshOptions` validation after substitution, so invalid explicit values still
   throw `RangeError` and the returned object is `Required<MeshOptions>`.

`resolveMeshOptions` remains exported and unchanged: it stays the pure absolute-floor resolver.
`DEFAULT_MESH_OPTIONS` remains the documented floor values. This keeps existing callers and tests
that rely on those symbols stable.

### 3.2 `generateMesh` integration

- `generateMesh(parsed, options)` resolves through `resolveMeshOptionsForDocument`.
- The resolved concrete values are recorded in `mesh.generator.options` as today.
- A prebuilt mesh passed to `createSessionFromParsed` bypasses generation and therefore bypasses
  calibration entirely.
- `resolveMeshOptions` is still used for explicit option validation and by `RigSessionImpl.rebuildMesh`.

### 3.3 Vertex guard

The guard applies only when at least one of `dilation`, `simplifyTolerance`, or
`targetEdgeLength` was auto-derived.

- Budget: **12,000 vertices**.
- After a successful finalize/validate stage, if `mesh.stats.vertexCount > 12_000`:
  - coarsen only the auto-derived fields:
    - `targetEdgeLength *= 1.5`;
    - `dilation *= 1.25` (if auto);
    - `simplifyTolerance *= 1.25` (if auto);
  - regenerate;
  - repeat for at most **three coarsening retries** (initial generation plus up to three
    regenerations).
- Explicit fields are never changed.
- If coarsening occurred, append exactly one warning to the final mesh:
  ```ts
  {
    code: 'mesh-auto-coarsened',
    message:
      'Mesh defaults were coarsened to fit the solver budget: ' +
      'dilation <value>, simplify <value>, target edge <value>.',
    severity: 'warning',
  }
  ```
  The message reports the final values and whether the 12,000-vertex budget was met.
- If the budget is still exceeded after three retries, return the last valid mesh with the same
  warning and an explicit note; the existing solver error remains the final guard.
- The guard must be deterministic: no wall-clock thresholds, no random tie-breaking, and stable
  warning text.
- Implement the loop around a private “generate once with resolved options” function so a retry
  does not recursively re-enter auto resolution. Do not mutate the caller's option object.

### 3.4 Persistence and compatibility

- No rig schema change: `mesh.generator.options` already stores all resolved numeric fields.
- No `MESH_GENERATOR_VERSION` bump: the generator algorithm is unchanged; only the resolved
  default values differ.
- Loading a rig continues to reuse the stored mesh verbatim and never re-runs calibration.
- `RigSessionImpl.rebuildMesh` continues to merge stored concrete options with the patch, so
  calibrated values persist across later single-field edits.
- `DEFAULT_MESH_OPTIONS`, `resolveMeshOptions`, fixture meshes, and existing rigs are unchanged.
- The calibration rule itself is not serialized. A saved rig reopens with its concrete values,
  not an auto-mode flag.

### 3.5 Editor behaviour

No new editor control is required. The existing Document → Mesh readouts and inputs already show
the resolved values. Expected observable change on `big_test.svg`:

- Dilation shows about `10.257 units`;
- Target edge shows about `40.45 units`;
- Simplify shows about `3.419 units`;
- the mesh stats and build time reflect the calibrated mesh.

Changing Raster or Cage after import keeps the import-time concrete values, except that the
existing cage switch still resets Target edge to the new mode's floor. That behaviour is out of
scope for this feature and must be documented as such.

---

## 4. Design constraints

- Calibration is a pure function of the parsed document, the requested options, and the resolved
  raster resolution. Identical inputs must produce identical options and identical meshes. This
  determinism does not freeze fixture output across code changes; fixture hashes/counts are
  diagnostics, not acceptance gates.
- Explicit caller values always win, including explicit values that are denser than the auto
  profile.
- The absolute floors are preserved for small documents; the reference fixtures must not move.
- The guard is a conservative safety net, not a solver-feasibility proof. It must not silently
  override explicit user intent.
- `generateMesh` must remain DOM-free and usable from Node tests and benchmarks.
- The new helper should be exported from the mesh barrel and the public core barrel only if it is
  useful to consumers; otherwise keep it internal and test it through `generateMesh`. The plan
  prefers exporting it because it documents the calibration policy and is cheap to test directly.

---

## 5. Workstreams

No ordered task backlog. Each workstream names touch points and its own exit condition.

### W1 — Document-aware resolver

Touch points: `packages/core/src/mesh/generate.ts` (or a small adjacent module), `packages/core/src/mesh/index.ts`, `packages/core/src/index.ts`, mesh unit tests.

Done when the formula, precedence, mode floors, rounding, missing-viewBox fallback, and validation
are covered by unit tests; `resolveMeshOptions` is unchanged.

### W2 — `generateMesh` integration and guard

Touch points: `packages/core/src/mesh/generate.ts`, mesh tests.

Done when `generateMesh` uses the document-aware resolver, the guard coarsens only auto fields,
the warning is singular and deterministic, and explicit-option calls are unaffected.

### W3 — Session and editor verification

Touch points: `packages/core/src/session/session.ts` (verification only), `apps/editor/src/import/importSvg.ts` (verification only), editor tests.

Done when a fresh editor import of a large synthetic SVG shows calibrated values, a prebuilt mesh
load bypasses calibration, and existing fixture assertions still pass.

### W4 — Regression, benchmark, and docs

Touch points: `packages/core/test/mesh/generate.test.ts` and related suites, `packages/core/bench/mesh.bench.ts`, `README.md`, `docs/technical-approach.md`, `docs/rig-format.md`, `fixtures/README.md`.

Done when fixture output is validated and its counts/hashes are recorded as diagnostics, a
synthetic large-viewBox benchmark is recorded, and the living docs describe the scale-aware
floors, the guard, and the import-only recalculation policy.

---

## 6. Validation

### 6.1 Unit tests

- Formula for a synthetic `viewBox="0 0 2427 3501"` at 2048 px:
  - `dilation ≈ 10.257`, `simplifyTolerance ≈ 3.419`, `targetEdgeLength ≈ 40.45`.
- Reference fixture viewBoxes resolve to `0.5 / 0.08 / 3.0` (outer) and `1.0` target edge for ink
  (sketch's simplify is `0.081`; see §9A).
- Explicit values override each auto field independently.
- Missing or invalid viewBox falls back to the absolute floors.
- `cage: 'ink'` uses the 1.0-unit target-edge floor; `cage: 'outer'` uses 3.0.
- Auto values are rounded to three decimals; explicit values are not rounded.
- Repeated calls produce identical options.
- `resolveMeshOptions()` and `DEFAULT_MESH_OPTIONS` retain their current values.

### 6.2 Integration tests

- `generateMesh` on a synthetic large-viewBox SVG:
  - vertex count is within the configured budget;
  - no `mesh-refinement-capped` or `mesh-component-limit` warning in the calibrated result;
  - `prepareArap` succeeds for a representative pin pair;
  - the mesh validates.
- `generateMesh(fixtures/ink-gesture.svg)` still produces a valid mesh with the documented
  floors. If its counts move, record the new numbers and update any expectation that encodes
  them; there is no hash gate. `INK_FIXTURE_HASH` may be updated or replaced by behavioural
  assertions.
- `createSession` on a large synthetic SVG calibrates; `createSessionFromParsed` with a supplied
  mesh does not regenerate or re-calibrate.
- Serialize/load a rig with a large calibrated mesh: the stored options and mesh are returned
  unchanged; calibration does not run on load.

### 6.3 Guard tests

- A synthetic document whose initial calibrated mesh exceeds 12,000 vertices is coarsened,
  regenerated, and carries exactly one `mesh-auto-coarsened` warning.
- Explicit `targetEdgeLength`, `dilation`, or `simplifyTolerance` values are never silently
  changed by the guard.
- The final mesh is deterministic across repeated runs.
- If three retries are exhausted, the warning states that the budget was not met.

### 6.4 Manual verification

- Import `fixtures/big_test.svg` with no settings changes:
  - Document → Mesh shows approximately `10.257 / 40.45 / 3.419`;
  - mesh stats show roughly 3,000 vertices;
  - mesh build is well under one second;
  - adding pins and posing does not produce `linear-system-too-large`.
- Import `fixtures/ink-gesture.svg` and `fixtures/sketch.svg`:
  - Document → Mesh still shows `0.5 / 3.0 / 0.08`;
  - mesh stats match the current values.
- Visual spot check: the calibrated cage on `big_test.svg` covers the ink and does not visibly
  clip or over-merge the artwork.

### 6.5 Regression and performance

- Full `npm test`, `npm run typecheck`, and the relevant Playwright editor suite.
- `npm run bench` with a new large-viewBox mesh sample recorded in the bench output or
  `docs/technical-approach.md` measured-performance section, as repository convention allows.
- Confirm `fixtures/` is unchanged except for any deliberately added synthetic test fixture.

---

## 7. Risks and unresolved implementation points

| Risk / point | Handling |
| --- | --- |
| 12,000-vertex guard is approximate | Document it as a conservative gross check, not an exact ARAP feasibility test. Keep the solver error as the final guard. |
| Post-generation guard can still pay a high first cost on pathological documents | Accepted for this scope; a pre-triangulation estimate is deferred. The scale-aware first attempt is cheap for the target fixture. |
| 6 px dilation may over-merge some artwork | Validated visually on `big_test.svg`; users can reduce Dilation in Document → Mesh. The 0.5-unit floor preserves small documents. |
| Cage switch discards calibrated density | Existing `cagePatch` behaviour; explicitly out of scope. Document it so the behaviour is not mistaken for a regression. |
| Raster change does not re-calibrate | Consequence of the import-only decision; document it. |
| `fixtures/big_test.svg` is tracked (§9C) | Automated tests use an inline synthetic large-viewBox fixture; `big_test.svg` remains a manual verification file. |
| Warning surface | Only the guard emits `mesh-auto-coarsened`; routine formula calibration does not add warnings because the values are visible in Document → Mesh. |

---

## 8. Approval gate

The contract above is approved. Implementation has **not** started. The next phase is the task
backlog (`tasks/entry.md` and tasks), which requires a separate instruction. No production code,
tests, or fixtures have been changed by this planning phase.

---

## 9. Amendments during task breakdown (2026-10-28, approved)

Code reality and re-measurement changed three details before the backlog was written. These
amendments supersede the affected sentences above and in the investigation.

### A. `sketch.svg` resolves to simplify `0.081`, not `0.08`

`2 × 82.96749572753906 / 2048 = 0.08102…`, so the approved formula resolves
`fixtures/sketch.svg` to `simplifyTolerance = 0.081`, not the `0.08` stated in §1 and §6.1 and in
Investigation §3.6 (`2 px = 0.08 units, at the floor`). **Decision: keep the approved formula and
uniform 3-decimal rounding and accept the 0.081 value.** Sketch's mesh output therefore changes
very slightly. Consequences:

- There is **no fixture byte-identity requirement** for either fixture. Fixture meshes must stay
  valid, keep their path behaviour, and be deterministic for identical inputs.
- Fixture hashes/counts are recorded as diagnostics. If a fixture's output moves, update any
  count/hash expectation deliberately with the measured value and report the change; never
  loosen a validity assertion to hide it.
- The reference-fixture claim in §1 becomes: both fixtures keep the floors for dilation and target
  edge; ink keeps the simplify floor; sketch resolves to `0.081`.

### B. Calibration bounds fallback

§3.1 rule 2 says "valid `viewBox`, else root `width`/`height`". The raster pipeline actually falls
back to path extents when there is no `viewBox` (`rasterizePaths` → `boundsOfPaths`). **Decision:
the resolver uses valid `viewBox` → finite positive root `width` and `height` → absolute floors.**
Matching path extents is deliberately not duplicated in option resolution. This approximation only
affects direct core callers of a document with no `viewBox` and no usable `width`/`height`; the
editor always passes a derived working `viewBox`, so its imports and the saved-rig path are
unaffected.

### C. `fixtures/big_test.svg` is tracked

Investigation §6 A5 and §7 say `fixtures/big_test.svg` is untracked. It is in fact tracked
(610,850 bytes; `git ls-files fixtures` lists it). **Decision unchanged:** automated tests use
inline synthetic large-viewBox documents so CI does not pay for a 610 KB artwork and its 974
paths; `big_test.svg` remains the manual large-document verification asset, and the final gate
records a measured import/solve against it.
