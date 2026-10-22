# 08 — Runtime example and animation demo: static ARAP readouts

Batch B · Depends on: 07 · Blocks: 09.

## Goal

Remove the last solver-selection metadata from the host apps: the runtime API snapshot and both
badges report a single solver without exposing `type`, `fallback`, or `inversionPolicy`.

---

## Read first

- [../plan.md](../plan.md) §3.8 (runtime contract).
- `apps/runtime-example/src/runtimeApi.ts:15-25` (imports), `:70-90` (`RuntimeSolverMetadata`),
  `:95-140` (snapshot shape), `:365-385` (solver getter), `:460-475` (`setSolverOptions`).
- `apps/runtime-example/src/ui.ts:325-345` (identity readout, `shell.solver`).
- `apps/runtime-example/src/main.ts:1-20`, `apps/runtime-example/src/fixtures.ts:1-20` (comments).
- `apps/animation-demo/src/main.ts:5-20,65-95`, `apps/animation-demo/src/ui.ts:180-200,285-330`.
- `apps/runtime-example/test/runtime.spec.ts:260-290` (assertions; updated in task 09).

## Confirmed context

- `RuntimeSolverMetadata` is a public-ish read-only shape returned from `window.bigRig.solver`; it
  currently exposes `type`, `maxIterations`, `tolerance`, `fallback`, `inversionPolicy`.
- `apps/runtime-example/src/ui.ts` renders `${snapshot.solver.type.toUpperCase()} · max N iterations`.
- `apps/animation-demo/src/main.ts` renders `${session.solver.type.toUpperCase()} · N pins`.
- Both apps set `DEFAULT_SOLVER_OPTIONS` through `setSolverOptions`; that object is valid after
  task 04 and needs no change unless it references removed keys (it does not).
- `packages/view` has no solver surface and is untouched.

## Contract

### `apps/runtime-example/src/runtimeApi.ts`

```ts
export interface RuntimeSolverMetadata {
  readonly maxIterations: number;
  readonly tolerance: number;
}
```

- The getter returns `{ maxIterations, tolerance }` only (frozen, as today).
- Update the interface's doc comment: the runtime uses the single ARAP solver.

### `apps/runtime-example/src/ui.ts`

`shell.solver.textContent = ARAP · max N iterations` (literal `ARAP`; keep the existing
singular/plural handling if present).

### `apps/animation-demo/src/main.ts`

Badge text becomes `ARAP · N pins`.

### `apps/animation-demo/src/ui.ts`

Keep the loading text (`loading rig`) and the badge wiring; no code change unless it references the
removed fields (it does not).

## Tests

- No new tests in this task.
- Task 09 updates `apps/runtime-example/test/runtime.spec.ts` (it asserts `solverType === 'arap'` and
  reads `api.solver.type`).

## Validation

```bash
npm run typecheck
npm run build
rg -n "solver\.type|solver\.fallback|solver\.inversionPolicy|'mls'|\"mls\"" apps/runtime-example/src apps/animation-demo/src
```

Expected: typecheck and build exit 0; the grep matches nothing.

Do not run `npm run test:e2e` yet (specs are updated in task 09).

## Acceptance criteria

- `window.bigRig.solver` exposes exactly `maxIterations` and `tolerance`.
- Both apps display `ARAP` plus their existing counts, with no MLS/fallback text.
- No app source references a removed solver field.

## Out of scope / do not change

- Do not change `setSolverOptions` behaviour, pin APIs, export wiring, or the animation clip model.
- Do not touch the editor, docs, or Playwright specs.
- Do not add new runtime metadata fields (for example `influence`) — keep the surface minimal.

## Stop conditions

- A host app reads a removed field somewhere not listed here → stop and report the file.
- The snapshot is consumed by an external test with a frozen shape assertion → report the test; task
  09 owns the update.
- Removing a field would change `Object.isFrozen`/read-only assertions in the runtime spec → report,
  do not relax them here.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the final `RuntimeSolverMetadata` shape and every spec assertion that task 09 must change.
