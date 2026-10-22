# Plan: big_rig — Remove MLS and the ARAP → MLS fallback

**Feature:** `006_remove_mls`
**Status:** Implementation complete (2026-10-22). See [tasks/entry.md](tasks/entry.md) for the progress log and final gate results.
**Date:** 2026-10-22
**Investigation:** [`investigation.md`](investigation.md)
**Breaking change:** accepted by the user; no rig-format migration and no version bump.

---

## 1. Product outcome

After this feature the engine has exactly one deformation solver, no fallback policy, and an
option shape that contains only settings that change behaviour:

1. `SolverOptions` is `{ maxIterations, tolerance, weights, influenceRadius, influence }`; there
   is no `type`, `fallback`, or `inversionPolicy` anywhere in core, the editor, the runtime, or a
   rig file.
2. `@big-rig/core` no longer exports `solveMls`, `mlsSolver`, `createMlsPointTransform`,
   `SolverType`, `SOLVER_FALLBACK_WARNING_CODE`, `applyArapFallback`, `solveWithFallback`,
   `OutsideFallback`, or `DeformationField.outside`.
3. A non-finite ARAP result never reaches the field, the preview, or the exporter: it throws a
   typed `SolveError` that the editor already renders as a message instead of a NaN pose.
4. The committed example rig, its posed SVG, its tests, and its docs describe the real default
   behaviour — whole-layer ARAP with the fold it actually produces — instead of an MLS pose.
5. The Solver panel offers only settings that exist (Influence, Max iterations), and solver
   status/Details report a single static `ARAP`.

---

## 2. Scope

### In scope

- Delete `packages/core/src/solvers/mls.ts`; reduce `solvers/index.ts` to a barrel over
  `arap`, `sparse`, `influence`, and `types`.
- Remove `type`, `fallback`, and `inversionPolicy` from `SolverOptions`, `ResolvedSolverOptions`,
  `DEFAULT_SOLVER_OPTIONS`, `resolveSolverOptions`, `rigSolverSchema`, `serializeRig`, and
  `cloneSolverOptions`.
- Remove the MLS/registry branch from `RigSession.solve()` and the `applyArapFallback` call.
- Add a typed `SolveError` (`code: 'non-finite-solve'`) thrown by the ARAP solve paths.
- Remove `OutsideFallback`, `outside`, `mlsPins`, `resolveOutsideFallback`, the MLS point
  transform, `DeformationField.outside`, `LoadRigOptions.field`, and `RigSession`'s `_outside`.
- Editor: remove Type / Fallback policy / Inversion policy controls; remove the "MLS global"
  badge; prune the solver warning allowlist; keep the status/Details labels as static `ARAP`.
- Runtime example and animation demo: drop solver `type`/`fallback`/`inversionPolicy` from
  metadata and readouts.
- Regenerate `fixtures/ink-gesture.rig.json` and `fixtures/ink-gesture.posed.svg` with plain ARAP
  defaults (ink cage kept), accepting `arap-inverted-triangles`.
- Update tests, the MLS benchmark, and the living docs listed in §4.

### Out of scope

- Fixing the ARAP inversion/convergence behaviour that folds the example pose.
- Replacing MLS with any other solver.
- Rig-format version bump, migration table entry, or legacy-key warnings.
- Historical `md/features/001-005` documents and their review assets.
- `packages/view`, animation clips, export geometry, and mesh generation.

---

## 3. Contract

### 3.1 Core types (`packages/core/src/rig/types.ts`)

```ts
export interface SolverOptions {
  maxIterations?: number;
  tolerance?: number;
  weights?: 'uniform';
  influenceRadius?: 'auto' | number;
  influence?: 'local' | 'layer';
}
```

`ResolvedSolverOptions` has the same fields, required. `DEFAULT_SOLVER_OPTIONS` is
`{ maxIterations: 64, tolerance: 1e-6, weights: 'uniform', influenceRadius: 'auto', influence:
'layer' }`. `resolveSolverOptions` keeps every existing validation except the removed fields, and
still throws `RangeError` with the field name in the message.

### 3.2 Rig format (`rig/schema.ts`, `rig/serialize.ts`, `rig/load.ts`, `rig/migrate.ts`)

```jsonc
"solver": { "options": { "maxIterations": 64, "tolerance": 1e-6, "weights": "uniform",
                         "influenceRadius": "auto", "influence": "layer" } }
```

- No `type`, `fallback`, or `inversionPolicy`.
- No `RIG_VERSION` bump and no `migrate.ts` entry: Zod strips the unknown legacy keys, so every
  existing rig (including the committed `"type": "mls"` one) loads and re-solves as ARAP.
- `docs/rig-format.md` states this stripping behaviour explicitly.

### 3.3 Errors (`packages/core/src/solvers/errors.ts`, new)

```ts
export type SolveErrorCode = 'non-finite-solve';
export class SolveError extends Error {
  readonly code: SolveErrorCode;
  readonly solver: 'arap';
  readonly vertexCount: number;
}
```

- Thrown by `solveArap` and `stepArap` when the resulting positions contain a non-finite value,
  after the existing detection point, before the result is returned.
- The finite guard is exported as `assertFiniteSolveResult(positions, context)` so it is testable
  without fabricating a numeric blow-up.
- `arap-non-finite` warning code is deleted; the inversion and non-convergence warnings stay.
- `RigSession.solve()` calls `arapSolver.solve(input)` (instead of the bare `solveArap` binding) so
  the throw is spy-able at the session boundary; the error propagates unchanged.
- Editor behaviour is unchanged in kind: `renderPose`'s existing `catch` turns it into
  `errorMessage(error)` and a `solver-failed` / `mesh-solve-failed` status, no NaN pose.

### 3.4 Deformation field (`session/field.ts`, `session/session.ts`)

`DeformationFieldOptions` keeps `restGrid` only; `DeformationField` keeps `restMesh`, `positions`,
`isIdentity`, `transformPoint`, `transformPoints`, `inverseTransformPoint`. Points outside the
mesh always use the current nearest-point behaviour. The three `createDeformationField` call sites
and `RigSession`'s `_outside`/`resolveOutsideFallback` plumbing are removed, as is
`LoadRigOptions.field`.

### 3.5 Solver module surface (`solvers/index.ts`, `packages/core/src/index.ts`)

`solvers/index.ts` re-exports `./types.js`, `./sparse.js`, `./arap.js`, `./influence.js` and the
new `./errors.js` only. `Solver`/`SolveInput`/`SolveResult` stay in `solvers/types.ts` with their
doc comments updated to ARAP-only wording. `SolverType`, `SolverRegistry`, `createSolver`,
`solveWithFallback`, `applyArapFallback`, `fallbackToMls`, `arapFailure`, `positionsAreFinite`, and
`SOLVER_FALLBACK_WARNING_CODE` are deleted.

### 3.6 Session policy (`session/session.ts`)

`solve()` keeps: interactive-vs-commit selection, `ensurePrepared`/`stepArap`, the full
`solveArap` path, warning merge policy (commit only), `_lastPositions`, and the field rebuild.
The `else` branch (`createSolver(...).solveWithFallback(...)`) and its comment are deleted.

### 3.7 Editor (`apps/editor/src`)

| Item | Change |
| --- | --- |
| `DocumentPanel.tsx:412-500` | Delete Type, Fallback policy, and Inversion policy rows; keep Influence and Max iterations; keep the property-list rows for Type (`ARAP` constant), Tolerance, and the rest |
| `DetailsPopover.tsx:50-62,160-184` | Remove the `'MLS global'` influence text and the type/influence branches that can no longer be reached; render `ARAP` |
| `StatusBar.tsx:24,86` | `status-solver-type` renders the constant `ARAP` |
| `editorState.ts:294-303` | `SOLVER_WARNING_CODES` keeps `arap-not-converged` and `arap-inverted-triangles` only |
| `editorState.ts:1542-1581` | Change-detection compares only `maxIterations`, `tolerance`, `weights`, `influenceRadius`, `influence`; status text drops ` · fallback …` and the type suffix becomes `Solver ARAP · N iteration(s).` |
| `onSolverChange` plumbing | Type/fallback/inversion cases removed; the patch type is the reduced `SolverOptions` |

### 3.8 Runtime and demo

`RuntimeSolverMetadata` becomes `{ maxIterations, tolerance }`; `apps/runtime-example/src/ui.ts:336`
and `apps/animation-demo/src/main.ts:89` render `ARAP · max N iterations` / `ARAP · N pins`.
`docs/ui-guidelines.md` status copy is updated to match.

### 3.9 Example fixture

- `scripts/generate-example-fixtures.mjs`: drop the `solver` option (plain defaults) and the
  "MLS ignores it" comments; relax the warning assertion from "no warnings" to "only the expected
  `arap-inverted-triangles`" so regeneration stays honest and reproducible.
- Regenerate `fixtures/ink-gesture.rig.json` and `fixtures/ink-gesture.posed.svg`.
  Expected: 4 inverted triangles on the documented pose, ~760 ms whole-layer solve, visibly
  folded posed export, no `NaN`/`Infinity` in path data.
- `fixtures/README.md` explains that the example pose folds under the default ARAP solver and that
  the warning is the documented, intentional result.

---

## 4. Workstreams

### 4.1 Core solver and errors
`solvers/mls.ts` (delete), `solvers/index.ts`, `solvers/errors.ts` (new), `solvers/types.ts`,
`solvers/arap.ts` (finite guard → throw), `solvers/influence.ts` (MLS wording).

### 4.2 Rig options and format
`rig/types.ts`, `rig/schema.ts`, `rig/serialize.ts`, `session/immutable.ts`, `rig/load.ts`
(`field` option), plus a new test that a legacy document containing
`type: "mls"`, `fallback: "mls"`, `inversionPolicy: "warn"` loads successfully and resolves the
ARAP defaults.

### 4.3 Session and field
`session/session.ts` (branch, `applyArapFallback`, `_outside`, `mlsPins`, `createSolver` import,
`arapSolver.solve` call), `session/field.ts` (option surface, MLS transform), three
`createDeformationField` call sites.

### 4.4 Editor
`DocumentPanel.tsx`, `DetailsPopover.tsx`, `StatusBar.tsx`, `editorState.ts`.

### 4.5 Runtime and demo
`apps/runtime-example/src/{runtimeApi,ui}.ts`, `apps/animation-demo/src/{main,ui}.ts`.

### 4.6 Fixture and scripts
`scripts/generate-example-fixtures.mjs`, regenerated `fixtures/*`, `fixtures/README.md`.

### 4.7 Tests and bench

| File | Change |
| --- | --- |
| `packages/core/test/solvers/mls.test.ts` | Delete |
| `packages/core/test/solvers/registry.test.ts` | Delete; move the ARAP-default assertions into the options coverage in `test/solvers/arap.test.ts` (or a new `solver-options.test.ts`) |
| `test/solvers/arap.test.ts` | Drop the `arap-non-finite` negative assertion; add `assertFiniteSolveResult` throw coverage |
| `test/solvers/arap-region.test.ts` | Drop `fallback: 'none'` from helpers and the `arap-non-finite` assertion (`:488`) |
| `test/solvers/influence.test.ts` | Comment wording only |
| `test/session/interactive.test.ts` | Drop `solveMls` import, the "MLS session routing" describe, and the fallback describe; keep warning non-accumulation by rewriting the folded-pose case without fallback |
| `test/session/field.test.ts` | Delete `outside: 'mls'`, `mlsPins`, `resolveOutsideFallback`, and MLS-session cases |
| `test/session/pins.test.ts` | Default option shape drops `type`/`fallback`/`inversionPolicy`; delete the `type: 'mls'` snapshot |
| `test/session/rebuild.test.ts` | `setSolverOptions` case switches on `influence`/`maxIterations` instead of `type` |
| `test/rig/roundtrip.test.ts`, `test/rig/validation.test.ts` | Drop removed fields; replace the invalid-`fallback` rejection with the invalid-`influence`/`weights` coverage that already exists |
| `test/rig/example-fixtures.test.ts` | Expect the folded ARAP result (`arap-inverted-triangles`), new solver block, regenerated bytes; keep the raster preview/export comparison |
| `test/visual/m3-visual.test.ts`, `test/svg/reconstruct.test.ts` | Update MLS/fallback comments and any pose expectations that shifted |
| `bench/m2.bench.ts` | Delete the MLS setup and benchmark; return ARAP setups with the reduced option shape |
| `apps/editor/test/inspector-history.spec.ts` | Delete the ARAP↔MLS re-solve test (`:380-466`) |
| `apps/editor/test/editor.spec.ts` | Remove the fallback/inversion control visibility assertions (`:426-427`) |
| `apps/editor/test/status-details.spec.ts` | Remove `MLS global` expectations; assert the static `ARAP` readouts |
| `apps/editor/test/example-fixtures.spec.ts` | `status-solver-type` becomes `ARAP`; committed path data comes from the regenerated SVG |
| `apps/editor/test/interactive-drag.spec.ts` | Remove `solver-fallback-mls` negative assertions; keep the inversion assertion |
| `apps/editor/test/editorState.test.ts`, `rig-save-load.spec.ts`, `mesh-cage.spec.ts` | Update loaded fixture type, saved solver block, and comments |

### 4.8 Docs

`docs/rig-format.md` (solver table `:82-91`, example `:162-169`, load `:252`, serialization
`:265-275`, public API `:281-314`, versioning/stripping `:327-339`), `docs/technical-approach.md`
(Solvers `:163-187`, fallback policy `:280-292`, `### MLS (selectable, global)` `:298-325`,
outside mapping `:369-373`, performance tables `:478-515`, compromises `:526-560`, future work
`:585-601`), `docs/ui-guidelines.md` (`:276-281,287-309`), `README.md` (`:20-25,170-171,191-196,
305-321,337-338`). `md/features/001-005` stay as historical records.

---

## 5. Validation

### 5.1 Gates

| Command | Expectation |
| --- | --- |
| `npm run typecheck` | exit 0, no references to removed symbols |
| `npm test` | green; `mls.test.ts` and `registry.test.ts` gone; example-fixture test asserts the folded pose |
| `npm run build` | exit 0; `packages/core/dist/solvers/mls.*` removed by the rebuild |
| `npm run test:e2e` | green for editor and runtime projects, including the regenerated example fixture |
| `npm run bench` | ARAP-only benchmarks complete; no MLS entry |
| `rg -ni "mls" packages/core/src apps/*/src` | no matches |
| `rg -n "fallback\|inversionPolicy\|SolverType\|createSolver\|solveWithFallback" packages/core/src apps/*/src` | no matches (allow unrelated prose words) |
| `rg -ni "mls" packages/core/test apps/*/test` | no matches except historical docs |
| `git diff --stat fixtures/` | exactly `ink-gesture.rig.json` and `ink-gesture.posed.svg` |

### 5.2 Behavioural checks

1. **Legacy rig tolerance:** load a document with `type: "mls"`, `fallback: "mls"`,
   `inversionPolicy: "warn"`; it loads, the keys are absent from `session.solver`, and solving it
   matches an ARAP solve of the same pins.
2. **Non-finite throw:** `assertFiniteSolveResult` throws `SolveError` with
   `code: 'non-finite-solve'` for a NaN/Infinity array; a session with a spied
   `arapSolver.solve` throwing `SolveError` propagates it, and the editor surfaces it as a status
   message without a field.
3. **No fallback leftovers:** the default `SolverOptions` deep-equals the reduced shape;
   `serializeRig` output contains no `type`/`fallback`/`inversionPolicy`.
4. **Example fixture:** `node scripts/generate-example-fixtures.mjs` is idempotent (byte-identical
   on a second run), the posed SVG parses, and it contains no `NaN`/`Infinity`.
5. **Field:** points outside the deformed mesh still take the nearest-point mapping, and posed
   clicks outside the mesh still reject pin insertion (`pin-outside-posed-mesh`).

---

## 6. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Folded example pose looks like a regression | Document it as the real default behaviour in `fixtures/README.md`, `README.md`, and `docs/technical-approach.md`; keep the inversion warning visible in the example |
| Example solve cost rises from ~4 ms to ~760 ms (ink cage, whole layer), slowing tests and e2e | Accept; measure `npm test` / `npm run test:e2e` duration in the handoff. If it becomes a gate problem, reduce the fixture mesh to the current outer cage (recorded as an available follow-up, not silently done) |
| Non-finite throw turns a previously silent path into a hard error | The editor already catches solve failures; the guard is unit-tested and the throw is documented in `docs/technical-approach.md`; no observed production case |
| Warning-code removal breaks user-visible copy or e2e assertions | Static `ARAP` labels and the `arap-not-converged` / `arap-inverted-triangles` allowlist keep the current surface; e2e specs are updated in the same change |
| Legacy rigs with `type: "mls"` silently re-solve as ARAP with a different pose | Documented in `docs/rig-format.md`; acceptable per the user's breaking-change decision |
| Docs left half-updated | §4.8 lists the exact sections; the validation gate greps source and tests, and the doc sections are reviewed as part of the handoff |
| Removing `outside` breaks a hidden consumer | Nothing in `apps/*` or `packages/view` reads or sets it (verified by grep); only tests reference it |

---

## 7. Definition of done

- No `mls`, `fallback`, `inversionPolicy`, or `outside` option remains in core, editor, runtime,
  demo, schema, serialization, or tests.
- `SolverOptions` is the reduced shape; a legacy rig with the removed keys loads without error.
- Non-finite ARAP output throws `SolveError` and is covered by tests.
- The example rig, posed SVG, fixture tests, e2e specs, and docs describe the folded ARAP pose and
  regenerate idempotently.
- `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`, and `npm run bench` pass.
- No commits made and no historical feature records rewritten.

---

## 8. Gate

Planning stops here. Approval to implement (and generation of the task backlog) is a separate
explicit step. The one accepted cosmetic consequence is the folded example pose; if that is not
acceptable at implementation time, the fallback option is to re-target the pose (see
`investigation.md` §3.4) and re-plan, not to reintroduce MLS.
