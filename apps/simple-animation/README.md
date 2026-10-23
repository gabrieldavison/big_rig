# simple-animation

The smallest big_rig animation example. `src/main.ts` is the whole example: it
loads the paired fixture SVG + rig with `loadRig`, mounts the artwork once with
`mountRig`, then animates two named groups in a `requestAnimationFrame` loop.

The committed example rig defines:

- `Hands` (`group-1`) containing `Right Hand` (`pin-3`) and `Left Hand` (`pin-4`);
- `Lower Body` (`group-2`) containing `Left Leg` (`pin-5`) and `Right Foot`
  (`pin-6`).

Each frame calls `session.translateGroup` for `Hands` and `Lower Body`. Translation
is rest-relative: every movable member is placed at `rest + (dx, dy)`, so repeated
frames do not accumulate drift. Fixed pins (`Torso` and `Chest`) are skipped. If a
pin belongs to both animated groups, the last group call wins for that frame.

`view.render({ mode: 'interactive' })` is the warm-started preview path and runs one
solve step per frame. `view.render()` after `session.resetPose()` is the converged,
deterministic path used once at startup so the first shown frame is the rest pose.

## Run

From the repo root:

```sh
npm run dev:simple-animation
```

Then open http://localhost:4783.
