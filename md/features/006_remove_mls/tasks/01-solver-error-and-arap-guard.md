# 01 — Typed `SolveError` and the ARAP non-finite guard

Batch A · Depends on: — · Blocks: 02, 03.

## Goal

Make a non-finite ARAP result a hard, typed failure instead of a warning plus NaN geometry:

1. Add `packages/core/src/solvers/errors.ts` with `SolveError` and a reusable finite guard.
2. Replace both `arap-non-finite` warning emissions with the guard (throw).
3. Keep every finite solve byte-identical.

This is the only new behaviour in the feature; everything after it removes code.

---

## Read first

- [../plan.md](../plan.md) §3.3 (errors contract), §6 risk "non-finite throw".
- [../investigation.md](../investigation.md) §3.6 (error conventions).
- `packages/core/src/solvers/arap.ts:740-760` (`positionsAreFinite`), `:875-1040` (`runArapStep`,
  `finite` at `:994`, `arap-non-finite` at `:1010`), `:1069-1180` (`solveArap`, `finite` at `:1133`,
  `arap-non-finite` at `:1148`, `arapSolver` at `:1179`).
- `packages/core/src/solvers/index.ts:36-44` (barrel exports) and `:1-27` (module doc).
- `packages/core/src/solvers/types.ts` (`SolveResult`, `Solver`).
- `packages/core/src/rig/errors.ts` and `packages/core/src/session/pins.ts:39` (error class style).
- `packages/core/test/solvers/arap.test.ts:700-760` (existing `arap-non-finite` assertion).

## Confirmed context

- `positionsAreFinite` is private to `arap.ts` and used only at `:994` and `:1133`.
- `runArapStep` detects non-finite values while writing free vertices (`nonFinite` at `:942`,
  set at `:978`) and uses that flag for `positionalConverged` and for the iteration-loop break.
  Keep the flag; only the returned-result warning changes.
- `solveArap` breaks its iteration loop when a step reports non-finite (`:1104`) and then re-checks
  the final array; after this change the step throws first, so that re-check is unreachable.
- `stepArap` (`:1050`) is called per interactive drag frame by `RigSession.solve()`; it must throw
  for the same reason `solveArap` does.
- `solvers/index.ts` uses `export *`, so adding an export to a module already in the barrel does
  not need barrel surgery; a new module does.
- Vitest runs in Node; no DOM needed for this task.

## Contract

### `packages/core/src/solvers/errors.ts` (new)

```ts
export type SolveErrorCode = 'non-finite-solve';

/** Raised when a solver returns positions that cannot be rendered or consumed. */
export class SolveError extends Error {
  readonly code: SolveErrorCode;
  readonly solver: 'arap';
  readonly vertexCount: number;
  constructor(message: string, options: { solver: 'arap'; vertexCount: number }) { … }
  // name = 'SolveError', code = 'non-finite-solve'
}

/** Throw `SolveError` unless every value is finite. Returns the input array. */
export function assertFiniteSolveResult(
  positions: Float64Array,
  solver?: 'arap',
): Float64Array;
```

Requirements:

- `positions.length` must be even; `vertexCount = positions.length / 2`.
- Message must name ARAP and say the positions are non-finite (for example
  `"The ARAP solve produced non-finite vertex coordinates; the pose was rejected."`).
- `assertFiniteSolveResult` returns the same array (no copy, no mutation) so it can wrap an
  expression.
- No dependency on `arap.ts` (import direction: `arap.ts` → `errors.ts`), so the guard stays
  unit-testable in isolation.

### `packages/core/src/solvers/arap.ts`

- Import and call `assertFiniteSolveResult(positions, 'arap')` in `runArapStep` immediately after
  the hard-target write and before `detectInvertedTriangles`, and in `solveArap` immediately after
  the iteration loop.
- Delete the `const finite = positionsAreFinite(...)` declarations, the `positionsAreFinite`
  function, and both `arap-non-finite` warning pushes.
- In `solveArap`, `if (!converged && finite && invertedTriangles.length === 0)` becomes
  `if (!converged && invertedTriangles.length === 0)`.
- Update the `stepArap`/`solveArap` doc comments: non-finite output now throws; geometric failures
  (inversions, non-convergence, linear-solve residual) are still warnings.

### `packages/core/src/solvers/index.ts`

- Add `export * from './errors.js';` next to the other solver exports.

## Tests

New `packages/core/test/solvers/errors.test.ts`:

1. Finite array (including `0`, `-0`, subnormals) → returned unchanged, same reference.
2. `NaN` and `Infinity` anywhere → throws `SolveError` with `code: 'non-finite-solve'`,
   `solver: 'arap'`, `vertexCount === positions.length / 2`, `name === 'SolveError'`.
3. Even-length requirement is enforced for the reported vertex count (a 6-value array reports 3).
4. `SolveError instanceof Error` and `instanceof SolveError`.

Existing tests must keep passing unchanged, including the negative
`arap-non-finite` assertions in `arap.test.ts:735` and `arap-region.test.ts:488` (they assert a code
that is no longer emitted; leave them for task 06).

## Validation

```bash
npm run typecheck --workspace @big-rig/core
npx vitest run packages/core/test/solvers
rg -n "arap-non-finite|positionsAreFinite" packages/core/src
```

Expected: typecheck exit 0; solver tests green; the grep matches nothing in `packages/core/src`
(test references are removed in task 06).

## Acceptance criteria

- `SolveError`/`assertFiniteSolveResult` exist, are exported from `@big-rig/core` via
  `solvers/index.ts`, and are unit-tested.
- No code path returns non-finite positions from `solveArap`/`stepArap`.
- Finite ARAP results are bit-identical to `HEAD` (compare a fixture pose before/after).
- Inversion and non-convergence warnings are unchanged.

## Out of scope / do not change

- Do not touch `RigSession`, the field, the fallback/registry code, MLS, or warnings other than
  `arap-non-finite`.
- Do not change inversion detection, tolerances, iteration counts, or `nonFinite` loop control.
- Do not add a warning for the thrown case.

## Stop conditions

- Any finite-solve output changes → stop and report the diff.
- The guard cannot be placed before inversion detection without changing warning content → stop and
  report the alternative.
- Making `stepArap` throw breaks an existing interactive expectation that is not about non-finite
  output → stop and report which test.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
State whether the finite fixture-pose positions are byte-identical to `HEAD`.
