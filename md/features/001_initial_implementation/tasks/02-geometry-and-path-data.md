# 02 — Geometry, affine transforms, path data, flattening

Batch A (M1) · Depends on: 01 · Blocks: 03, 04, 08.

## Goal

Provide the deterministic geometry foundation used by every later stage: 2D points and
vectors, SVG affine transforms, path-data parsing/normalization, Bézier helpers, path
bounding boxes, and adaptive flattening. This task has no XML, DOM, raster, or mesh code.

## Read first

- [../plan.md](../plan.md) §5.2 (geometry and rasterization), §5.8 (path normalization/export).
- [../investigation.md](../investigation.md) §3.1 (path command counts), §3.2 (flattened point count).
- Existing `packages/core/src/index.ts` and the task-01 test setup.

## Contract

Create modules under `packages/core/src/geometry/` and export them from the core index.

1. `point.ts`:
   - `Vec2` type with `x`, `y`.
   - add/subtract/scale/dot/cross/length/distance/lerp/rotate helpers.
   - `approximatelyEqual(a, b, epsilon)`.
2. `affine.ts`:
   - SVG-compatible matrix `{ a, b, c, d, e, f }`.
   - `identity`, `multiply`, `invert`, `applyToPoint`, `applyToVector`, `determinant`.
   - `parseTransformList(text)` supporting `matrix`, `translate`, `scale`, `rotate`
     (including optional center), `skewX`, and `skewY`, in a whitespace/comma-separated list.
   - **Verify composition order against real SVG behavior** (browser `getCTM` or a known
     reference); write the convention in a comment and cover it with a test. Do not guess.
3. `bezier.ts`:
   - cubic and quadratic point evaluation, derivative, splitting, bounding box.
   - flatness/error estimate for adaptive subdivision.
   - arc-to-cubic conversion (split at ≤90°).
4. `pathData.ts`:
   - Use `svg-pathdata` for `d` parsing where practical, wrapped behind this module so it can
     be replaced.
   - Normalize to absolute commands and an internal model:
     - `M`, `L`, `C`, `Q`, `Z`; convert `H`/`V` to `L`, expand `S`/`T`, convert `A` to cubics.
     - Preserve subpath boundaries, close state, and the original `d` string.
   - Types: `NormalizedPath`, `SubPath`, `PathSegment`, `CommandType`.
   - `parsePathData(d): NormalizedPath`, `serializePathData(path): string` (internal/debug).
   - `pathBoundingBox(path)`, `transformPath(path, matrix)`.
5. `flatten.ts`:
   - `flattenSubPath(subpath, tolerance): Vec2[]`.
   - `flattenPath(path, tolerance): Vec2[][]` (one polygon per subpath; closed subpaths repeat
     or explicitly mark closure — document the convention).
   - Adaptive subdivision must be deterministic and respect the tolerance.
6. Export the public functions/types from `packages/core/src/index.ts`. Keep the core free of
   DOM globals.

## Validation

Add focused Vitest tests under `packages/core/test/geometry/` covering:

- relative and absolute commands, implicit repeated commands, `H`/`V`, `S`/`T`, `A`, and `Z`;
- multiple subpaths and the fixture's 8 paths / 112 subpaths;
- bbox against the fixture's drawing bounds (approx. 13.92, 1.07 → 65.99, 78.83);
- affine composition/inversion and transform-list parsing, including the verified order;
- adaptive flattening error bound and deterministic output;
- transforming a path by an affine matrix.

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/geometry
```

## Acceptance criteria

- Parsing the fixture yields 8 paths and 112 subpaths without throwing.
- The normalized model preserves subpath boundaries and close state.
- Flattening at a small tolerance produces the expected ~4k-point scale and stays within the
  documented error bound.
- Affine composition matches verified SVG semantics.
- No XML/DOM, raster, mesh, solver, or editor code is introduced.

## Out of scope / do not change

- Do not parse SVG documents, sanitize, or compute CTMs from DOM elements (task 03).
- Do not rasterize, extract contours, triangulate, solve, or render.
- Do not change the fixture or planning artifacts.

## Stop conditions

- `svg-pathdata` cannot represent a required command cleanly → wrap the gap in this module
  and document it; do not leak the library's types into later tasks.
- SVG transform composition cannot be verified → stop and report the ambiguity rather than
  silently choosing an order.
- Any need for browser DOM APIs → stop; this module must remain headless.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the verified transform-order convention and any parser
limitations.
