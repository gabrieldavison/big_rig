# 02 — Wire `generateMesh` to scale-aware defaults and add the vertex guard

Batch A · Depends on: 01 · Blocks: 03, 04, 05, 06.

## Goal

Make fresh `generateMesh` calls resolve omitted density fields from the document, and add the
conservative post-generation vertex guard. This is the behaviour-changing task: after it,
fixtures must keep producing valid, deterministic meshes (sketch's simplify moves to `0.081`),
and large synthetic documents mesh at roughly 3–6k vertices within the 12,000-vertex budget.
Fixture output is not frozen byte-for-byte; any moved count/hash expectation is updated
deliberately. Explicit caller options and fully resolved calls (session mesh rebuilds) must
behave exactly as before.

---

## Read first

- [../plan.md](../plan.md) §3.1–§3.3, §4, §6.2–§6.3 and §9 amendments A–C.
- [../investigation.md](../investigation.md) §3.3–§3.6, §5.
- [00-baseline-and-callsite-audit.md](00-baseline-and-callsite-audit.md) and [baseline.md](baseline.md).
- [01-options-module-and-resolver.md](01-options-module-and-resolver.md).
- [entry.md](entry.md) decisions D1–D6, D8, D9 and assumptions A2, A3, A5, A6.
- `packages/core/src/mesh/generate.ts` (full `generateMesh` body, including every early return).
- `packages/core/src/mesh/options.ts` (created by task 01).
- `packages/core/src/solvers` entry points used in tests: `prepareArap`,
  `resolveSolverOptions`; `DEFAULT_SOLVER_OPTIONS` is exported from
  `packages/core/src/rig/types.ts` and re-exported by the core barrel.

---

## Confirmed context

- `generateMesh` currently has one resolution point at the top:
  `const resolved = resolveMeshOptions(options);` and then a long body with early returns that
  pass `resolved` into `emptyMesh`.
- `RigSessionImpl.rebuildMesh` (`packages/core/src/session/session.ts:842`) calls
  `generateMesh(this._meshSource, resolved)` with a **fully populated** options object. That call
  must remain free of calibration and of the guard.
- `packages/core/bench/mesh.bench.ts` and `packages/core/bench/m2.bench.ts` call
  `generateMesh` on fixtures; the ink fixture stays under the guard threshold.
- The task-00 audit lists existing partial-option tests that may need an explicit option to
  preserve their intent.

---

## Contract

### 1. Split generation from resolution

Extract the entire current body of `generateMesh` after the `resolveMeshOptions` call into a
private function:

```ts
function generateMeshOnce(
  parsed: ParsedSvg,
  resolved: Required<MeshOptions>,
): MeshData
```

`generateMeshOnce` must not call `resolveMeshOptions` or the document resolver. It keeps every
warning, early return, `emptyMesh`, validation, and statistics exactly as today, and records
`resolved` in `mesh.generator.options`.

### 2. Public entry point

```ts
export function generateMesh(parsed: ParsedSvg, options: MeshOptions = {}): MeshData {
  const auto = autoDerivedFields(options);
  let resolved = resolveMeshOptionsForDocument(parsed, options);
  let mesh = generateMeshOnce(parsed, resolved);

  if (!auto.dilation && !auto.simplifyTolerance && !auto.targetEdgeLength) {
    return mesh;
  }

  let retries = 0;
  while (
    mesh.stats.vertexCount > AUTO_MESH_VERTEX_BUDGET &&
    retries < AUTO_COARSEN_RETRY_LIMIT
  ) {
    resolved = coarsenAutoMeshOptions(resolved, auto);
    const next = generateMeshOnce(parsed, resolved);
    retries += 1;
    if (next.triangles.length === 0) break;
    mesh = next;
  }

  if (retries === 0) return mesh;

  return {
    ...mesh,
    warnings: [
      ...mesh.warnings,
      autoCoarsenWarning(resolved, mesh.stats.vertexCount, retries),
    ],
  };
}
```

Requirements and edge cases:

- The guard runs only when at least one of the three density fields was omitted.
- It coarsens only auto fields; explicit values are never changed.
- The loop performs at most three regenerations after the initial generation.
- If a regeneration produces no triangles, stop retrying and return the previous mesh (the last
  valid one), with the warning computed from its actual vertex count and retry count.
- `mesh.generator.options` on the returned mesh must be the **final** resolved options, which the
  regenerated `MeshData` already carries. Do not patch options after generation.
- Exactly one `mesh-auto-coarsened` warning is appended. Do not accumulate warnings from earlier
  attempts.
- No wall-clock, random, or iteration-count heuristics. Identical inputs produce identical
  options, mesh arrays, and warning text.
- Do not mutate `options`, `resolved`, or `mesh`.
- `generateMesh` must still resolve invalid explicit options by throwing `RangeError` (through
  `resolveMeshOptionsForDocument` → `resolveMeshOptions`).

### 3. Synthetic test documents

Create `packages/core/test/mesh/meshTestDocuments.ts` (no `.test` suffix, so Vitest does not
collect it) with:

- `LARGE_VIEWBOX_SVG` — `viewBox="0 0 2427 3501"` and three or four filled rectangles/blobs.
  It must calibrate to `10.257 / 3.419 / 40.45`, produce a valid mesh with a few thousand
  vertices, have no `mesh-component-limit`/`mesh-refinement-capped` warnings, and let
  `prepareArap` succeed with two pins. Keep the file small (a few hundred bytes).
- A deterministic **over-budget** document builder whose calibrated mesh initially exceeds
  12,000 vertices but converges below the budget within three coarsening retries (the
  "budget met" case).
- A deterministic **exhaustion** document whose calibrated mesh stays above 12,000 after three
  retries (the "budget not met" case).

For the two over-budget documents, design for controllability rather than realism:

- Separate blobs/components are the most predictable way to raise vertex count independently of
  the target edge.
- Use an explicit `rasterResolution` (for example `512` or `1024`) in the guard tests to keep
  raster/contour cost down; `rasterResolution` is not a guard field, so the guard still applies
  to the auto density fields.
- Tune the blob count/radius until the measured counts cross the thresholds, then **freeze the
  measured counts in comments** in the test file and assert the relationships
  (`initial > 12000`, `final <= 12000` or `final > 12000`).
- Keep each guard test's total wall time under about two seconds on the development machine.

Add a short doc comment explaining that these are scale/guard probes, not artwork examples.

### 4. Existing call-site adjustments

Run the full suites. If an existing test fails only because an option it used to leave to the
absolute defaults is now auto-derived, make the test's intent explicit (add the previously
implicit value) instead of loosening assertions. Known candidates from task 00:

- `packages/core/test/mesh/generate.test.ts` — sub-pixel sliver and component-limit tests.
- Any synthetic-document test revealed by the suite.

Do not change test thresholds or expected counts to hide a real mesh change. For every edited
call site, add a one-line comment saying why the option is explicit.

### 5. Fixture expectations

- `generateMesh(ink-gesture)` must still produce a valid mesh with the documented floors. Compare
  its counts with `baseline.md`; if they move, record the new numbers and update any expectation
  that encodes them. There is no hash gate.
- `generateMesh(ink-gesture, { cage: 'ink' })` must still produce a valid ink mesh. If its output
  moves, update `INK_FIXTURE_HASH` (or replace it with behavioural assertions) using the measured
  value and report the change. Do not delete the determinism/validation coverage.
- `generateMesh(sketch)` now resolves simplify `0.081`; record the new counts and assert the mesh
  is valid. Do **not** add a fixture byte-identity assertion.
- `fixtures/simple/*.rig.json` and the committed rig are not regenerated in this task.

---

## Tests

Add `packages/core/test/mesh/scale-defaults.test.ts` (integration) and
`packages/core/test/mesh/auto-coarsen.test.ts` (guard unit + integration), or equivalent names.

### Resolver integration

1. `generateMesh(parseSvg(LARGE_VIEWBOX_SVG)).generator.options` equals the calibrated values
   `10.257 / 3.419 / 40.45` plus defaults for raster/hole/component/cage.
2. That mesh: `stats.vertexCount` is between 500 and 12,000, `validateMesh(...).valid` is true,
   no `mesh-component-limit` and no `mesh-refinement-capped` warning.
3. `prepareArap` on that mesh with two pins succeeds: create a session from the same parsed
   document, add a fixed pin and a movable pin inside the ink, then call
   `prepareArap(session.mesh, session.pins, resolveSolverOptions(DEFAULT_SOLVER_OPTIONS))` and
   assert `prepared.matrix.size > 0`.
4. Two identical `generateMesh` calls produce identical `JSON.stringify` vertices/triangles,
   `generator`, `stats`, and warning arrays.
5. Explicit values win: `generateMesh(LARGE, { dilation: 2, simplifyTolerance: 1,
   targetEdgeLength: 60 })` records exactly those numbers and does not emit
   `mesh-auto-coarsened`.
6. Empty/near-empty documents still return the existing `empty-mesh` warning and no
   `mesh-auto-coarsened` warning.
7. Existing fixtures: ink outer and ink meshes validate and have deterministic output; compare
   counts with `baseline.md` and report any movement. Sketch options simplify is `0.081` and its
   mesh validates. No hash equality is asserted.

### Guard unit tests

8. `coarsenAutoMeshOptions` and `autoCoarsenWarning` exact behaviour (may have been covered in
   task 01; repeat the boundary cases here only if they changed).
9. `AUTO_MESH_VERTEX_BUDGET === 12_000` and `AUTO_COARSEN_RETRY_LIMIT === 3` are asserted so the
   contract cannot drift silently.

### Guard integration

10. Budget-met document: the calibrated options from `resolveMeshOptionsForDocument` produce an
    initial mesh above 12,000 vertices (probe this by generating once with those options passed
    explicitly, which bypasses the guard). The guarded `generateMesh` result is at or below
    12,000, has exactly one `mesh-auto-coarsened` warning as its last warning, and its
    `generator.options` differ from the initial options only in auto fields.
11. Exhaustion document: the returned mesh is still above 12,000, has exactly one
    `mesh-auto-coarsened` warning, and the message contains
    `above the 12000-vertex budget after 3 coarsen retries`.
12. Determinism: generating the budget-met document twice yields identical generator options,
    warning text, vertices, and triangles.
13. Explicit fields survive the guard: generate the over-budget document with
    `targetEdgeLength` explicit (copy the calibrated value) and dilation/simplify auto. Assert the
    final `targetEdgeLength` equals the explicit value while dilation/simplify increase.
14. A fully explicit call that exceeds the budget never emits `mesh-auto-coarsened`: take the
    returned options from test 10 and pass them as explicit options to a second `generateMesh`;
    assert identical vertex/triangle arrays and no auto warning.
15. `rebuildMesh` does not re-calibrate: covered in task 03, not here.

---

## Validation

```bash
npm run typecheck --workspace @big-rig/core
npx vitest run packages/core/test/mesh
npx vitest run packages/core/test
npm run typecheck
npm test
```

Checks:

- Core/root typecheck and the full unit suite pass.
- All fixture meshes are valid and deterministic; sketch counts are recorded; any moved fixture
  counts are reported with updated expectations.
- The calibrated large document is inside budget and `prepareArap` succeeds.
- The guard coarsens only auto fields, emits one warning, and is deterministic.
- The two existing partial-option tests are either green unchanged or pinned with a comment.
- No session, editor, benchmark, fixture, or doc change yet.

---

## Acceptance criteria

- `generateMesh` resolves omitted density fields from the document, and explicit fields always
  win.
- Fresh large documents produce a solver-preparable mesh within budget.
- The guard runs only for auto-derived calls, caps at three retries, never changes explicit
  fields, and emits exactly one deterministic `mesh-auto-coarsened` warning with the final values
  and the budget outcome.
- Fixture meshes stay valid and deterministic; sketch resolves to `0.081`; moved fixture counts
  are recorded and intentionally updated.
- No `MESH_GENERATOR_VERSION` change, no rig schema change, no `rebuildMesh` behaviour change.

---

## Out of scope / do not change

- Do not change the mesh algorithm, triangulator, solver limits, or `SPARSE_CHOLESKY_MAX_BAND_VALUES`.
- Do not add a pre-triangulation estimate, drag LOD, or caching.
- Do not change `RigSessionImpl.rebuildMesh`, `createSessionFromParsed`, editor code, benches,
  fixtures, or living docs.
- Do not add an Auto/reset control or serialize an auto flag.
- Do not tune the formula constants (`6 px`, `2 px`, `/60`, floors) beyond the approved values.
- Do not regenerate any `fixtures/` file.

---

## Stop conditions

- Calibrated `LARGE_VIEWBOX_SVG` cannot both stay under 12,000 vertices and pass `prepareArap`
  with a representative pin pair → stop and report the measured counts and band instead of
  loosening the test.
- You cannot build a deterministic over-budget document that either converges or exhausts within
  ~2 s → stop and report the measured candidate counts; do not replace the guard tests with
  mocks or timing assertions.
- A fixture mesh becomes invalid, or a moved count cannot be explained by the calibrated/floored
  options → stop and report; do not update the expectation to hide it.
- Guard coarsening changes an explicit option → stop; the flags are wrong.
- A session/rebuild test shows calibration or guard activity in a fully resolved
  `generateMesh` call → stop and report instead of special-casing the session.

---

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include: the measured large-document counts/options, both over-budget
document counts before and after coarsening, the final warning text, ink/sketch counts (and hashes
as diagnostics), and any test call sites you pinned with an explicit option.
