# 05 — Regenerate the example fixture under ARAP defaults

Batch A · Depends on: 04 · Blocks: 09, 10.

## Goal

Rebuild the committed example rig and posed export from the real pipeline with plain ARAP defaults
(ink cage kept), and make the generator/test assertions describe the folded pose honestly instead of
requiring a warning-free solve.

Expected outcome (measured during investigation): the documented pose reports
`arap-inverted-triangles` (4 triangles), `converged: false`, and takes ~760 ms per commit solve.

---

## Read first

- [../investigation.md](../investigation.md) §3.4 (measurement table), §3.3 (fixture use).
- [../plan.md](../plan.md) §3.9 (fixture contract), §6 risk rows for the fold and cost.
- `scripts/generate-example-fixtures.mjs` (whole file; `createSession` call at `:87-94`, warning
  assertion at `:108-118`, writes at `:120-140`).
- `packages/core/test/rig/example-fixtures.test.ts:69-97` (`buildPosedSession`), `:132-177`
  (byte/solver assertions), `:200-260` (raster comparison).
- `fixtures/README.md:1-60`.
- `fixtures/ink-gesture.rig.json` (solver block, tail of the file), `fixtures/ink-gesture.posed.svg`.

## Confirmed context

- The generator imports the built core from `packages/core/dist/index.js`, so
  `npm run build --workspace @big-rig/core` is required before running it.
- The script pins `mesh: { cage: 'ink' }` deliberately; the pose targets, pin order, and
  `createdAt` are fixed, so regeneration is byte-stable.
- The fixture mesh is 1377 vertices / 2154 triangles; the pose does not change the mesh, so those
  counts stay.
- MLS is currently the only reason the example pose is warning-free (`investigation.md` §3.4). With
  ARAP defaults the solve warns and the posed SVG is visibly folded.
- `example-fixtures.test.ts` regenerates both artifacts through source imports and compares bytes;
  it also compares editor preview geometry to the exported SVG with a raster tolerance
  (`ratio < 0.0001`), which is unaffected because both sides come from the same field.
- `apps/editor/test/example-fixtures.spec.ts` asserts the committed posed path data; it is updated in
  task 09 against whatever this task commits.

## Contract

### `scripts/generate-example-fixtures.mjs`

1. `createSession` call becomes default options plus the existing fixture inputs:

```js
const session = await createSession({
  svg,
  source: { fileName: 'ink-gesture.svg' },
  mesh: { cage: 'ink' },
});
```

2. Replace the MLS/provenance comment block above it with one sentence stating that the fixture uses
   the current default solver settings and that the documented pose folds under ARAP.
3. Replace the warning-free assertion with an exact expectation, for example:

```js
assert.deepEqual(
  session.warnings.map((warning) => warning.code),
  ['arap-inverted-triangles'],
  `unexpected example-pose warnings: ${session.warnings.map((w) => w.code).join(', ')}`,
);
```

If the real code list differs (for example it also reports `arap-not-converged`), assert the
observed list and report the difference rather than widening the assertion to "any warnings".

4. Keep `field.isIdentity === false`, the pin assertions, the embedded-SVG assertion, and the
   two-space JSON formatting.

### Regenerate

```bash
npm run build --workspace @big-rig/core
node scripts/generate-example-fixtures.mjs
node scripts/generate-example-fixtures.mjs   # second run must produce no diff
git diff --stat fixtures/
```

### `packages/core/test/rig/example-fixtures.test.ts`

- `buildPosedSession` keeps `mesh: { cage: 'ink' }` and passes no solver options (the task-04 edit
  already removed `type: 'mls'`); delete the "MLS solves directly" comment.
- "regenerates the committed rig and posed export byte-for-byte":
  - `document.solver.options.influence` is `'layer'` and `influenceRadius` is `'auto'`.
  - `generated.warnings` maps to exactly `['arap-inverted-triangles']` (or the observed list).
  - Keep byte equality for both the rig JSON and `exportSVG()`.
- "loads the committed rig …": `loaded.solver` deep-equals
  `{ maxIterations: 64, tolerance: 1e-6, weights: 'uniform', influenceRadius: 'auto', influence: 'layer' }`;
  keep `resolveInfluenceRadius(loaded.solver, loaded.mesh) === 4` and the 1377/2154 counts;
  `loaded.warnings` stays `[]` (load-time warnings are separate from solve warnings).
- Keep the pin, byte-restore, vector-artwork (8 paths / 112 subpaths), and raster comparison tests
  unchanged apart from any numbers that legitimately change (report them if they do).

### `fixtures/README.md`

Replace the MLS paragraph (`:15-23`) with: the fixture uses the default ARAP settings, the committed
pose folds under ARAP (4 inverted triangles) and surfaces `arap-inverted-triangles`, the warning is
the intended demonstration, and older rigs written with MLS load and re-solve as ARAP.

## Tests / checks

- `npx vitest run packages/core/test/rig/example-fixtures.test.ts` passes, including the raster
  comparison.
- The posed SVG still parses, has 8 paths, contains no `NaN`/`Infinity`, and its path data is
  regenerated (not hand-edited).
- Second generator run is byte-identical to the first.

## Validation

```bash
npm run build --workspace @big-rig/core
node scripts/generate-example-fixtures.mjs
npx vitest run packages/core/test/rig/example-fixtures.test.ts
git diff --stat fixtures/ fixtures/README.md
git status --porcelain fixtures/
```

## Acceptance criteria

- Committed rig JSON contains `solver: { options: { maxIterations: 64, … influence: "layer" } }`
  and no `type`/`fallback`/`inversionPolicy`.
- Committed posed SVG is the ARAP export of the documented pose and the generator is idempotent.
- Generator and test assert the actual warning list instead of warning-free.
- `fixtures/README.md` describes the fold and the legacy-rig load behaviour.

## Out of scope / do not change

- Do not change the pose targets, pin names/order, mesh cage, `createdAt`, or the source SVG.
- Do not introduce MLS, a fallback, or a special-case solver for the fixture.
- Do not hand-edit the rig JSON or the posed SVG.
- Do not update the editor e2e specs, `README.md`, or `docs/` (tasks 09/10).

## Stop conditions

- The regenerated pose produces any warning code other than `arap-inverted-triangles` → assert the
  observed list, report it, and flag that `plan.md` §3.9 / `investigation.md` §3.4 need the extra
  code recorded.
- The pose does not change (byte-identical fixture) → stop and report; the solver change did not take
  effect.
- The raster preview/export comparison fails → stop and report the ratio; do not loosen the
  threshold.
- Regeneration is not idempotent → stop and report the differing bytes.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the observed warning code list, the inverted-triangle count, the solve time, the new posed
SVG size, and confirmation that two runs produced identical bytes.
