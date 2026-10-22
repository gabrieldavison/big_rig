# 06 — Deterministic triangle→path ownership map

Batch C (conditional) · Depends on: 05 · Blocks: 07.

## Goal

Produce a deterministic map from each rest-mesh triangle to the source `<path>` that owns it, so a
later task can freeze neighbouring artwork pieces during a drag (Photopea's mechanism). The map is
**derived**: it is never persisted in the rig and never changes mesh output.

Start only when task 05 recorded that phase 2 still moves neighbouring pieces.

---

## Read first

- [../plan.md](../plan.md) §3.3 (ownership contract), §5.1, §6.
- [../investigation.md](../investigation.md) §3.4 (component/dilation evidence), §6 A4, §7.
- `packages/core/src/mesh/generate.ts` (rasterisation pipeline, `MeshData`, generator options).
- `packages/core/src/raster/**` (`rasterizePaths`, `rasterPathFromRecord`, `RasterMask`,
  `normalizeResolution`, `dilateMask`).
- `packages/core/src/svg/document.ts` (`ParsedSvg.paths`, `PathElementRecord`).
- `packages/core/src/mesh/pointLocation.ts` (`createTriangleGrid` for locating a point in the mesh).
- `packages/core/src/mesh/index.ts`, `packages/core/src/index.ts` (exports).
- `packages/core/test/mesh/*`, `packages/core/test/raster/*` (determinism conventions).
- `md/features/003_cage_and_interactive_arap/tasks/01-outer-cage-mesh.md` §6 (don't change mesh output).

---

## Confirmed context

- `generateMesh` rasterises **all** paths into one mask; `ParsedSvg.paths` keeps per-path records with
  their own fill rule and geometry.
- Core is DOM-free: path containment must use the existing rasteriser, not `Path2D`/`isPointInPath`.
- `MeshData` is `{ vertices, triangles, generator, stats, warnings }`; rigs persist only
  `generator` + `vertices` + `triangles`, so anything stored on `MeshData` is **not** persisted.
- `MESH_GENERATOR_VERSION` is `2` and must stay `2` unless mesh output changes (this task must not
  change it).
- The fixture has 8 paths / 112 subpaths; the mesh is one component at the default dilation, which is
  why component splitting cannot provide locality (investigation §3.4).

---

## Contract

### 1. New derived module

`packages/core/src/mesh/ownership.ts`:

```ts
/** Triangle owner: index into `parsed.paths`, or `UNOWNED_PATH_INDEX`. */
export const UNOWNED_PATH_INDEX = 0xffffffff;

export interface OwnershipOptions {
  /** Raster resolution for the per-path label field; default 512, clamped by raster limits. */
  resolution?: number;
}

/**
 * Assign each rest triangle to the source path that covers its centroid.
 * Deterministic: lowest path index wins on overlap, unowned when no path covers it.
 */
export function computeTriangleOwners(
  parsed: ParsedSvg,
  mesh: MeshData,
  options?: OwnershipOptions,
): Uint32Array;
```

- Implementation: rasterise each path individually into a label field (or rasterise all paths into a
  single `Uint32Array` label mask by painting paths in index order — cheaper and equally
  deterministic), then sample the label at each triangle centroid in viewBox coordinates using the
  same rasteriser coordinate convention as `generateMesh`. Lowest path index wins overlaps.
- Do **not** dilate the label field: ownership must reflect the artwork, not the cage envelope. A
  triangle whose centroid falls in a dilated-only region (or a hole) is `UNOWNED_PATH_INDEX`.
- Must not mutate `mesh` or `parsed`; no globals; no randomness; no DOM APIs.
- Cost must be measured (report ms on the fixture) and memoised by the caller in task 07, not inside
  this module unless it is a pure, bounded cache keyed by identity.

### 2. Exports and mesh output

- Export `computeTriangleOwners`, `UNOWNED_PATH_INDEX`, and `OwnershipOptions` from
  `packages/core/src/mesh/index.ts` (and therefore the core index).
- **Do not** add ownership to `MeshData`, do not change vertices/triangles/stats/warnings, and do not
  bump `MESH_GENERATOR_VERSION`.
- No rig schema or loader change in this task.

### 3. Fallbacks

- Paths without a usable fill/geometry (already warned by the parser) simply never win ownership;
  they do not throw.
- A mesh with no triangles returns an empty `Uint32Array`.
- A parsed document with zero paths returns an all-`UNOWNED_PATH_INDEX` array.

---

## Validation

1. **Determinism:** two calls on the fixture return identical arrays; repeated generation of the mesh
   plus ownership is byte-stable.
2. **Shape:** length equals `mesh.triangles.length`; every value is a valid path index or
   `UNOWNED_PATH_INDEX`.
3. **Fixture coverage:** record how many triangles are owned vs unowned and how many distinct owners
   appear (expect several, given 8 paths). Assert plausible bounds rather than exact counts if the
   numbers are resolution-sensitive; record the actual values.
4. **Spot checks:** a triangle centroid inside an obvious limb maps to that path; a centroid in a
   dilated-only gap or a hole is unowned.
5. **Purity:** deep-equality of `mesh` and `parsed` before/after; no `MeshData` fields added.
6. **Regression:** `npm test` and the ink-cage hash test still pass (no mesh changes); `npm run bench`
   reports the added cost separately or not at all (no bench required in this task).

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/mesh packages/core/test/raster packages/core/test/rig
npm test
```

---

## Acceptance criteria

- A deterministic, derived ownership map exists with the documented tie-break and fallbacks.
- Mesh output, generator version, and rig format are untouched.
- Ownership cost on the fixture is measured and reported.
- No session, solver, editor, or docs change in this task.

## Out of scope / do not change

- Do not use ownership in any solver (task 07).
- Do not change `generateMesh` output, `MeshData`, `MESH_GENERATOR_VERSION`, or the rig schema.
- Do not add dilation to the label field.
- Do not persist ownership in rigs.

## Stop conditions

- Ownership cannot be computed deterministically without DOM APIs or a new dependency → stop and
  report the alternatives.
- The label field requires changing mesh output or the rasteriser's semantics → stop and report.
- Cost on the fixture is disproportionate (hundreds of ms) → report the measurement and options
  before proceeding.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the owned/unowned/distinct-owner counts, the measured cost, determinism evidence, and the
tie-break/fallback behaviour you implemented.
