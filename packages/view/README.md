# @big-rig/view

The browser render layer for big_rig. It sits between `@big-rig/core` and a host: core
stays DOM-free, while the view sanitizes, mounts, and repaints a session's SVG in place.

## Quick start

```ts
const view = mountRig({ session, container: stage });
view.render();                         // saved pose, full solve, vector paths
view.setPin('pin-3', 58, 12);          // move one point and repaint
const svg = view.exportSVG();          // unchanged core export
```

`session` is a loaded `RigSession` (for example `project.layers[0].session` from
`loadProject`), and `stage` is any `Element` container. `mountRig` replaces the
container's children with the mounted SVG.

## Multi-layer hosts

The view stays **single-session**. A project host mounts one `mountRig` per visible layer inside a
placement `<g transform="translate(x y) scale(s)">`, then sets the mounted root's `x`, `y`,
`width`, and `height` from that layer's viewBox plus `overflow="visible"` so layer-local
coordinates map 1:1 into artboard space. The editor's `LayerCanvas` and `apps/simple-animation`
are the reference hosts. Do not add project or multi-layer state to this package.

## Public API

| Export | Semantics |
| --- | --- |
| `mountRig(options)` | Sanitizes (by default), parses, and mounts the session's source SVG once; returns a `RigView`. |
| `RigView` | Imperative handle: `session`, `root`, `warnings`, `pathCount`, `render`, `setPin`, `setPins`, `paint`, `showRest`, `setTransform`, `exportSVG`, `remount`, `dispose`. |
| `FrameTiming` | `{ mode, identity, solveMs, paintMs, paths }` for the frame that just ran; `paths` counts the `d` attributes actually written. |
| `MountRigOptions` | `{ session, container, sanitize?: boolean \| Config, tolerance? }`. |
| `RenderOptions` | `{ mode?: 'full' \| 'interactive', tolerance? }`; `mode` defaults to `'full'`. |
| `PaintOptions` | `{ tolerance? }`; applies to one `paint()` call. |
| `ViewTransform` | `{ x?, y?, scale? }` for the display-only root transform. |
| `deformedPathData(parsed, field, options?)` | `(string \| null)[]` aligned with `parsed.paths`; `null` means leave the mounted node alone. |
| `DeformedPathOptions` | `{ tolerance?, includeDefinitions? }`; definitions default to excluded and diagnostics-only. |
| `pairPathIndexes(mountedPathData, records)` | Pure record-to-mounted-path pairing: one index per record, or `null`. |
| `purifySvgText(text, options?)` | The shared DOMPurify SVG profile plus a parse check; throws a readable error. |
| `PurifyOptions` | `{ config? }` to override the shared profile for one call. |
| `CURVE_TOLERANCE` | The deterministic full-solve/export tolerance: core's `0.01` default. |
| `PREVIEW_CURVE_TOLERANCE` | The interactive/paint default: `0.05`. |

## Contract and invariants

- **Mount once.** Sanitizing, parsing, and insertion happen only in `mountRig`. `render()` and
  `paint()` never re-sanitize, re-parse, or re-mount.
- **Only `d` changes.** Frames write changed `d` attributes on artwork paths; mounted nodes and
  document structure are not replaced.
- **Artwork only.** Definition/reference paths are never written (see [Artwork paths](#artwork-paths)).
- **Identity is free.** An identity field returns all `null` from `deformedPathData`;
  `paint(identityField)` and `showRest()` restore the source `d` without solving.
- **Deterministic paint.** The same field and tolerance painted twice produce byte-identical
  `d` values.
- **Fixed pins are never driven.** The view does not move pins; fixed pins stay at rest and the
  session's warning is exposed through `warnings`.
- **Display transform only.** `setTransform` never mutates the session, solves, or reaches
  `exportSVG()`.
- **Mode defaults.** `render()` defaults to `mode: 'full'`; `paint()` never solves.
- **No hidden caches.** The view adds no cache beyond the session's own field/prepared-system
  caching, and `FrameTiming` reports what actually ran.
- **Warnings are delegated.** `view.warnings` is the session list, never filtered, deduped, or
  suppressed.

## Solve modes and tolerance

- `render({ mode: 'full' })` (the default) always converges with `CURVE_TOLERANCE` (`0.01`),
  so a seek/scrub, paused render, initial render, or explicit full render is time-independent.
- `render({ mode: 'interactive' })` and `paint(field)` use the mount `tolerance`, which
  defaults to `PREVIEW_CURVE_TOLERANCE` (`0.05`).
- An explicit `tolerance` always wins for that call.

`paint()` performs no solve. A host that owns the solve calls `session.setPins()` +
`session.solve()` + `view.paint(field, { tolerance })`; `setPin`/`setPins` are sugar that
forward to the session and call `render()`.

**Warm-start warning:** interactive mode is history-dependent (each step is warm-started from
the previous solve). It is for continuous live frames only. Do **not** use it for seeking,
export, or any frame that must be reproduced from scratch; use `full` for those. Continuous
playback may keep advancing the warm start, but a paused/scrubbed frame converges, so the pose
is a function of time alone.

## Artwork paths

One rule decides which paths are deformable artwork, and it is shared with the exporter:
descendants of `defs`, `clipPath`, `mask`, `filter`, `pattern`, `marker`, `symbol`, and
`foreignObject` are skipped. `deformedPathData` applies it through core's
`isInsideNonRenderedContainer`, and `view.paint` writes only those paths.
`includeDefinitions: true` is for tests and diagnostics, not hosts.

`pairPathIndexes` maps core records to mounted paths by exact `d` string with
first-match-in-document-order queue semantics. Duplicate `d` values resolve deterministically,
each mounted path is used at most once, and extra mounted values are ignored.

## Display transform

`setTransform({ x, y, scale })` writes a transform on the mounted root, preserving any source
root `transform` and appending the display translation/scale. It is display-only: applied about
the SVG origin, never mutating rig geometry and never included in `exportSVG()`. Clearing it
back to `{ x: 0, y: 0, scale: 1 }` restores the source root transform.

## Warnings

`view.warnings` is the session's unfiltered warning list. The view never suppresses, dedupes, or
copies it. Hosts must never drive fixed pins from a loop: each call appends a session warning,
so a loop would grow the list without bound. Fixed pins stay at rest; read the warning instead.

## Lifecycle

- `mountRig` mounts but does not paint. The DOM keeps the source `d` until `render()` or
  `paint()` runs.
- `remount()` removes and re-inserts the current source, returns to rest, and reapplies the
  display transform; the caller repaints. A failed remount leaves the previous mounted root and
  view state intact. The view only owns its mounted root, so host-added children inside that root
  (for example a pin overlay) are not preserved and must be re-created by the host.
- `dispose()` removes the mounted root and locks the instance; later view operations throw.
- `exportSVG()` delegates to the session's structure-preserving exporter and is unaffected by
  the display transform.

## Testing

- Vitest covers the pure layer (`deformedPathData`, `pairPathIndexes`, tolerance resolution, and
  the Node-only sanitizer failure) in `test/`.
- Playwright exercises the DOM contract through the editor project; `simple-animation` is
  validated by typecheck/build and optional manual checks. DOMPurify cannot sanitize in Node,
  so successful sanitize/mount paths are covered in the browser.
- `bench/paths.bench.ts` is a pure, DOM-free `deformedPathData` benchmark run by `npm run bench`.
  Measured render-layer numbers belong in
  `md/features/005_render_api/reviews/performance.md` (task 11); this README does not duplicate
  timings.
