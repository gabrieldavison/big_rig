# 04 — `mountRig`, mount/pair, `render`, `paint`, `showRest`

Batch C · Depends on: 02, 03 · Blocks: 05, 06, 08.

## Goal

Build the imperative core of `@big-rig/view`: mount a session's sanitized source once, pair mounted
`<path>` elements with core records, and repaint only `d` attributes.

After this task, `mountRig({session, container}).render()` puts the saved pose on screen and
`paint(field)`/`showRest()` update the mounted DOM without re-parsing, re-sanitizing, or re-mounting.
`setPin`/`setPins`/`setTransform`/`exportSVG`/`remount`/`dispose` are task 05.

---

## Read first

- [../plan.md](../plan.md) §1 (outcomes), §3.2 (contract), §3.3 rules 1–3, 5–8, §5.1, §5.4.
- [../investigation.md](../investigation.md) §3.3 (identity), §3.4 (saved pose), §3.5 (costs).
- [entry.md](entry.md) decisions D3, D4, D10, assumptions A2/A6.
- `packages/core/src/session/session.ts:151-219` (`RigSession` surface: `parsed`, `pins`,
  `warnings`, `solve`, `getDeformationField`, `isIdentity`, `exportSVG`), `:662-704` (`solve`).
- `packages/core/src/session/field.ts:74-110` (`DeformationField.isIdentity`).
- `packages/core/src/svg/document.ts:51-67` (`ParsedSvg.svgText`).
- `apps/animation-demo/src/artwork.ts:24-46` (existing mount) and `:98-121` (pairing).
- `apps/editor/src/components/Artboard.tsx:284-297` (the `previewPaths[i] ?? originalPathData`
  convention).
- Output of tasks 02/03: `deformedPathData`, `isArtworkRecord`, `pairPathIndexes`, tolerance helpers,
  `purifySvgText`.

---

## Confirmed context

- `session.parsed.svgText` is the canonical, core-sanitized source; the core sanitizer has already
  removed scripts. DOMPurify is the browser-side second boundary.
- `session.parsed.paths` is document order and includes definition paths (valid non-empty `d` only).
- `session.solve()` returns a `DeformationField`; `solve({interactive:true})` is one warm-started
  ARAP step. `field.isIdentity` is an exact rest comparison.
- The rig's saved pose means a freshly loaded session is **not** identity (investigation §3.4), so
  the first `render()` paints the saved pose.
- `computeDeformedPathData` returns `record.originalPathData` byte-for-byte for an identity field.
- The current runtime example mounts by re-exporting and replacing the DOM on every pose change
  (`apps/runtime-example/src/ui.ts:362-371`); this task's API is what removes that.
- `querySelectorAll('path')` returns document order; the mounted DOM includes definition paths.

---

## Contract

### 1. Types (`packages/view/src/view.ts`)

```ts
import type { Config } from 'dompurify';
import type { DeformationField, RigSession, Warning } from '@big-rig/core';

export interface MountRigOptions {
  session: RigSession;
  container: Element;
  /** `true` (default) applies the shared DOMPurify config; `false` mounts the source as-is. */
  sanitize?: boolean | Config;
  /** Interactive/paint reconstruction tolerance. Default `PREVIEW_CURVE_TOLERANCE`. */
  tolerance?: number;
}

export interface RenderOptions {
  /** Default `'full'`. */
  mode?: 'full' | 'interactive';
  /** Overrides the mode default for this call only. */
  tolerance?: number;
}

export interface PaintOptions {
  /** Overrides the mount tolerance for this call only. */
  tolerance?: number;
}

export interface FrameTiming {
  mode: 'full' | 'interactive' | 'paint';
  identity: boolean;
  solveMs: number;
  paintMs: number;
  /** Number of `d` attributes written this frame. */
  paths: number;
}

export interface RigView {
  readonly session: RigSession;
  readonly root: SVGSVGElement;
  readonly warnings: readonly Warning[];
  /** Mounted, paired artwork paths. */
  readonly pathCount: number;
  render(options?: RenderOptions): FrameTiming;
  paint(field: DeformationField, options?: PaintOptions): FrameTiming;
  showRest(): void;
}

export function mountRig(options: MountRigOptions): RigView;
```

Task 05 extends `RigView` with the remaining members; do not add stubs for them here.

### 2. Mount

1. Validate `tolerance` if provided: finite and `> 0`, else
   `RangeError('tolerance must be a finite number greater than 0.')`. Default
   `PREVIEW_CURVE_TOLERANCE`.
2. Resolve the source text:
   - `sanitize === false` → `session.parsed.svgText`;
   - `sanitize` is a `Config` object → `purifySvgText(session.parsed.svgText, { config: sanitize })`;
   - otherwise (`undefined`/`true`) → `purifySvgText(session.parsed.svgText)`.
3. Parse with `new DOMParser().parseFromString(text, 'image/svg+xml')`; if the document contains
   `parsererror`, throw `Error('The SVG could not be prepared for rendering: …')` with the parser text.
4. Require the document element to be a lowercase `svg`; otherwise throw
   `Error('The sanitized document has no <svg> root element.')`.
5. Import the root with `container.ownerDocument.importNode(rootElement, true)`, remember
   `root.getAttribute('transform')` as the base transform, then `container.replaceChildren(root)`.
6. Mounted paths: `Array.from(root.querySelectorAll('path'))`; read `getAttribute('d') ?? ''` into
   `mountedPathData`; call `pairPathIndexes(mountedPathData, session.parsed.paths)`.
7. Store, per record index: the mount index (or `null`), the element, and the artwork flag
   (`isArtworkRecord(parsed, record)`). Store `originalPathData` from the record.
8. `pathCount` = number of records with an artwork flag **and** a non-null mount index.
9. If `session.parsed.paths.length > 0 && pathCount === 0`, throw
   `Error('The mounted artwork has no deformable paths that match the parsed source.')` (entry O3).
10. Do not paint on mount. The mounted DOM keeps the source `d`.

### 3. `render(options)`

1. `mode = options?.mode ?? 'full'`.
2. `tolerance = renderTolerance(mode, options?.tolerance, this.mountTolerance)`.
3. Measure `solveMs` around `session.solve(mode === 'interactive' ? { interactive: true } : undefined)`.
4. Paint with the same internal path as `paint()` (see below) and measure `paintMs`.
5. Return `FrameTiming { mode, identity: field.isIdentity, solveMs, paintMs, paths }`.

### 4. `paint(field, options)`

1. `tolerance = paintTolerance(options?.tolerance, this.mountTolerance)`.
2. **Never** call `session.solve`; `solveMs` is `0` and `mode` is `'paint'`.
3. If `field.isIdentity`: restore `originalPathData` for every artwork record with a mounted element
   (same routine as `showRest()`), then return the timing.
4. Otherwise compute `values = deformedPathData(session.parsed, field, { tolerance })` and, for each
   record index where the value is not `null` and a mounted element exists, set `d` **only when the
   current value differs**. Count writes.
5. Painting the same field and tolerance twice leaves identical `d` values; the second call writes
   `0` attributes.

### 5. `showRest()`

Write `originalPathData` for every artwork record with a mounted element, again only when different.
No solve, no timing, no DOM re-mount. Definition paths are not written at all.

### 6. Accessors

- `session` — the mounted session, unchanged.
- `root` — the current mounted `<svg>` element.
- `warnings` — returns `session.warnings` directly (same object/array; never filtered, deduped, or
  copied).
- `pathCount` — as computed at mount.

### 7. Module layout

`src/view.ts` owns this API; `src/index.ts` exports `mountRig`, `RigView`, `FrameTiming`,
`MountRigOptions`, `RenderOptions`, `PaintOptions`. Add an internal `assertUsable()` guard that task
05 extends with `dispose()`.

**No module-scope DOM access.** `view.ts` may import `dompurify` (safe in Node) but must not touch
`document`, `window`, `DOMParser`, or `performance` at import time; every such use lives inside a
method. This keeps `packages/view/src/index.ts` importable by Node unit tests.

---

## Validation

```bash
npm run typecheck
npm test
npm run build
```

This task has no browser test of its own and must not add a temporary harness; the first real
browser coverage is task 06's existing runtime-example Playwright suite (initial posed render, reset,
export). Keep the internal structure ready for it:

- `mountRig` must be callable on a real `RigSession` without `session.solve()`.
- `render()` must be safe to call repeatedly on the same instance.
- `showRest()` must restore the exact `d` strings from `record.originalPathData`.

---

## Acceptance criteria

- `mountRig` sanitizes once by default, parses and mounts once, and pairs records to mounted paths.
- `render()` solves (default full), paints, and returns a truthful `FrameTiming`.
- `paint()` never solves; identity paints rest; only `d` attributes are written; repeat paints are
  no-ops when nothing changed.
- Definition paths are never written by paint/showRest.
- `pathCount`, `warnings`, `root`, `session` match the contract.
- No parsing or sanitizing occurs outside mount.

## Out of scope / do not change

- Do not implement `setPin`, `setPins`, `setTransform`, `exportSVG`, `remount`, or `dispose`
  (task 05).
- Do not edit any app or the editor.
- Do not add caching beyond what the session already does, and do not call
  `session.getDeformationField()` in `paint`.
- Do not change core, fixtures, or tests outside `packages/view/test`.

## Stop conditions

- `querySelectorAll('path')` order or `d` values do not match `record.originalPathData` on a real
  mount → stop and report; pairing must not be "fixed" with ordinals in this feature.
- Mounting requires a session or core change → stop and report.
- An identity render leaves stale deformed `d` values → stop and report; do not add a second DOM
  source of truth.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the `pathCount` logic, the exact timing fields reported by each method, and how identity and
definition paths are handled.
