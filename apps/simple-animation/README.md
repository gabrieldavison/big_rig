# simple-animation

The smallest big_rig animation example. `src/main.ts` is the whole example: it
loads the two committed v3 projects with `loadProject`, mounts every visible
layer into its own placement `<g>` with `mountRig`, and animates named groups in a
`requestAnimationFrame` loop.

The committed example projects define:

- `first`: `right_wall`, `left_wall`, and `horizon_line`;
- `tree`: `ground` and `treetop`.

Each layer is mounted into `<g data-layer-id data-layer-name transform="translate(x y) scale(s)">`.
The mounted nested SVG gets `x`, `y`, `width`, `height`, and `viewBox` from the
layer's working viewBox plus `overflow="visible"`, mirroring the editor's 1:1
coordinate mapping. The outer SVG uses the first project's artboard; the tree
project has a different artboard, so it is rendered inside its own nested
artboard SVG rather than being silently scaled.

Each frame calls `session.translateGroup` for the groups that exist, guarded by
`session.getGroup(name) !== undefined`. Translation is rest-relative: every
movable member is placed at `rest + (dx, dy)`, so repeated frames do not
accumulate drift.

`view.render({ mode: 'interactive' })` is the warm-started preview path and runs one
solve step per frame for every mounted layer. `view.render()` after
`session.resetPose()` is the converged, deterministic path used once at startup
so the first shown frame is the rest pose.

## Run

From the repo root:

```sh
npm run dev:simple-animation
```

Then open http://localhost:4783.
