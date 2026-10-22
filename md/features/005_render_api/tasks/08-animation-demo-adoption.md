# 08 — Animation demo renders through `mountRig` (full solve preserved)

Batch F · Depends on: 05 · Blocks: 09, 10, 11.

## Goal

Replace the demo's private mount/pair/patch code with one `mountRig` instance, while preserving its
current playback contract:

- the demo still calls `session.setPins()` + `session.solve()` with **no** options (full solve) every
  frame (D1);
- the mounted artwork is painted through `view.paint(field, { tolerance })`;
- the ad-hoc `0.04` playback tolerance is replaced by the shared constants
  (`PREVIEW_CURVE_TOLERANCE` while playing, `CURVE_TOLERANCE` when paused);
- the demo exposes `window.bigRigView` for the task-09 automation suite.

---

## Read first

- [../plan.md](../plan.md) §2 "Hosts" (animation demo), §5.2, §5.4.
- [../investigation.md](../investigation.md) §3.1–§3.2, §3.5, §5 D1.
- [entry.md](entry.md) decisions D1, D4, D7, D8.
- `apps/animation-demo/src/artwork.ts` (whole file: mount, containers, pairing, overlay).
- `apps/animation-demo/src/main.ts:49-82` (bootstrap).
- `apps/animation-demo/src/demo.ts:159-292` (tick, `renderFrame`, tolerance, patching, stats),
  `:294-300` (`exportFrame`).
- `apps/animation-demo/src/ui.ts` (test ids, `setStats`, `setBadges`).
- `apps/animation-demo/test/animation.test.ts` (the only existing test; must stay green).
- Task 05 output (`packages/view/src/index.ts`).

---

## Confirmed context

- `demo.ts:250` calls `this.session.solve()` with no options → full solve; this stays (D1).
- `demo.ts:256` uses `const curveTolerance = this.playing ? 0.04 : 0.01;` and
  `computeDeformedPathData` + `setAttribute('d')` at `:257-261`.
- Stats today: `solveMs` around `setPins` + `solve`, `patchMs` around the path loop, `totalMs` across
  both. Keep the same meanings; `patchMs` comes from `FrameTiming.paintMs`.
- `main.ts` mounts once, pairs paths, throws when no pairs, creates the overlay on the mounted root,
  builds clips, and sets badges (`paths: ${pairs.length} paths patched`).
- `createPinOverlay(root, pins)` appends a `<g>` to the artwork root and must keep receiving the
  view's root element.
- The demo's artwork (`ink-gesture`) has no definition paths, so the artwork-path change is a no-op
  here (D8).
- The demo has no Playwright project yet; task 09 adds it and uses `window.bigRigView`.
- `dompurify` is an animation-demo dependency used only by `artwork.ts`.
- The demo autoplays unless `prefers-reduced-motion: reduce`; task 09 relies on the
  `animation-play` button and media emulation.

---

## Contract

### 1. Dependencies

`apps/animation-demo/package.json`: add `"@big-rig/view": "*"`, remove `"dompurify": "^3.4.17"`.
Leave scripts and devDependencies untouched.

### 2. `artwork.ts`

Delete everything except the overlay:

- remove `PURIFY_CONFIG`, the `dompurify` import, `mountArtwork`, `NON_RENDERED_CONTAINERS`,
  `isRenderedRecord`, `PathPair`, and `pairRenderedPaths`;
- remove the now-unused `PathElementRecord` import and the DOMParser/SVG-mount doc comment;
- keep `SVG_NAMESPACE`, `PinOverlay`, and `createPinOverlay` unchanged;
- update the module doc comment to say mounting/pairing now live in `@big-rig/view`.

### 3. `demo.ts`

1. Import `CURVE_TOLERANCE`, `PREVIEW_CURVE_TOLERANCE`, and `type RigView` from `@big-rig/view`;
   remove `computeDeformedPathData` and the `PathPair` import.
2. `AnimationDemoOptions` replaces `pairs` with `view: RigView`; store it.
3. `renderFrame()`:
   - keep the clip evaluation, `setPins(positions)`, and `this.session.solve()` (no options) exactly
     as today;
   - replace the per-path loop with:

     ```ts
     const tolerance = this.playing ? PREVIEW_CURVE_TOLERANCE : CURVE_TOLERANCE;
     const paint = this.view.paint(field, { tolerance });
     ```

   - `stats.solveMs` stays the measured `setPins` + `solve` time; `stats.patchMs = paint.paintMs`;
     `stats.totalMs` keeps its current span (solve start → end of paint).
4. Keep the overlay update, identity badge, stats, and error handling unchanged.
5. `exportFrame()` keeps `this.session.exportSVG()`.

### 4. `main.ts`

1. Import `mountRig` and `type RigView` from `@big-rig/view`; remove `mountArtwork` and
   `pairRenderedPaths` imports.
2. After `session.resetPose()`:
   `const view = mountRig({ session, container: demoShell.stage });`
3. Fail with a readable error when `view.pathCount === 0` (same intent as the old `pairs.length === 0`
   check).
4. `createPinOverlay(view.root, session.pins)`; badges use `${view.pathCount} paths patched`.
5. Pass `view` instead of `pairs` to `new AnimationDemo(...)`.
6. Expose the automation surface:

   ```ts
   declare global {
     interface Window { bigRigView?: RigView }
   }
   window.bigRigView = view;
   ```

   This is demo-only, like `window.bigRig` in the runtime example (D7). Do not expose the session.

### 5. Behaviour that must not change

- Playback still full-solves every frame; no `interactive: true`.
- Paused frames use `0.01` (byte-identical to the pre-migration paused frame at the same time).
- Playing frames use `0.05` instead of `0.04` (intended, shared constant).
- Overlay, badges, timeline, speed, loop, clip selection, restart, and export behave as before.
- The mounted `<path>` nodes are created once and only `d` changes.

---

## Validation

```bash
npm run typecheck
npm test
npm run build:animation
```

Manual smoke (`npm run dev:animation`, <http://localhost:4782>) — record what you saw:

- the artwork appears once and animates;
- pause and scrub: artwork updates without a flash or remount;
- the pin overlay stays visible and follows the pins;
- the HUD shows solve/patch/frame values;
- export downloads a valid SVG;
- no console errors.

Task 09 adds the automated browser coverage; do not add specs here.

---

## Acceptance criteria

- The demo mounts through `mountRig` and only `d` attributes change per frame.
- Full solve is preserved; tolerances come from the shared constants.
- `artwork.ts` contains only the pin overlay (no sanitizer, parser, or pairing).
- `dompurify` is gone from the demo's dependencies.
- Existing unit tests pass and a manual smoke shows no visual or interactive regression.

## Out of scope / do not change

- Do not switch playback to `interactive` or change the demo's solve call.
- Do not change clips, easing, timeline UI, badges, stats layout, or styles.
- Do not add `setTransform`/pan/zoom to the demo.
- Do not change `main.ts`'s fixture loading, saved-pose capture, or reset-to-rest flow.
- Do not update README/docs (task 10).

## Stop conditions

- `view.paint()` cannot reproduce the demo's current paused frame (same time, same pose) → stop and
  report the first differing path and token delta.
- The overlay must be mounted outside `view.root` to work → stop; report the structural conflict
  instead of changing the view API.
- A HUD stat requires changing the view's timing contract → stop and report.
- The demo needs a UI change for the automation hook → stop; the hook is the only allowed addition.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the manual smoke result, `view.pathCount`, and a note on the paused-frame equality (or its
delta).
