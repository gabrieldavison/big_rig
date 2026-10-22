# 03 — ARAP region solve with a smooth falloff band

Batch B · Depends on: 02 · Blocks: 04, 05.

## Goal

Make the default solver local: a pin drag solves only the union of the posed pins' influence
regions. Vertices outside the region are frozen at rest; a band at the region edge ramps a soft
"return to rest" constraint so there is no crease. Prepared-system caching, interactive/commit
routing, and determinism from feature 003 must survive unchanged.

---

## Read first

- [../plan.md](../plan.md) §3.2 (region + band contract), §5.1, §6.
- [../investigation.md](../investigation.md) §3.2 (influence spread), §3.3, §6 A1–A3, §7.
- `packages/core/src/solvers/arap.ts` (all of it; especially `buildConstraints`,
  `freezeUnconstrainedComponents`, `buildReducedMatrix`, `assembleRightHandSide`, `prepareArap`,
  `runArapStep`, `stepArap`, `pinSetKey`).
- `packages/core/src/solvers/influence.ts` (task 02 output), `packages/core/src/solvers/index.ts`.
- `packages/core/src/session/session.ts` (`solve`, `hasPosedPins`, `prepareKey`/`preparedKey`,
  `ensurePrepared`, `getRestGrid`, `invalidateSolveState`).
- `packages/core/test/solvers/arap.test.ts`, `packages/core/test/session/interactive.test.ts`,
  `packages/core/test/session/rebuild.test.ts`.
- `md/features/003_cage_and_interactive_arap/tasks/03-session-interactive-solve.md` (the cache and
  routing contract this task must not regress).

---

## Confirmed context

- `prepareArap(restMesh, pins, options)` builds `constraints = buildConstraints(vertexCount, pins)`,
  snapshots `pinIsHard`, runs `freezeUnconstrainedComponents`, then builds `freeIndex` and the
  reduced matrix from `constraints.softStrength`, and stores rest positions for hard vertices that
  are **not** pin-hard in `frozenTarget`.
- `runArapStep` rebuilds pin constraints per call, then re-applies `prepared.isHard` /
  `prepared.frozenTarget` for non-pin hard vertices (the frozen-component mechanism).
- Soft constraints are baked into the prepared matrix (`strength * max(1, degree)` diagonal) and
  contribute `softTarget * scale` to the right-hand side per step, so any region band strength must
  live in the prepared object and be merged into the per-step constraints.
- `ArapPrepared` exposes `pinSetKey`; `stepArap` throws `RangeError` when the supplied pin set differs
  from the prepared one. The fingerprint currently covers `meshVertex`, `fixed`, and `strength`.
- Session `preparedKey()` covers mesh identity + `JSON.stringify(solver options)` + per-pin
  `meshVertex:fixed:strength`; pin positions are excluded.
- `RigSession.solve` uses `hasPosedPins()` to skip the interactive path when nothing is posed, and
  stores `result.positions` for the next warm start.
- 003 measurements (outer cage, fixed anchor + one dragged pin): ARAP influence falls from ~98% at
  <5u to 6–11% beyond 40u; ARAP inverts around a 10-unit drag on this cage.
- Region coverage of the fixture at the auto radius (12u): 47 of 359 vertices (13.1%).

---

## Contract

### 1. Region definition (deterministic, position-independent where it matters)

In `prepareArap`:

- `radius = resolveInfluenceRadius(options, restMesh)`; `inner = influenceBandInnerRadius(radius)`.
- **Owners** = pins with `strength > 0`, `fixed === false`, and `position ≠ rest` (exact comparison).
  These are the *posed* pins. `fixed` pins are hard constraints but do not own regions.
- If there are no posed pins, the region is **inactive** and behaviour is exactly as before this
  task (no freezing beyond the existing component logic).
- Otherwise, for each vertex compute `d = min over owners of ‖rest_vertex − owner.rest‖`
  (Euclidean viewBox units):
  - `d > radius` → **hard frozen at rest** (`isHard = 1`, target = the vertex rest position);
  - `inner < d ≤ radius` → **band**: soft constraint toward rest with
    `strength = smoothstep((d − inner) / (radius − inner))`, `smoothstep(t) = t²(3 − 2t)`, so it is
    0 at `inner` and 1 at `radius`;
  - `d ≤ inner` → free.
- Pin constraints always take precedence: a pin vertex is hard with its pin target regardless of the
  band. Do not overwrite pin targets with rest or band targets, and do not double-add a soft strength
  for a vertex that already has one from a soft pin.
- Apply the region **before** `freezeUnconstrainedComponents` so the component logic sees the new
  constraints, and after snapshotting `pinIsHard` so the existing `frozenTarget` path stores rest for
  region-frozen vertices.
- Expose the region on the prepared object for tests/diagnostics:

```ts
export interface ArapInfluenceRegion {
  readonly radius: number;
  readonly bandInnerRadius: number;
  readonly ownerVertices: readonly number[]; // posed pin mesh vertices, input order
  readonly freeVertexCount: number;
  readonly bandVertexCount: number;
  readonly frozenVertexCount: number;
  readonly active: boolean;
}
```

`ArapPrepared` gains `readonly region: ArapInfluenceRegion` plus the internal band arrays needed to
merge constraints per step (not public API; keep them out of the interface if they would leak, e.g.
expose via a frozen internal field and document that the prepared object is opaque).

### 2. Prepared key and invalidation

- `pinSetKey` must include posed-ness (`:1`/`:0`) so `stepArap` throws if a caller changes which pins
  are posed between prepare and step (a position-only move inside the same posed-ness is still valid,
  which is the whole point of the cache).
- Session `preparedKey()` must include posed-ness in the per-pin component. The radius needs no
  separate entry: the mesh identity and resolved solver options (including `'auto'` vs an explicit
  value) are already keyed, and the absolute radius is derived from those.
- Position-only drags must still reuse the prepared system (no re-prepare per frame). A pin moved
  exactly back to rest flips posed-ness and may rebuild once; that must be tested and must still
  produce the identity pose.
- `ArapPrepared` remains immutable/frozen; `prepareArap` must not mutate its inputs.

### 3. Session wiring

- Add a read-only resolved radius to the session (used by the editor diagnostics in task 05 and by
  the field in task 04):

```ts
/** Resolved influence radius in viewBox units for the current mesh and solver options. */
readonly influenceRadius: number;
```

  Compute it from `_mesh` + `_solver` on demand (cheap) or cache it alongside `_restGrid`; it must
  update after `rebuildMesh`, `restore`, and `setSolverOptions`.
- Pass the resolved radius through to `createDeformationField` **only** if task 04 needs it; in this
  task the field must keep its current semantics (do not change the outside-MLS fallback here).
- Do not change warning merging, `_lastPositions`, `_restGrid`, or the interactive/commit split.

### 4. Commit and interactive consistency

- Both paths must produce the same region: commit solves from rest, interactive steps warm-start from
  the previous positions; frozen region vertices are always written back at rest, so the two paths
  cannot disagree outside the region.
- Repeated commits remain byte-identical.

---

## Validation

1. **Locality (hard number):** fixture outer mesh, fixed anchor + one movable pin; drag 20 units.
   Assert every vertex with `d > radius` has displacement exactly `0` (bitwise) after a commit, and
   that the far-field (>40u) mean displacement drops from the recorded ARAP 6–11% to 0.
2. **Band continuity:** compute per-edge displacement differences across the band; assert the maximum
   jump across the band boundary stays below a documented bound (record the measured value and choose
   the bound from it, not the other way round). Compare against a hard-freeze variant numerically if
   useful, without shipping it.
3. **Posed-pin preservation:** pose pin A (movable) and commit; then drag pin B. Assert A's mesh vertex
   sits exactly at A's target and that vertices inside A's region keep their displaced positions
   (within the commit tolerance), i.e. the union of regions is active.
4. **Region inactive:** with every pin at rest (or only fixed pins), the prepared region reports
   `active: false` and the solve is the identity/rest result as today.
5. **Cache behaviour:** `_prepared` is reused across position-only `setPinPosition` drags (no new
   prepare; assert via the private fields as the existing 003 tests do); adding/removing/fixing a pin,
   changing strength, mesh rebuild, `setSolverOptions`, and `restore` invalidate it; moving a pin back
   to rest rebuilds once and yields the exact rest pose.
6. **Fingerprint:** `stepArap` throws `RangeError` when posed-ness changes without a re-prepare, in
   addition to the existing meshVertex/fixed/strength cases.
7. **Determinism:** two commits with unchanged state are byte-identical; interactive steps converge
   toward the commit within the 003 settle bound (≤ 0.5 units on the review pose).
8. **Performance:** record prepare and step times for the restricted vs unrestricted system; the
   interactive frame must not exceed the 003 measurement plus noise and must stay within 33 ms with
   the field build.

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/solvers packages/core/test/session
npm test
npm run bench
```

---

## Acceptance criteria

- Region-restricted ARAP solve with the documented band, exposed on `ArapPrepared` and covered by
  tests proving bitwise zero motion outside the radius.
- Posed pins keep their deformation; the region is the union of their regions.
- Prepared-system reuse/invalidation and pin-set fingerprinting remain correct, extended for
  posed-ness.
- Session exposes the resolved radius; behaviour outside the region is exactly identity.
- No mesh, MLS, field-semantics (beyond an optional radius pass-through), editor, schema, or docs
  changes.

## Out of scope / do not change

- Do not change MLS (task 04), the outside-MLS field fallback (task 04), or the mesh generator.
- Do not add a UI control/readout (task 05), benches/baselines/docs (task 05).
- Do not change `strength` semantics, pin insertion, pin validation, or warnings beyond those caused
  by region freezing.
- Do not change the default solver type, cage, `targetEdgeLength`, or the inversion policy from task 01.
- Do not introduce hard-freeze-only behaviour as a shipped option.

## Stop conditions

- A posed-pin region union cannot be keyed deterministically without including pin positions → stop
  and report the failure mode instead of adding positions to the key.
- Bitwise-zero outside the region is unachievable without changing the solver's global assembly → stop
  and report the measured residual and where it comes from.
- The band produces a visible/quantified crease above the documented bound → report the measurement;
  do not silently widen the radius or remove the band.
- The prepared system cannot be reused across position-only drags → stop and report the drift.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the resolved radius, region counts (free/band/frozen), the far-field displacement before and
after, the measured band-continuity bound, posed-pin preservation results, prepare/step/frame timings,
and the interactive-vs-commit max vertex delta.
