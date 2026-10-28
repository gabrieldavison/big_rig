# 05 — Benchmarks and living documentation

Batch C · Depends on: 02, 03, 04 · Blocks: 06.

## Goal

Record the calibrated large-document cost and update the living documentation so it describes the
scale-aware floors, the resolver formula, the vertex guard, the import-only recalculation policy,
the sketch `0.081` resolution, and the fact that stored rigs never re-calibrate. No production
or test behaviour changes.

---

## Read first

- [../plan.md](../plan.md) §1–§3, §5 W4, §6.5, §9 amendments A–C.
- [../investigation.md](../investigation.md) §3.1–§3.8, §6–§7.
- [02-generate-mesh-calibration-and-guard.md](02-generate-mesh-calibration-and-guard.md),
  [03-session-persistence-compatibility.md](03-session-persistence-compatibility.md),
  [04-editor-import-browser-coverage.md](04-editor-import-browser-coverage.md).
- [entry.md](entry.md) decisions D1–D12, assumptions A1–A5.
- `packages/core/bench/mesh.bench.ts`.
- `docs/technical-approach.md` §2 (rasterization/dilation, currently says dilation stays 0.5),
  §4 (triangulation/refinement), measured-performance section.
- `README.md`: Document panel / fresh import paragraph (~164, ~199–203) and Known limitations
  (~316–327).
- `docs/rig-format.md` `mesh.generator` table and "provenance, not a regeneration recipe" note.
- `fixtures/README.md`.

---

## Confirmed context

- `docs/technical-approach.md:115` states "Dilation stays **0.5 viewBox units** in both modes.
  The per-mode density is **3.0** units for `'outer'` and **1.0** for `'ink'`". This is true for
  the reference fixture but false as a general default; it must be rewritten.
- `README.md:316` says the "default 0.5-unit dilation joins the fixture into one deformable
  component". This remains true for the 82-unit reference fixture; it must be scoped.
- `docs/rig-format.md` already says the stored mesh is authoritative and generator options are
  provenance. It needs one sentence about fresh imports deriving scale-aware defaults and about
  no re-calibration on load.
- `fixtures/README.md` documents the deliverable ink fixtures. `fixtures/big_test.svg` is tracked
  but not described there.
- Bench conventions: `packages/core/bench/mesh.bench.ts` uses `bench(name, fn).run({ iterations:
  5, time: 0, warmup: false })` and reads the ink fixture directly. `packages/core/bench/m2.bench.ts`
  imports fixtures/session helpers.
- The shared synthetic documents live in
  `packages/core/test/mesh/meshTestDocuments.ts` (task 02).

---

## Contract

### 1. Benchmark

Add one sample to `packages/core/bench/mesh.bench.ts`:

```ts
import { LARGE_VIEWBOX_SVG } from '../test/mesh/meshTestDocuments.js';

const largeFixture = parseSvg(LARGE_VIEWBOX_SVG);

await bench('generateMesh(large viewBox, calibrated defaults)', () => {
  generateMesh(largeFixture);
}).run({ iterations: 3, time: 0, warmup: false });
```

Keep the existing ink samples. Do not add timing thresholds to tests. Record the run output
(ms per sample, environment note) in the task handoff and in the technical-approach performance
section.

If the shared helper is awkward to import from `bench/`, inline the same SVG with a comment
pointing at the helper; do not duplicate a different geometry.

### 2. `docs/technical-approach.md`

Replace the absolute-only default description with a subsection (for example
"Scale-aware mesh defaults") that states, with the approved numbers:

- Fresh `generateMesh` / session creation derives omitted density fields from the document:
  ```text
  pixel      = max(viewBox.width, viewBox.height) / rasterResolution
  shortSide  = min(viewBox.width, viewBox.height)
  dilation          = max(0.5,  6 × pixel)   round 3 decimals
  simplifyTolerance = max(0.08, 2 × pixel)   round 3 decimals
  targetEdgeLength  = max(3.0 | 1.0, shortSide / 60)  round 3 decimals
  ```
  with the `ink` floor `1.0` and the `outer` floor `3.0`.
- Explicit caller values always win and are never rounded or coarsened.
- Missing viewBox falls back to finite positive root `width`/`height`, then to the absolute
  floors; path-extent bounds are not estimated.
- The conservative guard: budget 12,000 vertices, up to three coarsening retries
  (target edge ×1.5, dilation/simplify ×1.25, auto fields only), one
  `mesh-auto-coarsened` warning with the final values and budget outcome. The solver error
  remains the final feasibility check.
- Calibration is import-only: `rebuildMesh`, loaded rigs, and prebuilt meshes use concrete
  options; changing Raster does not re-derive dilation/simplify, and the existing Cage switch
  still resets Target edge to the mode floor.
- Fixture behaviour: ink resolves to `0.5 / 0.08 / 3.0` (outer) and `1.0` (ink); sketch resolves
  to `0.5 / 0.081 / 3.0`; `big_test.svg` (2427×3501) resolves to `10.257 / 3.419 / 40.45`.
  Fixture meshes stay valid and deterministic, but hashes/counts are diagnostics, not a
  byte-identity guarantee.
- Record the measured calibrated mesh count, build time, ARAP prepare band/size if captured in
  task 02/03, and the bench result. Do not invent numbers; use the handoff measurements.

### 3. `README.md`

- In the mesh/Document section, state that a fresh import derives Dilation, Target edge, and
  Simplify from the document's viewBox and raster resolution, and that the resolved numbers are
  visible and editable in Document → Mesh. Note the floors (`0.5 / 0.08 / 3.0 | 1.0`) and that
  stored rigs keep their concrete values.
- Scope the "default 0.5-unit dilation" claim in Known limitations to the reference fixture and
  add that large documents get a scale-derived dilation.
- Update the solver memory-ceiling bullet to mention that the 12,000-vertex guard is a
  conservative net, not a feasibility proof; `linear-system-too-large` remains possible.
- Do not rewrite unrelated README sections.

### 4. `docs/rig-format.md`

- In the `mesh.generator` section, add: fresh sessions resolve omitted density fields from the
  document scale; `generator.options` records the resolved numeric values; loading reuses the
  stored mesh and never re-runs calibration; `MESH_GENERATOR_VERSION` stays `2` and the schema is
  unchanged. Do not add an auto flag.
- If the warning code `mesh-auto-coarsened` is listed anywhere in this document, add it; otherwise
  document it only in the technical approach (it is not serialized).

### 5. `fixtures/README.md`

- Add `fixtures/big_test.svg` as the tracked **manual** large-viewBox verification asset
  (`viewBox="0 0 2427 3501"`, ~610 KB, 974 paths), explicitly noting it is not part of CI and
  that automated scale tests use inline synthetic documents.
- State the calibrated values it resolves to and the measured import result from task 02/06.
- State that `fixtures/simple/*.rig.json` store meshes and are not regenerated by calibration,
  and that `sketch.svg` resolves to simplify `0.081` while `ink-gesture.svg` keeps `0.08`. Do not
  claim fixture byte identity.
- Do not add synthetic fixtures to `fixtures/`.

### 6. Documentation quality

- Every new numeric statement must match the code or a measured run.
- No stale absolute-only claims remain.
- All relative links resolve.
- Do not edit historical `md/features/001`–`007`.

---

## Validation

```bash
npm run bench
npm run typecheck
npm test
rg -n "Dilation stays|0.5 viewBox units|core defaults|0.5-unit dilation|auto-coarsened|scale-aware" \
  README.md docs fixtures/README.md
rg -n "big_test|sketch|0.081|10.257|40.45|3.419" README.md docs fixtures/README.md
git diff --stat
```

Checks:

- Bench runs and the new sample is listed; report ms values.
- Typecheck and unit tests pass.
- The greps show the new statements and no contradictory absolute-only claim.
- `git diff --stat` lists only docs, `fixtures/README.md`, and the bench file.
- No production, test, fixture JSON/SVG, or schema change.

---

## Acceptance criteria

- A large-viewBox benchmark sample exists and its result is recorded.
- README, technical approach, rig format, and fixtures README describe the scale-aware defaults,
  guard, import-only policy, fixture floors, sketch `0.081`, and the tracked `big_test.svg`
  manual asset.
- No stale claim that density is always `0.5 / 3.0 / 1.0` remains.
- No code or fixture change.

---

## Out of scope / do not change

- Do not change production code, tests, benches' existing samples, fixtures, schema, or version.
- Do not add a new doc page or a feature-history page.
- Do not edit historical feature docs.
- Do not claim measured numbers that were not produced by a run in this task or reported by
  tasks 02–04.

---

## Stop conditions

- A documentation statement cannot be reconciled with the implemented formula → stop and report
  the contradiction; do not paper over it.
- The bench cannot run because a workspace entry is missing → run the required build first; if it
  still fails, stop and report.
- The measured numbers differ materially from the plan's (~3k vertices, well under 1 s) → report
  the measured values and the discrepancy; do not tune constants in this task.

---

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the bench output, the exact doc sections changed, and the
grep results.
