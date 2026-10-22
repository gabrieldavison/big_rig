# 05 — View controls and lifecycle

Batch C · Depends on: 04 · Blocks: 06, 08, 09.

## Goal

Complete `RigView` with `setPin`/`setPins`, `setTransform`, `exportSVG`, `remount`, and `dispose`.
No solve, parsing, or export policy changes.

---

## Read first

- [../plan.md](../plan.md) §3.2 (contract), §3.3 rules 5–8, §4 (workstream 3), §5.1, §5.2.
- [../investigation.md](../investigation.md) §3.3–§3.5, §4.5 (display-only transform), §7.7
  (warnings growth).
- [entry.md](entry.md) decisions D3/D4/D10 and open decisions O1/O2.
- `packages/core/src/session/session.ts:151-219` (`setPinPosition`, `setPins`, `warnings`,
  `exportSVG`), `:483-564` (fixed/unknown pin warning behaviour).
- `packages/core/src/svg/export.ts:70-86` (`ExportOptions`).
- Task 04 output: `packages/view/src/view.ts` (mount sequence, `RigView`, `assertUsable`).

---

## Confirmed context

- `session.setPinPosition(id,x,y)` warns and no-ops for fixed pins; `session.setPins(positions)` warns
  `pin-not-found` for unknown ids and `pin-fixed` for fixed pins.
- An interactive solve does not merge solver warnings; a full solve does.
- The view must not filter or dedupe `session.warnings`; the documented host rule is "never drive
  fixed pins".
- `session.exportSVG(options)` reads `session.parsed` + the session field only; the mounted DOM cannot
  affect it, so `setTransform` cannot leak into exports.
- The source root may carry a `transform`; task 04 stores it as the base transform at mount.
- `computeDeformedPathData` validates `curveTolerance` (finite, `> 0`).

---

## Contract

Extend `RigView` without changing task 04's members:

```ts
export interface ViewTransform {
  x?: number;
  y?: number;
  scale?: number;
}

export interface RigView {
  // …task 04 members…
  setPin(id: string, x: number, y: number, options?: RenderOptions): FrameTiming;
  setPins(
    positions: Readonly<Record<string, readonly [number, number]>>,
    options?: RenderOptions,
  ): FrameTiming;
  setTransform(transform: ViewTransform): void;
  exportSVG(options?: ExportOptions): string;
  remount(): void;
  dispose(): void;
}
```

### 1. `setPin` / `setPins`

1. Forward to `session.setPinPosition(id, x, y)` / `session.setPins(positions)` unchanged.
2. Return `this.render(options)` (mode defaults to `'full'`).
3. Do not swallow fixed-pin/unknown-pin warnings and do not inspect `pin.fixed` in the view. The view
   never loops over pins itself.
4. Hosts that already solved call `session.setPins()` + `paint(field)`; both paths must produce the
   same `d` for the same field (assert in task 09).

### 2. `setTransform(transform)`

1. Merge into the current display transform, initialised to `{ x: 0, y: 0, scale: 1 }`; omitted
   fields keep their current value.
2. Validate `x`/`y` finite and `scale` finite `> 0`, else
   `RangeError('transform must contain finite x/y and a positive finite scale.')`.
3. Compose `[baseTransform, translate(...), scale(...)]`:
   - `translate(${x} ${y})` only when `x !== 0 || y !== 0`;
   - `scale(${scale})` only when `scale !== 1`;
   - no parts left → `removeAttribute('transform')`, otherwise `setAttribute`.
4. Display-only: never mutate the session, never solve, never touch any `d`, never change `viewBox`,
   `width`, `height`, or `preserveAspectRatio`.
5. Scaling is about the SVG origin; hosts combine `scale` with `x`/`y`. No automatic centring in v1.
6. `exportSVG()` must be byte-identical before and after `setTransform` (browser assertion in
   task 09).

### 3. `exportSVG(options?)`

`return this.session.exportSVG(options);` — no copying, no tolerance injection, no transform.

### 4. `remount()`

1. Refactor task 04's mount sequence into one private method (e.g. `mountDocument()`); call it from
   the constructor and from `remount()`.
2. Remove the current root from the container, re-run the sequence with the same `sanitize` option,
   the same session, and the same mount tolerance, then re-apply the current display transform.
3. Leave the DOM at rest (source `d`); do not solve and do not paint the last field (O1). The caller
   repaints with `render()` or `paint(field)`.
4. Recompute pairing, `pathCount`, element references, artwork flags, and base transform. Throw the
   same mount errors as task 04 if the re-mount cannot pair any artwork path.

### 5. `dispose()`

1. Remove the current root from the container if it is still a child; do not touch other container
   children.
2. Clear stored elements/indexes, mark the instance disposed.
3. Idempotent: a second `dispose()` is a no-op.
4. Every other method and accessor (`render`, `paint`, `showRest`, `setPin`, `setPins`,
   `setTransform`, `exportSVG`, `remount`, `root`, `warnings`, `pathCount`) throws
   `Error('RigView has been disposed.')` after dispose.

### 6. Barrel

`src/index.ts` additionally exports `ViewTransform`.

---

## Validation

```bash
npm run typecheck
npm test
npm run build
```

No new browser test in this task. Task 06 exercises `mountRig`/`render`/`exportSVG` and the identity
reset path through the existing runtime-example Playwright suite; task 09 exercises `setPin`,
`setPins`, `showRest`, `setTransform`, `remount`, `dispose`, and warnings.

---

## Acceptance criteria

- `setPin`/`setPins` mutate the session and return a full-solve `FrameTiming`; warnings are untouched.
- `setTransform` writes one composed root attribute, never solves, and never changes `d`.
- `exportSVG` is the session export, unaffected by mounted DOM state.
- `remount` rebuilds the DOM and returns to rest without solving.
- `dispose` detaches the root once and makes the instance unusable.
- Public barrel exports exactly the documented names.

## Out of scope / do not change

- Do not add pin overlays, selection, coordinate conversion, camera/viewport, animations, or
  double-click handling.
- Do not mutate the source root's `viewBox`/sizing attributes or bake a transform into export.
- Do not filter, dedupe, or copy warnings.
- Do not edit apps, core, fixtures, or task 04's render/paint semantics.

## Stop conditions

- `setTransform` requires session or export changes to work → stop; it must stay display-only.
- `remount` would need a second source of truth for the source text or session state → stop and
  report.
- A validation error can only be avoided by changing core's `curveTolerance` rules → stop.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the final public export list and the exact transform composition string for
`{x:5, y:-2, scale:1.2}` with no base transform.
