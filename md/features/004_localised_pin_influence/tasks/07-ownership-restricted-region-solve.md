# 07 — Ownership-restricted region solve and session wiring

> **Not started — phase 3 skipped 2026-10-21 (D8/task 05).** Far-field geometry and independent far
> marks are bitwise at rest, so ownership was not required and tasks 06/07 were not started. The
> compact-MLS parts inherited from plan §3.2 (see "Read first") are superseded by D8; MLS stays
> global. This file is kept for history only.

Batch C (conditional) · Depends on: 06 · Blocks: 08.

## Goal

Restrict the ARAP region from task 03 to the artwork paths that own the posed pins, so dragging one
pin freezes neighbouring pieces entirely (Photopea's per-shape behaviour). Ownership is computed
lazily from the parsed document, never persisted, and the phase 2 radius/band still applies inside
the owned region.

---

## Read first

- [../plan.md](../plan.md) §3.3, §5.1, §6, §7.
- [../investigation.md](../investigation.md) §3.4, §6 A4, §7.
- `packages/core/src/solvers/arap.ts` (`prepareArap`, region logic from task 03,
  `ArapPrepared.region`, `pinSetKey`).
- `packages/core/src/solvers/influence.ts` (task 02), `packages/core/src/solvers/types.ts`
  (`SolveInput`).
- `packages/core/src/mesh/ownership.ts` (task 06 output).
- `packages/core/src/session/session.ts` (`solve`, `ensurePrepared`, `preparedKey`, `_restGrid`
  caching, `addPinAtCurrent`, `restore`, `rebuildMesh`), `packages/core/src/session/field.ts`.
- `packages/core/src/rig/load.ts` (how a session is created from a rig with or without source).
- `packages/core/test/session/*`, `packages/core/test/solvers/arap.test.ts`.

---

## Confirmed context

- After task 03, `prepareArap` computes a region from posed pins and the resolved radius; vertices
  outside are hard-frozen at rest, band vertices get soft constraints.
- `RigSession` holds `parsed` (`ParsedSvg`) for the whole session lifetime, and replaces `_mesh` on
  `addPin`, `rebuildMesh`, and `restore` — reference identity is a reliable mesh revision marker.
- `prepareArap(restMesh, pins, options)` has no ownership input; `SolveInput` is
  `{ restMesh, pins, options }`.
- Rigs can be paired (`svg` required at load) or embedded (`source.embeddedSvg`); `loadRig` always
  has a parsed document, so ownership can be derived in every load path. A synthetic session created
  from a hand-built `MeshData` (tests) may have no meaningful path ownership.
- `MESH_GENERATOR_VERSION` and the rig format are unaffected by derived ownership.

---

## Contract

### 1. Passing ownership into the solver

- Extend the ARAP prepare/step API additively:

```ts
export interface ArapRegionRestriction {
  /** Per-triangle owner index (`parsed.paths` index) or `UNOWNED_PATH_INDEX`. */
  readonly triangleOwners: Uint32Array;
}

export function prepareArap(
  restMesh: MeshData,
  pins: readonly Pin[],
  options: SolverOptions,
  restriction?: ArapRegionRestriction,
): ArapPrepared;
```

- `stepArap` needs no ownership argument: ownership is baked into the prepared free set, and
  `pinSetKey` continues to cover the pin set + posed-ness.
- When `restriction` is absent, behaviour is exactly phase 2 (tasks 03/04) — no error, no warning.

### 2. Region semantics with ownership

- `allowedPaths = { owners[i] : triangle i contains a posed pin's mesh vertex }` (ignore
  `UNOWNED_PATH_INDEX`).
- If `allowedPaths` is empty (all posed pins sit on unowned triangles), fall back to phase 2 region
  behaviour for that solve and do not throw.
- Otherwise, a vertex is a region candidate only if it belongs to at least one triangle whose owner is
  in `allowedPaths` (shared vertices: allowed if any owning triangle is allowed). The phase 2 radius
  and band then apply **within** that set:
  - candidate ∧ `d ≤ inner` → free;
  - candidate ∧ `inner < d ≤ radius` → band soft constraint;
  - everything else (candidates beyond the radius, non-candidates) → hard frozen at rest.
- Fixed pins remain hard everywhere, as in phase 2.
- Region diagnostics gain the owned path indices (e.g. `ownedPathIndices: readonly number[]`) so tests
  and the editor can assert the restriction.

### 3. Session wiring

- Compute owners lazily and memoise per mesh revision:
  `_triangleOwners: { mesh: MeshData; owners: Uint32Array } | null`, cleared alongside `_restGrid` on
  `addPin`, `rebuildMesh`, and `restore`.
- Compute once per mesh revision via `computeTriangleOwners(this.parsed, this._mesh)`; do it before
  the first interactive prepare so a drag frame does not pay for it (prepare it on the first solve
  after a mesh change).
- Pass the restriction only for `solver.type === 'arap'` (MLS is point-wise and already local via the
  compact kernel). MLS must not compute ownership.
- `addPinAtCurrent` replaces the mesh (a new vertex/triangles): ownership must be recomputed for the
  new revision, and a split triangle must inherit its parent's owner. If the ownership module assigns
  owners per triangle centroid, a split triangle is re-evaluated on the new revision — assert the
  inherited-owner expectation with a test; if the centroid rules out the parent owner, stop and report.
- No persistence, no schema change, no `MESH_GENERATOR_VERSION` bump.
- If no usable owners exist (synthetic mesh / zero paths), skip the restriction silently (phase 2
  behaviour) and expose that fact in diagnostics (e.g. `ownedPathIndices: []`).

### 4. Determinism and caching

- Repeated commits with unchanged state remain byte-identical.
- Ownership computation must not run per interactive frame.
- Prepare key semantics unchanged (mesh identity + solver options + pin set + posed-ness); ownership
  is derived from the mesh identity, so no extra key component is required — state this explicitly.

---

## Validation

1. **Cross-path freeze:** fixture outer mesh; pose a pin inside path A, drag a pin inside path B;
   assert every vertex whose triangles are owned by paths other than B's allowed set is bitwise at
   rest, and that path A's posed deformation is preserved exactly.
2. **Ownership determinism:** two solves compute identical owners (compare arrays) and identical
   commits.
3. **Fallback cases:** no restriction passed → phase 2 behaviour identical to task 03 results;
   all-unowned posed pins → phase 2 region behaviour, no throw; synthetic mesh with no paths →
   phase 2 behaviour with `ownedPathIndices: []`.
4. **Pin insertion:** `addPinAtCurrent` after a solve recomputes owners for the new mesh; the split
   triangle's owner matches the parent expectation; the next solve uses the new ownership (no stale
   cache).
5. **Region diagnostics:** `ArapPrepared.region.ownedPathIndices` matches the expected allowed paths.
6. **Performance:** owners computed once per mesh revision (assert via a white-box test like the
   existing `_prepared` tests); drag frame time does not exceed the task 05 measurement by more than
   noise; preparation cost with ownership recorded.
7. **Regression:** phase 2 locality invariants (bitwise zero beyond the region) still hold; ARAP hash
   gates unchanged when no restriction is passed; ink mesh hash unchanged.

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/solvers packages/core/test/session packages/core/test/mesh
npm test
npm run bench
```

---

## Acceptance criteria

- ARAP solves can be restricted to the paths owning the posed pins, with deterministic derived
  ownership and phase 2 radius/band inside it.
- Neighbouring paths are bitwise frozen; posed deformations on other paths are preserved.
- Ownership is computed once per mesh revision and never persisted; no schema/version change.
- Fallback behaviour matches phase 2 whenever ownership is unavailable or empty.

## Out of scope / do not change

- Do not change MLS, the mesh generator, the rig schema/loader/serializer, or `MESH_GENERATOR_VERSION`.
- Do not add UI controls (a read-only owned-path diagnostic is allowed only if trivial and covered by a
  test).
- Do not persist owners or add benches/baselines/docs (task 08 covers final docs).
- Do not change the phase 2 radius/band constants.

## Stop conditions

- A split triangle cannot inherit a deterministic owner and cross-path freezing becomes ambiguous →
  stop and report the case.
- Ownership cannot be computed for a legitimate load path (paired/embedded rig) → stop and report.
- Cross-path freezing produces visible cracks or lost ink on the review pose → report the measurement
  and images; do not hide it by re-enabling global movement.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the allowed-path lists observed, the cross-path freeze measurement, ownership cost and cache
behaviour, pin-insertion owner results, and the final drag-frame timing.
