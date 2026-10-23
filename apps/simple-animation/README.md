# simple-animation

The smallest big_rig animation example. `src/main.ts` is the whole example: it
loads the paired fixture SVG + rig with `loadRig`, mounts the artwork once with
`mountRig`, then moves pins in a `requestAnimationFrame` loop.

The four non-fixed fixture pins are animated from their `pin.rest` positions;
fixed pins are skipped.

Each frame calls `view.setPins(positions, { mode: 'interactive' })`, the
warm-started 60fps preview path. `view.render()` is the converged deterministic
path, used once at startup after `session.resetPose()` so the first shown frame
is the rest pose.

## Run

From the repo root:

```sh
npm run dev:simple-animation
```

Then open http://localhost:4783.
