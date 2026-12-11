# 03 — Onion-skin ghost

Batch C · Depends on: 01, 02 · Blocks: 05.

**Status:** Not started.
**Files expected to change:** `apps/editor/src/state/animation.ts`,
`apps/editor/src/components/Artboard.tsx`, `apps/editor/src/components/LayerCanvas.tsx`,
`apps/editor/test/ghost.test.ts` (new).

## Goal

Render the previous frame's pose as a faint, non-interactive ghost behind the active artwork while
editing. The ghost is computed without mutating the live session, history, or dirty flag, and is
shown whenever `animationGhostPose()` is non-null (regardless of the active inspector tab).

---

## Read first

- [../plan.md](../plan.md) §1 (outcome 3), §3 (ghost pose), §4 (invariants).
- [../investigation.md](../investigation.md) §3 (evidence 5, 8, 12).
- [entry.md](entry.md) decision D7.
- [01](01-animation-state-and-helpers.md) (helpers), [02](02-store-frame-actions.md) (store slice).
- `apps/editor/src/components/LayerCanvas.tsx` (mount + preview write pattern, `mountArtwork`/
  `clearArtwork`), `apps/editor/src/components/Artboard.tsx` (how `LayerCanvas` is rendered).

---

## Confirmed context

- `LayerCanvas` mounts the artwork once with `mountArtwork(host, layer.artwork, { testId })` and
  writes preview `d` onto `mountedPathsRef` using `layer.artwork.pathOrdinals` and
  `layer.rig.previewPaths`. It renders a placement `<g data-layer-id …>` wrapping an
  `artwork-layer` host and (active-only) mesh overlay + `PinLayer`.
- `deformedPathData(parsed, field, options?)` returns `(string | null)[]` per path record and is
  already imported in `editorState.ts` from `@big-rig/view`. `PREVIEW_CURVE_TOLERANCE` is the loose
  preview tolerance.
- `session.snapshot()` / `session.restore(snapshot)` round-trips pin positions (and warm start).
- The editor's rendered pose lives in `layer.rig.previewPaths`/`field`; a temporary session solve
  does not change them unless committed through `renderPose`/`commitRig`.

---

## Contract

### 1. `computeGhostPreviewPaths` in `apps/editor/src/state/animation.ts`

```ts
export function computeGhostPreviewPaths(
  state: EditorState,
  ghostPose: FramePose,
): Record<string, (string | null)[]>;
```

- For each **ready** layer (`layer.rig !== null && layer.artwork !== null`):
  1. `const snapshot = layer.rig.session.snapshot()`.
  2. `layer.rig.session.resetPose()`; `layer.rig.session.setPins(ghostPose[layer.id] ?? {})`;
     `const field = layer.rig.session.solve({ converge: true })`.
  3. `const paths = deformedPathData(layer.rig.parsed, field, { tolerance: PREVIEW_CURVE_TOLERANCE })`.
  4. `layer.rig.session.restore(snapshot)`.
- Return `{ [layer.id]: paths }`. **Never** call `renderPose`/`commitRig`/`setState`; the live
  `rig.previewPaths`/`field` and pin positions are untouched after the call.

Import `EditorState` as a type from `./editorState` (avoid a runtime cycle: `animation.ts` already
imports nothing from `editorState`; a type-only import is safe).

### 2. Ghost rendering in `LayerCanvas` / `Artboard`

- `Artboard` computes the ghost once per state change: when
  `store.animationGhostPose()` returns a non-null pose, call
  `computeGhostPreviewPaths(state, ghostPose)` (memoize on `state.animation.activeIndex` +
  `frames`). Pass the resulting per-layer ghost paths down to `LayerCanvas`.
- In `LayerCanvas`, when a ghost exists for this layer, render a second mounted artwork subtree as a
  sibling **before** the active `artwork-layer` host, reusing `mountArtwork` and writing the ghost
  `d` onto its paths via the same `pathOrdinals`. The ghost mount is:
  - faint (opacity ~0.3, e.g. an `opacity="0.3"` attribute or `ghost-layer` CSS class),
  - non-interactive (`pointer-events: none`),
  - hidden from assistive tech (`aria-hidden="true"`),
  - identified by `data-testid="ghost-layer-${layer.id}"`.
- The ghost must not affect selection, the active `artwork-layer`, mesh overlay, or pin layer. It is
  cleared (unmounted) when `animationGhostPose()` is null (e.g. first frame or empty timeline).
- Hidden-UI mode: the ghost is part of the artwork, not the editor chrome, so it stays visible under
  `uiHidden` (do not gate it on `uiHidden`).

---

## Validation

```bash
npx vitest run apps/editor/test/ghost.test.ts
npx tsc --project apps/editor/tsconfig.json --noEmit
```

- `computeGhostPreviewPaths` returns per-layer path data; after the call, every layer's
  `session.pins[].position` equals its pre-call value (no mutation) and `rig.previewPaths`/`field`
  are unchanged (identity reference or equal content).
- Editor typecheck clean.

---

## Stop conditions

- `session.snapshot()`/`restore()` fail to round-trip pin positions (report; do not work around).
- `mountArtwork` cannot be reused for a second mount of the same `artwork` (report; do not
  duplicate the mount logic).

## Do not

- Mutate `editorState` (history, dirty, previews) while computing or rendering the ghost.
- Gate the ghost on the active inspector tab or `uiHidden`.
- Make the ghost interactive or focusable.
- Change the active artwork's mount/paint path.

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[04](04-zip-frame-export.md).
