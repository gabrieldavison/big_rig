# 03 — Session and deformation field: one ARAP path, no outside-MLS mode

Batch A · Depends on: 02 · Blocks: 04, 06.

## Goal

Heal the module graph after the MLS/registry deletion and remove the field-level MLS mode:

1. `RigSession.solve()` always runs ARAP (prepared step for interactive frames, full solve for
   commits) and never calls a registry or a fallback policy.
2. The deformation field loses `outside`, `mlsPins`, `OutsideFallback`, and
   `resolveOutsideFallback`; points outside the mesh always take the existing nearest-point path.
3. `RigSession` loses `_outside` and the `mlsPins` plumbing; `LoadRigOptions.field` goes away.

Option-shape changes are task 04. This task must leave `SolverOptions` untouched so the package
typechecks again at the end.

---

## Read first

- [../plan.md](../plan.md) §3.4 (field contract), §3.6 (session policy).
- [../investigation.md](../investigation.md) §3.3 (outside-MLS is unused in production).
- `packages/core/src/session/session.ts:30-80` (imports), `:180-200` (solve docs), `:238-250`
  (`mlsPins` docs), `:330-375` (`_outside`, constructor state), `:660-710` (`solve`), `:740-775`
  (`addPinAtCurrent` field rebuilds), `:870-895` (`createSessionFromParsed`).
- `packages/core/src/session/field.ts:1-100` (options + `DeformationField`), `:140-230`
  (`resolveOutsideFallback`, MLS transform, `mapPoint`), `:250-270` (returned object).
- `packages/core/src/rig/load.ts:40-52` (`LoadRigOptions.field`), `:240-260` (session init).
- `packages/core/test/session/field.test.ts:246` (`sessionFrom` helper), `:519-580`, `:612-667`,
  `:730-790`, `:826`.
- `packages/core/test/session/interactive.test.ts:1-30` (imports), `:192-215` (option helpers),
  `:517-645` (MLS/fallback describes).
- `packages/core/test/session/influence-region.test.ts:100-110,195-205`.

## Confirmed context

- `RigSession.solve()` currently branches on `this._solver.type === 'arap'`; the `else` branch builds
  a registry and calls `solveWithFallback`. With `type: 'mls'` still allowed by
  `resolveSolverOptions`, this branch would otherwise run ARAP silently — remove it, do not keep it.
- `applyArapFallback` is called at `session.ts:685`; with no fallback policy left the result is
  returned unchanged, so the call is removed rather than inlined.
- The non-interactive path calls the bare `solveArap` binding. Change it to `arapSolver.solve(input)`
  so the session has one ARAP entry point and task 06 can spy a thrown `SolveError` at that
  boundary. The interactive path keeps `stepArap(prepared, …)`.
- `createDeformationField` is called at `session.ts:698-703`, `:752-757`, `:766-771`, each passing
  `outside` and `mlsPins`.
- `resolveOutsideFallback` is called at `session.ts:880` and `field.ts:175`; `OutsideFallback` is a
  public type re-exported from `session/index.ts` via `export *`.
- `createDeformationField`'s doc comment currently says non-finite positions are passed through and
  reported by the registry — that wording is obsolete after task 01 and must change here.
- After this task core compiles again (options still contain `type`/`fallback`/`inversionPolicy`).

## Contract

### `packages/core/src/session/field.ts`

```ts
export interface DeformationFieldOptions {
  /** Prebuilt rest-mesh triangle grid. When omitted, one is built from `restMesh`. */
  restGrid?: TriangleGrid;
}

export interface DeformationField {
  readonly restMesh: MeshData;
  readonly positions: Float64Array;
  readonly isIdentity: boolean;
  transformPoint(x: number, y: number): Vec2;
  transformPoints(points: Float64Array): Float64Array;
  inverseTransformPoint(x: number, y: number): Vec2 | null;
}
```

- Delete `OutsideFallback`, `resolveOutsideFallback`, the `outside`/`mlsPins` option fields, the
  `outside` field in the returned object, the `createMlsPointTransform` import, the
  `mlsTransform` construction, and the `if (mlsTransform !== null)` branch.
- `mapPoint` order becomes: identity → non-finite passthrough → locate triangle → nearest point →
  identity fallback for empty/degenerate meshes.
- Update the module and function doc comments (nearest mapping is the only outside behaviour; remove
  the "registry reports non-finite" sentence).

### `packages/core/src/session/session.ts`

- Imports: drop `applyArapFallback`, `createSolver`, `resolveOutsideFallback`, `OutsideFallback`;
  add `arapSolver` to the `../solvers/index.js` import list. Keep `stepArap`, `solveArap` types as
  needed (`solveArap` may stay for typing/other uses — remove it only if unused).
- `solve()` becomes:

```ts
let result: SolveResult;
if (interactive) {
  const prepared = this.ensurePrepared();
  result = stepArap(prepared, this._pins, this._solver, {
    previous: this._lastPositions ?? undefined,
    cgTolerance: prepared.region.active
      ? INTERACTIVE_REGION_CG_TOLERANCE
      : INTERACTIVE_CG_TOLERANCE,
  });
} else {
  result = arapSolver.solve(input);
}
```

- Delete `_outside`, the `outside` entry from the constructor state type/assignment, the three
  `outside`/`mlsPins` arguments to `createDeformationField`, and the `resolveOutsideFallback` call in
  `createSessionFromParsed`.
- Update the `solve()` and `addPinAtCurrent` doc comments that mention `mlsPins` or the ARAP → MLS
  fallback.
- If `SessionInitOptions` exposes an `outside`/`field` option, remove it; otherwise leave it.

### `packages/core/src/rig/load.ts`

- Remove `field?: DeformationFieldOptions` from `LoadRigOptions` and the `field: options.field`
  pass-through in the session init object; drop the now-unused import.

## Tests

### `packages/core/test/session/field.test.ts`

- Delete: "evaluates the MLS outside fallback from pins, finitely on the fixture" (`:540`), "uses
  the MLS solver when configured" (`:658`), "adds a pin at a posed click for the default MLS solver
  too" (`:730`), and the `outside` half of "validates positions length and outside options"
  (`:612`) — keep the positions-length assertions and rename the test accordingly.
- Keep the nearest-fallback test (`:519`) and add: a field built without options still maps an
  outside point to the nearest triangle (no `outside` property on the returned field).
- Update the `sessionFrom` helper (`:246`) only for the removed field options; leave solver-option
  fields for task 04.

### `packages/core/test/session/interactive.test.ts`

- Delete `describe('MLS session routing')` (`:517-540`) and
  `describe('session fallback warnings')` (`:542-645`), including the `solveMls` import.
- Re-add two of those behaviours as ARAP-only tests:
  1. Folded commit keeps the ARAP result, surfaces `arap-inverted-triangles`, and interactive frames
     do not accumulate warnings (the assertions from `:579-620` minus the fallback expectation).
  2. The fixture review pose under default options returns the raw `solveArap` positions and has no
     `solver-fallback-mls` expectation (the assertions from `:621-645` minus fallback fields).

### `packages/core/test/session/influence-region.test.ts`

- Drop `fallback: 'none'` from the two option literals (`:105`, `:200`).

### New: non-finite propagation

Add to `packages/core/test/session/interactive.test.ts` (or a new
`packages/core/test/session/solve-error.test.ts`): spy `arapSolver.solve` to throw a `SolveError`
and assert `session.solve()` propagates it unchanged; interactive mode keeps using `stepArap` (no
spy assertion needed). Restore the spy in `finally`.

## Validation

```bash
npm run typecheck --workspace @big-rig/core
npx vitest run packages/core/test/session
rg -n "mls|MLS|OutsideFallback|resolveOutsideFallback|outside:|mlsPins" packages/core/src/session packages/core/src/rig/load.ts
```

Expected: typecheck exit 0; session tests green except any test owned by task 04/06 (report them);
no MLS/outside references in the touched files. Do not run the full workspace typecheck yet — the
editor/runtime still read `solver.type`, which task 04 removes.

## Acceptance criteria

- `RigSession.solve()` has exactly two branches: interactive ARAP step and full ARAP solve.
- The field exposes no outside-MLS surface and maps outside points to the nearest triangle.
- Non-finite step/solve errors propagate out of `RigSession.solve()`.
- No `_outside`, `mlsPins`, registry, or fallback references remain in `session/` or `rig/load.ts`.

## Out of scope / do not change

- Do not touch `rig/types.ts`, `rig/schema.ts`, `rig/serialize.ts`, `session/immutable.ts` (task 04).
- Do not change prepared-system invalidation, warning merge policy, pin insertion, or the identity
  fast path.
- Do not change `arap.ts`, `influence.ts`, `sparse.ts`, or `errors.ts`.
- Do not edit tests owned by task 06 (`pins`, `rebuild`, `roundtrip`, `validation`, `arap-region`,
  `bench`) beyond what is listed here.

## Stop conditions

- Removing the `else` branch changes any ARAP position output → stop and report.
- A session test depends on `session.solver.type` to select behaviour (rather than to assert a
  stored value) → stop and report; it must be rewritten, not preserved.
- `createDeformationField` callers outside `session/session.ts` pass `outside`/`mlsPins` → stop and
  report the caller.
- The non-finite spy test cannot intercept because the session does not call `arapSolver.solve` →
  report before changing the call shape.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
List every remaining file that references `solver.type`, `fallback`, `inversionPolicy`, or
`outside`, so task 04 can be executed without re-discovery.
