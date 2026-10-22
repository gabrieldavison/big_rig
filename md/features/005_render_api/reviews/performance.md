# Render-layer performance snapshot (feature 005, task 11)

Date: 2026-10-22. Environment-specific, order-of-magnitude evidence; not a
benchmark suite and not a regression gate. Absolute numbers are not asserted in
any test.

## Environment

| Item | Value |
| --- | --- |
| Date | 2026-10-22 |
| Machine | Apple M1 Pro (arm64), macOS 27.0 (Darwin 26A428), AC power, no other heavy processes started by this gate |
| Node | v24.18.0, npm 11.16.0 |
| Browser | Chromium 156.0.8078.4 (Playwright chromium r1248), headless, via `@playwright/test` 1.64.1 |
| Fixtures | `fixtures/ink-gesture.svg` + `fixtures/ink-gesture.rig.json` (8 paths; 1377 vertices / 2154 triangles; 6 pins, 2 fixed, saved non-identity pose); `fixtures/sketch.svg` (214 paths; 524 vertices / 644 triangles; mesh generated, 3 pins added) |
| Solvers | `ink-gesture` MLS (rig default) and ARAP; `sketch` ARAP |

Solver option notes (they change the numbers by more than an order of magnitude):

- `ink-gesture.rig.json` stores `solver.influence: 'local'`, so
  `session.setSolverOptions({ type: 'arap' })` keeps **local** influence — that is
  the "ink-gesture ARAP" column below.
- The same fixture at the documented whole-layer default
  (`{ type: 'arap', influence: 'layer' }`) is recorded separately.
- `sketch.svg` has no rig, so its session uses the default `influence: 'layer'`.

## Method

- Public APIs only: `loadRig` / `parseSvg` / `generateMesh` /
  `createSessionFromParsed` / `session.addPin` / `session.setPinPosition` /
  `session.setSolverOptions` / `session.solve` / `session.exportSVG`, and
  `mountRig` / `view.paint` / `view.render` / `view.remount` / `view.exportSVG`.
  No source change, no instrumentation committed.
- Two lanes, same machine, same session setup:
  - **Browser lane (primary table).** A temporary Playwright script opened the
    animation demo on an isolated port (`npx vite apps/animation-demo --port 4793
    --strictPort`), took `window.bigRigView`, and measured in the page with
    `performance.now()`. Mount cost was measured by mounting the same session into
    a scratch container through `mountRig` (mount + dispose), remount through
    `view.remount()` on the demo view. `paint()` was measured by alternating two
    solved fields at one movable pin (`pin-3 ± (3, 2)` from the saved pose) so
    every iteration writes at least one `d`. `solve()` and `exportSVG()` were
    called directly on the session/view. The script was deleted after the run.
  - **Node lane (supporting table).** A temporary untracked Vitest file measured
    the same calls in Node (same machine, V8 from Node 24.18). `paint()` in Node is
    `deformedPathData(...)` — the pure reconstruction work without DOM writes —
    because there is no DOM in the Node lane.
- Warm single runs: one warm-up call, then 5 repetitions for solve/export/mount
  and 10 for interactive steps and paint; the median is reported with the min–max
  of the sampled calls. The whole browser script was run twice on the same day;
  the table reports the two run medians (identical to ±10%).
- Setup excluded from every measured row: rig load/parse for `ink-gesture`
  (27.5 ms in Node), and `parseSvg` + `generateMesh` + session + 3 pins for
  `sketch` (118.3 / 118.7 ms browser, 131.6 ms Node; of which `generateMesh` is
  114.5–114.7 ms browser, 126.3 ms Node).
- `paint()` rows are `view.paint(field, { tolerance })`; the row label's path
  counts are the artwork paths written by that call (`FrameTiming.paths`).
- Encoding: `solve()` and `exportSVG()` are full runs from the rest mesh;
  `solve({interactive: true})` is one warm-started ARAP step after a full solve.
  Interactive is history-dependent (README rule) and is not a reproducible frame.

## Snapshot (browser lane, Chromium 156)

| Operation | ink-gesture MLS | ink-gesture ARAP (influence `local`, fixture-saved) | sketch ARAP (influence `layer`) |
| --- | --- | --- | --- |
| mount / remount (one-time, browser) | **0.8 / 0.8 ms** (8 paths) | **0.8 / 0.7–0.8 ms** (8 paths) | **3.9–4.2 / 4.0 ms** (214 paths) |
| `solve()` full | **0.6–0.7 ms** | **6.0–6.2 ms** | **141.7–145.6 ms** |
| `solve({interactive:true})` one step | **0.6 ms** | **0.6 ms** | **0.2 ms** |
| `paint()` @0.01 (8 / 214 paths) | **1.8 ms** (8 written) | **1.8–2.0 ms** (1 written) | **4.5–4.8 ms** (203 written) |
| `paint()` @0.05 | **1.5–1.6 ms** | **1.5 ms** | **3.2 ms** |
| `exportSVG()` | **3.6 ms** (18 992 chars) | **3.7 ms** (19 403 chars) | **12.0–12.2 ms** (44 558 chars) |

Supplementary row for the ARAP influence contrast (browser lane):

| Operation | ink-gesture ARAP (`influence: 'layer'`, documented default) |
| --- | --- |
| `solve()` full | **116.6–116.8 ms** |
| `solve({interactive:true})` one step | **0.5 ms** |
| `paint()` @0.01 / @0.05 | **1.5–1.6 / 1.4 ms** (8 written) |
| `exportSVG()` | **3.0–3.1 ms** (19 403 chars) |
| `render({mode:'full'})` (solve + paint) | **119.1–128.6 ms** |

`render()` totals for the primary table (solve + paint, same lane): ink MLS
**2.1–2.2 ms**, ink ARAP local **7.7–8.5 ms**, sketch ARAP **147.7–154.3 ms**.

## Snapshot (Node lane, Node 24.18)

Same sessions and poses; `paint` here is `deformedPathData` without DOM writes.

| Operation | ink-gesture MLS | ink-gesture ARAP | sketch ARAP |
| --- | --- | --- | --- |
| `solve()` full | 0.98 ms (0.69–1.52) | 10.48 ms (8.71–12.64) | 137.1 ms (134.0–139.8) |
| `solve({interactive:true})` one step | 0.64 ms (0.56–0.77) | 0.67 ms (0.64–0.84) | 0.27 ms (0.26–0.30) |
| `deformedPathData` @0.01 | 5.29 ms (5.13–5.44) | 5.38 ms (5.19–5.61) | 6.35 ms (6.21–6.76) |
| `deformedPathData` @0.05 | 2.97 ms (2.78–3.20) | 3.35 ms (3.30–3.66) | 4.89 ms (4.39–4.95) |
| `exportSVG()` | 8.74 ms (8.42–9.47) | 8.49 ms (7.88–9.70) | 17.2 ms (16.7–19.6) |
| setup (excluded) | `loadRig` 27.5 ms | `loadRig` 27.5 ms | `parseSvg`+`generateMesh`+session+3 pins 131.6 ms (`generateMesh` 126.3 ms) |

A 50-repetition warm check of the ink MLS `deformedPathData` cost confirmed the
Node lane is stable and lane-specific, not an artefact of few samples:
**5.29 ms** @0.01 and **2.87 ms** @0.05 for the one-pin field, **4.97 ms** @0.01
for the rig's saved pose. For `sketch` the deterministic `rest + (1, 0)` field
(the investigation method) measures 5.40 ms @0.01 and 4.87 ms @0.05, i.e. within
noise of the pin-solved field above.

## Observations

1. **Mount is one-time and cheap.** `mountRig` (sanitize + parse + import + pair)
   costs 0.8 ms for the 8-path fixture and ~4 ms for the 214-path fixture in
   Chromium; `remount()` costs the same. No row shows a mount cost anywhere near a
   solve on the heavy fixture, and no frame re-runs those steps.
2. **`paint()` performs no solve.** Every measured paint returned
   `mode: 'paint'`, `solveMs: 0`. Wrapping `session.solve` with a counter during the
   gate saw **0** solve calls for `view.paint(...)` and **1** for
   `view.render({mode:'full'})`. Paint is 1.4–4.8 ms in Chromium for both
   fixtures, and it is the dominant cost only where the solve is cheap (ink MLS:
   solve 0.6 ms, paint 1.8 ms).
3. **A second render at the same pose does not re-mount or re-sanitize.** A second
   `render({mode:'full'})` at an unchanged pose reported `paths: 0` (no `d`
   writes), and the mounted root plus every `<path>` element was still the **same
   object** after render/paint (`stableNodes: true`). Sanitizing and parsing exist
   only in the mount path in `packages/view/src/view.ts`, so there is no code path
   for a re-sanitize outside `mountRig`/`remount`.
4. **Identity paint is a no-op/rest restore.** Not re-measured here (it is a
   `return` before any reconstruction plus `originalPathData` writes): the unit
   contract covers it (`packages/view/test/paths.test.ts`,
   `packages/view/test/view.test.ts`) and the browser specs assert `showRest`
   restores source geometry. The bench records the pure identity
   `deformedPathData` call at ~0.0004 ms (2.85 M calls/s).
5. **Paint is write-minimal.** ARAP with the fixture's `influence: 'local'` rewrote
   only **1 of 8** paths per moved pin (the rest kept byte-identical `d`); the
   whole-layer solve rewrote all 8. On `sketch`, a single moved pin under `layer`
   influence rewrote **203 of 214** paths, i.e. the write count tracks visible
   change, not the record count.
6. **Tolerance 0.05 is measurably cheaper than 0.01** in every column (≈15–45%
   less paint time), which supports the demo's playing/paused split
   (`PREVIEW_CURVE_TOLERANCE` while playing, `CURVE_TOLERANCE` paused).
7. **No per-frame regression on the demo.** The demo's full render on
   `ink-gesture` is 2.1–2.2 ms total for MLS and 7.7–8.5 ms for ARAP(local);
   the investigation baseline for the same fixture was 2.0–8.1 ms solve plus
   2.4–7.3 ms patch. The measured path stays at or below the low end of that
   baseline, so the interactive path did not regress (the demo still full-solves,
   D1).
8. **Influence mode dominates ARAP cost by ~20×, not mesh size.** `ink-gesture`
   ARAP full solve is 6.0–6.2 ms at `influence: 'local'` and 116.6–116.8 ms at
   `influence: 'layer'`, on the same 1377-vertex mesh. Paint and export are
   unchanged by the mode. Interactive one-step cost is ~0.5–0.6 ms in both modes
   and 0.2 ms on `sketch`.
9. **Node vs Chromium differ by 2–3× on the same code.** Node 24.18 spends
   5.29 ms on ink `deformedPathData` @0.01 where Chromium 156 spends 1.8 ms for
   reconstruction *plus* 8 attribute writes; export shows the same ratio
   (8.7 ms vs 3.6 ms). Solve times agree within noise. The investigation §3.5
   baselines (2.0–8.1 ms MLS solve, 2.4–7.3 ms patch, 7.5–13.1 ms export) match
   the Node lane; the browser lane is faster. Neither lane changes the
   order-of-magnitude conclusions.
10. **Two documented baselines are not reproduced exactly, in the same order of
    magnitude:** investigation `sketch` interactive step 0.4–2.3 ms (measured
    0.2–0.27 ms), sketch patch 12.1 ms (measured 3.2–4.8 ms), sketch export
    31.6 ms (measured 12.0–17.2 ms), sketch full ARAP 154 ms (measured
    141.7–145.6 ms). The investigation itself labels its numbers
    order-of-magnitude; no doc claim is contradicted, and no doc was changed to
    match these numbers.
11. **Export size is stable** across solver modes (18 992 / 19 403 chars on
    `ink-gesture` for MLS/ARAP; 44 558 chars on `sketch`), consistent with the
    exporter being structure-preserving and solver-independent.

## Open point

The unexplained **154 ms full ARAP solve on `sketch.svg`** (investigation §3.5)
stays out of scope. This snapshot reproduces it (141.7–145.6 ms in Chromium,
137.1 ms in Node) and adds one observation: the same whole-layer ARAP solve costs
116.6–116.8 ms on the larger ink mesh, so the cost tracks the whole-layer ARAP
path rather than sketch's mesh size. That is an observation, not a verified
cause; the candidate explanations in the investigation (per-component ARAP cost,
influence-region handling, CG iteration count) are still unresolved and belong to
whichever feature next touches solve performance.
