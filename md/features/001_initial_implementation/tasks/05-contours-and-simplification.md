# 05 — Contour extraction and simplification

Batch A (M1) · Depends on: 04 · Blocks: 06.

## Goal

Extract closed contours from the binary ink mask, convert them to viewBox coordinates,
simplify them without losing shape, classify outer boundaries vs holes, and filter
insignificant holes. This task stops before triangulation.

## Read first

- [../plan.md](../plan.md) §5.3 steps 3–6.
- [../investigation.md](../investigation.md) §3.2–3.3 (thin marks, components, slivers/holes).
- Task 04 raster mask and dilation APIs.

## Contract

Create modules under `packages/core/src/mesh/`:

1. `contours.ts`:
   - `extractContours(mask, options?): Contour[]`.
   - Use marching squares (or an equivalent deterministic boundary follower) at the 0.5
     threshold. Resolve saddle cases consistently; document the rule.
   - Pad the mask or handle borders so every contour closes.
   - Convert pixel coordinates to viewBox coordinates using the mask origin/pixel size.
   - `Contour` includes: points, signed area, closed flag, and orientation.
2. `simplify.ts`:
   - Deterministic Ramer–Douglas–Peucker for closed loops (split at a stable far point or
     equivalent; do not collapse a loop to <3 unique points).
   - `simplifyContour(contour, tolerance): Contour`.
   - `simplifyContours(contours, tolerance): Contour[]`.
3. `classify.ts`:
   - Classify outers and holes by orientation and/or containment. Prefer a robust
     containment test when orientation is ambiguous.
   - `filterHoles(holes, minArea): Contour[]`.
   - `groupContours(contours, minHoleArea): { outer: Contour; holes: Contour[] }[]`.
4. Export the public functions/types from the core index.

## Validation

Add Vitest tests under `packages/core/test/mesh/contours.test.ts` covering:

- a filled rectangle → one outer contour;
- a donut → one outer + one hole;
- two disjoint rectangles → two outers;
- a thin stroke survives extraction;
- saddle/checkerboard cases produce closed, non-self-crossing loops;
- RDP tolerance is respected and a closed loop keeps at least 3 points;
- tiny holes are filtered by `minHoleArea`;
- deterministic output for identical masks;
- fixture: contours after 0.5-unit dilation form one dominant outer family with holes, and
  simplification reduces point count without eliminating the figure.

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/mesh/contours.test.ts
```

## Acceptance criteria

- Contours are closed, finite, and in viewBox coordinates.
- Holes are distinguished from outer boundaries.
- Thin marks survive; tiny artifacts can be filtered by area.
- Simplification is deterministic and preserves at least 3 unique points per loop.
- No triangulation or mesh generation is introduced.

## Out of scope / do not change

- Do not triangulate, refine, or build a mesh (task 06).
- Do not add pins, solvers, rendering, or export.
- Do not modify the rasterizer to compensate for contour problems; report the issue instead.
- Do not edit the fixture or planning artifacts.

## Stop conditions

- Marching squares produces open or ambiguous loops on a valid mask → stop and report a
  minimal failing mask.
- Simplification changes topology (self-intersection, lost loop) → stop and report.
- The fixture produces an unusable contour set → report the counts/areas and wait for a
  decision rather than silently changing dilation defaults.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include contour/hole counts, simplified point counts, and any
topology concerns.
