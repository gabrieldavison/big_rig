# 03 — Session cache, interactive/commit solve routing, invalidation

Batch B · Depends on: 02 · Blocks: 04, 05.

## Goal

Make the editor's per-frame drag path use the prepared ARAP solver from task 02 without rebuilding
it, while keeping the commit/export path a full solve from the immutable rest mesh.

This task owns the cache, the cache key, the invalidation split, warm-start bookkeeping, and the
rest-field-grid cache. It does not touch the editor UI.

---

## Read first

- [../plan.md](../plan.md) §3.2 (solver session), §3.3 (editor contract), §5.1 (validation).
- [../investigation.md](../investigation.md) §3.2, §3.4, §7 (determinism/settle risks).
- `packages/core/src/session/session.ts` (all of it, especially `solve`, `getDeformationField`,
  `invalidateField`, pin mutators, `rebuildMesh`, `setSolverOptions`, `snapshot`, `restore`).
- `packages/core/src/session/field.ts` (`DeformationFieldOptions`, `createDeformationField`).
- `packages/core/src/mesh/pointLocation.ts` (`createTriangleGrid`, `TriangleGrid`).
- `packages/core/src/solvers/arap.ts` (task 02 output: `prepareArap`, `stepArap`, `solveArap`).
- `packages/core/src/solvers/index.ts` (`applyArapFallback`).
- `packages/core/test/session/*.test.ts`, `packages/core/bench/m2.bench.ts`.

---

## Confirmed context

- `RigSession.solve()` currently creates a solver registry, solves from scratch, and calls
  `createDeformationField` every time; `_field` is only a cache of the resulting field.
- `invalidateField()` only clears `_field`; every pin mutation calls it.
- `_mesh` is a frozen object replaced on `addPin`, `rebuildMesh`, and `restore`, so reference
  equality is a reliable mesh identity.
- `_solver` is a frozen resolved-options object replaced by `setSolverOptions`.
- `snapshot()`/`restore()` clone mesh and pins; `restore` replaces `_mesh`, `_pins`, `_solver`.
- `createDeformationField(restMesh, positions, { outside, mlsPins })` builds a rest triangle grid on
  every call.
- `mergeWarnings` deduplicates by code/message, but inversion/non-finite messages vary per pose.

---

## Contract

### 1. Public solve signature

Add an optional options argument; existing callers are unchanged.

```ts
export interface SolveOptions {
  /** One warm-started ARAP step for interactive drag frames. Defaults to a full solve. */
  interactive?: boolean;
}

solve(options?: SolveOptions): DeformationField;
```

- `solve()` / `solve({ interactive: false })`: full solve from rest, as today.
- `solve({ interactive: true })`: one prepared ARAP step from the previous solved positions.

### 2. Cache state

Add private fields:

```ts
private _prepared: ArapPrepared | null;
private _preparedKey: string | null;
private _lastPositions: Float64Array | null;
private _restGrid: { mesh: MeshData; grid: TriangleGrid } | null;
```

`_preparedKey` is a deterministic string built from:

- the current `_mesh` **reference** (a fresh object per mesh revision; do not stringify the mesh);
- the resolved solver options;
- the **pin set** in input order: `${meshVertex}:${fixed ? 1 : 0}:${strength}` per pin.

Pin **positions** are not part of the key. They are inputs to the step.

### 3. Solve routing

For `solver.type === 'arap'`:

1. Build the key. If it differs from `_preparedKey`, call `prepareArap(this._mesh, this._pins,
   this._solver)` and store it.
2. `interactive: true`:
   - `previous = this._lastPositions ?? undefined`;
   - call `stepArap(prepared, this._pins, this._solver, { previous, cgTolerance: INTERACTIVE_CG_TOLERANCE })`
     with `INTERACTIVE_CG_TOLERANCE = 1e-3` (exported internal constant is fine);
   - exactly one local/global iteration.
3. `interactive: false`:
   - call the full `maxIterations` path (reuse `solveArap` or loop `stepArap` from rest);
   - never seed from `_lastPositions`.
4. Apply `applyArapFallback(input, result, resolvedOptions)` so the ARAP → MLS policy is identical
   to the registry.
5. Store `result.positions` in `_lastPositions`.
6. Build the field with the cached rest grid:
   `createDeformationField(this._mesh, result.positions, { outside: this._outside, mlsPins: this._pins, restGrid })`.
   Rebuild `_restGrid` only when `_mesh` changed.

For `solver.type === 'mls'`: keep the current registry path and do not create a prepared session.
Still update `_lastPositions` if convenient, but MLS does not use it.

### 4. Warning policy

- Commit solves merge warnings into `_warnings` exactly as today.
- Interactive steps do **not** append per-step warnings to `_warnings`; they are ephemeral. The
  commit solve on pointer-up refreshes the visible warnings. Do not let a drag accumulate one warning
  per frame.

### 5. Invalidation split

Replace the single `invalidateField()` with two private methods:

```ts
private invalidateFieldOnly(): void;   // clears _field
private invalidateSolveState(): void;  // clears _field, _prepared, _preparedKey, _lastPositions
```

Call sites:

| Method | Invalidation |
|---|---|
| `setPinPosition` | field only |
| `setPins` | field only |
| `resetPose` | field only |
| `addPin` | solve state (mesh changes) |
| `deletePin` | solve state |
| `updatePin` | solve state (conservative; includes rename-only) |
| `setPinFixed` | solve state |
| `rebuildMesh` | solve state |
| `setSolverOptions` | solve state |
| `restore` | solve state |

`_restGrid` is cleared whenever `_mesh` changes (`addPin`, `rebuildMesh`, `restore`); it may be
cleared by `invalidateSolveState` as well, but reference-keying is sufficient.

### 6. Determinism and snapshots

- Two consecutive `solve()` calls with unchanged state return identical fields.
- `solve()` after any number of interactive steps returns the same full-solve result as before the
  drag, because it starts from rest.
- `snapshot()` does not serialise prepared/warm-start state.
- `restore()` clears the prepared session and warm state.

### 7. Field grid option

Add to `DeformationFieldOptions`:

```ts
/** Prebuilt rest-mesh triangle grid. When omitted, one is built from `restMesh`. */
restGrid?: TriangleGrid;
```

`createDeformationField` uses `options.restGrid ?? createTriangleGrid(restMesh)`. Field semantics and
the deferred deformed-grid behaviour are unchanged.

---

## Validation

Add to `packages/core/test/session/`:

1. **Commit determinism:** two `solve()` calls on the fixture pose are byte-identical.
2. **Interactive step:** `solve({ interactive: true })` is finite, reports one iteration, and moves
   positions by a bounded amount from the previous solve.
3. **Convergence:** repeating `solve({ interactive: true })` converges toward the full `solve()`
   result; the max vertex difference is recorded and asserted below a documented bound.
4. **Invalidation:**
   - changing a pin position keeps the result correct (no stale positions);
   - changing strength, fixed, adding/deleting a pin, changing solver options, rebuilding the mesh,
     and `restore` all produce the expected fresh results;
   - `resetPose` returns to the exact rest field.
5. **MLS unchanged:** selecting `mls` reproduces the pre-change results and never uses prepared ARAP.
6. **Fallback:** an inverting ARAP pose still emits `solver-fallback-mls` on commit and returns the
   MLS field; interactive steps do not accumulate warnings.
7. **Field grid:** passing a `restGrid` produces the same field as omitting it.

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/session packages/core/test/solvers
npm test
```

---

## Acceptance criteria

- The session holds one prepared ARAP object and reuses it across position-only drag frames.
- Interactive solves perform one step; commit solves perform the full iteration count from rest.
- Pin-set/mesh/solver changes invalidate the prepared object; position-only changes do not.
- Commit solves remain deterministic and byte-identical to the pre-change results.
- The rest field grid is built once per mesh revision.
- No editor, schema, mesh-generator, or docs changes.

## Out of scope / do not change

- Do not change `apps/editor/**` (task 04).
- Do not change the rig schema or persisted solver options.
- Do not change `createDeformationField` semantics beyond the optional `restGrid`.
- Do not change MLS, reconstruction, or export.
- Do not change the mesh generator (task 01).

## Stop conditions

- A prepared object cannot be reused safely across position-only moves without observable drift →
  stop and report the drift.
- Interactive and commit solves disagree by more than a small bounded delta on the fixture → report
  the measured delta and do not hide it.
- Commit determinism regresses → stop.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include interactive step time, commit time, prepared-key invalidation cases, and the measured
interactive-vs-commit max vertex delta.
