# big_rig animation demo

A standalone browser demo that animates the saved `ink-gesture` rig with the
unchanged `@big-rig/core` engine and the shared `@big-rig/view` render layer. It
is intentionally separate from the editor and the runtime example: it shows how
a host app can add a timeline on top of the engine's static pose API.

## Run

```bash
# from the repository root
npm run dev:animation   # http://localhost:4782
```

The editor stays on port 24780 and the portable runtime example stays on 4781.

Production build and type check:

```bash
npm run build:animation
npm run typecheck --workspace @big-rig/animation-demo
```

Unit tests for the keyframe evaluator run with the repository suite:

```bash
npx vitest run apps/animation-demo/test
```

## What the page does

- Loads `fixtures/ink-gesture.svg` and `fixtures/ink-gesture.rig.json` through
  `loadRig`, then overrides the stored mesh and solver with the editor's
  fresh-import defaults: outer cage with a 3.0-unit target edge, ARAP with
  whole-layer influence, max 400 iterations, and the relative default tolerance. Rebuilding the mesh preserves the
  stored pins and saved pose.
- Captures the rig's saved pose as a reusable clip, then resets the session to
  rest so the animation starts from a known pose.
- Mounts the sanitized SVG once through `@big-rig/view` (`mountRig`). The view
  owns DOMPurify, parsing, path pairing, and the path-only `d` patching.
- Runs four authored clips: `Wave`, `Stride`, `Breathe`, and `Saved pose`.
- Supports play/pause, restart, timeline scrubbing, speed, looping, a pin
  overlay, and exporting the current frame as vector SVG.
- Shows live solve and paint timings.

## How the animation layer works

The engine has no timeline. The app supplies one, and the view paints the
already-solved field:

```ts
// 1. Evaluate keyframes into pin offsets (viewBox user units).
const offsets = evaluateClip(activeClip, timeMs);

// 2. Move the movable pins from their immutable rest positions.
const positions: Record<string, [number, number]> = {};
for (const pin of session.pins) {
  if (pin.fixed) continue;
  const [dx, dy] = offsets[pin.id] ?? [0, 0];
  positions[pin.id] = [pin.rest.x + dx, pin.rest.y + dy];
}
session.setPins(positions);

// 3. Solve the deformation field. Continuous playback may use the bounded
// continuation; initial, paused, scrubbed, restarted, and clip-selection frames
// use session.solve({ converge: true }) so the pose is a function of time.
const field = playing ? session.solve() : session.solve({ converge: true });

// 4. Paint only the path data. The DOM stays mounted.
const paint = view.paint(field, {
  tolerance: playing ? PREVIEW_CURVE_TOLERANCE : CURVE_TOLERANCE,
});
```

`requestAnimationFrame` drives the clock. Playback paints with the shared
preview tolerance (`PREVIEW_CURVE_TOLERANCE = 0.05`); paused frames and exports
use the regular precision (`CURVE_TOLERANCE = 0.01`). Continuous playback may
advance the warm start with the bounded continuation, but a seek/scrub, paused
render, initial render, restart, or clip change converges so scrubbing to time T
matches a paused playback frame at T. The export button uses the WYSIWYG
full-document exporter (the current field, not a hidden converge):

```ts
const svg = session.exportSVG();
```

That keeps preview and export on the same core reconstruction pipeline.

`window.bigRigView` is a demo-only automation surface for the Playwright
`animation-demo` project, like `window.bigRig` in the runtime example. It is not
part of a public host API; `RigView` itself exposes its session by contract.

### Why patch paths instead of re-exporting every frame?

`exportSVG()` deep-clones the document, reconstructs every path, validates the
result, and returns a complete SVG string. That is the right choice for a saved
frame or a download, but it is unnecessary work at 60 fps when the document
structure has not changed. `@big-rig/view` mounts the artwork once, maps the
mounted paths to core records, and writes only their `d` attributes. The demo
still owns its clock, easing, clips, and UI.

## Does the engine need changes?

For this demo: **no**. `@big-rig/core` already provides everything needed:

- `loadRig` / `createSession` for rig and source loading,
- `RigSession.setPins` and `setPinPosition` for pose changes,
- `RigSession.solve` and `getDeformationField` for geometry,
- `computeDeformedPathData` for incremental vector rendering behind the view,
- `RigSession.exportSVG` for final vector output,
- `session.mesh`, `session.pins`, `session.parsed`, and `session.solver` for
  metadata.

`@big-rig/view` adds the browser-side mount, path pairing, artwork-path rule,
and `paint()` method. The core engine remains framework-independent and DOM-free;
the editor and `apps/runtime-example` consume the same packages.

### Gaps that are app features, not engine bugs

- No timeline, keyframe evaluator, playback loop, or video export in core or the
  view package; this demo supplies them.
- Named poses exist in the rig schema, but there is no `applyPose` API; this
  demo reads the saved pin positions and uses them as offset keyframes.
- No interpolation helper for pin positions.
- No frame precomputation or caching layer.

If several apps needed the same animation model, a small shared package could
own clip evaluation and playback above `@big-rig/view`. That would not require
changing the solver, mesh, or exporter. The only plausible future core additions
would be a public `applyPose`/pose-interpolation helper or a supported
incremental-render entry point, but neither is necessary for this demo.

## Performance notes

- The demo intentionally rebuilds the rig's mesh and solver to the editor's
  fresh-import defaults, so startup performs the same outer-cage mesh generation
  as a new document instead of reusing the stored ink cage.
- The fixture pose runs on the fresh-import ARAP whole-layer solver, which keeps
  the demo aligned with new documents.
- Each frame performs a full solve plus path reconstruction; `view.paint()`
  writes only changed `d` attributes. The HUD reports solve and paint time
  separately so you can see where the budget goes.
- Playback uses the shared preview tolerance (`0.05`); pausing and exporting use
  `0.01`.
- For heavier artwork or aggressive playback, precomputing frames, lowering the
  playback rate, or rendering to an offscreen cache would be sensible next
  steps.

## Files

| File | Purpose |
| --- | --- |
| `src/animation.ts` | Clip/keyframe types and the easing evaluator. |
| `src/clips.ts` | Authored clips for the `ink-gesture` pin IDs. |
| `src/artwork.ts` | Pin overlay only; mounting and path pairing live in `@big-rig/view`. |
| `src/demo.ts` | Clock, playback, full solve, paint, and export. |
| `src/ui.ts` | Static shell and UI updates. |
| `src/main.ts` | Fixture loading, view mount, and app bootstrap. |
| `test/animation.test.ts` | Unit tests for interpolation and clip shape. |
| `test/view.spec.ts` | Playwright view-contract suite (`window.bigRigView`). |
