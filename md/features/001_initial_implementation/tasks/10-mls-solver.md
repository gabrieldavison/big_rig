# 10 — Rigid MLS solver and solver registry

Batch B (M2) · Depends on: 08, 09 · Blocks: 11, 14.

## Goal

Implement the rigid moving-least-squares fallback behind the same solver interface as ARAP,
plus a solver registry that selects ARAP or MLS and can fall back when ARAP fails or produces
inverted triangles.

## Read first

- [../plan.md](../plan.md) §5.6 (MLS), §5.1 `SolverOptions`, §14.1 (default-solver open point).
- [../investigation.md](../investigation.md) §5.3 (MLS trade-offs), §8.
- Task 09 `Solver`, `SolveInput`, `SolveResult`.

## Contract

Create `packages/core/src/solvers/mls.ts` and `packages/core/src/solvers/index.ts`.

1. Rigid MLS:
   - weights from distance to each pin; use a documented deterministic falloff
     (inverse-distance with epsilon or Gaussian with a configurable radius);
   - compute the weighted rest centroid and current centroid;
   - compute the optimal 2D rotation from the weighted covariance;
   - map each point by the resulting rigid transform;
   - no pins → identity;
   - fixed and movable pins both participate, with fixed pins using `current = rest`.
2. Solver registry:
   - `createSolver(type: 'arap' | 'mls', options?)`;
   - `solveWithFallback(input)`:
     - run ARAP when selected;
     - if ARAP returns non-finite/inverted results and `options.fallback === 'mls'`, run MLS
       and return its result with a warning;
     - never silently switch solver types without a warning.
3. The MLS solver must also produce `positions` for every mesh vertex so it can drive the same
   field and preview as ARAP.
4. Export the public functions/types from the core index.

## Validation

Add tests under `packages/core/test/solvers/mls.test.ts` and `solvers/registry.test.ts`:

- no pins → identity;
- translating all pins → rigid translation;
- two pins with a rotation → rotation is reproduced within tolerance;
- determinism for identical input;
- falloff weights are finite and behave sensibly at the pin location and far away;
- registry selects the requested solver;
- registry falls back to MLS on a synthetic ARAP failure and emits a warning;
- fallback is not used when `fallback: 'none'`;
- fixture mesh with a few pins stays finite.

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/solvers
```

## Acceptance criteria

- MLS satisfies identity/translation/rotation/determinism tests.
- The registry exposes a single solver interface and explicit fallback semantics.
- No field, editor, or export code is introduced.

## Out of scope / do not change

- Do not implement the deformation field/point location (task 11).
- Do not change the default solver; the M2 review decides.
- Do not implement UI toggles or preview.
- Do not tune weights against a single screenshot without recording the evidence.
- Do not edit the fixture or planning artifacts.

## Stop conditions

- MLS produces non-finite or wildly discontinuous results on a valid input → stop and report.
- Fallback semantics cannot be made deterministic → report and wait; do not hide the problem.
- A solver-interface change would break task 09 → stop and coordinate rather than forking the
  interface.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the weight function, fallback behavior, and any
performance observations.
