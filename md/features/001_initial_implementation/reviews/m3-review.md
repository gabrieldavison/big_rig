# M3 review — vector deformation and export

Date: 2026-10-20  
Task: [17 — M3 visual and export review gate](../tasks/17-m3-review-gate.md)  
Feature: initial implementation (`ink-gesture.svg` fixture)  
Evidence assets: [`assets/`](assets/)

## Gate outcome

| Item | Result |
| --- | --- |
| Raster comparison tooling added | Yes — `@resvg/resvg-js` 2.6.2, `pngjs` 7.0.0, `pixelmatch` 8.0.0, `@types/pngjs` 6.0.5; deterministic helper in `packages/core/test/visual/raster.ts` |
| No-op source vs identity export | **Pass** — 0 / 336,000 pixels differ (0.0000%) at 480×700 |
| Pose export moves the drawing | **Pass** — 30,474 / 336,000 pixels differ (9.0696%); ink centroid moved 36.85 px |
| Path/subpath preservation | **Pass** — fixture stays 8 paths / 112 subpaths before and after export; all 8 output shapes are `<path>` |
| Compound-path holes survive deformation | **Pass** — evenodd donut keeps 2 subpaths, 25/25 sampled hole pixels remain background, ring sample remains ink |
| Transformed groups remain correct | **Pass** — `translate(10 20) scale(2)` preserved; local move lands at `(10.000, 5.000)`; 2 subpaths retained |
| Preview vs export | **Pass** — final-tolerance preview and export are pixel-identical; browser comparison 0 / 337,440 pixels, max channel delta 0 |
| Drag-time preview vs export | **Pass with documented tolerance** — 35 / 336,000 pixels (0.0104%) at preview tolerance 0.05 vs export 0.01 |
| No embedded raster / external references | **Pass** — no `<image>`, `<script>`, event handlers, `NaN`/`Infinity`, or non-fragment `href`/`src`/`srcset` |
| Output opens/renders in a browser | **Pass (headless)** — Chromium imports the downloaded SVG and renders preview/export to canvases; screenshot `assets/m3-browser-pose.png` |
| Output opens in a vector editor | **Unverified** — no vector editor was available in this environment |
| Human live visual inspection | **Unverified** — review is headless (resvg + Chromium screenshots); no physical human review |
| Gate decision | **Pass with caveats** — all automated/structural acceptance checks pass; human/vector-editor checks remain explicitly unverified |

No failure was waived, no export contract was changed, and no raster fallback or dropped
compound subpath was accepted.

## Reproduction commands and results

Run from the repository root on Node 24.18.0 / npm 11.16.0 / TypeScript 7.0.2 / Vitest 5.0.5 /
Playwright 1.64.1:

```bash
npm run typecheck          # pass
npm test                   # 28 files / 243 tests pass
npm run test:e2e           # 25 Playwright tests pass
npm run build              # pass (editor bundle warning: 522.67 kB / 165.94 kB gzip)
npx vitest run packages/core/test/visual --reporter=verbose   # 6 visual tests pass
M3_WRITE_EVIDENCE=1 npx vitest run packages/core/test/visual  # refresh PNG/SVG evidence
M3_WRITE_EVIDENCE=1 npx playwright test apps/editor/test/m3-visual-export.spec.ts
```

The visual test logs the measured metrics printed below. The evidence-writing commands are
opt-in (`M3_WRITE_EVIDENCE=1`) so ordinary `npm test` / `npm run test:e2e` remain read-only.

## Raster methodology and tolerances

- Renderer: `@resvg/resvg-js` `Resvg` for both images in every core comparison, fixed
  width 480 px (fixture, aspect-preserving height 700 px), opaque white background,
  `loadSystemFonts: false`, `logLevel: 'off'`. The browser comparison uses the same
  Chromium canvas and scale for both SVGs.
- Diff: `pixelmatch` with default OKLab `threshold: 0.1` and `includeAA: false`, so
  anti-aliased edge pixels are ignored rather than counted as errors.
- Tolerances encoded in `packages/core/test/visual/m3-visual.test.ts`:
  - no-op / final preview-vs-export: `NOOP_MAX_DIFF_RATIO = 0.001` (0.1%);
  - pose must visibly change: `POSE_MIN_DIFF_RATIO = 0.01` (1%);
  - drag-time preview (0.05 curve tolerance) vs export (0.01): `DRAG_PREVIEW_MAX_DIFF_RATIO = 0.02` (2%).
- Measured diffs are far below every threshold; no tolerance was loosened.

## Pixel-diff results

| Comparison | Raster | Changed pixels | Ratio | Notes |
| --- | --- | ---: | ---: | --- |
| Source fixture vs identity export | 480×700 | 0 / 336,000 | 0.0000% | fast path returns sanitized source text exactly |
| Source vs M2 review pose export | 480×700 | 30,474 / 336,000 | 9.0696% | ink centroid delta 36.85 px |
| Transformed group before vs after | 300×300 | 4,608 / 90,000 | 5.1200% | translation `(20,10)` root units |
| Donut before vs after non-affine warp | 300×300 | 9,222 / 90,000 | 10.2467% | hole region stays background |
| Final preview vs export | 480×700 | 0 / 336,000 | 0.0000% | same reconstruction and options |
| Drag preview (0.05) vs export (0.01) | 480×700 | 35 / 336,000 | 0.0104% | documented drag-time tolerance only |
| Browser preview vs downloaded export | 480×703 | 0 / 337,440 | 0.0000% | max channel delta 0; Chromium canvas |

Evidence files:

- No-op: [`assets/m3-noop-source.png`](assets/m3-noop-source.png),
  [`assets/m3-noop-export.png`](assets/m3-noop-export.png),
  [`assets/m3-noop-diff.png`](assets/m3-noop-diff.png).
- Pose: [`assets/m3-pose-export.png`](assets/m3-pose-export.png),
  [`assets/m3-pose-diff.png`](assets/m3-pose-diff.png),
  [`assets/m3-fixture-pose.svg`](assets/m3-fixture-pose.svg).
- Transform: [`assets/m3-transform-export.png`](assets/m3-transform-export.png),
  [`assets/m3-transform-diff.png`](assets/m3-transform-diff.png),
  [`assets/m3-transform-export.svg`](assets/m3-transform-export.svg).
- Holes: [`assets/m3-holes-before.png`](assets/m3-holes-before.png),
  [`assets/m3-holes-after.png`](assets/m3-holes-after.png),
  [`assets/m3-holes-diff.png`](assets/m3-holes-diff.png).
- Preview/export: [`assets/m3-preview-vs-export.png`](assets/m3-preview-vs-export.png),
  [`assets/m3-preview-vs-export-diff.png`](assets/m3-preview-vs-export-diff.png),
  [`assets/m3-drag-preview-vs-export-diff.png`](assets/m3-drag-preview-vs-export-diff.png).
- Browser render: [`assets/m3-browser-pose.png`](assets/m3-browser-pose.png).

## Subpath, hole, and transform evidence

### Fixture structure

- Source: **8 `<path>` elements / 112 subpaths**, original `viewBox`
  `11.969478988647461 -0.8742710113525392 55.97249526977539 81.67250747680664`.
- Pose export: **8 `<path>` / 112 subpaths**, same `viewBox`.
- Every output shape is a genuine `<path>`; zero `<image>` elements. No `<script>`,
  `on*` handler, `NaN`/`Infinity`, or non-fragment `href`/`src`/`srcset` is present.
- The downloaded document re-parses in core and in Chromium; the browser renders it.

### Compound-path hole

The synthetic 30×30 evenodd donut (`M2 2 H18 V18 H2 Z M6 6 H14 V14 H6 Z`) is exported
through a non-affine four-corner field (corners moved to `(1,2)`, `(31,1)`, `(29,31)`,
`(2,28)`). The export keeps one path with **2 subpaths** and `fill-rule="evenodd"`.
The rest hole center sample is background at pixel `(100,100)`; the deformed hole center
maps to root `(11.333, 10.333)` and pixel `(113,103)`. A 5×5 patch at that center is
**25/25 background pixels**, while the sampled ring point `field(4,4)` is ink. Evidence
images show the hole moving and warping, not filling in.

### Transformed group

A path inside `<g transform="translate(10 20) scale(2)">` is exported with the group
transform unchanged and both compound subpaths retained. A root translation of `(20,10)`
maps group-local `(0,0)` to **`(10.000, 5.000)`** after the CTM inverse, exactly as
required; the transformed raster changes by 5.12% of pixels.

## Preview/export consistency

- Editor preview and export both call `computeDeformedPathData`. The final-tolerance
  preview `d` strings are identical to the exported `d` strings for all 8 fixture paths.
- Core raster comparison at 480×700: **0 changed pixels**.
- Drag-time preview intentionally uses `curveTolerance: 0.05` (export uses `0.01`). It
  differs from export by **0.0104%** of pixels on the review pose, below the 2% test cap
  and consistent with the documented drag-time tolerance.
- Playwright imports the fixture, adds/drags a pin, serializes the mounted preview SVG,
  downloads the exported SVG, renders both in Chromium canvases at 480×703, and reports
  **0 / 337,440 changed pixels with max channel delta 0**.

## Output size and segment growth

Review pose on the real fixture, export defaults (precision 3, curve tolerance 0.01,
max depth 8):

| Metric | Source | Export | Growth |
| --- | ---: | ---: | ---: |
| Text size | 12,220 bytes | 23,859 bytes | 1.95× |
| Drawing segments (normalized `M/L/C/Q/Z` segments, excluding `M`) | 630 | 751 | 1.19× |
| Paths | 8 | 8 | 1.00× |
| Subpaths | 112 | 112 | 1.00× |

Built-core export timing for the same pose (10 runs): **median 5.63 ms**, range
5.22–13.95 ms — well inside the plan's < 300 ms export target. The size/segment growth is
the expected cost of adaptive Bézier subdivision; no cap is exceeded.

## Remaining visual/fidelity limitations

1. **Human and vector-editor review are unverified.** The review is headless: resvg raster
   comparison plus a Chromium canvas comparison and screenshot. A person should still open
   `assets/m3-fixture-pose.svg` in a browser and, if possible, a vector editor to confirm
   subjective fidelity and editability.
2. Resvg is not the browser's SVG engine. The no-op identity comparison is exactly equal
   because both images are the same text; the pose and hole metrics use resvg's
   anti-aliasing. Chromium preview/export comparison mitigates this for the editor path,
   but no perceptual metric or reference-image baseline is used.
3. The hole and transformed-group cases use synthetic fixtures. The supplied artwork has
   no native compound holes or transformed groups; the fixture-native structure check is
   8 paths / 112 subpaths.
4. Pixel ratios depend on render size; 480 px width (and 300 px for the small synthetic
   fixtures) is the documented review scale. The tests encode those tolerances rather than
   a general perceptual bound.
5. Drag-time preview still differs by the documented 0.05 tolerance until pointer-up;
   final preview/export are exact. This is a deliberate interaction trade-off, not export
   divergence.
6. Export rewrites only `d`; definition/reference paths (clip/mask/filter/use) are preserved
   but not deformed, and unsupported content is preserved with warnings (task 16 behavior).
   None of that content exists in the fixture, so it was not exercised visually here.
7. MLS remains global rather than shape-aware on thin/disconnected marks (carried from the
   M2 gate); this review did not change solver or mesh defaults.
8. The editor production bundle is 522.67 kB (165.94 kB gzip) with a Vite chunk-size
   warning; no export-specific size regression was introduced.
9. No persistence, save/load, rig schema, or runtime-example work was started.

## Decision

**Pass with caveats.** The no-op export is pixel-identical, the pose visibly deforms while
preserving all 8 paths / 112 subpaths, compound holes and transformed groups remain correct,
and final preview/export geometry is identical in both resvg and Chromium. The only
substantive gaps are the explicitly unverified human/vector-editor inspection and the
headless renderer limitation; neither is evidence of a correctness failure. Continuing past
the gate is approved on that basis, with those checks left open for task 24 or a human
reviewer.
