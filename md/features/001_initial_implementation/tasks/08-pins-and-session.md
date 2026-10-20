# 08 — Pin model, mesh insertion, session skeleton

Batch B (M2) · Depends on: 02, 06, 07 · Blocks: 09, 10, 11, 18.

## Goal

Define the core pin/rig data model and a stateful `RigSession` skeleton. Add pins by inserting
them into the rest mesh so later solver constraints can be exact. Implement add/update/delete/
lock/reset, deterministic IDs, and snapshot/restore. No solver or field yet.

## Read first

- [../plan.md](../plan.md) §5.1 (API), §5.4 (pin insertion/semantics), §6.2 (rig shape).
- [../investigation.md](../investigation.md) §7 (assumptions), §8 (pin-influence risk).
- Tasks 02 (geometry), 06 (mesh data).

## Contract

Create `packages/core/src/rig/types.ts`, `packages/core/src/session/pins.ts`, and
`packages/core/src/session/session.ts`.

1. In-memory types (not the final Zod schema):
   - `MeshData` from task 06.
   - `Pin`: `{ id, name, rest: Vec2, position: Vec2, fixed: boolean, strength: number,
     meshVertex: number }`.
   - `RigState`/`SessionSnapshot`: source metadata, mesh, pins, solver options, optional poses.
   - `Warning` with a stable code and human-readable message.
2. Pin IDs:
   - Deterministic (`pin-1`, `pin-2`, …) based on existing IDs; no random UUIDs.
   - Loaded rigs keep their stored IDs.
3. Pin insertion into the rest mesh:
   - Locate the containing triangle, edge, or vertex using barycentric tests.
   - Inside a triangle: split into three triangles with a new vertex.
   - On an edge: split the adjacent triangle(s) safely.
   - At a vertex (within epsilon): reuse the vertex.
   - Store the resulting `meshVertex` on the pin.
   - Reject points outside the mesh with a clear warning/error.
4. Pin operations:
   - `addPin({ x, y, name?, fixed?, strength? })`;
   - `updatePin(id, patch)` for name/strength;
   - `deletePin(id)` (remove the pin; leave the inserted vertex unused);
   - `setPinFixed(id, fixed)`: fixed pins set `position = rest` and cannot be moved;
   - `setPinPosition(id, x, y)`: update a movable pin; fixed pins are a no-op with a warning;
   - `setPins(positions)`;
   - `resetPose()`: all positions return to rest;
   - `snapshot()` / `restore(snapshot)`: deep, immutable snapshots including mesh and pins.
5. `RigSession` skeleton:
   - holds source/parsed document, mesh, pins, solver options, warnings;
   - exposes `mesh`, `pins`, `warnings`, `snapshot`, `restore`;
   - may expose stubs for solve/export that throw a clear “not implemented until task N” error.
6. Export the public types/functions from the core index.

## Validation

Add tests under `packages/core/test/session/pins.test.ts`:

- inserting inside a triangle increases triangle count by 2 and stores the correct
  `meshVertex`;
- inserting on a shared edge and at an existing vertex follows the contract;
- deterministic IDs across repeated sessions;
- add/rename/strength/lock/delete/reset behavior;
- fixed pins cannot be moved and snap to rest when locked;
- snapshot/restore round-trips mesh + pins exactly;
- deleting a pin keeps mesh indices valid;
- outside-mesh insertion fails with a warning, not a corrupt mesh.

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/session/pins.test.ts
```

## Acceptance criteria

- Pins are inserted into the rest mesh and carry a valid `meshVertex`.
- Fixed/movable semantics and reset are deterministic.
- Snapshot/restore restores the exact mesh/pin state.
- No solver, deformation field, editor UI, or serialization schema is introduced yet.

## Out of scope / do not change

- Do not implement ARAP/MLS or the deformation field (tasks 09–11).
- Do not implement adding a pin while posed; task 11 adds inverse mapping.
- Do not implement the versioned JSON schema/serialization (task 18).
- Do not modify the mesh generator defaults.
- Do not edit the fixture or planning artifacts.

## Stop conditions

- Triangle splitting produces non-manifold or overlapping triangles → stop and report with a
  minimal failing insertion.
- Point-on-edge/vertex epsilon handling is ambiguous on the fixture → report and choose a
  documented tolerance; do not silently snap pins far from the click.
- Pin semantics conflict with the approved plan → stop rather than inventing a new contract.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include triangle-split behavior, ID convention, and any
epsilon/point-location limitations.
