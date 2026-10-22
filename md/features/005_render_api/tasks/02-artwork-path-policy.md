# 02 — Artwork-path rule, tolerance helpers, `deformedPathData`

Batch B · Depends on: 01 · Blocks: 03, 04, 07.

## Goal

Make one function decide which paths are deformable artwork, and expose the pure path layer of
`@big-rig/view`:

1. Core's existing private `isInsideNonRenderedContainer` becomes importable (additive only).
2. `deformedPathData(parsed, field, options?)` returns `(string | null)[]` aligned with
   `parsed.paths`, `null` for definitions and for an identity field.
3. The two tolerance constants and the pure tolerance-resolution helpers.

No DOM, no mounting, no behaviour change in core or the apps.

---

## Read first

- [../plan.md](../plan.md) §2 "Pure layer", §3.2 (public contract), §3.3 rules 2–3, §5.1.
- [../investigation.md](../investigation.md) §3.2 (three answers), §3.3 (identity), §5 D7–D8.
- [entry.md](entry.md) decisions D2, D4, D5, D9.
- `packages/core/src/svg/export.ts:135-150` (`NON_RENDERED_CONTAINERS`),
  `packages/core/src/svg/export.ts:205-220` (`isInsideNonRenderedContainer`),
  `packages/core/src/svg/export.ts:570-606` (which paths export deforms).
- `packages/core/src/svg/reconstruct.ts:478-497` (`computeDeformedPathData`, identity fast path,
  `RECONSTRUCT_DEFAULT_CURVE_TOLERANCE` at line 54).
- `packages/core/src/svg/document.ts:38-67` (`PathElementRecord`, `ParsedSvg.paths`).
- `packages/core/src/svg/index.ts` (`export *`, so an exported function becomes public).
- `packages/core/src/session/field.ts:163-175` (`createDeformationField`).
- `packages/core/src/svg/preview.ts:26` — the deprecated `PREVIEW_CURVE_TOLERANCE` is **0.01**; do not
  import it.
- `packages/core/test/svg/export.test.ts`, `packages/core/test/svg/reconstruct.test.ts` (test style).
- `packages/core/test/svg/fixture.test.ts` (reading `fixtures/` in Node tests).

---

## Confirmed context

- `isInsideNonRenderedContainer(element, root)` is a module-private `function`; the container set is
  `defs, clippath, mask, filter, pattern, marker, symbol, foreignobject` (lowercase comparison via
  `elementName`).
- `packages/core/src/svg/index.ts` uses `export *`, so adding `export` to the function is enough to
  publish it from `@big-rig/core`; no barrel edit is needed.
- `exportSvg` skips `record` when `isInsideNonRenderedContainer(record.element, parsed.root)` and
  otherwise calls `computeDeformedPathData(record, field, reconstruct)`.
- `computeDeformedPathData` returns `record.originalPathData` byte-for-byte when `field.isIdentity`,
  and accepts `{ curveTolerance }` (default `0.01`, validated `> 0`).
- `parsed.paths` includes definition paths (verified on an inline `<defs><path>` document); it is
  "all `<path>` elements with valid, non-empty `d`, in document order".
- Verified fixture counts: `fixtures/ink-gesture.svg` → 8 records; `fixtures/sketch.svg` → 214.
- `createDeformationField(restMesh, positions)` requires `positions.length === vertices.length * 2`,
  so a deterministic non-identity field can be built as `rest + (dx, 0)` without a solver.
- Vitest runs in `environment: 'node'`; DOMPurify is unsupported there, so this task must stay DOM-free.

---

## Contract

### 1. Core export (additive, no logic change)

In `packages/core/src/svg/export.ts`, change only the declaration:

```ts
export function isInsideNonRenderedContainer(element: Element, root: Element): boolean { … }
```

Keep `NON_RENDERED_CONTAINERS` private (exporting a mutable `Set` would let consumers mutate it).

### 2. `packages/view/src/tolerance.ts`

```ts
import { RECONSTRUCT_DEFAULT_CURVE_TOLERANCE } from '@big-rig/core';

/** Export/full-solve reconstruction tolerance (core default). */
export const CURVE_TOLERANCE = RECONSTRUCT_DEFAULT_CURVE_TOLERANCE; // 0.01
/** Interactive preview tolerance: looser, preview-only. */
export const PREVIEW_CURVE_TOLERANCE = 0.05;

export type SolveMode = 'full' | 'interactive';

export function renderTolerance(
  mode: SolveMode,
  explicit: number | undefined,
  mountTolerance: number,
): number;

export function paintTolerance(explicit: number | undefined, mountTolerance: number): number;
```

Rules:

- `renderTolerance('full', undefined, m) === CURVE_TOLERANCE` (the mount tolerance is the
  interactive tolerance, not the full-solve one).
- `renderTolerance('interactive', undefined, m) === m`.
- An explicit value always wins in both modes.
- `paintTolerance(undefined, m) === m`.
- Do not validate here; core validates `curveTolerance`, and `mountRig` validates its option.

### 3. `packages/view/src/paths.ts`

```ts
export interface DeformedPathOptions {
  /** Passed to core as `curveTolerance`. Omitted → core default (0.01). */
  tolerance?: number;
  /** Include paths inside definition/reference containers. Default false. */
  includeDefinitions?: boolean;
}

/** The single artwork-path decision, built on the core container rule. */
export function isArtworkRecord(parsed: ParsedSvg, record: PathElementRecord): boolean;

export function deformedPathData(
  parsed: ParsedSvg,
  field: DeformationField,
  options: DeformedPathOptions = {},
): (string | null)[];
```

`isArtworkRecord` is exactly
`!isInsideNonRenderedContainer(record.element, parsed.root)`; it is exported from the module (not
from the package barrel) so the imperative layer can restore rest values without re-deriving the
rule.

`deformedPathData` semantics (each is a test):

1. The result length is `parsed.paths.length` and index `i` corresponds to `parsed.paths[i]`.
2. `field.isIdentity` → every entry is `null`, regardless of `includeDefinitions` and tolerance.
3. Otherwise a record for which `isArtworkRecord(parsed, record)` is false → `null`, unless
   `includeDefinitions === true`.
4. Otherwise the entry is exactly
   `computeDeformedPathData(record, field, tolerance === undefined ? undefined : { curveTolerance: tolerance })`.
5. No caching, no mutation of `parsed`/`field`, no DOM access.

### 4. `packages/view/src/index.ts`

Export `deformedPathData`, `CURVE_TOLERANCE`, `PREVIEW_CURVE_TOLERANCE`, and the
`DeformedPathOptions` type. Do **not** export `renderTolerance`/`paintTolerance` from the package
barrel (internal), and do not export the core helper.

---

## Tests

### Core — `packages/core/test/svg/artwork-paths.test.ts` (new)

Use inline SVG strings parsed with `parseSvg`:

- One `<path>` directly under `<svg>` → `isInsideNonRenderedContainer` false.
- One `<path>` under `<g><g>` → false.
- One `<path>` under each of `defs`, `clipPath`, `mask`, `filter`, `pattern`, `marker`, `symbol`,
  `foreignObject` → true. Nest at least one of them two levels deep (`<defs><g><path>`).
- The visible path and the definition paths must all appear in `parsed.paths` (assert the count) so
  the test proves the rule is about ancestry, not parsing.

Do not modify `export.test.ts`; the exporter's output must be unchanged.

### View — `packages/view/test/tolerance.test.ts` (new)

- `CURVE_TOLERANCE === RECONSTRUCT_DEFAULT_CURVE_TOLERANCE` and `=== 0.01`.
- `PREVIEW_CURVE_TOLERANCE === 0.05` (and is not core's deprecated `PREVIEW_CURVE_TOLERANCE`).
- Every `renderTolerance`/`paintTolerance` rule in §2, including explicit-wins in both modes.

### View — `packages/view/test/paths.test.ts` (new)

Add `/// <reference types="node" />` at the top for `node:fs`. Import the functions under test from
their internal modules (`../src/paths.js`, `../src/tolerance.js`), not from the package barrel, so a
Node test never loads `view.ts`.

- **Counts:** `ink-gesture.svg` → 8 entries; `sketch.svg` → 214 entries.
  - For `ink-gesture`, use `loadRig({ svg, rig })` with the committed rig; the saved pose means
    `session.solve().isIdentity === false` without a mesh build.
  - For `sketch.svg`, `parseSvg` + `generateMesh` + `createDeformationField(mesh, rest + (1, 0))`.
    Record the mesh build time in the handoff (expected ~140 ms, do not assert it).
- **Per-record agreement:** every non-null entry equals `computeDeformedPathData(record, field, …)`
  for the same tolerance.
- **Identity:** a rest-position field → `every(entry === null)`.
- **Definitions:** inline document with one visible square path plus one path under each of the eight
  containers → 8 `null` entries at the definition indexes, a string at the visible index; with
  `includeDefinitions: true` all nine are strings; identity still returns all `null`.
- **Tolerance pass-through:** `deformedPathData(parsed, field, { tolerance: 0.05 })` equals the
  per-record `computeDeformedPathData(record, field, { curveTolerance: 0.05 })`.
- **Determinism:** two calls with the same field/tolerance produce identical arrays.

---

## Validation

```bash
npm run typecheck
npm test                       # focused + full suite
npm run build
```

Also confirm:

- `npm test -- packages/core/test/svg/export.test.ts` passes untouched.
- `git diff packages/core` contains only the `export` keyword on the helper (plus the new test file).
- No new dependency and no DOM import in `packages/view/src/paths.ts` / `tolerance.ts`.

---

## Acceptance criteria

- The artwork-path rule is importable from `@big-rig/core` and used by `deformedPathData`; the
  container list exists once in the repository.
- `deformedPathData` returns aligned `(string | null)[]` with identity and definition short-circuits,
  matching the pure contract above.
- Tolerance constants and resolution rules match D4/D5 and are unit-tested.
- Core behaviour, export output, and all existing tests are unchanged.
- Package barrel exports exactly the names in §4.

## Out of scope / do not change

- Do not change `NON_RENDERED_CONTAINERS`, `exportSvg`, `computeDeformedPathData`, its defaults, or
  its validation.
- Do not export the container set or any new core type.
- Do not add sanitizer, pairing, mounting, or any `document`/`window` usage.
- Do not change fixtures, editor code, or app code.

## Stop conditions

- Exporting the helper changes any exporter output or test → stop and report the diff.
- `parsed.paths` does not contain definition paths → stop and report; the ancestry test design needs
  a different fixture.
- The inline definition document cannot generate a mesh for the field used in the unit test → use a
  hand-built `createDeformationField` only (no solver) and report the choice.
- A tolerance assertion can only pass by changing core defaults → stop; do not touch core.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the fixture record counts, the sketch mesh build time, and confirmation that
`packages/core/test/svg/export.test.ts` is untouched.
