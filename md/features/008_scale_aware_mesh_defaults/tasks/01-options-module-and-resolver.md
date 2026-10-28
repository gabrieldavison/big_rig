# 01 — Mesh options module and document-aware resolver

Batch A · Depends on: 00 · Blocks: 02.

## Goal

Extract the mesh-option types, absolute defaults, and validation into a small core module and add
the document-aware resolver and guard arithmetic as pure functions. After this task the resolver
exists and is unit-tested, but **`generateMesh` still resolves through `resolveMeshOptions`**, so
no mesh output should change. Fixture counts are a wiring sanity check, not a hash gate. Task 02
wires the resolver into generation.

---

## Read first

- [../plan.md](../plan.md) §3.1, §3.4, §4 and §9 amendments A–B.
- [../investigation.md](../investigation.md) §3.1, §3.6.
- [entry.md](entry.md) decisions D1, D2, D4, D5, D6, D10.
- `packages/core/src/mesh/generate.ts` (lines 40–168: `MeshOptions`, `MeshGenerator`,
  `DEFAULT_MESH_OPTIONS`, `INK_CAGE_TARGET_EDGE_LENGTH`, `DEFAULT_MAX_COMPONENTS`,
  `resolveMeshOptions`).
- `packages/core/src/raster/mask.ts` (`DEFAULT_RASTER_RESOLUTION`, `normalizeResolution`).
- `packages/core/src/svg/document.ts` (`ParsedSvg.viewBox`, `width`, `height`).
- `packages/core/src/mesh/index.ts`, `packages/core/src/index.ts` (barrel strategy).
- `packages/core/src/rig/load.ts:18` and `packages/core/src/session/session.ts:37-41` (current
  importers that must keep compiling).

---

## Confirmed context

- `MeshOptions` is declared in `packages/core/src/mesh/generate.ts:40`; `MeshGenerator`,
  `MeshStats`, and `MeshData` are declared in the same file and are **not** moving in this task.
- `resolveMeshOptions` validates `cage`, clamps `rasterResolution` via `normalizeResolution`,
  applies the per-mode target-edge floor (`ink` 1.0 / `outer` 3.0), validates finite
  non-negative/positive fields, and floors `maxComponents`.
- `packages/core/src/mesh/index.ts` is the public mesh barrel (`export * from './generate.js'`),
  and `packages/core/src/index.ts` re-exports the mesh barrel. Any `export` added to `generate.ts`
  becomes public API.
- `ParsedSvg.viewBox` is `null` when missing/invalid; parsed viewBox width/height are positive.
  `parsed.width`/`parsed.height` are `number | null` and finite-positive only when resolvable.
- `packages/core/tsconfig.json` compiles `src`, `test`, and `bench` with `verbatimModuleSyntax`,
  `isolatedModules`, `noUnusedLocals`, and `noUnusedParameters`.

---

## Contract

### 1. New module `packages/core/src/mesh/options.ts`

Move **exactly** these symbols out of `generate.ts` into the new module, preserving their names,
doc comments, types, values, and runtime behaviour:

- `interface MeshOptions`
- `INK_CAGE_TARGET_EDGE_LENGTH` (`1.0`)
- `DEFAULT_MAX_COMPONENTS` (`128`)
- `DEFAULT_MESH_OPTIONS` (frozen; same seven values)
- `resolveMeshOptions`

Keep `assertFiniteNonNegative` / `assertFinitePositive` as module-private helpers in
`options.ts`. `resolveMeshOptions` must remain exported and behaviourally identical: same
validation order, same `RangeError` messages, same defaults, same per-mode target edge, same
`normalizeResolution`, same `Math.floor(maxComponents)`.

`generate.ts` must continue to export these names for existing importers. Add re-exports in
`generate.ts` (not `export *`):

```ts
export {
  DEFAULT_MAX_COMPONENTS,
  DEFAULT_MESH_OPTIONS,
  INK_CAGE_TARGET_EDGE_LENGTH,
  resolveMeshOptions,
  resolveMeshOptionsForDocument,
} from './options.js';
export type { MeshOptions } from './options.js';
```

and import what it uses locally from `./options.js`. Do **not** add `export *` from `options.ts`
to `packages/core/src/mesh/index.ts`; only `generate.ts`'s explicit re-exports make the public
surface. `AutoDerivedFields` and the guard helpers stay internal to the package even though they
are module exports (tests import them through `../../src/mesh/options.js`).

`MeshGenerator`, `MeshStats`, `MeshData`, `MESH_GENERATOR_NAME`, and `MESH_GENERATOR_VERSION`
stay in `generate.ts`.

### 2. Auto-derived flags

```ts
/** Which numeric density fields were omitted by the caller (and are therefore auto). */
export interface AutoDerivedFields {
  readonly dilation: boolean;
  readonly simplifyTolerance: boolean;
  readonly targetEdgeLength: boolean;
}

export function autoDerivedFields(options: MeshOptions): AutoDerivedFields;
```

A field is auto exactly when the caller's value is `undefined`. `null` is not a valid
`MeshOptions` value and must not be coerced. The result is a fresh object.
`rasterResolution`, `minHoleArea`, `maxComponents`, and `cage` are not tracked.

### 3. Document-aware resolver (public)

```ts
/**
 * Resolve mesh options for a document. Explicit fields always win; omitted
 * density fields are derived from the document's viewBox scale and raster pixel size.
 */
export function resolveMeshOptionsForDocument(
  parsed: ParsedSvg,
  options: MeshOptions = {},
): Required<MeshOptions>;
```

Rules, in order:

1. `rasterResolution = normalizeResolution(options.rasterResolution ?? DEFAULT_MESH_OPTIONS.rasterResolution)`.
2. `cage = options.cage ?? DEFAULT_MESH_OPTIONS.cage` (used only for the target-edge floor; an
   invalid runtime value still throws in step 7).
3. Determine document size:
   - if `parsed.viewBox !== null`, use `{ width: viewBox.width, height: viewBox.height }`;
   - else if `parsed.width` and `parsed.height` are both finite and `> 0`, use them;
   - else `null`.
4. If the size is `null`, every auto field resolves to its absolute floor:
   `dilation 0.5`, `simplifyTolerance 0.08`, target edge `3.0` (`outer`) / `1.0` (`ink`).
5. Otherwise:
   ```ts
   pixel     = Math.max(width, height) / rasterResolution;
   shortSide = Math.min(width, height);
   ```
   and each omitted field becomes:
   ```ts
   dilation          = round3(Math.max(0.5,  6 * pixel));
   simplifyTolerance = round3(Math.max(0.08, 2 * pixel));
   targetEdgeLength  = round3(Math.max(modeFloor, shortSide / 60));
   ```
   with `modeFloor = cage === 'ink' ? 1.0 : 3.0`.
6. Do not round explicit values. Do not round `rasterResolution`.
7. Return `resolveMeshOptions({ rasterResolution, dilation, simplifyTolerance,
   targetEdgeLength, minHoleArea: options.minHoleArea, maxComponents: options.maxComponents,
   cage })` so validation and normalisation are reused. Do not mutate `options` or `parsed`.

`round3(value)` is `Math.round(value * 1000) / 1000`. It must be module-private.

Use `import type { ParsedSvg } from '../svg/document.js';` and
`normalizeResolution` from `'../raster/index.js'` or `'../raster/mask.js'`.

Locked values to test (viewBox `0 0 2427 3501`, 2048 px):
`dilation 10.257`, `simplifyTolerance 3.419`, `targetEdgeLength 40.45`.
`fixtures/ink-gesture.svg`: `0.5 / 0.08 / 3.0` (outer) and target `1.0` for `ink`.
`fixtures/sketch.svg`: `0.5 / 0.081 / 3.0` (amendment A).

### 4. Guard arithmetic (internal module exports)

```ts
/** Conservative post-generation vertex budget for auto-resolved options. */
export const AUTO_MESH_VERTEX_BUDGET = 12_000;
/** Initial generation plus up to three coarsening regenerations. */
export const AUTO_COARSEN_RETRY_LIMIT = 3;

/**
 * Return a new resolved option object with exactly the auto-derived density
 * fields coarsened by one step: target edge ×1.5, dilation ×1.25,
 * simplify ×1.25. Explicit fields are copied unchanged. Each changed auto
 * field is re-rounded with round3. Does not mutate the input.
 */
export function coarsenAutoMeshOptions(
  resolved: Required<MeshOptions>,
  auto: AutoDerivedFields,
): Required<MeshOptions>;

/**
 * Build the single `mesh-auto-coarsened` warning for the returned mesh.
 * `retries` is the number of coarsening regenerations actually performed.
 */
export function autoCoarsenWarning(
  resolved: Required<MeshOptions>,
  vertexCount: number,
  retries: number,
): Warning;
```

`coarsenAutoMeshOptions` returns `resolveMeshOptions(...)` of the new values. Only fields whose
flag is `true` change. `targetEdgeLength` is coarsened **only when auto** (the plan's factor line
must not override an explicit caller value).

`autoCoarsenWarning` uses exactly this text (values are the final resolved numbers, interpolated
with template literals; no additional formatting):

- budget met (`vertexCount <= AUTO_MESH_VERTEX_BUDGET`):

  `Mesh defaults were coarsened to fit the solver budget: dilation <d>, simplify <s>, target edge <e>. Final mesh has <v> vertices (budget 12000).`

- budget not met:

  `Mesh defaults were coarsened to fit the solver budget: dilation <d>, simplify <s>, target edge <e>. Final mesh has <v> vertices, above the 12000-vertex budget after <retries> coarsen retries; the solver may reject this mesh.`

Return `{ code: 'mesh-auto-coarsened', message, severity: 'warning' }`.

### 5. Exports to verify

After the move, all of these must still work:

```ts
import {
  DEFAULT_MESH_OPTIONS,
  INK_CAGE_TARGET_EDGE_LENGTH,
  resolveMeshOptions,
  resolveMeshOptionsForDocument,
  type MeshOptions,
} from '@big-rig/core';
```

`AutoDerivedFields` and the guard helpers are intentionally absent from `@big-rig/core`; import
them from `../../src/mesh/options.js` in tests only.

---

## Tests

Add `packages/core/test/mesh/options.test.ts`.

1. Large synthetic viewBox `0 0 2427 3501` (no fixture file): formula values exactly
   `10.257 / 3.419 / 40.45`, plus `rasterResolution 2048`, `cage 'outer'`,
   `minHoleArea 0.02`, `maxComponents 128`.
2. `rasterResolution: 1024` on the same document re-derives dilation `20.514` and simplify
   `6.838`, target edge still `40.45`.
3. `fixtures/ink-gesture.svg` and `fixtures/sketch.svg` loaded with `readFileSync`:
   ink outer `0.5 / 0.08 / 3.0`; ink cage `0.5 / 0.08 / 1.0`; sketch `0.5 / 0.081 / 3.0`.
4. Each explicit field overrides independently: `dilation: 0`, `simplifyTolerance: 0`,
   `targetEdgeLength: 0.5`; the other two stay auto. Explicit `0.123456` is returned unrounded.
5. Cage floors on a small viewBox (`0 0 40 30`): outer target `3.0`, ink target `1.0`, both with
   dilation `0.5` and simplify `0.08`.
6. Missing viewBox with `width="40" height="30"` resolves to the same floors; an SVG with no
   viewBox and no usable width/height also resolves to the floors.
7. When a viewBox and root width/height disagree, the viewBox wins.
8. Invalid explicit values still throw `RangeError` (`targetEdgeLength: 0`, `dilation: -1`,
   `maxComponents: 0`, `cage: 'holes'`).
9. Input options are not mutated (`Object.freeze` the literal, or deep-compare before/after).
10. `resolveMeshOptions()` and `DEFAULT_MESH_OPTIONS` are unchanged (same object equality as the
    existing `generate.test.ts` assertion).
11. `autoDerivedFields` reports each omitted field independently.
12. `coarsenAutoMeshOptions`:
    - auto `targetEdgeLength` ×1.5, `dilation` ×1.25, `simplify` ×1.25, each re-rounded;
    - explicit fields are identical to the input;
    - input is not mutated;
    - repeated calls are deterministic.
13. `autoCoarsenWarning` produces the exact met and not-met strings above and the code/severity.

Import the internal helpers from `../../src/mesh/options.js`; import the public resolver from
`../../src/index.js` as well to prove the barrel export.

---

## Validation

```bash
npm run typecheck --workspace @big-rig/core
npx vitest run packages/core/test/mesh/options.test.ts
npx vitest run packages/core/test/mesh
npx vitest run packages/core/test
npm run typecheck
npm test
```

Checks:

- Core and root typecheck pass.
- New tests pass.
- Every existing mesh test passes unchanged. Fixture counts should match `baseline.md` because
  `generateMesh` is still unwired; investigate any movement rather than freezing a hash.
- `generateMesh` is still resolving through `resolveMeshOptions`, so no mesh output changes.
- `packages/core/src/mesh/index.ts` and `packages/core/src/index.ts` need no edits; confirm the
  public names resolve.

---

## Acceptance criteria

- `options.ts` owns `MeshOptions`, the defaults, `resolveMeshOptions`, the resolver, the flags,
  the budget/factors, and the warning builder.
- `generate.ts` re-exports the existing public names and the new resolver; no public name moved
  or disappeared.
- `resolveMeshOptionsForDocument` implements the formula, precedence, mode floors, rounding,
  bounds fallback, and validation exactly as specified.
- Guard helpers are pure, deterministic, exported only from the module (not the barrel), and
  tested directly.
- No `generateMesh` wiring, guard loop, session/editor change, benchmark, or doc change yet.
- No fixture file changed.

---

## Out of scope / do not change

- Do not change `generateMesh`, `resolveMeshOptions` semantics, `MeshData`, `MeshGenerator`,
  `MeshStats`, `MESH_GENERATOR_VERSION`, or the mesh pipeline.
- Do not add the guard loop or call the resolver from `generateMesh`; that is task 02.
- Do not change `RigSessionImpl.rebuildMesh`, `createSessionFromParsed`, editor code, fixtures,
  benches, or docs.
- Do not export the internal guard helpers from the mesh/core barrels.
- Do not add a `round` option or any user-facing control.

---

## Stop conditions

- Moving the symbols would require changing an existing public type or import path beyond the
  re-exports listed → stop and report the import graph conflict.
- `verbatimModuleSyntax` rejects the re-export shape → use `export type` /
  `export { … }` split and report the final shape; do not relax tsconfig.
- An existing test fails after the move even though `generateMesh` still uses
  `resolveMeshOptions` → stop and report; it means behaviour changed unintentionally.
- The resolver cannot be made deterministic for a fixture (for example unstable float rounding)
  → stop and report the exact values instead of adjusting the formula.

---

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the new test count and the public export list you verified.
