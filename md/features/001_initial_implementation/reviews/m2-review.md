# M2 review — pins, deformation, and solver decision

Date: 2026-10-20  
Task: [14 — M2 evaluation and solver decision gate](../tasks/14-m2-review-gate.md)  
Feature: initial implementation (`ink-gesture.svg` fixture)

## Gate outcome

| Item | Result |
| --- | --- |
| Evidence recorded with reproducible pose and measurements | Yes |
| ARAP vs MLS evaluated on the fixture | Yes |
| Reset exact and repeated pose/reset drift-free | Yes (exact `d` strings, 0 drift) |
| Warnings visible for inversion/fallback | Yes (headless screenshots) |
| Mesh generation within target | Yes (~110 ms < 1 s) |
| Interactive update within target | **No with ARAP** (~133–138 ms vs < 33 ms); **yes with MLS** (~0.8–4.4 ms) |
| Visual verification | Headless Chromium screenshots inspected; physical human review not performed |
| Default-solver decision | **Recommend switching the default to MLS; requires explicit approval and was not changed** |
| Milestone 3 work started | No |

The user has approved continuing past the gate once the evidence is recorded. The default
solver is part of the contract, so this review recommends a change but does **not** modify
`DEFAULT_SOLVER_OPTIONS` or the editor default.

## Reproduction commands and results

Run from the repository root on Node 24.18.0 / npm 11.16.0 / TypeScript 7.0.2 / Vitest 5.0.5 /
Playwright 1.64.1:

```bash
npm run typecheck          # pass
npm test                   # 25 files / 211 tests pass
npm run test:e2e           # 23 Playwright tests pass
npm run bench              # 2 files / 5 benchmarks pass, ~4.1 s
npm run bench -- --reporter=verbose   # table below
npm run build              # pass (extra check)
```

Headless evaluation used the real editor through Playwright Chromium at a 1440×900 viewport,
with the fixture imported through the file input. Pins were inserted at root viewBox
coordinates through the artboard CTM, named through the inspector, and dragged to the posed
coordinates. Screenshots were written to `reviews/assets/`. The temporary evaluation script
was not kept in the repository.

## Fixture and mesh

- Fixture: 8 paths, 112 subpaths, root `viewBox 11.969478988647461 -0.8742710113525392 55.97249526977539 81.67250747680664`.
- Default mesh: **1,371 vertices / 2,142 triangles**, 1 component, 27 filtered holes, no
  warnings. Mesh bounds `(13.445, 0.601)–(66.484, 79.323)`.
- `generateMesh` benchmark (5 samples): **mean 110.3 ms**, min 100.0 ms, max 132.3 ms. Core
  evaluation over 5 runs: median 117.1 ms (106.4–146.9 ms). Target **< 1 s: pass**.
- Browser import: mesh time **120–132 ms**; full import 129–142 ms including sanitize/parse/purify.

## Evaluation pose

All coordinates are root-SVG viewBox user units (`y` down). Pins are triangle centroids rather
than exact mesh vertices, so insertion does not create a sliver within a few thousandths of an
existing vertex. The left-leg pin is adjacent to the disconnected thin marks at
`(32.30,55.51)–(32.96,55.95)`, `(30.69,61.42)–(31.65,61.95)`, and `(19.50,53.77)–(19.69,53.92)`.

| Pin | ID | Fixed | Rest | Posed | Delta |
| --- | --- | --- | --- | --- | --- |
| Torso | `pin-1` | yes | `(38.359, 36.482)` | `(38.359, 36.482)` | `(0, 0)` |
| Right Hand | `pin-2` | no | `(62.333, 4.333)` | `(57.333, 7.833)` | `(-5.000, +3.500)` |
| Left Leg | `pin-3` | no | `(30.391, 55.758)` | `(27.891, 60.758)` | `(-2.500, +5.000)` |

Browser insertion/pointer quantization measured the actual pin positions as
`(38.359005, 36.481998)`, `(62.333000, 4.333001)`, and `(30.391001, 55.757999)` at rest, and
the hand/leg targets as `(57.333000, 7.832999)` and `(27.890999, 60.757996)`. The difference
from the requested values is below `5e-6` units.

## ARAP vs MLS results

### Core measurements at the pose

| Metric | ARAP (raw, fallback disabled) | MLS |
| --- | --- | --- |
| Iterations | 10 (iteration cap) | 0 (direct solve) |
| Converged | **false** | true |
| Inverted/collapsed triangles | **1** (index 823) | **0** |
| Warning codes | `arap-inverted-triangles` | none |
| Max edge stretch | **1.633×** | 1.333× |
| Triangle area ratio min / median / max | **0.347 / 1.000 / 2.223** | 0.758 / 0.961 / 1.368 |
| Triangles below 0.5× rest area | 3 | 0 |
| Small-mark displacement range (paths 1–7) | 2.37–4.93 units | 0.30–5.51 units |
| Solve time (5 runs) | median **131.5 ms** (130.0–142.2) | median **1.18 ms** (0.96–3.78) |
| Field build + map all vertices | median 1.45 ms | median 1.20 ms |
| Preview regeneration, 8 paths | median 1.30 ms | median 1.23 ms |
| Combined solve + field + preview | **~134 ms** | **~3.6 ms** |

The ARAP inversion is in the triangle that contains the fixed torso pin
(`823`: rest vertices `(37.93,35.60)`, `(39.15,36.85)`, `(38.36,36.48)`). ARAP also reports
`converged: false` at the default 10-iteration cap. MLS stays inside a much tighter local
shape envelope and has no inversions.

### Benchmark table (5 pose samples; 3 cycles for drift)

```text
ARAP solve + field build + transform vertices   mean 137.66 ms  (134.26–141.73)
MLS solve + field build + transform vertices    mean   4.40 ms  (  3.96–  5.77)
preview d for all 8 paths (tolerance 0.02)      mean   3.57 ms  (  3.36–  4.01)
default ARAP: 3 pose + solve + reset cycles     mean 401.65 ms  (~133.9 ms/cycle)
generateMesh(ink-gesture, defaults)             mean 110.26 ms  ( 99.97–132.33)
```

The MLS benchmark carries a Vitest “module export getters” warning for `triangleSignedArea`;
the value is therefore slightly conservative but still far below the target. The real browser
solve status was **0.8 ms** for MLS.

### Visual observations

Screenshots (headless Chromium):

- Rest: [`assets/m2-rest.png`](assets/m2-rest.png)
- ARAP raw full editor (warnings visible): [`assets/m2-pose-arap-raw.png`](assets/m2-pose-arap-raw.png)
- ARAP raw artwork only: [`assets/m2-pose-arap-raw-artwork.png`](assets/m2-pose-arap-raw-artwork.png)
- MLS full editor: [`assets/m2-pose-mls.png`](assets/m2-pose-mls.png)
- MLS artwork only: [`assets/m2-pose-mls-artwork.png`](assets/m2-pose-mls-artwork.png)
- Default ARAP + fallback full editor: [`assets/m2-pose-arap-default.png`](assets/m2-pose-arap-default.png)
- Default ARAP + fallback artwork only: [`assets/m2-pose-arap-default-artwork.png`](assets/m2-pose-arap-default-artwork.png)
- ARAP warning list: [`assets/m2-warnings-arap-raw.png`](assets/m2-warnings-arap-raw.png)
- Fallback warning list: [`assets/m2-warnings-arap-default.png`](assets/m2-warnings-arap-default.png)
- MLS warning list: [`assets/m2-warnings-mls.png`](assets/m2-warnings-mls.png)

The deformation is continuous and recognizable with both solvers; the fixed torso stays put
and the limb pins reach their targets. ARAP raw shows a local crease/pinch at the inverting
torso triangle and pulls the disconnected small marks more strongly than MLS. MLS looks smooth
across the whole drawing and has no visible fold or inverted sliver, at the cost of a global
falloff that moves distant marks somewhat as a group. The old task-12 wrist-only pose remains
recognizable; this review uses a harder two-limb pose to expose the thin-mark behavior.

### Default ARAP (fallback enabled)

With the repository default (`type: 'arap'`, `fallback: 'mls'`, `inversionPolicy: 'fallback'`):

- The warning shown is `solver-fallback-mls`:
  “ARAP reported 1 collapsed or inverted triangle(s) (indices 823); the pose was recomputed
  with rigid MLS.”
- The returned field is **bit-identical to the MLS result** (verified across every vertex).
- The editor still spends **133 ms** in the solve before falling back; the user sees the MLS
  pose but pays the ARAP cost.
- `arap-not-converged` can also be visible because the session retains warnings from earlier
  intermediate drag solves; the final raw ARAP solve emits the inversion warning instead.

## Inversion, fallback, and reset observations

- ARAP inversion is detected and reported, not hidden. With fallback enabled, the non-finite /
  inverted result is discarded and MLS is returned with a warning. With fallback disabled, the
  raw inverted ARAP result is displayed with a warning, which is useful for comparison.
- **Reset exactness:** 10/10 core pose/reset cycles produced preview strings byte-identical to
  the original path data. 5/5 browser cycles did the same, with no console errors and no
  warning/identity drift. Reset returns to the exact source `d` values.
- **Warnings visible:** the warning list shows `arap-not-converged`,
  `arap-inverted-triangles`, and `solver-fallback-mls` in the automated screenshots.
- **Inversion-policy gap (proposal, not changed):** the editor exposes an “Inversion policy”
  selector (`warn` / `fallback`), but the solver registry currently decides fallback from the
  `fallback` option only; `inversionPolicy` is validated and stored but not consulted. This is
  a UI/contract mismatch and should be resolved in a follow-up (wire it into fallback
  selection, or remove/relabel the control). It was left unchanged because it is a contract
  behavior change outside this review.
- **Pin-near-vertex risk (proposal, not changed):** clicking within a few thousandths of an
  existing mesh vertex can create a very thin pin-insertion triangle. A control run with the
  left-leg pin at `(30.17, 56.27)` (about `0.005` units from a rest vertex) produced 3 ARAP
  inversions and a max edge stretch of `67.9×`; the centroid pose above avoids that artifact
  and still produces 1 inversion. A scale-relative vertex snap or a degenerate-split rejection
  should be considered before increasing ARAP's prominence.

## Performance against the plan targets

| Target | Result | Status |
| --- | --- | --- |
| Mesh generation < 1 s | ~110 ms mean / ~117 ms median | Pass |
| Interactive update < 33 ms at default mesh | ARAP raw ~134 ms; default ARAP + fallback ~133 ms; MLS ~2 ms browser / ~3.6 ms core | **ARAP fails; MLS passes** |
| Reset with no accumulated drift | 10/10 core + 5/5 browser exact | Pass |
| No unbounded growth across repeated poses/resets | Same reset strings every cycle; no growth observed | Pass |
| Export < 300 ms | Not in scope for M2 | Not evaluated |

The bottleneck is the ARAP solve, not the field or preview: preview regeneration is ~1.3 ms
and field evaluation ~1.2–1.5 ms. Reaching the 33 ms target with ARAP would require a solver
algorithm change, a much coarser drag-time mesh, or a worker; none of those were implemented or
tuned here.

## Residual risks

1. **ARAP is not interactive on this fixture** at the default mesh and iteration cap; the
   default fallback also pays the full ARAP cost before rendering MLS.
2. **ARAP inversion/fallback is routine** on two-limb poses near thin marks; fallback warnings
   accumulate across intermediate drag frames and can make the warning list noisy.
3. `inversionPolicy` is currently a no-op for fallback selection (see proposal above).
4. Pin insertion near an existing vertex can create slivers that greatly amplify ARAP
   distortion; a scale-relative snap or degenerate-split guard is advisable.
5. MLS is global rather than shape-aware: distant disconnected marks move together, and the
   inverse-square falloff can be very localized near a pin. It looked acceptable here but was
   not tuned.
6. Visual verification was headless only; a human should still review the screenshots and, if
   possible, perform a live drag, especially for “recognizable deformation” and subjective
   thin-mark quality.
7. The benchmark's MLS row has a Vitest module-runner getter warning; treat ~4.4 ms as an
   upper-bound-ish measurement, not a precise core cost.
8. No export/persistence/runtime behavior was evaluated; those remain M3+ work.

## Recommendation

**Recommendation: switch the default solver to MLS for interactive editing, with ARAP retained
as an explicit alternative for locally rigid poses.** The evidence:

- ARAP misses the interactive target by ~4× (~133–138 ms vs < 33 ms), and the default fallback
  does not avoid that cost because ARAP runs first.
- ARAP produces an inverted triangle and a visible crease on the reproducible review pose,
  even when pins are placed away from mesh vertices.
- MLS solves in ~0.8 ms in the browser, has zero inversions, a tighter edge/area envelope, and
  passes reset/no-drift exactly.
- Mesh generation (~110 ms) and preview regeneration (~1.3 ms) already meet their targets; the
  solver is the only reason the combined update misses.

This is a **contract change** (the current default is ARAP with MLS fallback), so it is flagged
for explicit approval and **was not applied**. If approval is declined, the next best mitigation
is to keep ARAP as the default only for final/high-quality solves and use MLS during drag, plus
address the inversion-policy and pin-sliver issues; that is a larger behavior/UI change and was
not implemented in task 14.

## Deviations and artifacts

- Added `packages/core/bench/m2.bench.ts` for the pose, ARAP/MLS solve+field, preview, and
  repeated pose/reset benchmarks. The pre-existing mesh benchmark now runs 5 samples instead of
  the 64 default iterations so `npm run bench` stays quick (~4 s).
- Removed `packages/core/bench/scaffold.bench.ts`, the task-01 placeholder explicitly intended
  to be replaced by real benchmark coverage in task 14.
- No mesh defaults, solver defaults, production behavior, fixture, `plan.md`, or
  `investigation.md` were changed. No commits or git initialization. No M3 work was started.

## Approved decision (post-gate)

Date: 2026-10-20  
Approval: The user explicitly approved the M2 recommendation to switch the default solver from
ARAP to MLS. ARAP remains fully selectable.

**Applied changes**

- `DEFAULT_SOLVER_OPTIONS.type` and `resolveSolverOptions()` with no explicit type are now `'mls'`.
  All other defaults are unchanged: 10 iterations, `1e-6` tolerance, uniform weights, MLS fallback,
  and `inversionPolicy: 'fallback'`. The iteration/tolerance fields stay in the shape even though
  MLS solves directly, so rig/session/snapshot contracts do not change.
- ARAP remains an explicit option through `createSolver('arap')` / `solveWithFallback` and the
  editor solver selector. The editor e2e switches MLS → ARAP → MLS and verifies each re-solve.
- `inversionPolicy` now has real registry semantics:
  - inverted/collapsed triangles fall back to MLS only when `fallback === 'mls'` **and**
    `inversionPolicy === 'fallback'`;
  - with `inversionPolicy === 'warn'`, the finite ARAP result is returned with its
    `arap-inverted-triangles` warning and MLS is not substituted;
  - non-finite ARAP positions still fall back whenever `fallback === 'mls'` regardless of
    `inversionPolicy`, because that result is not a usable pose. This choice is documented in the
    registry and covered by a focused test;
  - every position substitution emits `solver-fallback-mls`.
- Added an MLS exact-rest identity fast path when every contributing pin targets its rest position.
  This keeps the reset fast path byte-exact under the new default (the bench exposed a floating-point
  identity drift before this fix).
- Updated the solver-default assertions, editor/e2e expectations, and the repeated pose/reset
  benchmark label to the new default.

**Re-measured after the change** (same fixture and review pose)

| Measurement | Result |
| --- | --- |
| Browser default drag solve | **MLS, 0.7 ms** |
| Browser default preview | **1.5 ms** |
| MLS solve + field build + transform vertices | mean **3.69 ms** (3.25–5.01) |
| Preview regeneration, 8 paths | mean **3.51 ms** |
| Default 3 pose + solve + reset cycles | mean **3.94 ms** |
| ARAP solve + field build + transform vertices (explicit) | mean **136.73 ms** |
| `generateMesh(ink-gesture, defaults)` | mean **112.56 ms** |

Selecting ARAP in the editor re-solved successfully (the focused e2e confirmed the ARAP/MLS
outputs differ and undo/redo restores each selection). The default interactive path is now well
inside the 33 ms target.

**Validation:** `npm run typecheck`, `npm test` (25 files / 216 tests), `npm run build`,
`npm run test:e2e` (23 tests), and `npm run bench` (5 benchmarks) all pass.

This section supersedes the earlier "not applied" recommendation and residual risk 3
(`inversionPolicy` no-op). Remaining risks are the MLS global falloff (still not shape-aware) and
the need for a human/live visual check; no M3 work was started, and no fixture, `plan.md`, or
`investigation.md` changes were made.
