# Investigation: big_rig — Localised Pin Influence

**Feature:** `004_localised_pin_influence`
**Status:** Investigation complete. Phased contract agreed. Waiting on the plan gate.
**Date:** 2026-10-21
**Artifacts:** `investigation.md`, `plan.md`

---

## 1. Aim

A single pin drag currently moves far more of the artwork than it should, so the editor does not feel
like Photoshop/Photopea Puppet Warp:

1. Dragging one pin should deform the **local neighbourhood** of that pin (and the regions that pin
   owns), not the whole silhouette.
2. A large or out-of-silhouette drag must **not silently change solvers**. Today it swaps ARAP for
   rigid MLS, which is the most global solver available — the opposite of the requested behaviour.
3. Multi-pin poses must stay stable: an already-posed pin's deformation must not be re-blended by a
   different pin's drag.

Feature 003 (coarse cage + interactive ARAP) deliberately did **not** change the influence model: it
kept `inversionPolicy: 'fallback'` and did not add radius/region locality (see
`../003_cage_and_interactive_arap/plan.md` §2 and §8). This feature is the follow-on those exclusions
implied.

### Reported symptom (user, 2026-10-21)

Dragging a pin outside the silhouette produced:

```
solver-fallback-mls — ARAP reported 4 collapsed or inverted triangle(s)
(indices 329, 345, 356, 521); the pose was recomputed with rigid MLS.
mls-inverted-triangles — 10 triangle(s) collapsed or changed sign after the MLS solve
(indices 356, 507, 511, 513, 514, 515, 516, 518, 521, 631).
```

Reported feel: "the other pins are harder to influence in Photopea; the movement is more localised
to the piece of the image I am trying to deform."

**Confirmed:** the pose being displayed was MLS, not ARAP.

---

## 2. Repository and sources inspected

| Path / source | Finding |
|---|---|
| `packages/core/src/rig/types.ts` | `SolverOptions` already has `fallback: 'mls' \| 'none'` and `inversionPolicy: 'warn' \| 'fallback'`; `DEFAULT_SOLVER_OPTIONS.inversionPolicy = 'fallback'`. `Pin` has `strength ∈ [0,1]`, no radius. |
| `packages/core/src/solvers/arap.ts` | `buildConstraints`: `strength === 1` is a hard pin (vertex eliminated from the reduced system); `strength < 1` adds a diagonal penalty `strength * max(1, degree)` toward the target — a stiffness, not a radius. Free set is "every vertex in a component with at least one constraint". |
| `packages/core/src/solvers/mls.ts` | Weight `w_i = strength_i / (‖p − rest_i‖² + ε²)`, then **normalised** by the total weight, so a uniform scaling of `strength` cancels. No compact support. |
| `packages/core/src/solvers/index.ts` | `applyArapFallback`: non-finite → MLS; inverted → MLS only when `inversionPolicy === 'fallback'`; emits `solver-fallback-mls`. |
| `packages/core/src/session/session.ts` | Both the full solve and the interactive step run through `applyArapFallback`, so drag frames can be MLS while `solver.type === 'arap'`. `_preparedKey` = mesh + resolved solver options + pin set. |
| `packages/core/src/mesh/generate.ts` | One `MeshData` for the whole artwork; `components` counts silhouette groups after `dilation` (default 0.5). No triangle→path ownership data. |
| `packages/core/src/rig/schema.ts`, `load.ts`, `serialize.ts` | `solver.options.*` is persisted per rig and loaded as-is; additive optional fields are the established pattern (`maxComponents`, `cage`). Mesh persistence is vertices + triangles only. |
| `apps/editor/src/state/editorState.ts`, `components/PinsPanel.tsx` | Per-pin `strength` slider exists; no radius control. `renderPose` routes pose drags to the interactive step. |
| `md/features/003_cage_and_interactive_arap/investigation.md` §3.3, §3.5 | MLS strength cancels; Photopea precomputes per-pin-set ARAP, **re-solves only shapes that own a selected pin**, hard pins weight 1000, and snaps pins to the nearest mesh vertex. |
| `docs/technical-approach.md` | Documents MLS as global and ARAP as locally rigid, plus the current fallback contract. |

---

## 3. Confirmed evidence

### 3.1 Measurement method

Fixture `fixtures/ink-gesture.svg`, outer cage (357 vertices / 455 triangles, `targetEdgeLength 3.0`).
Two pins: a **fixed anchor** at the torso `(38.359, 36.482)` and one movable pin at the right hand
`(62.333, 4.333)` dragged **down** by `d` units. `solveArap`/`solveMls` called directly with
`fallback: 'none'` (no registry fallback), 10 iterations, so the numbers describe the solvers, not
the fallback policy. Displacement is reported as a percentage of `d`, bucketed by **rest** distance
from the dragged pin. Probe script was temporary and was removed; the worktree was not modified.

### 3.2 ARAP is already much more localised than MLS

| drag | solver | inverted | <5u | 5–10u | 10–20u | 20–40u | >40u |
|---|---|---|---|---|---|---|---|
| 2u | ARAP | 0 | 97% | 83% | 73% | 26% | 11% |
| 2u | MLS | 0 | 102% | 89% | 66% | 17% | 35% |
| 20u | ARAP | 1 | 99% | 86% | 74% | 22% | 8% |
| 20u | MLS | 0 | 103% | 85% | 63% | 23% | 54% |
| 40u | ARAP | 1 | 100% | 88% | 70% | 18% | 6% |
| 40u | MLS | 0 | 104% | 84% | 60% | 33% | 70% (max 147%) |

- The **fixed anchor pin's vertex does not move in either solver** (0.0000 units). "Other pins are
  being influenced" therefore refers to the geometry *around* other pins, not the pin handles.
- ARAP influence decays to 6–11% beyond 40 units; MLS grows with the drag and reaches 35–70%
  (up to 147% — the far side can move further than the dragged pin).
- Both solvers keep a strong near field (<10u ≈ 83–104%), so locality has to come from *limiting the
  solve domain*, not from tuning existing weights.

### 3.3 The fallback, not ARAP, is what the user is seeing

- With a fixed anchor, **ARAP inverts after a ~10-unit drag** on the outer cage (1 triangle at
  10/20/40 units). Real pin drags cross that threshold routinely, so `inversionPolicy: 'fallback'`
  hands the pose to MLS early.
- At a 40-unit drag the ARAP and MLS poses differ by **52.4 units** at the worst vertex (the artwork
  is ~56 units wide), and MLS itself reports inverted triangles. The fallback is not rescuing the
  pose; it replaces a folded local solve with a folded global one.
- Interactive frames share the same policy, so the drag preview can be MLS while the solver row says
  ARAP; the pointer-up commit then re-solves and can settle to yet another pose.

### 3.4 Per-component locality is a no-op at current defaults

Component counts for the fixture mesh, outer cage, by `dilation`:

| dilation | vertices | triangles | components |
|---|---|---|---|
| 0 | 1224 | 1043 | 128 (`mesh-component-limit`) |
| 0.1 | 385 | 452 | 7 |
| 0.25 | 355 | 439 | 2 |
| **0.5 (default)** | **357** | **455** | **1** |

At the shipping default the whole artwork is **one** component, so "solve only the component that owns
the pin" changes nothing. Feature 003 deliberately kept `dilation: 0.5` to keep the cage joined
(`003/plan.md` §3.1, `003/investigation.md` §4.4). Photopea-style per-shape solving therefore needs a
**triangle→source-path ownership map**, not component splitting.

### 3.5 Radius geometry on this cage

Vertices within a radius of the dragged pin (359-vertex outer cage): R=6u → 37 verts (10.3%),
R=9u → 44 (12.3%), R=12u → 47 (13.1%), R=18u → 51 (14.2%). The outer cage is coarse, so a
local-solve radius is a blunt but workable lever at ~3–6 × `targetEdgeLength` (9–18 units at the
3.0-unit default). Reference distances: the M2 pins are ~40 units apart, so R≈12 keeps a second pin
outside the dragged pin's region.

### 3.6 Existing surface this feature can build on

- `inversionPolicy` and `fallback` already exist, are validated, and are persisted per rig.
- `SolverOptions` is additive-friendly (optional fields with resolved defaults) and `DEFAULT_SOLVER_OPTIONS`
  is the single default site.
- `prepareArap` already builds a reduced system from a free-vertex set; restricting that set by region
  is a natural extension and keeps the interactive cache design.
- The interactive/commit split already exists, so locality can be applied identically to both paths.

### 3.7 Tests, baselines and docs that will move

- `packages/core/test/solvers/registry.test.ts` and `arap.test.ts` assert fallback behaviour and
  inversion handling; `packages/core/test/session/interactive.test.ts` asserts interactive fallback
  behaviour and the settle metric.
- `packages/core/test/visual/m3-visual.test.ts` and `docs/technical-approach.md` currently baseline
  the **fallback (MLS)** geometry for the M2 review pose, and record one commit fallback + 8/10
  interactive fallbacks.
- The committed `fixtures/ink-gesture.rig.json` is ink/MLS with `inversionPolicy: 'fallback'`
  stored, so it is unaffected by an ARAP-only policy change unless the fixture is regenerated.
- Editor e2e (`warnings-badge`, `interactive-drag`, `mesh-cage`) reference solver warnings.

---

## 4. Options considered

### 4.1 Stop swapping solvers on inversion

| Option | Trade-off |
|---|---|
| **A. Default `inversionPolicy: 'warn'`** (keep ARAP, warn) | Direct fix for the reported symptom; folded triangles are visible; `fallback: 'mls'` still covers non-finite output. |
| B. Warn only during interactive drags | Drag and commit disagree — pointer-up would replace the pose; violates the interactive/commit consistency 003 established. |
| C. Remove the fallback entirely | Loses the non-finite safety net. |

**Decision: A.**

### 4.2 Locality mechanism

| Option | Trade-off |
|---|---|
| A. Lower `dilation` so the artwork fragments into components | Rejected in 003 (loses joined structure); doesn't localise within a limb either. |
| B. Re-weight MLS (compact support) | Cheap and smooth, but only helps MLS; ARAP is the default and ARAP stays global. |
| **C. Region-restricted ARAP solve with a smooth falloff band** | True locality for the default solver; needs a free-set restriction plus soft constraints in a band; region is derived from pin rest positions and a radius. |
| D. Triangle→path ownership map + per-region solve | Photopea's mechanism; clean boundaries because SVG paths are independent shapes; needs a generator/ownership change and a recompute-on-load story. |

**Decision: C first (phase 2), D only if C is not sufficient (phase 3).**

### 4.3 Radius shape

**Decision: smooth falloff band** (hard-frozen core boundary outside the radius, soft constraint ramp
inside a band) so no crease appears at the radius edge.

### 4.4 Radius configuration

**Decision: no new UI control.** Auto-derived default from the resolved mesh `targetEdgeLength`,
recorded as a resolved solver option so a rig reproduces its pose. An additive optional persisted
field is allowed (user decision), but no slider.

---

## 5. Decisions

1. **All three mechanisms ship, phased:** (1) inversion policy, (2) radius/region-restricted
   influence with a smooth falloff band, (3) per-path region ownership — each independently
   shippable, phase 3 conditional on phase 2 results.
2. **Never swap solvers on a finite inverted result.** `DEFAULT_SOLVER_OPTIONS.inversionPolicy`
   becomes `'warn'`; `fallback: 'mls'` is retained for non-finite results only. Stored rigs keep
   their persisted value (no migration); the user has no rigs in the wild yet, so no compatibility
   shim is required.
3. **Apply new defaults to all rigs.** No opt-in flag, no "legacy influence" mode: opening an
   existing rig and dragging behaves like a new one. (User decision; no users yet.)
4. **Drag outside the silhouette stays legal.** No clamping and no pin-to-vertex snapping.
5. **Locality is a resolved solver option** (auto radius), additively persisted if needed, with no
   new editor control. Advanced solver readouts may display it.
6. **Locality applies identically to interactive drags and commits**, so pointer-up cannot jump.
7. **`strength` semantics stay as they are** in this feature (ARAP stiffness, MLS normalised weight).
   Fixing MLS's cancelling `strength` is recorded as a separate, unapproved follow-up.

---

## 6. Assumptions

| # | Assumption | Why it is not yet confirmed |
|---|---|---|
| A1 | A radius in the 9–18 unit range (3–6 × `targetEdgeLength`) reads as "localised" on the review artwork. | Coverage data (3.5) says the vertex count inside R is small, but no visual review has been done. |
| A2 | Freezing outside the region at rest does not visibly crease at path boundaries with the smooth band. | Needs a visual check, especially on thin marks. |
| A3 | Existing posed pins outside the dragged pin's region can be protected by taking the **union** of every posed pin's region. | Design proposal; must be tested for pins whose regions do not overlap. |
| A4 | Per-path ownership can be recomputed deterministically on load from the parsed SVG (core is DOM-free, so it must use the existing rasteriser rather than `isPointInPath`). | Not attempted; cost and determinism unmeasured. |
| A5 | Dropping the inversion fallback does not make the review pose look worse than the MLS result it currently shows. | Our 40-unit measurement suggests ARAP is no worse, but this needs a visual comparison. |

---

## 7. Unknowns, risks and open points

- **Crease/pop at the region boundary**, especially with the coarse 3.0-unit cage where triangles are
  large relative to the band width.
- **Union-of-regions semantics**: a region set derived from posed pins must stay stable while a pin
  is being dragged (region membership is derived from pin `rest` positions, not `position`), or the
  free set would change mid-drag and the prepared system with it.
- **Interactive warm start** must be invalidated when the region set changes (pin add/remove/fix, or
  a radius option change), not on every drag frame.
- **Performance**: a smaller free set should make steps cheaper; measure prepare + step per region
  size. Ownership maps (phase 3) add generation cost.
- **MLS**: without compact support, selecting MLS would remain global, so a region-restricted ARAP
  plus a global MLS would make the two solvers behave very differently. Decide whether MLS gets the
  same radius-limited treatment in phase 2 (proposed: yes, as a compact-support kernel).
- **Docs/visual baselines** currently describe and baseline the fallback behaviour; they will move.
- **Committed fixture**: ink/MLS with a stored fallback policy — decide whether to regenerate it so
  the shipped example demonstrates the new defaults (003 kept it as a compatibility proof).

---

## 8. Out of scope

- Texture-warp drag preview (003 P2), preview/commit tolerance unification (003 P4), traced-source
  pre-simplification (003 P5).
- Pin-to-vertex snapping, pin rotation, pin depth ordering, ear clipping (Photopea behaviours
  explicitly not copied).
- Redefining `strength` or exposing any new slider/UI control.
- Animation, keyframes, runtime-example features, new npm dependencies.

---

## 9. References

- `../003_cage_and_interactive_arap/investigation.md` §3.3 (MLS weights), §3.5 (Photopea per-shape
  solving), §4.4 (dilation decision), §8 (unapproved follow-ups).
- `../003_cage_and_interactive_arap/plan.md` §3.2 (fallback policy), §3.3 (editor contract).
- `docs/technical-approach.md` (solver/fallback documentation), `docs/rig-format.md`
  (`solver.options` persistence).
- `packages/core/src/solvers/arap.ts`, `mls.ts`, `index.ts`; `packages/core/src/session/session.ts`;
  `packages/core/src/mesh/generate.ts`; `packages/core/src/rig/{types,schema,load}.ts`.
