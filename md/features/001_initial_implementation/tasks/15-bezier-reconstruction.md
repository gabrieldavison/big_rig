# 15 — Adaptive Bézier reconstruction and vector preview

Batch C (M3) · Depends on: 03, 11, 12, 14 · Blocks: 16, 17.

## Goal

Replace the dense polyline preview with adaptive cubic reconstruction that is accurate enough
for export. Deform original path commands through the field, subdivide only where the
deformation requires it, preserve subpaths/closure, and keep the identity/no-op path exact.

## Read first

- [../plan.md](../plan.md) §5.8 (reconstruction/export, identity fast path), §11.1 (unit
  tests), §12 (fidelity targets).
- [../investigation.md](../investigation.md) §5.4 (Bézier trade-offs), §8 (output-growth risk).
- Tasks 02 (path model), 03 (path records/CTM), 11 (field), 12 (preview integration).

## Contract

Create `packages/core/src/svg/reconstruct.ts` and, if useful, `packages/core/src/svg/deform.ts`.

1. Public API:
   ```ts
   interface ReconstructOptions {
     precision?: number;          // decimal places, default 3
     curveTolerance?: number;     // viewBox units, default 0.01
     maxSubdivisionDepth?: number;// default 8
   }
   function reconstructSubPath(subpath: SubPath, field: DeformationField, options?): string;
   function computeDeformedPathData(
     record: PathElementRecord,
     field: DeformationField,
     options?: ReconstructOptions
   ): string;
   ```
2. Identity fast path:
   - If the field is identity (all pins at rest / no deformation), return the original `d`
     unchanged. Do not round-trip through the internal model.
3. Reconstruction:
   - Emit absolute `M`, `L`, `C`, `Q`, `Z` as appropriate; normalize arcs/quadratics from
     task 02.
   - Transform points in root viewBox space, then inverse-map into the path's local space
     using the record CTM (task 03) so styles/transforms stay valid.
   - For a line, keep `L` when the transformed midpoint stays within tolerance of the chord;
     otherwise treat it as a cubic and subdivide.
   - For a cubic/quadratic, recursively split with de Casteljau. Transform the sub-curve's
     control points; compare the transformed cubic against transformed on-curve samples at
     t = 0.25/0.5/0.75. Split when the error exceeds `curveTolerance`.
   - Stop at `maxSubdivisionDepth`; report a warning or cap rather than emitting invalid
     geometry.
   - Preserve subpath boundaries and explicit close commands.
4. Numeric output:
   - Round to `precision`; strip insignificant trailing zeros; never emit NaN/Infinity.
   - Keep output deterministic.
5. Editor integration:
   - Replace the polyline preview with this shared reconstruction. A looser drag-time
     tolerance is allowed only if the final pointer-up preview uses the export tolerance and
     the difference is measured/documented.
   - Keep the identity/reset path exact.
6. Export from the core index.

## Validation

Add tests under `packages/core/test/svg/reconstruct.test.ts`:

- identity field → original `d` string unchanged;
- pure translation → geometry translated, subpath/Z count preserved;
- a strong nonlinear field → reconstructed curve samples stay within tolerance of transformed
  source samples;
- output parses with the project's path parser and contains no NaN/Infinity;
- max depth is respected and does not hang;
- the fixture reconstructs all 8 paths and 112 subpaths;
- preview and final reconstruction share the same function (no divergent implementation);
- segment growth is measured for a representative pose and reported.

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/svg/reconstruct.test.ts
```

## Acceptance criteria

- Deformed output is genuine vector path data with accurate curves.
- No-op is exact, not an approximated reconstruction.
- Compound subpaths and close commands survive.
- The preview uses the same reconstruction path as export.
- Precision/tolerance/depth options work and are deterministic.

## Out of scope / do not change

- Do not implement full document export structure/validation (task 16).
- Do not change solver/field behavior to reduce reconstruction work.
- Do not emit polylines as the default export.
- Do not edit the fixture or planning artifacts.

## Stop conditions

- Tolerance cannot be met without pathological segment growth on the fixture → report the
  measured error/segment counts and a proposed trade-off; do not silently loosen the contract.
- Reconstruction produces invalid path syntax or non-finite values → stop and report.
- Preview and export diverge materially → stop; they must share the reconstruction contract.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include measured curve error, segment growth, and drag-time vs
final tolerance behavior.
