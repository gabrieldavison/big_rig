# 11 — Deformation field, point location, posed pin insertion

Batch B (M2) · Depends on: 08, 09, 10 · Blocks: 12, 15.

## Goal

Turn solved mesh vertex positions into a reusable deformation field: barycentric mapping from
rest triangles to deformed positions, fast batched point transformation, outside-mesh
fallback, and inverse mapping so a pin can be added while the artwork is already posed.

## Read first

- [../plan.md](../plan.md) §5.7 (deformation field), §5.4 (posed pin insertion), §5.5–5.6.
- [../investigation.md](../investigation.md) §8 (outside-mesh and point-location risks).
- Tasks 09 (ARAP), 10 (MLS/fallback), 08 (session/pins).

## Contract

Create `packages/core/src/mesh/pointLocation.ts` and `packages/core/src/session/field.ts`.

1. Point location:
   - build a deterministic uniform grid over rest triangles;
   - `locateTriangle(point, mesh): { triangleIndex, barycentric } | null`;
   - handle points exactly on edges/vertices consistently;
   - provide a nearest-triangle/closest-edge fallback for points outside the mesh.
2. Deformation field:
   ```ts
   interface DeformationField {
     transformPoint(x: number, y: number): Vec2;
     transformPoints(points: Float64Array): Float64Array;
     inverseTransformPoint(x: number, y: number): Vec2 | null;
     readonly restMesh: MeshData;
     readonly positions: Float64Array;
   }
   function createDeformationField(
     restMesh: MeshData,
     positions: Float64Array,
     options?: { outside?: 'nearest' | 'mls'; mlsPins?: readonly Pin[] }
   ): DeformationField;
   ```
   - rest→current mapping uses rest barycentrics and deformed vertex positions;
   - outside-mesh behavior: nearest triangle by default, MLS when requested;
   - inverse mapping uses a grid over the **deformed** triangles and maps current barycentrics
     back to the rest triangle.
3. Session integration:
   - `session.solve()` runs the configured solver from rest and returns a field;
   - `session.getDeformationField()` returns the current field (solving if needed);
   - `session.addPinAtCurrent(x, y)` inverse-maps a posed click to rest, inserts the pin there,
     and preserves the existing pose if possible;
   - never transform already-deformed rest coordinates.
4. Export the public functions/types from the core index.

## Validation

Add tests under `packages/core/test/session/field.test.ts`:

- identity positions → identity field;
- rigid translation → points translate exactly;
- a pin vertex maps to its current position within epsilon;
- points inside different triangles map consistently across shared edges;
- batched transformation equals repeated scalar transformation;
- outside-mesh points use the documented fallback and stay finite;
- inverse mapping round-trips interior points;
- adding a pin while posed stores the correct rest position and does not jump the pose;
- determinism.

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/session/field.test.ts
```

## Acceptance criteria

- The field maps rest geometry through the solved mesh correctly.
- Batched and scalar evaluation agree.
- Outside-mesh behavior is explicit and finite.
- Posed pin insertion works via inverse mapping.
- No preview/export or editor UI is introduced.

## Out of scope / do not change

- Do not implement SVG reconstruction/export (task 15/16).
- Do not implement editor rendering or tools (task 12).
- Do not change solver behavior; report if the field exposes a solver problem.
- Do not edit the fixture or planning artifacts.

## Stop conditions

- Point location is ambiguous or unstable on the fixture → stop and report failing points and
  the triangle grid behavior.
- Inverse mapping cannot round-trip within tolerance → report the error distribution; do not
  accept visibly jumping pins.
- Outside-mesh fallback produces discontinuities across the boundary → report; do not hide
  them in the preview.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include point-location tolerance, outside-mesh behavior, inverse
mapping error, and posed-insertion notes.
