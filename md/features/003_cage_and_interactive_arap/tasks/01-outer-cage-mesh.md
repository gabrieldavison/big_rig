# 01 — Outer cage mesh option and coarse default

Batch A · Depends on: — · Blocks: 04, 05.

## Goal

Add a `cage` mesh option with two modes:

- `'outer'` (new default): triangulate the **outer silhouette only**, ignore holes, use a coarse
  target edge length.
- `'ink'` (legacy): the current hole-aware silhouette mesh, byte-identical to today's output.

The cage stops mirroring the artwork's internal topology. Pins become legal across holes and gaps,
slivers disappear, and the vertex count drops enough for interactive ARAP.

---

## Read first

- [../plan.md](../plan.md) §3.1 (cage contract), §4.3 (density), §4.4 (dilation), §5.1 (validation).
- [../investigation.md](../investigation.md) §3.1 (current pipeline), §4.3–4.4 (options), §7 (risks).
- `packages/core/src/mesh/generate.ts` (all of it).
- `packages/core/src/mesh/triangulate.ts` — `TriangulationInput.holes` is optional.
- `packages/core/src/mesh/quality.ts`, `packages/core/src/mesh/classify.ts`.
- `packages/core/src/mesh/index.ts`, `packages/core/src/index.ts` (re-export only).
- `packages/core/test/mesh/generate.test.ts` (fixture assertions), `packages/core/test/mesh/contours.test.ts`.
- `packages/core/bench/mesh.bench.ts`, `packages/core/bench/m2.bench.ts`.
- `packages/core/test/rig/example-fixtures.test.ts` and `scripts/generate-example-fixtures.mjs`.
- `fixtures/ink-gesture.rig.json` (generator options), `fixtures/README.md`.

---

## Confirmed context

- `generateMesh` pipeline: rasterise → `dilateMask` → `extractContours` → `simplifyContours` →
  `groupContours` → per group: `cleanTriangulationLoop(outer)`, `filterHoles(group.holes,
  minHoleArea)`, `buildSteinerPoints(outer, holes, targetEdgeLength)`,
  `defaultTriangulator.triangulate({ outer, holes, steinerPoints })`.
- `DEFAULT_MESH_OPTIONS` (current): `rasterResolution 2048`, `dilation 0.5`,
  `simplifyTolerance 0.08`, `targetEdgeLength 1.0`, `minHoleArea 0.02`, `maxComponents 128`.
- `MeshOptions` is consumed as `Required<MeshOptions>` in `MeshData.generator.options`; adding a
  field changes that shape (task 04 handles the rig schema).
- `TriangulationInput.holes` is optional; `poly2tri` accepts an empty hole list.
- Fixture at current defaults: 1 component, 1,371 vertices / 2,142 triangles (docs), 27 surviving
  holes, 173 triangles under 5°.
- Committed rig: `silhouette-cdt` v1, 1,377 vertices / 2,154 triangles, `mls`, no `cage` field.

---

## Contract

### 1. Option shape

```ts
export interface MeshOptions {
  // …existing fields…
  /** Cage construction. `outer` ignores holes; `ink` keeps the legacy hole-aware mesh. */
  cage?: 'ink' | 'outer';
}
```

### 2. Defaults and resolution

- `DEFAULT_MESH_OPTIONS` gains `cage: 'outer'` and its `targetEdgeLength` becomes `3.0`
  (the default-mode value).
- Add `export const INK_CAGE_TARGET_EDGE_LENGTH = 1.0;` for the legacy mode.
- `resolveMeshOptions(options)`:
  - `cage = options.cage ?? DEFAULT_MESH_OPTIONS.cage`;
  - throw `RangeError` for any value other than `'ink'` or `'outer'`;
  - `targetEdgeLength = options.targetEdgeLength ?? (cage === 'ink' ? INK_CAGE_TARGET_EDGE_LENGTH : DEFAULT_MESH_OPTIONS.targetEdgeLength)`;
  - include `cage` in the returned object.
- `resolveMeshOptions({})` must equal `DEFAULT_MESH_OPTIONS`.
- Explicit caller values always win.

### 3. Generator behaviour

In `generateMesh`:

- `'ink'` path: no behavioural change. Same grouping, hole filtering, Steiner grid, triangulation,
  warnings, ordering, and numeric output.
- `'outer'` path, per group:
  - clean the outer loop exactly as today;
  - **do not call `filterHoles`** and do not emit `mesh-invalid-hole` warnings;
  - call `buildSteinerPoints(outer, [], targetEdgeLength)`;
  - call `defaultTriangulator.triangulate({ outer, holes: [], steinerPoints })`;
  - treat each outer group as one component in the single `MeshData`.
- `minHoleArea` is ignored in `'outer'` mode.
- `dilation` stays `0.5` in both modes.
- Keep the existing retry-without-Steiner and skip-component warning paths.
- Do **not** adopt ear clipping or per-contour meshes.

### 4. Version and provenance

- Bump `MESH_GENERATOR_VERSION` to `2` (the default output changes).
- `MeshData.generator.options` records the resolved `cage` and the resolved absolute
  `targetEdgeLength`.

### 5. Rig schema and loader defaulting

Adding a field to `Required<MeshOptions>` means every serialized `generator.options` now contains
`cage`. Land the schema change in the same task so nothing is stripped or mistyped:

- `packages/core/src/rig/schema.ts`: add `cage: z.enum(['ink', 'outer']).optional()` to
  `rigMeshGeneratorOptionsSchema` (same precedent as `maxComponents`).
- `packages/core/src/rig/load.ts` `resolvedGeneratorOptions`: return
  `cage: options.cage ?? 'ink'` so any rig without the field rebuilds with its original ink cage.
- Do **not** bump `RIG_VERSION`.

### 6. Preserve the committed fixtures

The committed rig is the old-rig compatibility proof. Do not regenerate its pose or mesh.

- In `packages/core/test/rig/example-fixtures.test.ts` (`buildPosedSession`) pass explicit
  `mesh: { cage: 'ink' }` **and** `solver: { type: 'mls' }` so the regenerated rig keeps the
  ink mesh and MLS pose.
- In `scripts/generate-example-fixtures.mjs` pass the same explicit options.
- Re-run the generator only to add the new provenance fields (`cage: "ink"` and generator
  `version: 2`) to `fixtures/ink-gesture.rig.json`. Confirm `fixtures/ink-gesture.posed.svg`
  and all 1,377 vertices / 2,154 triangles / 6 pin coordinates are unchanged.
- Update `fixtures/README.md` if it states the generator version or options.
- `EXPECTED_VERTICES` / `EXPECTED_TRIANGLES` / `meshVertex: 1371 + index` stay unchanged.

### 7. Regression gate

Before editing, record:

```
sha256(JSON.stringify(mesh.vertices) + JSON.stringify(mesh.triangles))
```

for `generateMesh(parseSvg(fixture))` at the pre-change defaults, using a temporary script (do not
commit it). After the change, assert that `generateMesh(parsed, { cage: 'ink' })` matches that hash
in a test.

---

## Validation

Add or update `packages/core/test/mesh/generate.test.ts` (and a small bench):

1. **Ink regression:** `resolveMeshOptions({ cage: 'ink' })` resolves `targetEdgeLength` to `1.0`;
   the fixture mesh matches the recorded hash.
2. **Rig compatibility:** loading a rig whose `generator.options` omit `cage` yields
   `cage === 'ink'`; a rig with `cage: 'outer'` round-trips; the schema rejects an invalid value.
3. **Outer defaults:** `resolveMeshOptions({})` equals `DEFAULT_MESH_OPTIONS` and has
   `cage: 'outer'`, `targetEdgeLength: 3.0`.
4. **Outer invariants:**
   - fixture produces exactly 1 component;
   - `validateMesh` passes, all triangles positively oriented, no NaN;
   - a point inside a filtered fixture hole is **covered** by a cage triangle in `'outer'` mode and
     **not covered** in `'ink'` mode;
   - sampled points inside the dilated ink mask are covered in both modes (coverage superset);
   - repeated generation is byte-identical.
5. **Explicit override:** `{ cage: 'outer', targetEdgeLength: 1.0 }` uses `1.0`.
6. **Counts:** assert plausible per-mode ranges instead of the old single range. Record the actual
   outer counts in the handoff.
7. **Warnings:** outer mode emits no `mesh-invalid-hole`; ink mode still can.

Update any existing fixture-count or quality assertion that legitimately moves, and record the new
numbers. Update `packages/core/bench/mesh.bench.ts` labels/measurements if they encode the old
defaults.

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/mesh packages/core/test/rig
npm test
npm run bench
```

---

## Acceptance criteria

- `MeshOptions.cage` exists, defaults to `'outer'`, validates, and is recorded in
  `MeshData.generator.options`.
- `'outer'` produces one coarse, hole-spanning component on the fixture; ink coverage is complete;
  hole points are covered.
- `'ink'` output is byte-identical to the recorded pre-change hash.
- The committed rig round-trips byte-for-byte after the documented provenance refresh; the posed
  export is unchanged.
- Determinism and `validateMesh` hold in both modes.
- No solver, session, editor, schema, docs, or reconstruction changes.

## Out of scope / do not change

- Do not touch `packages/core/src/solvers/**`, `packages/core/src/session/**`, or
  `apps/editor/**` (tasks 02–04). Only the additive `cage` field in `rig/schema.ts` and the
  `load.ts` defaulting above are in scope here.
- Do not change `dilation` behaviour, winding rules, `cleanTriangulationLoop`, or `poly2tri`.
- Do not add ear clipping, per-contour meshes, manual bridges, or regions.
- Do not change the fixture pose, pins, or posed SVG.
- Do not edit docs (task 05).

## Stop conditions

- The ink path cannot be kept byte-identical → stop and report the diff.
- Outer mode fails `validateMesh`, loses ink coverage, or cannot triangulate an outer loop → stop and
  report the contour counts and the failing case.
- The coarse cage produces fewer than ~100 vertices and ARAP/field assumptions break → report counts;
  do not tune the default silently.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the ink hash, outer vertex/triangle counts, component count, coverage-test result, and
generation time.
