# 06 — Constrained triangulation, refinement, mesh validation

Batch A (M1) · Depends on: 03, 05 · Blocks: 07, 08.

## Goal

Turn the outer/hole contours into a validated, deterministic triangular mesh in viewBox
coordinates. The mesh must cover the dilated ink silhouette, respect holes, have useful
interior density for deformation, and expose the generator options and statistics needed by
the editor and rig.

## Read first

- [../plan.md](../plan.md) §5.3 steps 7–10, §5.1 `MeshOptions`, §6.2 mesh document shape.
- [../investigation.md](../investigation.md) §3.3 (prototype mesh counts/quality), §8
  (triangulator robustness risk).
- Tasks 03 (parsed paths), 04 (mask/dilation), 05 (contours).

## Contract

Create `packages/core/src/mesh/generate.ts`, `triangulate.ts`, `quality.ts`, and a
triangulator adapter.

1. Public API:
   ```ts
   export interface MeshOptions {
     rasterResolution?: number;   // default 2048
     dilation?: number;           // viewBox units, default 0.5
     simplifyTolerance?: number;  // viewBox units, default 0.08
     targetEdgeLength?: number;   // viewBox units, default 1.0
     minHoleArea?: number;        // viewBox², default 0.02
     maxComponents?: number;      // safety limit
   }

   export interface MeshData {
     vertices: Vec2[];
     triangles: [number, number, number][];
     generator: { name: string; version: number; options: Required<MeshOptions> };
     stats: { vertexCount: number; triangleCount: number; bbox: BBox; components: number };
     warnings: Warning[];
   }

   export function generateMesh(parsed: ParsedSvg, options?: MeshOptions): MeshData;
   ```
2. Pipeline:
   - flatten + rasterize + dilate (tasks 02/04) using the parsed paths and fill rules;
   - extract/simplify/classify contours (task 05);
   - filter holes below `minHoleArea`;
   - triangulate with a constrained Delaunay adapter that supports holes and Steiner points;
   - add interior points on a deterministic grid or farthest-point sampling at
     `targetEdgeLength`, avoiding constraint edges and duplicate points;
   - remove degenerate triangles and duplicate vertices without creating holes;
   - validate indices, finite coordinates, triangle orientation, and deterministic output.
3. Triangulator decision:
   - Start with `poly2tri` behind `Triangulator`.
   - If it fails or produces unusable slivers on the fixture, evaluate
     `delaunator` + `@kninnug/constrainautor` and record the decision.
   - Do not leak the triangulator's point/triangle types into the public API.
4. Defaults must be the plan defaults. Any tuning must be recorded with measured evidence.
5. Export the public functions/types from the core index.

## Validation

Add tests under `packages/core/test/mesh/generate.test.ts` and a small benchmark:

- simple rectangle and donut meshes cover the expected region and exclude holes;
- fixture with defaults generates a finite mesh with no degenerate triangles;
- triangle/vertex counts are in a plausible range (roughly 500–5,000 triangles at the
  default; the prototype measured ~2.3k);
- sampling points inside the dilated mask are covered by at least one triangle;
- sampling points inside filtered holes are not covered;
- identical input produces byte-equivalent vertex/triangle arrays;
- a hostile/tiny/sliver contour set fails gracefully or is cleaned, not emitted invalid;
- generation time at defaults is measured (target < 1 s).

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/mesh
```

## Acceptance criteria

- The fixture produces a deterministic, valid, shape-following mesh with holes respected.
- The mesh is not a bounding-box grid and covers thin marks after dilation.
- Vertex/triangle arrays are suitable for ARAP (no NaN, no degenerate indices/areas).
- Generator options and stats are serializable into a rig.
- No pins, solvers, rendering, or export are introduced.

## Out of scope / do not change

- Do not insert pins or solve deformation (tasks 08–11).
- Do not build editor UI or export SVG.
- Do not add manual bridge/region tools.
- Do not edit the fixture or planning artifacts.

## Stop conditions

- `poly2tri` fails on the fixture and the fallback also fails → stop and report the failing
  contour set with counts and a reproducible test.
- Mesh quality is unusable (slivers, uncovered ink, inverted triangles) → report measurements
  and options; do not silently change the public defaults.
- Generation exceeds the 1 s target by a large margin → report timings and a mitigation; do
  not hide it with a lower default without approval.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the chosen triangulator, vertex/triangle counts, hole
counts, generation time, and any quality caveats.
