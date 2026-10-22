# 01 — Inversion policy: default `warn`, finite-only fallback

Batch A · Depends on: — · Blocks: 02, 08.

## Goal

Stop swapping solvers when ARAP produces a finite but inverted result. Dragging a pin must keep the
ARAP pose and surface `arap-inverted-triangles`; MLS substitution remains only for non-finite
output. This is the direct fix for the reported `solver-fallback-mls` behaviour (index 004
investigation §1, §3.3).

---

## Read first

- [../investigation.md](../investigation.md) §1 (reported symptom), §3.3 (fallback evidence), §5
  (decisions 2–3).
- [../plan.md](../plan.md) §3.1 (phase 1 contract), §5.1, §5.5.
- [entry.md](entry.md) execution rules.
- `packages/core/src/rig/types.ts` (`SolverOptions`, `DEFAULT_SOLVER_OPTIONS`,
  `resolveSolverOptions`).
- `packages/core/src/solvers/index.ts` (`arapFailure`, `applyArapFallback`, `solveWithFallback`).
- `packages/core/src/session/session.ts` (`solve`, `hasPosedPins`, warning merge policy).
- `packages/core/test/solvers/registry.test.ts`, `packages/core/test/solvers/arap.test.ts`,
  `packages/core/test/session/interactive.test.ts`.
- `packages/core/test/rig/example-fixtures.test.ts`, `scripts/generate-example-fixtures.mjs`,
  `fixtures/ink-gesture.rig.json`, `fixtures/README.md`.
- `packages/core/test/visual/m3-visual.test.ts`, `docs/technical-approach.md` (solvers, review-pose
  performance, limitations), `docs/rig-format.md` (solver option table).

---

## Confirmed context

- `DEFAULT_SOLVER_OPTIONS.inversionPolicy` is currently `'fallback'`
  (`packages/core/src/rig/types.ts`).
- `applyArapFallback` already returns the ARAP result unchanged when
  `options.inversionPolicy !== 'fallback'`; non-finite always falls back when `fallback: 'mls'`
  (`packages/core/src/solvers/index.ts`). No policy logic needs rewriting — only the default.
- Interactive frames already skip warning accumulation in `RigSession.solve`; the pointer-up commit
  merges warnings, so the warning surface is unchanged in kind.
- `packages/core/test/rig/example-fixtures.test.ts` asserts the committed rig's
  `solver.options.inversionPolicy === 'fallback'`; `scripts/generate-example-fixtures.mjs` builds the
  fixture with an explicit ink cage + MLS solver and inherits the default policy.
- On the M2 review pose ARAP produces 3 inverted triangles on the outer cage; today that pose is
  rendered by MLS. After this task it will be the folded ARAP result.
- The committed fixture is MLS, so its rendered pose does not change; only the persisted
  `inversionPolicy` provenance changes.

---

## Contract

1. `DEFAULT_SOLVER_OPTIONS.inversionPolicy = 'warn'`. No other default changes.
2. `applyArapFallback` behaviour is untouched: explicit `inversionPolicy: 'fallback'` still
   substitutes MLS and emits the same `solver-fallback-mls` text; non-finite output still always
   falls back when `fallback: 'mls'`.
3. `SolverOptions` shape unchanged; `resolveSolverOptions({})` reports `inversionPolicy: 'warn'`.
4. Rig loading keeps stored values as-is: a rig that persisted `'fallback'` keeps it. No migration,
   no version bump, no schema change.
5. Interactive and commit solves both keep the ARAP result. Interactive frames still do not append
   warnings; the commit solve surfaces `arap-inverted-triangles` exactly as today.
6. Refresh the committed fixture's provenance only:
   - regenerate `fixtures/ink-gesture.rig.json` with the same explicit ink/MLS setup so
     `solver.options.inversionPolicy` becomes `"warn"`;
   - confirm the posed SVG, 1377 vertices / 2154 triangles, 6 pins, and every pin coordinate are
     unchanged; the byte delta must be that single field (plus file length in `fixtures/README.md`
     only if the README states it);
   - update the assertion in `example-fixtures.test.ts`.
7. Re-baseline the M3 visual test where the review pose legitimately changes from MLS to
   ARAP-with-fold, and update the affected numbers in `docs/technical-approach.md` (solver section,
   review-pose export/performance numbers, limitations, the "one commit fallback + 8/10 interactive
   fallbacks" sentences). Keep the no-op identity and preview/export equality checks intact.
8. Docs must state that inversion is warned, not silently swapped, and that the fallback remains
   available explicitly and for non-finite output.

---

## Validation

Add or update tests:

1. **Default resolution:** `resolveSolverOptions({})` and `DEFAULT_SOLVER_OPTIONS` report
   `inversionPolicy: 'warn'`.
2. **Keep ARAP on inversion:** the fixture pose that inverts ARAP yields
   `createSolver('arap', defaultOptions).solveWithFallback(...)` equal to `solveArap(...)`, with
   `arap-inverted-triangles` and no `solver-fallback-mls`.
3. **Explicit fallback still works:** the same pose with `inversionPolicy: 'fallback'` still returns
   the MLS pose and `solver-fallback-mls`.
4. **Non-finite unchanged:** the existing non-finite fallback case still falls back under `'warn'`.
5. **Session:** a committed solve on the inverting pose merges `arap-inverted-triangles` and leaves
   `solver.type === 'arap'`; an interactive step does not accumulate warnings.
6. **Fixture/rig:** loading the committed rig reports `inversionPolicy: 'warn'` after regeneration;
   regeneration is byte-identical apart from that field; posed export unchanged.
7. **Editor e2e:** update any spec that expected the MLS substitution; a drag that folds must keep
   ARAP and show the inverted-triangles warning at pointer-up.

Run:

```bash
npm run typecheck
npm test
npm run test:e2e:editor      # isolated config if :4780/:4781 are held by the sibling checkout
npm run build
```

---

## Acceptance criteria

- No finite inverted ARAP result is replaced by MLS under default options.
- `arap-inverted-triangles` is visible after a folding drag/commit; the status solver stays ARAP.
- Explicit `inversionPolicy: 'fallback'` reproduces the pre-change behaviour and warning.
- Non-finite output still falls back with `solver-fallback-mls`.
- Committed fixture provenance refreshed with pose/mesh/pins unchanged; docs and visual baselines
  match the new behaviour.
- No mesh, cage, radius, session-cache, or editor-control changes.

## Out of scope / do not change

- Do not change ARAP numerics, iteration counts, convergence, warnings other than the policy default.
- Do not change `fallback`, `strength`, `weights`, or the MLS solver.
- Do not add `influenceRadius` (task 02) or any region logic (task 03).
- Do not change the cage, mesh generator, or pin insertion.
- Do not add a UI control or readout.

## Stop conditions

- A test can only pass by changing ARAP numerics or the fallback guard order → stop and report.
- The regenerated fixture changes anything other than `solver.options.inversionPolicy` (and the
  README byte count) → stop and report the diff.
- The folded ARAP result fails `validateMesh`/export validation on the review pose → report the
  inversion count and warnings; do not clamp or hide it.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the post-change review-pose inversion count, whether any `solver-fallback-mls` remains on a
finite path, the fixture byte delta, and every e2e assertion rewritten.
