# 09 — 2D ARAP solver

Batch B (M2) · Depends on: 08 · Blocks: 10, 11, 14.

## Goal

Implement the primary deformation solver: a deterministic 2D as-rigid-as-possible
local/global solver over the rest mesh. Pins are exact vertex constraints (hard) or weighted
soft constraints. Detect non-finite results and inverted triangles. No field, editor, or
serialization in this task.

## Read first

- [../plan.md](../plan.md) §5.5 (ARAP), §5.1 `SolverOptions`.
- [../investigation.md](../investigation.md) §5.3 (solver trade-offs), §8 (ARAP risk).
- Task 08 pin/mesh/session types.

## Contract

Create `packages/core/src/solvers/types.ts`, `packages/core/src/solvers/sparse.ts`, and
`packages/core/src/solvers/arap.ts`.

1. Shared solver types:
   ```ts
   interface SolveInput {
     restMesh: MeshData;
     pins: readonly Pin[];
     options: SolverOptions;
   }
   interface SolveResult {
     positions: Float64Array;          // x,y pairs for every mesh vertex
     iterations: number;
     converged: boolean;
     invertedTriangles: number[];
     warnings: Warning[];
   }
   interface Solver { solve(input: SolveInput): SolveResult; }
   ```
2. Sparse linear algebra:
   - adjacency/edge list with uniform edge weights (plan default);
   - symmetric positive-definite Laplacian;
   - conjugate-gradient solve with a fixed tolerance/iteration cap and deterministic
     ordering;
   - no dense O(n²) fallback for the fixture-scale mesh.
3. ARAP local/global:
   - local step: per-triangle optimal 2D rotation from rest and current edge vectors;
   - global step: solve the Laplacian system for free vertices;
   - hard constraints (`strength = 1`): eliminate constrained vertices from the solve;
   - soft constraints (`0 < strength < 1`): add a documented penalty/diagonal term;
   - fixed pins target `rest`; movable pins target `position`;
   - default max iterations 10, tolerance 1e-6, uniform weights;
   - iterate deterministically and stop early only on the documented tolerance.
4. Validation:
   - reject non-finite rest/deformed coordinates;
   - detect triangles whose signed area changes sign or collapses below epsilon;
   - return warnings and the inverted triangle indices; do not silently emit a corrupt pose.
5. `solveArap(input): SolveResult` and a `Solver` object. Export from the core index.

## Validation

Add tests under `packages/core/test/solvers/arap.test.ts`:

- all pins at rest → output equals rest within epsilon;
- translating all pins by the same vector → rigid translation;
- a simple grid with one fixed corner and one moved corner deforms smoothly, no NaN;
- determinism: identical input produces identical output;
- hard pins land on their targets within a tight tolerance;
- soft pins are close but not forced (document the expected behavior);
- detector reports an inverted triangle for a deliberately extreme case;
- fixture mesh solves without error and stays finite.

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/solvers/arap.test.ts
```

## Acceptance criteria

- ARAP behaves correctly on identity/translation/constraint tests.
- The fixture mesh solves deterministically without NaN.
- Inverted/collapsed triangles are detected and returned.
- No MLS, field, editor, or export code is introduced.

## Out of scope / do not change

- Do not implement MLS or fallback selection (task 10).
- Do not implement the deformation field/point location (task 11).
- Do not implement preview/export or UI.
- Do not change mesh generation to make the solver look better; report instead.
- Do not edit the fixture or planning artifacts.

## Stop conditions

- The sparse solve does not converge or produces NaN on the fixture → stop and report the
  mesh/constraints and measured residuals.
- Hard pins cannot be satisfied within the documented tolerance → report the residual; do not
  loosen the contract silently.
- The uniform-weight ARAP result is visibly unusable on the fixture → report evidence; the M2
  review decides whether to tune weights or switch defaults.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include residuals, iteration counts, solve time, and inversion
behavior.
