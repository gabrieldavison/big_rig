# 02 — Delete the MLS solver and the solver registry/fallback policy

Batch A · Depends on: 01 · Blocks: 03, 04.

## Goal

Remove the MLS implementation and the selection/fallback layer, leaving `solvers/` as a plain
ARAP/sparse/influence module set. This is a pure deletion task: no option-shape changes (task 04),
no session/field changes (task 03).

---

## Read first

- [../investigation.md](../investigation.md) §3.2, §3.3 (what the fallback/registry owns).
- [../plan.md](../plan.md) §3.5 (module surface).
- `packages/core/src/solvers/index.ts` (whole file, 219 lines).
- `packages/core/src/solvers/mls.ts` (whole file, 437 lines).
- `packages/core/src/solvers/types.ts` (doc comment), `packages/core/src/solvers/influence.ts:1-10`.
- `packages/core/test/solvers/mls.test.ts`, `packages/core/test/solvers/registry.test.ts`.
- `packages/core/src/session/session.ts:44-56` and `:673-692` (the importer that will break).

## Confirmed context

- `solvers/index.ts` currently defines `SolverType`, `SOLVER_FALLBACK_WARNING_CODE`,
  `SolverRegistry`, `isSolverType`, `resolveEffectiveOptions`, `positionsAreFinite`, `ArapFailure`,
  `arapFailure`, `fallbackToMls`, `applyArapFallback`, `createSolver`, `solveWithFallback`, and
  re-exports `types`, `sparse`, `arap`, `mls`, `influence`.
- `createSolver` and `applyArapFallback` are used only by `session/session.ts:48,685,689-690`
  (task 03 removes both call sites).
- `createMlsPointTransform` and `MlsPointTransform` are used only by
  `session/field.ts:46,180-186` (task 03).
- `mlsFalloffWeight`/`MLS_FALLOFF_EPSILON` are used only by `test/solvers/mls.test.ts`.
- `isPosedPin`, `prepareArap`, `resolveInfluenceRadius`, `solveArap`, `stepArap`,
  `ArapPrepared`, `SolveInput`, `SolveResult` come from `arap.ts`/`influence.ts`/`types.ts` and must
  keep flowing through the barrel.
- Deleting the two test files removes the only coverage for `resolveSolverOptions` defaults; task 04
  adds the replacement coverage, and task 06 holds the batch-level green gate.

## Contract

### Delete

- `packages/core/src/solvers/mls.ts`
- `packages/core/test/solvers/mls.test.ts`
- `packages/core/test/solvers/registry.test.ts`

### `packages/core/src/solvers/index.ts` becomes

```ts
/**
 * Solver modules shared by the session and the deformation field.
 *
 * A single ARAP solver owns deformation; there is no solver selection, no
 * fallback policy, and no MLS implementation.
 */
export * from './types.js';
export * from './sparse.js';
export * from './arap.js';
export * from './influence.js';
export * from './errors.js';
```

Everything else in the file is removed. Do not keep a compatibility alias for any removed name.

### Comment-only edits

- `solvers/types.ts`: remove the "task 10 adds the MLS solver and the registry/fallback selection"
  and "Common interface for ARAP, MLS, and the registry" wording; describe ARAP only. Keep
  `SolveInput`, `SolveResult`, and `Solver` unchanged in shape.
- `solvers/influence.ts:1-10`: delete the clause stating that MLS ignores the resolved radius.
  Behaviour and comments about ARAP radius/falloff stay.

## Tests

- No new tests in this task.
- Confirm the two deleted files are the only tests importing `mlsSolver`, `solveMls`,
  `createSolver`, `SOLVER_FALLBACK_WARNING_CODE`, or `applyArapFallback`
  (`rg -n "mlsSolver|solveMls|createSolver|applyArapFallback|SOLVER_FALLBACK" packages/core/test`
  must return nothing).

## Validation

Intermediate states in Batch A are not expected to typecheck until task 06. Use:

```bash
rg -n "mls|MLS|fallback|inversionPolicy|createSolver|solveWithFallback" packages/core/src/solvers
rg -n "mlsSolver|solveMls|createSolver|applyArapFallback|SOLVER_FALLBACK" packages/core/test
git status --porcelain packages/core/src/solvers packages/core/test/solvers
```

Expected: no matches in `packages/core/src/solvers`; no test imports the removed names; exactly the
two test files and `mls.ts` deleted plus `index.ts`/comment edits.

## Acceptance criteria

- `solvers/` contains exactly `arap.ts`, `errors.ts`, `influence.ts`, `index.ts`, `sparse.ts`,
  `types.ts`, and the barrel exports exactly `types`, `sparse`, `arap`, `influence`, `errors`.
- No reference to MLS, a solver type, a registry, or a fallback policy remains in `solvers/`.
- `arap.ts`, `influence.ts`, `sparse.ts` behaviour is untouched.

## Out of scope / do not change

- Do not edit `rig/types.ts`, `rig/schema.ts`, `rig/serialize.ts`, `session/*`, `field`, the editor,
  apps, docs, fixtures, or the bench (tasks 03–10).
- Do not change `SolveInput`/`SolveResult`/`Solver` shapes or the ARAP public functions.
- Do not add deprecation shims or re-export the removed names from anywhere.

## Stop conditions

- A removed symbol has a consumer outside `session/session.ts`, `session/field.ts`, and the deleted
  tests → stop and report the consumer; scope may need a new task.
- Deleting `registry.test.ts` removes coverage that no later task replaces → report the specific
  assertion instead of silently dropping it.
- `solvers/index.ts` cannot stay a pure barrel because a consumer imports something the barrel no
  longer has → stop and report.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
List every symbol that disappeared and every file that still references one, so task 03 knows the
exact remaining breakages.
