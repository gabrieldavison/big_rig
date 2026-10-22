# 02 — Prepared ARAP solver and ARAP default

Batch A · Depends on: — · Blocks: 03, 04, 05.

## Goal

Make ARAP cheap enough to run every frame by splitting it into:

1. a **prepare** phase (once per mesh/pin-set change): edge list, component freezing, reduced
   Laplacian, free-index mapping;
2. a **step** phase (per frame): one local/global iteration with an optional warm start.

Also make `arap` the stored default solver while keeping `mls` fully selectable and the existing
`fallback: 'mls'` policy unchanged.

Behaviour of `solveArap` must not change.

---

## Read first

- [../plan.md](../plan.md) §3.2 (solver session contract), §5.1 (validation).
- [../investigation.md](../investigation.md) §3.2 (current solver path), §3.5 (Photopea ARAP).
- `packages/core/src/solvers/arap.ts` (all of it).
- `packages/core/src/solvers/types.ts`, `packages/core/src/solvers/sparse.ts`.
- `packages/core/src/solvers/index.ts` (registry, `arapFailure`, `fallbackToMls`, `solveWithFallback`).
- `packages/core/src/rig/types.ts` (`SolverOptions`, `DEFAULT_SOLVER_OPTIONS`, `resolveSolverOptions`).
- `packages/core/test/solvers/arap.test.ts`, `packages/core/test/solvers/registry.test.ts`.
- `packages/core/test/solvers/mls.test.ts` (must not change).
- `packages/core/bench/m2.bench.ts`.

---

## Confirmed context

- `solveArap` currently rebuilds everything per call:
  `buildConstraints` → `buildUniformEdgeList` → `buildAdjacency` → `freezeUnconstrainedComponents` →
  `computeDegrees` → `buildFreeIndex` → `buildReducedMatrix` → per iteration
  `computeTriangleRotations` / `computeEdgeTargets` / `assembleRightHandSide` / `conjugateGradient` /
  position update / hard-target write.
- `conjugateGradient(matrix, rhs, { initial, tolerance, maxIterations })` already accepts a warm start
  and a relative tolerance; `solveArap` currently passes only `initial`.
- `buildConstraints` validates pins and emits `arap-conflicting-hard-pins`.
- `freezeUnconstrainedComponents` turns every component with no hard/soft pin into Dirichlet rest
  constraints by mutating `isHard` and `hardTarget`.
- Hard pins are eliminated from the reduced system; soft pins add `strength * max(1, degree)` to the
  diagonal and a matching RHS term.
- `DEFAULT_SOLVER_OPTIONS` is currently `type: 'mls'`.
- Registry fallback: non-finite ARAP always falls back with `fallback: 'mls'`; inverted ARAP falls
  back only with `inversionPolicy: 'fallback'`; every substitution emits `solver-fallback-mls`.

---

## Contract

### 1. Prepared object

Export from `arap.ts` (and therefore from the core index):

```ts
export interface ArapPrepared {
  readonly restMesh: MeshData;
  readonly edges: readonly UniformEdge[];
  readonly degrees: Int32Array;
  readonly isHard: Uint8Array;          // includes frozen components
  readonly frozenTarget: Float64Array;  // rest x,y for frozen vertices
  readonly freeIndex: Int32Array;
  readonly freeVertices: readonly number[];
  readonly matrix: SparseMatrix;        // reduced system, built once
}

export interface ArapStepOptions {
  /** Previous solved positions (x,y per vertex). Omit to start from rest. */
  previous?: Float64Array;
  /** Relative CG tolerance for this step. Defaults to the existing solver tolerance. */
  cgTolerance?: number;
}

export function prepareArap(
  restMesh: MeshData,
  pins: readonly Pin[],
  options: SolverOptions,
): ArapPrepared;

export function stepArap(
  prepared: ArapPrepared,
  pins: readonly Pin[],
  options: SolverOptions,
  step?: ArapStepOptions,
): SolveResult;
```

The prepared object is immutable after construction.

### 2. Step semantics

`stepArap` performs exactly **one** local/global iteration:

1. Validate pins and build per-call targets:
   - `hardTarget` = pin target for pin vertices, `frozenTarget` for frozen vertices;
   - `softTarget`/`softStrength` from contributing soft pins;
   - keep the existing conflict warning and validation behaviour.
2. Initial positions:
   - `previous` omitted → start from rest. Do **not** pre-write hard targets (this preserves the
     current exact-translation property of the first iteration).
   - `previous` supplied → start from a copy of `previous`, which is expected to have hard vertices
     already at their previous targets. The caller must only pass `previous` when the pin set is
     unchanged.
3. Local step: `computeTriangleRotations`, `computeEdgeTargets` (unchanged).
4. Global step: `assembleRightHandSide`, `conjugateGradient(matrix, rhs, { initial, tolerance:
   cgTolerance })`, write free positions.
5. Write hard targets into the result.
6. Report `iterations: 1`, `converged` based on `maxChange <= options.tolerance`,
   `invertedTriangles`, and the existing linear-solve/inversion/non-finite warnings.

`stepArap` must not emit the "reached the N-iteration cap" warning; that belongs to `solveArap`.

### 3. `solveArap` unchanged

- `solveArap(input)` becomes `prepareArap(...)` followed by repeated `stepArap(..., { previous })`
  until `maxIterations` or convergence.
- Numeric output, `iterations`, `converged`, `invertedTriangles`, and warnings must match the
  pre-change implementation for the same input and options.
- Record a pre-change hash of `positions` + `iterations` + `converged` on the fixture with two pins
  and assert it after the refactor.

### 4. Fallback helper

Extract the registry fallback policy into a reusable helper without changing behaviour:

```ts
export function applyArapFallback(
  input: SolveInput,
  result: SolveResult,
  options: ResolvedSolverOptions,
): SolveResult;
```

`solveWithFallback` and the session (task 03) both use it. Non-finite always falls back with
`fallback: 'mls'`; inversion only with `inversionPolicy: 'fallback'`; warning text/code unchanged.

### 5. Default solver

- `DEFAULT_SOLVER_OPTIONS.type = 'arap'`; every other field unchanged.
- `mls` remains selectable through `SolverOptions.type` and the registry.
- Do not change `SolverOptions` shape (no new persisted field). CG tolerance is an argument, not an
  option.

---

## Validation

Add to `packages/core/test/solvers/arap.test.ts`:

1. `prepareArap` + N × `stepArap` equals `solveArap` for the fixture at 2 pins and 10 iterations.
2. Prepared reuse: two identical steps give identical results; prepared state is not mutated
   (compare a structural snapshot before/after).
3. Warm start: with `previous` from a solved pose, one step moves positions less than one step from
   rest and stays finite.
4. Inversion/finite reporting unchanged on a hostile pose.
5. Component freezing unchanged (a detached component with no pins stays at rest).

Update `registry.test.ts` and any default assertion:

- `resolveSolverOptions({})` reports `type: 'arap'`;
- MLS selection and fallback tests still pass;
- `applyArapFallback` produces byte-identical results to the old `solveWithFallback` on the existing
  fallback cases.

Grep the repo for default-solver assertions (`type: 'mls'`, `status-solver-type` in core) and update
only those that are about defaults, not about explicitly selected or stored MLS rigs.

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/solvers packages/core/test/session
npm test
npm run bench
```

---

## Acceptance criteria

- `prepareArap` / `stepArap` exist and are exported; `solveArap` output is unchanged.
- One step performs exactly one local/global iteration and accepts a warm start and CG tolerance.
- The prepared object contains no pin positions and is safe to reuse.
- `DEFAULT_SOLVER_OPTIONS.type` is `'arap'`; `mls` still selectable; fallback policy unchanged.
- No session cache, editor, schema, field-grid, or docs changes.

## Out of scope / do not change

- Do not implement the session cache or interactive/commit routing (task 03).
- Do not change `SolverOptions`, the rig schema, or `resolveSolverOptions` beyond the default type.
- Do not change MLS, the deformation field, reconstruction, or export.
- Do not change the mesh generator (task 01).
- Do not change the committed fixtures' pose.

## Stop conditions

- The refactored `solveArap` cannot reproduce the pre-change hash → stop and report the diff
  (positions, iterations, warnings).
- A single step is not O(triangles) or prepare dominates the frame budget → report timings; do not
  hide it.
- Fallback outputs differ from the current registry → stop and report the case.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include prepare time, step time, the `solveArap` hash result, and the fixture pose used for the
equivalence test.
