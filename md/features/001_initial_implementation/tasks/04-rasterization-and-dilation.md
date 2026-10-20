# 04 — Rasterization, fill rules, dilation

Batch A (M1) · Depends on: 02 · Blocks: 05.

## Goal

Rasterize normalized/flattened SVG paths into a deterministic mask that honors `nonzero` and
`evenodd` fill rules, compound subpaths, holes, and multiple path elements. Add a distance
transform and configurable dilation so thin/disconnected ink can be bridged before contour
extraction.

## Read first

- [../plan.md](../plan.md) §5.2 (rasterization), §5.3 steps 1–2 (dilation).
- [../investigation.md](../investigation.md) §3.2 (component/thickness/dilation evidence).
- Task 02 flattening and path model.

## Contract

Create modules under `packages/core/src/raster/`:

1. `mask.ts`:
   - `RasterMask` with `width`, `height`, `origin` (viewBox), `pixelSize`, and
     `data: Uint8Array` (1 = ink).
   - `createMask(bounds, resolution): RasterMask` where resolution is the longest-side pixel
     count (default 2048, hard cap e.g. 4096).
   - Deterministic pixel-center sampling.
2. `scanline.ts`:
   - `rasterizePaths(paths, options): RasterMask`.
   - Input paths carry flattened polygons and a fill rule.
   - Implement an active-edge-table scanline fill supporting:
     - `nonzero` winding,
     - `evenodd` parity,
     - multiple subpaths/holes,
     - union of multiple path elements,
     - horizontal edges and shared vertices without double-filling.
   - No anti-aliasing required; document the sampling convention.
3. `distance.ts`:
   - `distanceTransform(mask): Float32Array` (distance from ink in pixels).
   - Use a deterministic two-pass chamfer metric; document the approximation.
4. `dilate.ts`:
   - `dilateMask(mask, radiusPx): RasterMask`.
   - `dilationInPixels(dilationViewBoxUnits, mask): number`.
   - Default dilation is 0.5 viewBox units; 0 is valid.
5. Export the public functions/types from the core index.

## Validation

Add Vitest tests under `packages/core/test/raster/` covering:

- a rectangle fills the expected area;
- a donut with `nonzero` and `evenodd` preserves the hole;
- a compound path with multiple subpaths and opposite winding behaves correctly;
- two disjoint rectangles remain two components;
- negative-origin viewBox mapping;
- dilation radius conversion and component counts on the fixture:
  - 0 units → many components,
  - 0.5 units → one dominant component (the investigation measured one);
- deterministic output for identical input;
- resolution caps and empty/degenerate paths are handled without NaN.

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/raster
```

## Acceptance criteria

- Fill rules and holes are correct for simple and compound paths.
- The fixture raster has ~10–11% ink coverage at the default resolution.
- Dilation at 0.5 viewBox units joins the fixture into one dominant component.
- Output is deterministic and bounded by the resolution cap.
- No contour extraction, triangulation, or solver code is introduced.

## Out of scope / do not change

- Do not extract contours or simplify them (task 05).
- Do not triangulate, mesh, solve, or render.
- Do not use canvas/WebGL/native image libraries; this must stay pure TypeScript.
- Do not edit the fixture or planning artifacts.

## Stop conditions

- The scanline fill cannot handle a required fill-rule case correctly → stop and report with a
  minimal failing path; do not approximate silently.
- Dilation destroys thin marks or produces unexpected component counts → record the measured
  behavior and report; do not change the default without evidence.
- Performance is catastrophic at 2048 px → report timings and a proposed cap; do not silently
  lower the default resolution.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include measured coverage, component counts, and raster timings.
