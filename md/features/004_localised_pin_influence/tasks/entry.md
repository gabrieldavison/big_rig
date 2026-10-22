# Tasks: big_rig — Localised Pin Influence

**Feature:** `004_localised_pin_influence`
**Status:** Task breakdown generated from the approved plan. Phase 1–2 in scope; phase 3 is **conditional**.
**Post-gate default (2026-10-22):** whole-layer ARAP is now the default; local radius is the
opt-in mode. Historical progress entries below are preserved as written.
**Contract:** [../investigation.md](../investigation.md), [../plan.md](../plan.md)
**Date:** 2026-10-21

---

## Scope of this backlog

**In scope**

- **Phase 1** (plan §3.1): finite inverted ARAP results are kept and warned; MLS fallback only for
  non-finite output.
- **Phase 2** (plan §3.2, revised 2026-10-21): resolved `influenceRadius` (auto from cage
  density), region-restricted ARAP solve with a smooth falloff band, no new UI controls. MLS
  stays the smooth global solver; it is not radius-restricted.
- **Phase 3** (plan §3.3, **conditional**): deterministic path-ownership map and an
  ownership-restricted region solve. Start only if the phase 2 visual review still shows
  cross-piece movement (decision D5).

**Out of scope, do not start:** new editor controls/sliders, redefining pin `strength`, pin
snapping/rotation/depth ordering, 003 P2 (texture preview), 003 P4 (tolerance unification), 003 P5
(trace cleanup), animation/keyframes, worker solving, new npm dependencies. See
[../plan.md](../plan.md) §2.

---

## Tasks and dependencies

| # | Task | Depends on | Blocks | Batch |
|---|---|---|---|---|
| [01](01-inversion-policy-warn.md) | Inversion policy default `warn`, finite-only fallback | — | 02, 08 | A |
| [02](02-influence-radius-option.md) | `influenceRadius` option: resolution, schema, persistence | 01 | 03, 04 | B |
| [03](03-arap-region-solve.md) | ARAP region solve, falloff band, prepared key, session radius | 02 | 05 | B |
| [04](04-mls-compact-support.md) | MLS remains global (revised 2026-10-21; compact-support draft reverted) | 02, 03 | 05 | B |
| [05](05-phase2-diagnostics-baselines-docs.md) | Phase 2 diagnostics, benches, baselines, docs, batch gate | 03, 04 | 06, 08 | B |
| [06](06-path-ownership-map.md) | Deterministic triangle→path ownership (derived) | 05 | 07 | C (conditional) |
| [07](07-ownership-restricted-region-solve.md) | Ownership-restricted region solve + session wiring | 06 | 08 | C (conditional) |
| [08](08-final-integration-gate.md) | Final integration gate and recorded measurements | 01–07 as executed | — | D |

---

## Batches and exit checks

Work one task at a time; do not start a task until its dependencies are green.

### Batch A — inversion policy (01)

- `npm run typecheck`, `npm test`
- `npm run test:e2e:editor` (see the e2e note in the execution rules)
- `npm run build`
- A finite inverted ARAP pose keeps the ARAP result and emits `arap-inverted-triangles`; no
  `solver-fallback-mls` anywhere on that path by default.
- `fallback: 'mls'` still substitutes MLS for non-finite output only.
- Committed fixture provenance refreshed only where the default moved; posed SVG, vertices,
  triangles, pins unchanged.

### Batch B — locality (02 → 03 → 04 → 05)

- `npm run typecheck`, `npm test`, `npm run test:e2e:editor`, `npm run bench`, `npm run build`
- For a 20-unit drag with a fixed anchor: displacement of every vertex outside the region is
  **bitwise zero**; the measured far-field band (>40u) drops from the recorded 6–11% ARAP /
  35–70% MLS to 0.
- Band continuity: no per-edge displacement discontinuity above the documented bound.
- A posed pin A keeps its deformation when pin B is dragged; A's target stays exact.
- MLS is exactly identity beyond the radius; ARAP and MLS drag preview match their commits.
- Drag frame stays inside the 33 ms budget; bench table recorded.

### Batch C — ownership (06 → 07, conditional)

- `npm run typecheck`, `npm test`, `npm run bench`
- Ownership deterministic across runs and across load/recompute; neighbouring paths bitwise frozen;
  pins inserted after ownership inherit the parent triangle's owner; no-source rigs fall back to
  phase 2 behaviour with a warning/limitation recorded.

### Batch D — final gate (08)

- `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run bench`, `npm run build`
- Docs claims match recorded measurements; ink-cage hash gate from feature 003 still passes; the
  committed v1 rig still loads, poses, and exports; link check passes.

---

## Execution rules

1. **Read the task in full** plus the plan/investigation sections it cites before editing.
2. **One writer at a time.** Tasks are sequenced; do not run two implementation workers concurrently.
3. **Keep the 003 regression gates.** The `cage: 'ink'` mesh hash and `solveArap` prefix behaviour
   must not change except where a task explicitly says so.
4. **Do not regenerate committed fixtures** except in task 01, where the change is
   provenance-only (`solver.options.inversionPolicy`). Never change the committed pose, pins, or
   posed SVG.
5. **Do not expand scope.** No new UI control, no `strength` redefinition, no P2/P4/P5 work.
6. **e2e environment caveat.** Stale dev servers from the sibling checkout occupy `:4780/:4781` and
   the repo Playwright config reuses them (`reuseExistingServer: !CI`). Use an isolated config
   (`testDir` absolute, port 4790+, `reuseExistingServer: false`) or stop the stale servers first,
   and say which you used in the handoff.
7. **No commits.** Leave the working tree dirty.
8. **Stop and report** on any stop condition instead of working around it. Do not silently retune
   the radius multiplier, band ratio, or defaults.
9. **Handoff format** for every task: only **Summary**, **Relevant files**, **Changes**,
   **Validation**, **Risks / uncertainties** — with measured numbers where the task asks.

---

## Open decisions

| # | Decision | Default if unresolved |
|---|---|---|
| D1 | Radius multiplier `4 × targetEdgeLength` (12u outer, 4u ink) and band ratio `0.35` | Keep both; task 05 records whether the visual review needs a change. Do not retune silently. |
| D2 | Persisted form of the radius | Settled in task 02: `number \| 'auto'`, default `'auto'`, resolved per mesh at solve time. |
| D3 | Regenerate the committed rig in task 01 | Settled: yes, provenance-only (`inversionPolicy`), pose/mesh unchanged. |
| D4 | MLS `strength` still cancels | Out of scope; documented as a known limitation. |
| D5 | Whether to start phase 3 at all | Only if the batch B visual review shows neighbouring artwork pieces still moving; otherwise skip 06/07 and run 08. |
| D6 | Dragging a pin target outside the silhouette | Stays legal; the region is defined on pin **rest** positions, so an outside target deforms the pin's home region and no clamping is added. |
| D7 | Whether the outside-mesh MLS field fallback uses a compact kernel | Settled (revised task 04): no. MLS stays global; the field keeps the inverse-distance kernel. |
| D8 | MLS locality scope after the fixture visual review (2026-10-21) | Settled by the user: MLS stays the smooth global solver/fallback; only ARAP is local (region + band). The committed ink/MLS demo pose and posed SVG stay unchanged. |

---

## Assumptions

- Plan A1: 12u/4u radii read as localised on the review artwork (unverified visually).
- Plan A2: the smooth band removes visible creasing at the region edge.
- Plan A3: the union of posed pins' regions preserves earlier pin deformations.
- Plan A4: per-path ownership can be recomputed on load from the parsed SVG without DOM APIs.
- Plan A5: keeping folded ARAP results looks no worse than the MLS result it currently replaces.

---

## Progress log

Workers append one short entry per completed task: task number, date, validation result, deviations.

- 01 — 2026-10-21 — PASS: default `inversionPolicy: 'warn'`; finite inverted ARAP kept with `arap-inverted-triangles`, explicit fallback and non-finite MLS unchanged. Typecheck; full suite 38 files / 329 tests; editor e2e 86 passed / 2 skipped; build. Fixture provenance-only regen: `inversionPolicy` `fallback`→`warn`, 197,036→197,032 bytes (−4), posed SVG byte-identical (1,377 vertices / 2,154 triangles / 6 pins unchanged). M3 review pose: 3 inverted triangles (58, 59, 223), 0 fallback frames; docs/baselines refreshed. No deviations.
- 02 — 2026-10-21 — PASS: `SolverOptions.influenceRadius?: number | 'auto'` added, default `'auto'`, validated in `resolveSolverOptions` (`RangeError` for `0`/`-1`/`NaN`/`Infinity`/non-`'auto'` strings); new `packages/core/src/solvers/influence.ts` exports `INFLUENCE_RADIUS_EDGE_MULTIPLIER = 4`, `INFLUENCE_FALLOFF_BAND_RATIO = 0.35`, `DEFAULT_INFLUENCE_RADIUS = 12`, `resolveInfluenceRadius`, `influenceBandInnerRadius`. Resolved radii: outer fixture density (3.0) → 12, ink fixture mesh (1.0) → 4, explicit 7.5 → 7.5, unusable `targetEdgeLength` → 12; band inner radius 12 → 7.8. Schema field optional (`'auto'` | positive finite) and accepted on omission; serialize writes it, old rigs load as `'auto'`, no `RIG_VERSION` bump. No solver/ARAP/MLS/session/field use of the radius yet. Validation: typecheck; core rig/solvers/session 13 files / 142 tests; full suite 39 files / 340 tests; build. Fixture not regenerated — the example-fixtures byte-comparison ignores the new additive field until task 05 refreshes it. No deviations.
- 03 — 2026-10-21 — PASS: ARAP region solve on the union of posed pins' rest balls (posed = `strength > 0`, `!fixed`, `position ≠ rest`). `prepareArap` resolves the radius (fixture outer cage 12, band inner 7.8), hard-freezes `d > radius` at rest, adds a smoothstep soft-to-rest band for `inner < d ≤ radius`, and leaves `d ≤ inner` free; pin constraints take precedence. `ArapPrepared.region` exposes radius/band/owners/free/band/frozen/active; band arrays stay behind a non-exported symbol. `pinSetKey` and session `preparedKey` include posed-ness (positions excluded), and `stepArap` rejects posed-ness changes. `RigSession.influenceRadius` resolves on demand and updates after `rebuildMesh`/`restore`/`setSolverOptions`; posedness flips force one prepared rebuild while position-only drags reuse it. Measured 20u fixture drag (fixed anchor + movable pin): free 41 / band 5 / frozen 311, far-field (>40u) mean displacement 7.02% → 0.00% (bitwise zero outside radius); max band-boundary edge jump 4.6467 (documented bound 6). Two-pin review pose: free 71 / band 33 / frozen 256; posed pin A target error 0, A-region max delta 3.2e-8. Prepare restricted 0.46 ms vs unrestricted 1.11 ms; step 0.22 ms vs 1.44 ms; interactive step 1.09 ms, commit 2.77 ms. Rest-seeded review-pose interactive-vs-commit max delta 0.2114 after 12 steps. Deviation: active-region interactive steps use `INTERACTIVE_REGION_CG_TOLERANCE = 1e-5` (region-inactive 003 routing keeps 1e-3) so warm-started frames stay on the commit branch; a large pose jump from a previous-target local basin still settles ~2.35 units away (recorded as a phase-2 risk). Updated 003 prepared hash/detached-component expectations for region behaviour and the M3 export-viewBox assertion (region pose no longer expands the source box). Validation: typecheck; solvers/session 10 files / 107 tests; full suite 41 files / 352 tests; bench. No MLS, field, mesh, schema, editor, docs, or bench changes.
  Follow-up 03 — 2026-10-21 — MEASURED: editor-style 1u × 20 incremental drag (outer fixture, fixed anchor + movable pin) settles 0.960 units from the pointer-up commit (> 0.5), so no assertion was added and no code was tuned; a 20u teleport is 6.819 after one interactive frame and 2.116 after 20, and tighter 1e-5 CG gives 0.960 vs 1.302 at 1e-3. Both paths converge to the same pose with more iterations (settled interactive vs commit-100 = 0.031), so the gap is the default 10-iteration commit/20-frame convergence budget, not a distinct basin.
- 04 — 2026-10-21 — SUPERSEDED by 04 revised: PASS: MLS compact support replaces the inverse-square+ε kernel with `mlsFalloffWeight(distance, radius) = max(0, 1 − d/R)³` (1 at the pin, exactly 0 at/beyond R, `RangeError` for invalid radius/distance, 0 for infinite distance); `MLS_FALLOFF_EPSILON` removed. `solveMls` resolves R via `resolveInfluenceRadius` (outer fixture 12, ink fixture 4) and keeps vertices with no contributing weight at rest bitwise. `createMlsPointTransform` takes `{ vertexCount, influenceRadius }` (documented default 12 when omitted) and `createDeformationField` forwards `DeformationFieldOptions.influenceRadius`; `RigSession.solve`/`addPinAtCurrent` pass `this.influenceRadius` on all three field-construction paths. Review-pose MLS 20u drag (fixed torso anchor + right hand, outer cage): >40u band mean 56.21% → 0.00% (investigation recorded 54%; max 24.06 units → 0), all 311 vertices beyond R bitwise rest. Field agreement exact for in-radius mesh vertices and unchanged beyond R. Updated expected values: kernel tests now assert the compact cubic instead of the inverse-square epsilon path; the field MLS-fallback test now asserts compact support instead of global influence; the committed ink/MLS posed fixture was refreshed for the new local pose (warning codes `mls-zero-weight`, `mls-inverted-triangles`) while the rig JSON/pose data are unchanged. No ARAP/region, mesh, schema, editor, docs, or bench changes. Validation: typecheck; solvers/session 10 files / 112 tests; full suite 41 files / 357 tests; bench 2 files / 7 tests.
- 04 (revised) — 2026-10-21 — PASS (core): reverted MLS to the pre-004 global inverse-distance kernel (`w = 1/(d²+ε²)`, restored `MLS_FALLOFF_EPSILON` and the original zero-weight wording); removed `influenceRadius` from `solveMls`, `createMlsPointTransform`, `DeformationFieldOptions`, `createDeformationField`, and every session field call. Kept `RigSession.influenceRadius` and ARAP region/band logic untouched. Restored `fixtures/ink-gesture.posed.svg` byte-identically from HEAD (SHA-256 `90a2da0d…`, 31,873 bytes) and regenerated `fixtures/ink-gesture.rig.json` (197,065 bytes) with identical mesh/pins and only `inversionPolicy: "warn"` + `influenceRadius: "auto"` provenance changes, so the demo pose/pins are unchanged. Restored the pre-004 MLS global-falloff/field-fallback tests; removed the compact/locality/field-radius tests and the session field-radius pass-through test. `example-fixtures.test.ts` now compares the full rig byte-for-byte and expects no warnings. Docs state plainly that ARAP is the local solver (region + band) and MLS remains the smooth global fallback/selection with global reach as a documented limitation. Restored MLS review-pose far field (>40u) is 56.21% of a 20u drag, max 24.0646 units, 0 inverted/warnings. Validation: typecheck; focused solvers/session/rig 15 files / 154 tests; full suite 41 files / 352 tests; build. `test:e2e:editor`: 83 passed / 2 skipped / 3 failed; the failures are pre-existing ARAP-region expectation gaps unrelated to the MLS revert (export viewBox expansion, interactive non-folding warning, rig-save-load zero warnings). No commits.
- 05 — 2026-10-21 — PASS: phase 2 diagnostics/benches/baselines/docs closed. Added read-only `details-solver-influence` (`12 units (auto)` for a fresh outer-cage import; the formatter emits `7.5 units` for an explicit option; `—` without a document) with no new control. `status-details.spec.ts` asserts the auto and no-document readouts; `ui-guidelines.md` documents both forms. Locality evidence (outer fixture 357 vertices / 455 triangles, R=12, band inner 7.8, Apple M1 Pro/macOS 27.0.0/Node 24.18.0): one-pin 20u drag free/band/frozen **41/5/311**, review pose **71/33/256** of 360; ARAP far field (>40u) **7.02% → 0.00%**, all 208 far vertices bitwise rest, 0 frozen mismatches; near field (<5u) 98.50% → 87.94%; band-boundary max jump **4.6467** (bound 6); MLS far field remains **48.12%** one-pin (review-pose union **24.00%**, 21 vertices) under D8. Default-policy review pose: **0 commit fallbacks** and **0 of 10** sampled full-solve fractions; 8 of 10 contain finite inversions kept under `warn`. Final bench (9 tests, re-baselined by the 03/05 follow-up for the 64-iteration default): prepare **0.59 ms**, warm step **0.22 ms**, region-restricted commit **16.59 ms** on the folded review pose, drag frame (step + 8-path preview) **5.58 ms**, preview regeneration **5.71 ms**, MLS selectable **0.83 ms**, 3 pose/reset cycles **46.10 ms**; session settle 6.5123 → 0.0216 after 64 steps (12-step delta 5.4197 against the 64-step commit). Visual record `reviews/phase2-visual-review.md` + assets: local/global diff 33,622/336,000 (10.0065%), local/source 5,025/336,000 (1.4955%), source/local ink 41,255 → 40,546, far independent marks paths 4–7 local 0.0000 vs global 2.24–3.02, no path lost. **Phase 3 decision: SKIP tasks 06/07, go to 08** — far field/independent far marks are bitwise at rest; the only other moved paths (1–3) lie inside the posed left leg's 12u ball and move 0.09–2.21u as intended local deformation, not a cross-piece leak. Docs updated with D8 (compact MLS evaluated/rejected; weight normalisation cancels the kernel, one pin is a full translation inside R with a hard cut at R, folds thin strokes at ~2u) in technical-approach/README/fixtures README; rig-format records optional `influenceRadius` (auto, no version bump); numbers refreshed (export 12,220 → 32,379 bytes / 630 → 985 segments / 1.56×; preview drag diff 29/336,000). E2E fixes were honest: export keeps viewBox validity + source containment without requiring expansion; interactive/save-load drags reduced to ~3.1u (measured 4.5u folds, 3.1u does not) and those two tests originally raised max iterations to 100 so the commit converged; the 03/05 follow-up reverted that workaround in favour of the region convergence floor and the 64 default, and both tests again run on defaults; the dedicated folding test still covers default-policy warnings. Validation: typecheck; full suite **41 files / 352 tests**; editor e2e **86 passed / 2 skipped**; bench **9 passed**; build (Vite chunk-size warning only); scripted link check **110/110**. No commits.
- 03/05 follow-up — 2026-10-21 — PASS: fixed the region-solve convergence defect without retuning the radius/band. Region-active ARAP now uses `max(options.tolerance, 1e-4 × rest-mesh bbox diagonal)` = **0.009492 units** on the outer fixture (bbox diagonal 94.922); the same bound is shared by `solveArap` and `runArapStep`, while region-inactive (global) solves keep `options.tolerance` exactly. Default `maxIterations` raised **10 → 64**; explicit/persisted values are honoured. Direct one-pin commit probe (outer fixture 357/455, drag down from the centre vertex, median of 7 timed runs): 0.5u → **4 iterations / last-step max coord 0.009303 / max per-step 0.0425 / ~1.01 ms**; 3u → **12 / 0.009163 / 0.2552 / ~1.71 ms**; 10u → **23 / 0.008169 / 1.0139 / ~3.03 ms**; all three converge with **no `arap-not-converged`** (the 10u result keeps 2 finite inverted triangles under `warn`). A deliberately huge 100u drag stays finite and warns sensibly (**12 / 0.006509 / 7.5988 / ~1.60 ms**, 33 inverted triangles). Before: the 10-iteration commit hit the cap at a ~0.04 max per-step change (about 0.008 after 30 steps) and warned on every normal drag; reaching the strict `1e-6` bound needed ~193–260 iterations. Global/region-inactive behaviour is unchanged (hash identical with `maxIterations` 10 vs 64: `4e0ff7a2952c8bad…`, 1 iteration). ARAP prepared/full hash re-recorded `4ba75ddc…` → `c359de74…` because the regional floor converges in 5 steps instead of capping at 10. Reverted the two e2e 100-iteration overrides; editor e2e **86 passed / 2 skipped** with no `arap-` warnings on normal drags, folding test still warns. Fixture provenance stays deterministic: the committed old-rig fixture keeps `maxIterations: 10` and the generator/test set it explicitly, so `example-fixtures` remains byte-for-byte. Bench: prepare **0.59 ms**, step **0.22 ms**, review-pose commit **16.59 ms / 64 iterations**, drag frame **5.58 ms**, MLS **0.83 ms**, 3 cycles **46.10 ms**. Validation: typecheck; full suite **41 files / 352 tests**; editor e2e **86 passed / 2 skipped**; bench **9 total**; build. No commits.
- 08 — 2026-10-21 — PASS: feature 004 final integration gate (ARAP-only locality under D8; tasks 06/07 never started). Review fixes: **stale warm start** — `resetPose`, `setPins`, and `setPinPosition` now clear `_lastPositions` whenever no pin remains posed, and a reset → re-pose → first interactive frame is byte-identical to a rest-started step (previously ~3.81 units away); regression test added. **stepArap region consistency** — the prepared system now carries a `regionKey` (resolved radius + ordered posed vertices, mesh rest, and pin rest) and `stepArap` throws on a changed radius/region; radius-change test added. **Convergence-floor scope** — the `1e-4 × bbox diagonal` floor now applies only when `region.active && frozenVertexCount > 0`; an effectively-global `influenceRadius: 1e9` keeps `options.tolerance` (probe: restricted converges in 48 steps, wide caps at 64 and reports `converged: false`). **Details readout** — influence is ARAP-only (`12 units (auto)`), MLS reports `MLS global`; e2e added. Removed unused `ArapStepOutcome.constraintsWarnings`; corrected `prepareArap`/influence-test/`ui-guidelines` wording; added dated D8-superseded notes to tasks 04/05/07/08 and plan §3.2. Reconciled the review-pose inverted count at **8** (was 3 in one paragraph). Refreshed all stale 64-iteration numbers in technical-approach/review/metrics JSON: one-pin 20u drag free/band/frozen **41/5/311**, far field (>40u) **12.48% → 0.00%** (all 208 far vertices bitwise rest, 0 frozen mismatches), near field (<5u) **104.19% → 90.97%**, band-boundary jump **4.6807** (bound 6); review pose **71/33/256** of 360, **0** fallbacks, **8 of 10** sampled fractions with finite inversions kept, MLS far field **48.12%** one-pin / **24.00%** review union under D8. Review-pose export **12,220 → 32,362 bytes (2.65×)**, **630 → 984 segments (1.56×)**; source/local raster diff **5,130/336,000 (1.5268%)**, local/global **32,729/336,000 (9.7408%)**, ink **41,255 → 40,674**; independent far paths 4–7 stay 0.0000 vs global 2.14–2.74. Final gate: typecheck PASS; `npm test` **41 files / 354 tests**; `npm run test:e2e` (repo Playwright config, ports 4780/4781) **94 passed / 2 skipped** across editor and runtime-example; `npm run bench` **9 tests** (prepare 0.78 ms, warm step 0.21 ms, review commit 15.94 ms, drag frame 5.50 ms, preview 6.05 ms, MLS 0.78 ms, 3 cycles 46.96 ms; mesh outer ~101 ms / ink ~109 ms); `npm run build` PASS (Vite chunk-size warning only); scripted relative-link check **113/113 over 25 changed Markdown files**; ink mesh hash `3932f5f9…` and ARAP hash `c359de74…` gates PASS; committed rig regenerates byte-for-byte (197,065 bytes) and the posed SVG is byte-identical to HEAD (`90a2da0d…`, 31,873 bytes); `loadRig` restores the same pose and exports the same SVG. **Phase 3 decision: SKIP tasks 06/07; batch C not required. No ownership map or ownership-restricted solve was implemented.** Evidence: every vertex beyond the posed pins' radius is bitwise at rest, the >40u far field is exactly 0, and independent far marks (paths 4–7) do not move; paths 1–3 move 0.09–2.22u only inside the posed left leg's 12u ball. No unresolved high-severity issue; no P2/P4/P5 or `strength` work. No commits.

- Post-gate follow-up — 2026-10-21 — PASS: added a selectable **whole-layer** ARAP influence mode after the ownership phase-3 experiment was tried and reverted. No ownership map/solve remains in the tree; the baseline is 485b705 (features 003+004 local radius). `SolverOptions.influence?: 'local' | 'layer'` defaults to `'local'` in `DEFAULT_SOLVER_OPTIONS`, is validated with `RangeError`, and is part of `ResolvedSolverOptions`. In ARAP, `influence: 'layer'` returns the inactive-region shape (resolved radius kept for diagnostics, `active: false`, free/band/frozen 0, no band, no freeze) so the prepared system is the pre-region global solve; the mode is included in `regionFingerprint`, so `stepArap` rejects a local↔layer change without re-prepare. Local radius/band/constants are unchanged. Persistence: optional `solver.options.influence` in the schema, `serializeRig` writes it, old rigs load as `'local'`, no `RIG_VERSION` bump. Regenerated `fixtures/ink-gesture.rig.json` **197,065 → 197,093 bytes (+28)**, adding only `"influence": "local"`; pose/pins/mesh unchanged and `fixtures/ink-gesture.posed.svg` is byte-identical (SHA-256 `90a2da0d…`, 31,873 bytes). Editor: Document → Solver advanced **Influence** select (`inspector-solver-influence`: `Local radius` / `Whole layer`), equality check includes `influence`, and Details `details-solver-influence` shows `Whole layer (global)` in layer mode, `MLS global` for MLS, otherwise the existing radius text. **Measurements** (outer fixture 357 vertices / 455 triangles, radius 12): layer positions are bitwise identical to an explicit huge-radius global ARAP solve; one-pin 20u drag far field (>40u, 208 vertices) local **0.000 units (0.00%)** vs layer **2.496 units mean (12.48% of drag)**; three-pin review pose far field (>40u, 21 vertices) local **0.0000 units** vs layer **1.9315 units mean / 1.9644 max**. The user's 214-path sketch is not in this repo, so its layer measurement was not rerun; the reported all-but-~20–40 vertices frozen and spikes motivated the mode. Docs updated: technical-approach (modes, Photopea semantics, trade-offs, far-field numbers), rig-format (optional `influence`, no version bump), README behaviour/limitation, ui-guidelines (select + readout). Validation: `npm run typecheck`; `npm test` **41 files / 362 tests**; isolated Playwright config (editor 4790, runtime 4791, `reuseExistingServer: false`) `npm run test:e2e` **95 passed / 2 skipped** (97 tests, includes the new whole-layer save/reload spec); `npm run bench` **2 files / 9 tests**; `npm run build` PASS (Vite chunk-size warning only). No commits.

- Post-gate follow-up — 2026-10-22 — PASS: made **whole layer** the default ARAP influence mode; local radius is now the opt-in mode. `DEFAULT_SOLVER_OPTIONS.influence` is `'layer'`, `resolveSolverOptions`/validation are unchanged, absent fields resolve to `'layer'`, and the editor **Influence** select lists `Whole layer` first. The fixture stays an explicit old-rig proof: the generator and `example-fixtures` test now pass `influence: 'local'` for its MLS solver (which ignores influence), so regeneration remains byte-identical rather than silently adopting the new default. Updated default-resolution expectations (`influence.test`, session defaults, round-trip absent-field → `'layer'`); added a session default whole-layer/inactive-region assertion. Region/band, posed-union, far-field-zero, diagnostics and prepared-cache tests now opt into `influence: 'local'` explicitly (ARAP region helper, prepared hash, detached component, session region/invalidation, interactive routing/tolerance); layer global-equivalence, far-field movement and mode-rejection tests stay layer. The default review pose now records **3** inverted triangles instead of 8 (local keeps 8). Docs/status note updated to whole-layer default and local opt-in. Validation: `npm run typecheck`; `npm test` **41 files / 363 tests**; `npm run test:e2e` (repo config, ports 4780/4781) **95 passed / 2 skipped**; `npm run bench` **2 files / 9 tests**; `npm run build` PASS (Vite chunk-size warning only). Fixture regeneration is byte-identical: rig **197,093 bytes** SHA-256 `1d20f179…` with `"influence": "local"`, posed SVG **31,873 bytes** SHA-256 `90a2da0d…`; example-fixtures byte comparison and the ink mesh/ARAP hash gates pass. No commits.

---

## First task

Start with [01-inversion-policy-warn.md](01-inversion-policy-warn.md) only. Do not begin task 02
until task 01's validation passes and its progress entry is added here.
