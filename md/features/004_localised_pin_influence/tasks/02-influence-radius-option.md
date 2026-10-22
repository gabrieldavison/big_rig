# 02 — `influenceRadius` option: resolution, schema, persistence

Batch B · Depends on: 01 · Blocks: 03, 04.

## Goal

Introduce the single source of truth for locality: a solver option `influenceRadius` that is either
an explicit viewBox length or `'auto'`, resolved against the rest mesh's cage density. Persist it
additively and default it for existing rigs. **No solver behaviour changes in this task.**

---

## Read first

- [../plan.md](../plan.md) §3.2 (radius resolution), §5.1.
- [../investigation.md](../investigation.md) §3.5 (coverage numbers), §4.4 (no UI control), §5.
- `packages/core/src/rig/types.ts` (`SolverOptions`, `ResolvedSolverOptions`,
  `DEFAULT_SOLVER_OPTIONS`, `resolveSolverOptions`).
- `packages/core/src/mesh/generate.ts` (`MeshData.generator.options`, `DEFAULT_MESH_OPTIONS`,
  `INK_CAGE_TARGET_EDGE_LENGTH`).
- `packages/core/src/rig/schema.ts` (`rigSolverSchema`), `packages/core/src/rig/load.ts`
  (`resolvedGeneratorOptions` precedent, the `solver` mapping), `packages/core/src/rig/serialize.ts`
  (solver options block).
- Existing resolution/round-trip tests: `packages/core/test/solvers/registry.test.ts`,
  `packages/core/test/session/pins.test.ts`, `packages/core/test/rig/roundtrip.test.ts`,
  `packages/core/test/rig/validation.test.ts`, `apps/editor/test/editorState.test.ts`.

---

## Confirmed context

- `rigSolverSchema.options` currently requires exactly `maxIterations`, `tolerance`, `weights`,
  `fallback`, `inversionPolicy`; `load.ts` spreads `...document.solver.options` straight into
  `createSessionFromParsed`, so any absent optional field must be defaulted by
  `resolveSolverOptions`.
- `serialize.ts` writes each solver option explicitly from `session.solver`, so a new resolved field
  must be added there or it is silently dropped.
- `resolveSolverOptions` is mesh-independent today; the mesh only reaches the solvers through
  `SolveInput.restMesh`. Auto radius therefore needs a separate resolver that takes the mesh.
- Outer caged meshes record `targetEdgeLength: 3.0`; ink caged meshes record `1.0`. The plan's
  multiplier `4` therefore yields 12u and 4u. Synthetic test meshes construct
  `generator.options` from `DEFAULT_MESH_OPTIONS`.
- Additive optional rig fields are the established pattern (`maxComponents`, `cage`) and do not bump
  `RIG_VERSION`.

---

## Contract

### 1. Option shape

```ts
export interface SolverOptions {
  // …existing fields…
  /** Influence radius in viewBox units, or `'auto'` to derive it from the rest mesh. */
  influenceRadius?: number | 'auto';
}
```

`ResolvedSolverOptions` becomes `Required<SolverOptions>` with `influenceRadius: number | 'auto'`.

### 2. Defaults and validation

- `DEFAULT_SOLVER_OPTIONS.influenceRadius = 'auto'`.
- `resolveSolverOptions`: accepts `'auto'` or a finite `> 0` number; throws `RangeError` otherwise
  (same style as the existing options). Include the field in the returned object.

### 3. Resolution to absolute units

New module `packages/core/src/solvers/influence.ts` (DOM-free, deterministic), exported from
`packages/core/src/solvers/index.ts` and therefore the core index:

```ts
export const INFLUENCE_RADIUS_EDGE_MULTIPLIER = 4;
export const INFLUENCE_FALLOFF_BAND_RATIO = 0.35;
export const DEFAULT_INFLUENCE_RADIUS = 12;

export function resolveInfluenceRadius(
  options: SolverOptions | ResolvedSolverOptions,
  restMesh: MeshData,
): number;

export function influenceBandInnerRadius(radius: number): number; // radius * (1 - BAND_RATIO)
```

- Explicit finite positive `influenceRadius` wins and is returned as-is.
- `'auto'` or absent → `INFLUENCE_RADIUS_EDGE_MULTIPLIER * restMesh.generator.options.targetEdgeLength`
  when that value is finite and positive; otherwise `DEFAULT_INFLUENCE_RADIUS`.
- Never returns a non-finite or non-positive value.
- `influenceBandInnerRadius` throws `RangeError` for a non-positive/non-finite radius.

### 4. Persistence

- `rigSolverSchema.options.influenceRadius` is **optional**:
  `z.union([z.literal('auto'), positiveFiniteNumber]).optional()`.
- `serialize.ts` writes `influenceRadius: session.solver.influenceRadius` (so `'auto'` round-trips
  and explicit values survive).
- `load.ts` keeps spreading stored options; old rigs without the field resolve to `'auto'` through
  `resolveSolverOptions`. No `RIG_VERSION` bump.
- Do not regenerate `fixtures/ink-gesture.rig.json` in this task (its serialized options will gain
  `influenceRadius` the next time it is regenerated; task 05 owns any fixture refresh and must state
  why).

### 5. No behaviour change

`prepareArap`, `stepArap`, `solveArap`, `solveMls`, the field, and the session must behave exactly as
before this task. Only resolution, schema, persistence, and exported constants are added.

---

## Validation

1. **Resolution:** `resolveSolverOptions({})` yields `influenceRadius: 'auto'`;
   `resolveSolverOptions({ influenceRadius: 7.5 })` keeps `7.5`; `0`, `-1`, `NaN`, `Infinity`, and
   non-`'auto'` strings throw `RangeError`.
2. **Absolute radius:** outer fixture mesh (`targetEdgeLength 3.0`) → `12`; ink fixture mesh
   (`1.0`) → `4`; explicit `7.5` on either → `7.5`; a mesh with a non-positive `targetEdgeLength` →
   `DEFAULT_INFLUENCE_RADIUS`.
3. **Band helper:** `influenceBandInnerRadius(12)` → `7.8` (within float tolerance); invalid input
   throws.
4. **Schema:** accepts a document with `influenceRadius: 'auto'` and with a number; rejects `0`,
   negative, `NaN`, and unknown strings with a `mesh`/`solver` field path error; accepts a document
   that omits the field.
5. **Round-trip:** `serializeRig` writes the resolved value; `loadRig` restores it; a rig without the
   field loads with `'auto'`; `session.solver` equals the stored value after load.
6. **No drift:** the full core + editor suites pass unchanged apart from expectations that enumerate
   resolved option objects (update only those).

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/rig packages/core/test/solvers packages/core/test/session
npm test
npm run build
```

---

## Acceptance criteria

- `SolverOptions.influenceRadius` exists, validates, resolves per mesh, and is exported with its
  constants and helper.
- Rigs persist and round-trip the value; rigs without it default to `'auto'`; no version bump.
- `resolveInfluenceRadius` returns 12/4 for the outer/ink fixture meshes and honours explicit values.
- No solver, session, field, mesh, editor, or docs behaviour changes in this task.

## Out of scope / do not change

- Do not use the radius in ARAP (task 03) or MLS (task 04), or pass it through the session/field yet
  beyond what is needed for serialization.
- Do not add a UI control or readout.
- Do not change `targetEdgeLength` defaults, cage defaults, or `DEFAULT_MESH_OPTIONS`.
- Do not regenerate fixtures or edit docs.

## Stop conditions

- `Required<SolverOptions>` changes break compilation somewhere that cannot be updated mechanically
  → stop and report the sites rather than casting.
- Persisting `'auto'` breaks an existing persisted-options consumer (schema, hash, or editor patch
  merge) in a way that needs a product decision → stop and report.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the resolved radii observed for the outer and ink fixture meshes, the schema accept/reject
results, and every resolved-option expectation you had to update.
