# 06 — Core test and bench sweep; first green core gate

Batch A · Depends on: 05 · Blocks: 07, 08, 09, 10.

## Goal

Finish the core-level cleanup so `packages/core` typechecks, tests, and benches with no MLS,
fallback, or removed-option references, and record the first full core gate.

---

## Read first

- [../plan.md](../plan.md) §4.7 (test inventory), §5.1 (gates).
- `packages/core/bench/m2.bench.ts` (whole file, 260 lines; MLS block `:88,109,111,123-126,142-144,
  222-232`, fallback/type option literals `:85,91,95,100,106`).
- `packages/core/test/solvers/arap.test.ts:700-760`, `packages/core/test/solvers/arap-region.test.ts:100-120,240-250,480-495`.
- `packages/core/test/solvers/influence.test.ts:1-10,60-70,90-150`.
- `packages/core/test/visual/m3-visual.test.ts:120-130`, `packages/core/test/svg/reconstruct.test.ts:190-210`.

## Confirmed context

- `arap.test.ts:735` and `arap-region.test.ts:488` assert that `arap-non-finite` is absent; the code
  no longer exists (task 01), so the assertions are dead references to delete.
- `influence.test.ts` uses `type: 'arap'` in three option literals (`:96`, `:122`, `:142`) and the
  phrase "fallback radius" for the ARAP influence radius (`:66`), which is unrelated to the MLS
  fallback but reads as if it were.
- `m3-visual.test.ts:123-127` and `reconstruct.test.ts:196` describe the default as MLS / the warn
  policy as an MLS-substitution policy; both are stale.
- The bench builds four posed sessions and a preview field from `mlsResult.positions`; the ARAP
  sessions already exist, so replacing the preview field is a substitution, not a new benchmark.
- `DEFAULT_SOLVER_OPTIONS.type`/`.fallback` disappear in task 04; `createSolver` disappeared in
  task 02.

## Contract

### Assertions and comments

| File | Change |
| --- | --- |
| `test/solvers/arap.test.ts:735` | Delete the `arap-non-finite` expectation (keep the surrounding solve assertions) |
| `test/solvers/arap-region.test.ts:488` | Delete the `arap-non-finite` expectation |
| `test/solvers/arap-region.test.ts:111,246` | Remove `fallback: 'none'` from the option literals |
| `test/solvers/influence.test.ts:1-10` | Remove the "MLS stays global" sentence |
| `test/solvers/influence.test.ts:66` | Rename "…and fallback radius" to "…and region radius" |
| `test/solvers/influence.test.ts:96,122,142` | Remove `type: 'arap'` from the literals |
| `test/visual/m3-visual.test.ts:123-127` | Comment: default `warn` policy keeps finite folded ARAP (no substitution exists) |
| `test/svg/reconstruct.test.ts:196` | Comment: default ARAP solver |

### `packages/core/bench/m2.bench.ts`

1. Import `arapSolver` from `../src/index`; drop `createSolver`.
2. Sessions:

```ts
const rawArapPosed = createPosedSession({ influence: 'local' });
const defaultPosed = createPosedSession({});
const commitPosed = createPosedSession({ influence: 'local' });
const dragPosed = createPosedSession({ influence: 'local' });
```

   Delete `rawMlsPosed` entirely.
3. Options: `const arapOptions = resolveSolverOptions({ influence: 'local' });` and delete
   `mlsOptions`; replace `arapSolver.solve(...)` calls that used the registry object with
   `arapSolver.solve(...)` (the solver object exported by `arap.ts`).
4. Delete `mlsResult`, `mlsRestPoints`, and the `M2 MLS solve and field evaluation (selectable)`
   test.
5. Rebuild `previewField` from the ARAP pose that the file already computes, for example
   `createDeformationField(rawArapPosed.session.mesh, warmArapResult.positions)` (or a fresh full
   `arapSolver.solve` result). The preview benchmark must stay.
6. Do not rename the remaining benchmarks or change their iteration counts/`time` options.

## Tests / checks

- `npx vitest run packages/core/test` green.
- `npm run bench` runs four or five ARAP/preview/reset benchmarks with no MLS entry and no error.
- No `arap-non-finite` string anywhere in `packages/core`.
- No `mls`, `fallback`, `inversionPolicy`, `type: 'arap'`, `SolverOptions['type']` in core tests or
  bench.

## Validation

```bash
npm run typecheck --workspace @big-rig/core
npx vitest run packages/core/test
npm run bench
rg -ni "mls|fallback|inversionpolicy|arap-non-finite" packages/core/src packages/core/test packages/core/bench
```

Expected: typecheck exit 0; all core tests green (including `example-fixtures.test.ts` from task 05);
bench green; the grep matches nothing. This is the Batch A exit gate — record the test/bench
durations in the handoff.

## Acceptance criteria

- `packages/core` typechecks, tests, and benches with zero MLS/fallback references.
- The bench still covers ARAP prepare, prepared step, full commit, full solve + field, drag frame,
  preview regeneration, and reset drift.
- No test was deleted except those specified in tasks 02/03/04/05; list the final count in the
  handoff and confirm the drop matches the deleted files.

## Out of scope / do not change

- Do not touch `apps/*`, `packages/view`, docs, or fixtures.
- Do not raise bench iteration counts or add new benchmarks.
- Do not weaken assertions unrelated to the removed fields; report rather than delete a failing
  assertion you cannot explain.

## Stop conditions

- A core test fails for a reason other than a removed symbol/field → stop and report the test and
  the failure; do not edit production code from this task.
- The bench cannot build a preview field without MLS → report; substitution with the ARAP result is
  required, not a new MLS-equivalent.
- The example-fixture test fails after task 05 → stop and report; that is a task-05 defect.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include `npm run typecheck --workspace @big-rig/core`, `npx vitest run packages/core/test`, and
`npm run bench` results with durations, plus the test-file/test counts before and after.
