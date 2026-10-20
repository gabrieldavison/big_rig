# 17 — M3 visual and export review gate

Batch C (M3) · Depends on: 13, 15, 16 · Blocks: 18+.

## Goal

Verify that the vector export is genuinely faithful and consistent with the editor preview:
no-op fidelity, compound paths/holes, transforms, and a representative pose. Produce the M3
review artifact. This is the plan's **implementation review gate** before persistence and
runtime work.

## Read first

- [../plan.md](../plan.md) §10 Milestone 3, §11.3 (visual/raster comparison), §12 (fidelity
  targets), §1 (product outcome).
- [../investigation.md](../investigation.md) §3.4 (implications), §5.4 (export approach).
- Tasks 13 (editor preview), 15 (reconstruction), 16 (export).

## Contract

1. Add raster comparison tooling if not already present:
   - dev dependencies `@resvg/resvg-js`, `pngjs`, `pixelmatch` (and typings as needed);
   - a deterministic rasterization helper for tests.
2. Add visual/structural tests under `packages/core/test/visual/`:
   - **No-op:** rasterize the source and the identity export at the same size; pixel diff must
     be within an anti-aliasing tolerance.
   - **Pose:** export a translated/limb-moved pose; assert the drawing moved, the path/subpath
     counts are preserved, and the output remains valid vector SVG.
   - **Holes:** use a donut/compound-path fixture; assert hole pixels remain background after
     deformation.
   - **Preview vs export:** render the editor preview geometry and the exported geometry at the
     same viewBox and compare within the documented tolerance. If a browser is required, use a
     Playwright page and mark manual visual verification explicitly.
3. Check the fixture:
   - 8 paths, 112 subpaths before and after export;
   - every output path is a `<path>`, no `<image>` raster;
   - no external references;
   - output opens in the browser and a vector editor (manual if available).
4. Write `md/features/001_initial_implementation/reviews/m3-review.md` with:
   - commands and results;
   - pixel-diff results and tolerances;
   - subpath/hole/transform evidence;
   - preview/export consistency;
   - output size and segment growth;
   - remaining visual/fidelity limitations;
   - gate decision: pass, pass-with-caveats, or block.
5. Update the task status/progress in `entry.md`.

## Validation

Run at minimum:

```bash
npm run typecheck
npm test
npm run test:e2e
```

Plus the raster comparison tests and the manual export checklist from plan §11.5.

## Acceptance criteria

- No-op export matches the source rendering within tolerance.
- Compound paths and holes survive export.
- Transformed groups remain correct.
- Preview and export use the same reconstruction contract and match within tolerance.
- The exported fixture is genuine SVG vector artwork with no embedded raster.
- The review explicitly records limitations and a gate decision.

## Out of scope / do not change

- Do not implement persistence, editor save/load, or the runtime example.
- Do not change the approved export contract to make a diff pass; report the trade-off.
- Do not accept a raster fallback or a dropped compound subpath.
- Do not edit the fixture or planning artifacts beyond the review artifact and progress notes.

## Stop conditions

- No-op raster diff exceeds the agreed tolerance → stop and report the visual difference.
- Holes/compound paths or transforms are wrong → stop; this is a correctness failure.
- Preview and export differ materially → stop and report the divergence source.
- Visual verification is unavailable and the structural evidence is insufficient → mark the
  gate unverified and request human review.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the review path, pixel-diff metrics, subpath/hole evidence,
and gate decision.
