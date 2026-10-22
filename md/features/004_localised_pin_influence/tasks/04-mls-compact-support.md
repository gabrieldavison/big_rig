# 04 — MLS compact-support kernel

> **Superseded 2026-10-21 (D8).** The compact-support MLS goal, kernel, solver/field contract, and
> validation below were evaluated and reverted: MLS stays the pre-004 global inverse-distance
> solver/fallback, and only ARAP is local (region + band). The committed ink/MLS demo pose and
> posed SVG stay unchanged. This file is kept for history; see [entry.md](entry.md) D8.

Batch B · Depends on: 02, 03 · Blocks: 05.

## Goal

Selecting MLS must obey the same locality as ARAP: influence is exactly zero beyond the resolved
radius instead of inverse-square decay that reaches the whole artwork. The solver and the
deformation field's outside-mesh MLS fallback must use the same kernel and radius so they cannot
disagree.

---

## Read first

- [../plan.md](../plan.md) §3.2 (MLS contract, band/radius), §5.1, §6.
- [../investigation.md](../investigation.md) §3.2 (MLS far-field measurements), §3.6, §5 decision 7.
- `packages/core/src/solvers/mls.ts` (all of it: `MLS_FALLOFF_EPSILON`, `mlsFalloffWeight`,
  `collectPins`, `createMlsPointTransform`, `solveMls`).
- `packages/core/src/solvers/influence.ts` (task 02 output).
- `packages/core/src/session/field.ts` (`DeformationFieldOptions.mlsPins`, `createMlsPointTransform`
  usage) and `packages/core/src/session/session.ts` (`solve`, `influenceRadius` from task 03).
- `packages/core/test/solvers/mls.test.ts`, `packages/core/test/session/field.test.ts`,
  `packages/core/test/visual/m3-visual.test.ts`.
- `docs/technical-approach.md` (MLS section — behaviour will change; task 05 updates the numbers).

---

## Confirmed context

- `mlsFalloffWeight(distance, epsilon = MLS_FALLOFF_EPSILON)` returns
  `1 / (distance² + epsilon²)`; it is exported and numerically tested.
- `solveMls` and `createMlsPointTransform` both call it per query point per pin, then normalise by
  the total weight, so `strength` cancels for uniform values (documented limitation, unchanged here).
- With no contributing weight the transform/field keeps the point unchanged — the compact kernel
  makes this the normal case beyond the radius rather than an extreme-coordinate edge case.
- The field's `outside: 'mls'` fallback is built from `options.mlsPins` in `createDeformationField`;
  the session passes `mlsPins: this._pins` on every field construction.
- Measured MLS far field on the fixture (fixed anchor + one pin dragged 20/40 units): 54% / 70% of
  the drag beyond 40 units, up to 147% at the worst vertex.

---

## Contract

### 1. Kernel

Replace the inverse-distance kernel with a compact-support cubic:

```ts
/** Compact falloff: 1 at the pin, 0 at and beyond `radius`. */
export function mlsFalloffWeight(distance: number, radius: number): number;
// = (max(0, 1 - distance / radius)) ** 3
```

- `radius` must be finite and `> 0` (throw `RangeError` otherwise); `distance` must be finite and
  `>= 0` (return 0 for infinite distance).
- Keep the export name (call sites and docs refer to it); remove `MLS_FALLOFF_EPSILON` and any
  now-unused epsilon plumbing. Exported constants that become unused must be deleted, not left as
  dead API, unless a test asserts them — then update the test.

### 2. Solver and field

- `solveMls` resolves `radius = resolveInfluenceRadius(input.options, input.restMesh)` and uses the
  compact kernel for every vertex. Beyond `radius` from every contributing pin the mapped point is
  the rest point exactly (no drift from normalisation).
- `createMlsPointTransform(pins, options)` gains a required `radius` argument in
  `DeformationFieldOptions` terms: add
  ```ts
  /** Compact MLS influence radius in viewBox units; defaults to the identity-safe value. */
  influenceRadius?: number;
  ```
  and have `createDeformationField` pass `options.influenceRadius` to
  `createMlsPointTransform` (a documented default is allowed only when the option is omitted; the
  session must always pass the resolved value).
- `RigSession.solve` passes `influenceRadius: this.influenceRadius` (added in task 03) to every
  `createDeformationField` call, including the `addPinAtCurrent` preserved-pose paths.
- Points beyond the radius keep their current behaviour (unchanged point) — that is now the identity,
  which is exactly the desired locality. Do not clamp.

### 3. Unchanged

- `strength` semantics (still normalised/cancelling — documented limitation).
- Pin validation, hard/soft distinction, warnings, determinism, MLS single-pin behaviour inside the
  radius, and `solveMls`'s `SolveResult` shape.

---

## Validation

1. **Kernel unit tests:** `mlsFalloffWeight(0, R) === 1`; monotonically decreasing in `(0, R)`; exactly
   `0` for `distance >= radius`; invalid radius/distance throws/returns 0 as specified.
2. **Solver locality:** fixture outer mesh, fixed anchor + one movable pin dragged 20 units; every
   vertex with `d > radius` maps **exactly** to its rest position (bitwise), and the >40u band mean
   drops from the measured 54% to 0.
3. **Inside the radius:** behaviour stays smooth and finite; a single pin inside its radius still
   produces the documented rigid translation; existing MLS cases that assume global influence are
   updated with the measured new values, not deleted.
4. **Field agreement:** for a field built with `outside: 'mls'`, a query point beyond the radius from
   every pin returns the unchanged point; inside the radius the field equals the solver's mapping for
   mesh vertices (existing equivalence tests).
5. **Session:** `solve()` with `solver.type === 'mls'` passes the resolved radius to the field; values
   update after `rebuildMesh`/`setSolverOptions`/`restore`.
6. **Regression:** ARAP results are untouched by this task; the 003 ink hash and ARAP hash gates still
   pass.

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/solvers packages/core/test/session
npm test
npm run bench
```

---

## Acceptance criteria

- MLS influence is exactly zero beyond the resolved radius in both the solver and the outside field.
- The kernel is compact, validated, and documented; the obsolete epsilon path is removed.
- The session always passes the resolved radius; no field call site is missed.
- `strength` semantics unchanged and documented as still cancelling.
- No ARAP, mesh, schema, editor, or docs changes.

## Out of scope / do not change

- Do not change ARAP or its region logic (task 03), the mesh generator, the rig schema, or the editor.
- Do not redefine `strength`.
- Do not add benches/baselines/docs (task 05).
- Do not clamp or rescale far-field points.

## Stop conditions

- Compact support breaks the field's inverse-transform contract for posed points outside the radius
  (e.g. points that previously mapped back) → stop and report the failing case instead of widening the
  radius.
- An existing MLS test can only pass by reverting to a global kernel → stop and report which behaviour
  is being asserted and why it conflicts with the approved contract.
- The kernel makes the single-pin rigid-translation property fail inside the radius → stop and report.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the resolved radius used, the before/after far-field displacement on the review pose, the
kernel unit results, and every MLS test whose expected values changed.
