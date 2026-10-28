# 06 — View bench and `simple-animation` migration to projects

Batch B · Depends on: 03, 05 · Blocks: 15.

**Status:** Not started.

## Goal

Move the remaining non-editor consumers off the removed single-document APIs: the path benchmark
loads a project, and the vanilla `simple-animation` example loads v3 projects and mounts every
visible layer inside its own placement group. After this task, `packages/view` and
`apps/simple-animation` typecheck and build again.

---

## Read first

- [../plan.md](../plan.md) §3.2, §3.3, §3.5, §7.
- [../investigation.md](../investigation.md) §3.4, §3.11.
- [entry.md](entry.md) decisions D6, D9, D14.
- `packages/view/bench/paths.bench.ts`.
- `packages/view/src/view.ts` (`mountRig`, `RigView.root`, `container.replaceChildren` in
  `mountDocument`), `packages/view/README.md`.
- `apps/simple-animation/src/main.ts`, `apps/simple-animation/index.html`,
  `apps/simple-animation/README.md`.
- `fixtures/simple/first.rig.json`, `fixtures/simple/tree.rig.json` (regenerated as v3 in task 05).
- `apps/editor/src/import/mountArtwork.ts` (the 1:1 nested-SVG mapping the example must mirror).

---

## Confirmed context

- `mountRig({session, container})` replaces the container’s children with its own `<svg>` root.
  Mounting two views into the same container today leaves only the second visible; the current
  example is effectively single-view.
- A nested `<svg>` without explicit `x`/`y`/`width`/`height` fills the parent viewport, which
  would break the 1:1 coordinate mapping. The editor solves this by setting those attributes to
  the working viewBox and forcing `overflow="visible"`.
- `fixtures/simple/*.rig.json` are now v3 projects; the example currently imports paired `?raw`
  SVG strings.
- The bench only needs one layer’s session (`ink`), which is `project.layers[0].session`.

---

## Contract

### 1. `packages/view/bench/paths.bench.ts`

- Replace `loadRig({svg, rig})` with `loadProject({rig: inkRigText})`; use
  `project.layers[0]?.session` for the ink session and its mesh.
- Drop the now-redundant `inkSvg` raw read if the project embeds it; keep `sketchSvg` for the
  generated-mesh benchmark.
- Keep every benchmark name, field, and measured callback unchanged; only setup changes.
- No production change in `packages/view/src`.

### 2. `apps/simple-animation`

`src/main.ts`:

- Import the project JSON files only (`first.rig.json`, `tree.rig.json`); remove the `?raw` SVG
  imports.
- Load both with `loadProject`.
- Create one outer `<svg>` inside `#stage` with:
  - `viewBox` = the first project’s artboard (if both projects have different artboards, render
    project 2’s layers in its own artboard group or report the mismatch and stop; do not scale
    silently);
  - `xmlns`, `preserveAspectRatio="xMidYMid meet"`.
- For each project layer, in order:
  - create `<g data-layer-id="…" transform="translate(x y) scale(s)">` inside the outer `<svg>`;
  - `mountRig({ session: layer.session, container: group })`;
  - set the mounted `view.root` attributes `x`, `y`, `width`, `height` from `layer.viewBox` and
    `overflow="visible"` so layer-local coordinates map 1:1 (mirroring `mountArtwork`);
  - skip `visible: false` layers;
  - `session.resetPose(); view.render()` once for a deterministic first frame.
- Animate named groups per project. Keep the existing `left_wall` / `right_wall` /
  `horizon_line` animation for `first`; add a small `treetop` (and/or `ground`) motion for `tree`
  if those groups exist. Guard every group with `session.getGroup(name) !== undefined`.
- The frame loop renders every mounted layer once per frame. Keep total work bounded (two rigs).

`index.html`:

- Scope the stage CSS to the outer SVG only (`#stage > svg`), otherwise the nested per-layer
  `<svg>` roots inherit `height: 85vh; width: auto` and distort the layout.
- Keep the “do not clip” comment and `overflow: visible` on the outer SVG as well.

`apps/simple-animation/README.md`: leave narrative updates to task 15, but fix any command or API
name that would now be false (for example `loadRig` in a code block) if it is in the file.

### 3. No editor changes

The editor remains red until task 11. Do not touch it here.

---

## Validation

```bash
npx tsc --project packages/view/tsconfig.json --noEmit
npx vitest run packages/view
npm run build --workspace @big-rig/simple-animation
rg -n "loadRig" packages/view apps/simple-animation
```

- View typecheck and tests pass; the bench file typechecks (bench is included in the view tsconfig).
- The simple-animation build succeeds.
- The final search returns nothing under these paths.

Manual check (record the result; do not block on a browser if unavailable):

```bash
npm run dev:simple-animation   # http://localhost:4783
```

- Both projects render, layered, with no clipping; the first project’s walls and horizon animate;
  the tree group motion (if added) is visible.
- If the browser is unavailable, record “manual check not performed” and stop; do not claim visual
  verification.

---

## Stop conditions

- `mountRig` cannot be composed into a placement group without modifying `packages/view`. Report
  the exact reason; do not change the view layer’s public contract in this task.
- The two simple projects have incompatible artboards and the example cannot render both without
  inventing a scale. Report it and propose options.
- A group name used by the animation no longer exists after v3 regeneration. Verify against the
  fixture before changing the animation.

## Do not

- Add a `mountProject` API or multi-layer support to `packages/view`.
- Hand-edit fixtures.
- Change the path-reconstruction benchmark inputs beyond the project load.
- Touch the editor, docs, or `README.md`.

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[07](07-editor-project-model-and-io.md).
