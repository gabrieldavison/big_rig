# 11 — Final integration gate

Batch E · Depends on: 10 · Blocks: —.

## Goal

Prove the feature is complete and consistent: full gates green, no MLS/fallback residue in code,
tests, or docs, no stale build artifacts, the example fixture reproducible, and the backlog record
updated. This task makes no functional changes unless the gate exposes a defect in an earlier task.

---

## Read first

- [../plan.md](../plan.md) §5 (validation), §7 (definition of done).
- [../investigation.md](../investigation.md) §3 (evidence to re-check).
- [entry.md](entry.md) (progress log, decisions).
- `packages/core/tsconfig.build.json` (`outDir: dist`; `tsc` does not delete removed outputs).

## Confirmed context

- `packages/core/dist` is git-ignored but ships as the package entry; a rebuild leaves stale
  `mls.*`/`registry`-era files unless they are removed explicitly.
- The example fixture regenerates from `fixtures/ink-gesture.svg` + `mesh: { cage: 'ink' }` with
  default solver options; two consecutive runs must produce identical bytes.
- `npm test` covers core, view, editor-state, runtime fixture tests; `npm run test:e2e` covers the
  editor, runtime example, and animation demo Playwright projects.

## Gate checklist

### 1. Clean build artifacts

```bash
rm -rf packages/core/dist
npm run build
ls packages/core/dist/solvers
```

Expected: exactly `arap.*`, `errors.*`, `influence.*`, `index.*`, `sparse.*`, `types.*` (each
`.js`, `.d.ts`, and their maps). No `mls.*`, no `mls` in any `.d.ts`.

### 2. Full gates

```bash
npm run typecheck
npm test
npm run build
npm run test:e2e
npm run bench
```

Record: test file/test counts, e2e spec counts per project, durations, and any threshold that moved.

### 3. Residue greps

```bash
rg -ni "mls" packages/core/src apps/*/src packages/view/src
rg -ni "mls" packages/core/test packages/core/bench apps/*/test
rg -n "fallback|inversionPolicy|solveWithFallback|applyArapFallback|SolverType|createSolver|OutsideFallback|mlsPins" packages/core/src apps/*/src packages/core/test apps/*/test packages/core/bench
rg -ni "mls|inversionPolicy" README.md docs/ fixtures/README.md
rg -n "arap-non-finite" packages/ apps/ docs/ README.md
```

Expected: zero matches in the first two and the last; the third matches nothing except unrelated
prose (report any), and the docs grep matches nothing outside a clearly labelled historical note.

### 4. Behavioural re-checks (`plan.md` §5.2)

1. Legacy document with `type: "mls"`, `fallback: "mls"`, `inversionPolicy: "warn"` loads, resolves
   defaults, and re-serializes without those keys (covered by `test/rig/legacy-solver.test.ts` —
   run it explicitly and paste the output).
2. `SolveError` throws for NaN/Infinity and propagates from `RigSession.solve()` (run the task-01/03
   tests explicitly).
3. `resolveSolverOptions({})` deep-equals `DEFAULT_SOLVER_OPTIONS` and serialization contains no
   solver `type`/policy keys (task 04 test).
4. Fixture reproducibility:

```bash
node scripts/generate-example-fixtures.mjs
git status --porcelain fixtures/
```

   Expected: empty output (byte-identical). The committed rig's solver block is
   `{ options: { maxIterations: 64, tolerance: 1e-6, weights: "uniform", influenceRadius: "auto",
   influence: "layer" } }`.
5. Outside-mesh mapping and posed-click rejection are still covered by `test/session/field.test.ts`
   and `test/session/pins.test.ts` (report the test names).

### 5. Diff review

```bash
git status --porcelain
git diff --stat
```

Confirm:

- No changes under `md/features/001-005`.
- Only `fixtures/ink-gesture.rig.json` and `fixtures/ink-gesture.posed.svg` changed under `fixtures/`
  (plus `fixtures/README.md`).
- No new dependencies (`package.json`, `package-lock.json` unchanged).
- No commits created.

### 6. Record the outcome

- Append a progress log entry to `tasks/entry.md` (gate results, counts, durations, any deviation).
- Set `plan.md`'s status line to "Implementation complete" with the date and a link to the entry log.
- If any accepted deviation was made during implementation, record it in `entry.md` under
  "Decisions taken for this backlog" with the date and reason.

## Acceptance criteria

- All five gates pass from a clean `packages/core/dist`.
- Greps show no MLS/fallback/removed-option residue in code, tests, or docs.
- The example fixture regenerates byte-identically and its warning is asserted in both the generator
  and the core test.
- Backlog and plan status reflect reality; no commits were created.

## Out of scope / do not change

- Do not "fix" the folded example pose, raise `maxIterations`, or reintroduce any fallback to make a
  gate pass.
- Do not update historical feature records.
- Do not commit, tag, or push.

## Stop conditions

- Any gate fails for a functional reason → stop and report which task must be reopened; do not patch
  around it here.
- A residue grep still matches → stop and report the file/line; reopen the owning task.
- Fixture regeneration is not byte-identical → stop and report the diff; reopen task 05.
- A historical record under `md/features/001-005` changed → stop and restore it (report if it was an
  unintended edit from an earlier task).

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the six gate results with counts/durations, the grep outputs, and any deviation recorded in
`entry.md`.
