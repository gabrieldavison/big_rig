# Plan: big_rig — Localised Pin Influence

**Feature:** `004_localised_pin_influence`
**Status:** Planning complete. Contract agreed with the user (2026-10-21). Phases 1–2 approved in
principle; phase 3 conditional on phase 2 evidence. P2/P4/P5 from feature 003 remain unapproved.
**Date:** 2026-10-21
**Investigation:** `investigation.md`

---

## 1. Product outcome

After this feature, a pin drag behaves like Puppet Warp:

1. Dragging a pin deforms the neighbourhood of that pin and stops there; the far side of the artwork
   does not follow (today MLS moves it 35–70% of the drag, sometimes more than the pin itself).
2. A large or out-of-silhouette drag **never silently switches solvers**. ARAP keeps the pose and
   reports `arap-inverted-triangles`; the user can see and undo a fold instead of being handed a
   global MLS blend.
3. Previously posed pins keep their deformation when another pin is dragged (their region stays
   solved; it is never re-blended by the new drag).
4. Interactive drag frames and the pointer-up commit agree (no settle/swap at release).
5. No new editor controls: locality is a documented default derived from the cage density. The
   per-pin `strength` slider keeps its current meaning.

Success is judged on the review artwork: dragging the right-hand pin 20–40 units must leave the
torso/left-leg geometry essentially unchanged, and no solver swap must occur for finite results.

---

## 2. Scope

### In scope

**Phase 1 — inversion policy (small, ships first)**
- `DEFAULT_SOLVER_OPTIONS.inversionPolicy: 'fallback' → 'warn'`.
- `fallback: 'mls'` retained for **non-finite** ARAP output only; `applyArapFallback` unchanged in
  shape, only the default changes.
- Finite inverted ARAP results are returned (interactive and commit), with the existing
  `arap-inverted-triangles` warning surfaced in the editor.
- Stored rigs keep their persisted `inversionPolicy`; no migration (no user rigs exist yet).

**Phase 2 — region-restricted influence with a smooth falloff band (medium)**
- A resolved `influenceRadius` per solve (auto-derived from the rest mesh `targetEdgeLength`; no UI).
- Region = union of balls of radius `R` around the **rest** position of every *posed* pin
  (`position ≠ rest`, `strength > 0`); fixed pins are hard constraints, not region owners.
- ARAP: vertices outside the region are hard-frozen at rest (Dirichlet); vertices inside a falloff
  band at the region edge get a soft constraint toward rest whose strength ramps to 1 at the outer
  edge, so locality is compact with no hard crease.
- MLS: compact-support kernel (`w(d) = max(0, 1 − d/R)³`, or Wendland) replacing the
  inverse-square-plus-ε falloff, so influence is exactly zero beyond `R`. **Superseded 2026-10-21
  by D8:** MLS stays global; only ARAP is region/band local. See §3.2.
- Region membership depends on pin `rest` positions and posed-ness only; pin *positions* remain
  step inputs. Region membership joins the prepared-system key so drag frames reuse the system.
- Interactive and commit paths both use the region; `_lastPositions` warm start unchanged.

**Phase 3 — per-path region ownership (large, conditional)**
- Deterministic triangle→source-path ownership map computed at mesh generation and recomputed on
  load from the parsed SVG (ownership is derived, not persisted in the rig).
- Solve only vertices owned by the paths of the posed pins; other paths stay frozen at rest — the
  Photopea mechanism. Phase 2's radius/band applies *within* the owned region.
- If the map cannot be derived (no source SVG available for a stored mesh), fall back to phase 2
  behaviour with a documented limitation.

**Cross-cutting**
- Tests, benches, docs, and visual baselines updated per phase.
- Additive optional solver-option fields allowed (no rig version bump), following the `cage`
  precedent.

### Out of scope

- New UI controls (no radius slider); redefining `strength`; pin snapping/rotation/depth ordering.
- 003 P2 (texture preview), P4 (tolerance unification), P5 (trace cleanup).
- Changing `dilation`, contour extraction, or the cage defaults from feature 003.
- Animation, runtime-example features, worker-based solving, new npm dependencies.
- Committing or pushing.

---

## 3. Design constraints

### 3.1 Phase 1: inversion policy

- `DEFAULT_SOLVER_OPTIONS.inversionPolicy = 'warn'`; `SolverOptions` shape unchanged.
- `applyArapFallback` keeps its current guard order; only the resolved default differs. Explicit
  `inversionPolicy: 'fallback'` still produces the old behaviour and the same warning text.
- Non-finite ARAP output still falls back to MLS and still emits `solver-fallback-mls`.
- `arap-inverted-triangles` must be visible in the editor for both drag and commit paths (commit
  merges warnings as today; interactive frames still do not accumulate warnings, so the commit
  remains the authoritative warning surface).
- No change to `iterations`, `converged`, positions, or the ARAP numerics.

### 3.2 Phase 2: region-restricted influence

Resolution:

```ts
export interface SolverOptions {
  // …existing fields…
  /** Influence radius in viewBox units. `undefined` resolves from the rest mesh. */
  influenceRadius?: number;
}

/** Multiplier applied to the rest mesh targetEdgeLength when radius is not set. */
export const INFLUENCE_RADIUS_EDGE_MULTIPLIER = 4;
export const INFLUENCE_FALLOFF_BAND_RATIO = 0.35; // band width as a fraction of R
```

- Resolved radius = `influenceRadius ?? INFLUENCE_RADIUS_EDGE_MULTIPLIER × mesh.generator.options.targetEdgeLength`
  (3.0-unit outer cage → 12 units; 1.0-unit ink cage → 4 units). Never below one triangle edge.
- Radius is resolved per solve because it depends on the rest mesh; the resolved value and the
  implied band are recorded in diagnostics/docs, not required in the rig.
- `influenceRadius` is validated (`> 0`, finite) and, if provided, persisted through the existing
  `solver.options` schema as an optional field with loader defaulting (old rigs: absent → auto).

Region definition (must be deterministic and position-independent):

- `posedPins = pins.filter(p => p.strength > 0 && !p.fixed && (p.position.x !== p.rest.x || p.position.y !== p.rest.y))`.
- Region vertices = `{ v : min over posedPins of ‖v_rest − pin.rest‖ ≤ R }`.
- If there are no posed pins, the solve is the exact identity/rest path (unchanged).
- Fixed pins stay hard everywhere, as today, so anchor geometry cannot drift.

ARAP constraints:

- Region vertices are free (or soft in the band); all other vertices become hard constraints at
  their rest positions (Dirichlet), implemented inside `prepareArap` so the reduced matrix is still
  built once per region/pin-set revision.
- Band: for `d ∈ [R·(1 − bandRatio), R]`, add a soft constraint toward rest with
  `strength = smoothstep((d − R(1−bandRatio)) / (R·bandRatio))`, evaluated per vertex against the
  *nearest owning pin rest*. This keeps the deformation continuous at the region edge.
- `prepareArap`'s prepared key must include the region signature (ordered posed-pin `meshVertex`
  list plus resolved radius); pin positions stay out of the key.
- The prepared object keeps its existing contract (`stepArap` validates the pin-set fingerprint).

MLS:

- Replace the falloff with a compact-support kernel over the same `R`;
  `w(d) = (max(0, 1 − d/R))³`, normalised as today. Points beyond `R` from every contributing pin
  receive no weight → exact identity there (no fallback needed: the current code already returns the
  identity when no pin contributes a finite weight).
- Keep `strength` semantics unchanged (documented limitation remains: uniform strength still cancels).

> **Superseded 2026-10-21 (D8).** The compact-support MLS contract above was evaluated and
> rejected: normalisation cancels the kernel, a single pin becomes a full translation inside `R`
> with a hard cut to identity at `R`, and thin strokes fold at ~2 units. MLS therefore stays the
> pre-004 global inverse-distance solver/fallback; only ARAP is region/band local. See
> [tasks/entry.md](tasks/entry.md) D8 and [tasks/04](tasks/04-mls-compact-support.md).

Consistency:

- Drag and commit use identical region resolution, so pointer-up cannot jump. The existing 003 settle
  bound (≤ 0.5 units on the review pose) must not regress.
- Dragging a pin that returns exactly to rest changes the posed-pin set; the prepared system is
  rebuilt once in that edge case and this must be tested.

### 3.3 Phase 3: per-path ownership (conditional)

- Ownership source: rasterise each parsed path (existing `packages/core/src/raster/**`, no DOM APIs)
  at a bounded resolution, then assign each mesh triangle to the path covering its centroid (ties:
  lowest path index). Deterministic, memoised per `(mesh revision, parsed document)`.
- Persistence: ownership is **derived** and never written to the rig. On load, recompute from the
  paired/embedded source; if no source exists, skip phase 3 restriction (documented).
- Solve restriction: free vertices = phase 2 region ∩ vertices owned by posed pins' paths. All other
  vertices frozen at rest. Pins must keep resolving to their owning path after `insertMeshVertex`
  splits a triangle (ownership is triangle-level, so a split inherits the parent's owner).
- Only start phase 3 if phase 2's visual review shows the radius still moves neighbouring artwork
  pieces that should be independent.

---

## 4. Workstreams

| # | Workstream | Touch points | Done when |
|---|---|---|---|
| W1 | Inversion policy | `packages/core/src/rig/types.ts`, `solvers/index.ts`, registry/arap/session tests, editor e2e warning expectations, docs | Finite inverted poses keep the ARAP result and warn; non-finite still falls back; suite and e2e green |
| W2 | Radius resolution + schema | `rig/types.ts`, `rig/schema.ts`, `rig/load.ts`, `rig/serialize.ts` (if persisted), tests | Radius resolves from mesh density, validates, persists/round-trips, old rigs default to auto |
| W3 | ARAP region solve | `solvers/arap.ts` (`prepareArap`, `runArapStep`, band constraints), `session/session.ts` (prepared key), tests | Region/band proven by tests: zero motion beyond R, continuity in the band, posed-pin preservation |
| W4 | MLS compact support | `solvers/mls.ts`, tests | Outside R the field is exactly identity; inside behaves smoothly; MLS tests updated |
| W5 | Editor/diagnostics/docs | editor diagnostics readout (no new control), `docs/technical-approach.md`, `docs/rig-format.md`, README, benches, visual baselines | Suite, e2e, benches, build green; docs record measured locality numbers |
| W6 | Phase 3 ownership (conditional) | `mesh/generate.ts` (ownership output), `rig/load.ts` (recompute), `solvers/arap.ts` region restriction, tests | Neighbouring paths stay frozen; ownership deterministic and derived on load |

---

## 5. Validation

### 5.1 Unit and integration

**Phase 1**
- Default resolves to `inversionPolicy: 'warn'`; a finite inverted pose returns ARAP positions plus
  `arap-inverted-triangles` and no `solver-fallback-mls`.
- Explicit `inversionPolicy: 'fallback'` still reproduces the pre-change pose and warning.
- Non-finite output still falls back with `solver-fallback-mls`.
- The 003 ARAP hash (positions/iterations/converged) is unchanged.

**Phase 2**
- Locality: for a 20-unit drag with a fixed anchor, displacement at rest distances > R is exactly
  zero (bitwise), and the 20–40u band mean drops from the measured 18–26% (ARAP) to 0.
- Continuity: max per-edge displacement difference across the band stays below a documented bound
  (no crease spike).
- Region keying: position-only pin moves reuse the prepared system (step count/time unchanged);
  add/remove/fix/strength and radius changes rebuild it; a pin dragged exactly back to rest rebuilds
  once and still yields the rest pose.
- Multi-pin preservation: with pin A already posed, dragging pin B leaves A's region displaced and
  A's target exact.
- Interactive vs commit: max vertex delta within the 003 settle bound; repeated commits
  byte-identical.
- MLS: outside R exactly identity; inside finite and continuous; existing MLS cases documented.
- Old rigs without `influenceRadius` resolve to auto and pose with the new defaults (approved
  behaviour change).

**Phase 3 (if started)**
- Deterministic ownership across repeated generation and across load/recompute.
- Dragging a pin deforms only its owned path(s); neighbouring paths stay bitwise at rest.
- Pins inserted after ownership computation inherit the triangle's owner.

### 5.2 Visual and raster

- Side-by-side of the review pose before/after each phase: confirm no ink loss, no visible crease,
  and that the far side stays put.
- Re-baseline `packages/core/test/visual/*` only where the approved behaviour legitimately changes.
- Record the drag-outside-mesh case from the report: ARAP result retained, fold visible, no MLS swap.

### 5.3 Browser workflows

- Drag the right-hand pin 20–40 units: torso/left-leg geometry visually unchanged; warnings badge
  shows `arap-inverted-triangles` only when a fold occurs; status solver stays ARAP.
- Multi-pin: pose pin A, then drag pin B; A's deformation persists; undo restores.
- Load the committed ink/MLS rig, switch solver to ARAP, repeat (solver selection path).
- Save/reload: same pose (radius resolved deterministically from the stored mesh).

### 5.4 Performance

- Record prepare and step times for region-restricted vs global solves; a smaller free set must not
  increase drag frame time (target: ≤ 1 frame of the 003 measurements, 33 ms budget).
- Mesh generation time unchanged for phases 1–2; phase 3 records the added ownership cost.

### 5.5 Documentation

- `docs/technical-approach.md`: inversion policy change (and why), influence radius/band definition,
  MLS compact kernel, region keying, measured locality numbers, updated limitations.
- `docs/rig-format.md`: optional `influenceRadius` (auto when absent); no rig version bump.
- README: behaviour note (drags are local; ARAP folds are warned, not swapped).
- `md/features/003_cage_and_interactive_arap/tasks/entry.md` is not touched; this feature keeps its
  own progress log once tasks exist.

---

## 6. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Visible crease at the region edge on the coarse cage | Smooth band (35% of R); visual check; widen the band or reduce R if it reads badly |
| Region membership changing mid-drag causes a jump | Region derived from pin `rest` positions only; posed-ness changes trigger one re-prepare and are tested |
| Posed pin A loses its deformation when pin B is dragged | Region = union over all posed pins; explicit test; A's target remains hard |
| Radius auto value wrong for other artworks | Multiplier of `targetEdgeLength` scales with the cage; record measured behaviour and allow explicit `influenceRadius` in the option shape |
| MLS and ARAP diverge further in feel | MLS gets the same compact support; document remaining differences |
| Perf regression from region bookkeeping | Region computed once per prepared revision; step stays O(free vertices) and gets smaller |
| Ownership map is expensive or ambiguous (phase 3) | Memoised low-resolution raster; triangle-centroid assignment; deterministic tie-break; skip phase 3 if not required |
| Visual/test blast radius | Phase each change; re-baseline only what legitimately moves; keep the ink mesh hash gate from 003 |
| Docs overstating locality | Every claim tied to a measurement in the phase handoff |

---

## 7. Definition of done

- Phase 1: no solver swap for finite inverted results; warnings visible; explicit fallback still
  available; typecheck, tests, e2e, build green.
- Phase 2: a 20-unit drag leaves everything beyond `R` bitwise unchanged; band continuous; posed
  pins preserved; interactive/commit consistent; drag frame within budget; docs and benches updated.
- Phase 3 (only if started): neighbouring paths frozen, ownership deterministic and derived on load.
- No new editor control; `strength` semantics unchanged; no 003-out-of-scope work introduced.

---

## 8. Possible future work (not approved)

- Redefining `strength` so it stops cancelling in MLS (per-pin pull strength without a radius).
- Snapping pin insertion/drags to mesh vertices (Photopea behaviour).
- 003 P2/P4/P5 (texture preview, tolerance unification, traced-source cleanup).
- Worker-based solving, animation/keyframes.

---

## 9. Delivery approach and gate

- Phase 1 is a small, independently shippable change and should land first.
- Phase 2 follows once phase 1's UI/docs are green; it carries the real locality behaviour.
- Phase 3 starts only if phase 2's visual review still shows cross-piece movement.
- No task backlog is generated here. Implementation starts only after explicit approval of this plan
  and the phase sequencing. Stop at this gate.
