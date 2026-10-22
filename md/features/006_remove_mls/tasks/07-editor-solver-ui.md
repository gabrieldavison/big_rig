# 07 — Editor: single-solver controls, state, and status

Batch B · Depends on: 06 · Blocks: 08, 09.

## Goal

Make the editor's solver surface match the single-solver core: no Type / Fallback policy /
Inversion policy controls, no "MLS global" badge, no MLS warning codes, and a static `ARAP` label in
Status and Details.

---

## Read first

- [../plan.md](../plan.md) §3.7 (editor contract), §3.9 (status copy).
- [../investigation.md](../investigation.md) §3.3, §3.7.
- `apps/editor/src/components/DocumentPanel.tsx:60-100` (props), `:400-520` (solver section).
- `apps/editor/src/components/DetailsPopover.tsx:36-70` (`influenceText`), `:160-190` (solver group).
- `apps/editor/src/components/StatusBar.tsx:20-30,80-95`.
- `apps/editor/src/state/editorState.ts:288-320` (warning allowlist), `:1542-1585`
  (`updateSolverOptions`).
- `apps/editor/src/App.tsx:620-630` (`onSolverChange` wiring).
- `apps/editor/test/editorState.test.ts:275-300`.

## Confirmed context

- `DocumentPanelProps.onSolverChange` is typed `(patch: Partial<SolverOptions>) => void`; with
  `SolverOptions` reduced, the Type/Fallback/Inversion `onChange` handlers no longer typecheck and
  must go. Influence and Max iterations keep using `onSolverChange`.
- The solver property list shows `Type` (`inspector-solver-current`), `Tolerance`, `Weights`; only
  `Type` reads `solver.type`.
- `influenceText` in `DetailsPopover` branches on `solver.type !== 'arap'`; the module-level
  `influenceRadius` value and the whole-layer/local text are unaffected.
- `StatusBar` computes `solverType` from `state.rig?.session.solver.type`; the rendered `—` for "no
  rig" must be preserved (`apps/editor/test/status-details.spec.ts:155` asserts it).
- `SOLVER_WARNING_CODES` currently holds `arap-not-converged`, `arap-inverted-triangles`,
  `arap-non-finite`, `solver-fallback-mls`, `mls-inverted-triangles`, `mls-non-finite`; only the
  first two remain valid.
- `updateSolverOptions` compares `type`/`fallback`/`inversionPolicy` and appends
  `· fallback ${solver.fallback}` to the status message; both go.
- `apps/editor/test/editorState.test.ts` asserts `loaded/imported/saved.solver.type`; those
  assertions become meaningless and are removed (no replacement needed — task 09 covers the visible
  status).
- No other editor source reads `solver.type`/`fallback`/`inversionPolicy` (verified by grep).

## Contract

### `DocumentPanel.tsx`

- Delete the Type select (`inspector-solver-type`, `:412-427`), the Fallback policy select
  (`inspector-solver-fallback`, `:465-482`), and the Inversion policy select
  (`inspector-solver-inversion`, `:483-500`).
- Keep the Influence select and the Max iterations input.
- Keep the property list, with `Type` rendering the literal `ARAP`:
  `<dd data-testid="inspector-solver-current">ARAP</dd>`.
- No other layout/markup changes; the section stays inside the "Advanced solver settings" disclosure.

### `DetailsPopover.tsx`

- `influenceText` becomes: `solver === null ? '—' : solver.influence === 'layer' ? 'Whole layer
  (global)' : influenceRadius === null ? '—' : `${formatNumber(influenceRadius)} units${…auto…}``
  (identical to today's non-MLS branches).
- `details-solver-type` renders `solver === null ? '—' : 'ARAP'`.
- Remove the `MLS global` string and its comment.

### `StatusBar.tsx`

- Replace the `solverType` derivation with `const hasRig = state.rig !== null;` and render
  `{hasRig ? 'ARAP' : '—'}` inside `status-solver-type`.

### `editorState.ts`

- `SOLVER_WARNING_CODES` keeps `arap-not-converged` and `arap-inverted-triangles` only.
- `updateSolverOptions` change detection compares `maxIterations`, `tolerance`, `weights`,
  `influence`, `influenceRadius` only (compare fields that actually exist; do not keep a
  `JSON.stringify` shortcut).
- Status message becomes `Solver ARAP · N iteration(s).` (no fallback clause, no type lookup).

## Tests

### `apps/editor/test/editorState.test.ts`

- Remove the `loaded.solver.type`, `imported.solver.type`, and `saved.solver.type` assertions
  (`:284,291,295`). Keep the rest of the load/import/save assertions untouched.
- If the test asserts a solver option to prove the rig round-trips, use `maxIterations` or
  `influence` instead of `type`.

### No new unit tests

The visible behaviour (control absence, static labels, warning list content) is covered by the
Playwright suite in task 09. Do not add a React component test harness for this.

## Validation

```bash
npm run typecheck
npm test
npm run build
rg -n "solver\.type|solver\.fallback|solver\.inversionPolicy|MLS" apps/editor/src
```

Expected: typecheck exit 0 for every workspace; unit tests green; build exit 0; the grep matches
nothing in `apps/editor/src`.

Do not run `npm run test:e2e` yet — the specs still reference the removed controls and are updated in
task 09.

## Acceptance criteria

- The Document → Solver disclosure contains Influence and Max iterations only, plus the static
  Type/Tolerance/Weights property list.
- Status and Details show `ARAP` when a rig is loaded and `—` when not.
- No MLS/fallback text, control, warning code, or `solver.type` read remains in `apps/editor/src`.
- Rig save/load still works (the serializer owns the solver block).

## Out of scope / do not change

- Do not change warning coalescing behaviour, the warning list, or the Details popover layout.
- Do not touch the runtime example, animation demo, or any Playwright spec (tasks 08/09).
- Do not add a replacement solver-selector UI or a "solver" settings entry elsewhere.

## Stop conditions

- Removing the Type/Fallback/Inversion controls breaks a layout assertion in a unit test → stop and
  report (spec updates belong to task 09).
- Another editor module reads a removed solver field → stop and report the file.
- The status/Details `—` empty-state cannot be preserved with the constant → stop and report the
  markup that would change.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
List every `data-testid` that disappeared so task 09 can update the specs precisely.
