# 08 — Editor per-layer rendering and interaction

Batch D · Depends on: 07 · Blocks: 09–11, 13.

**Status:** Not started.

## Goal

Render a whole project: one placement group per visible layer containing its mounted artwork, with
the active layer’s mesh overlay and pins inside that group. Pointer mapping, marquee selection, and
the fitted viewport operate on the project artboard and the active layer’s local coordinates.

---

## Read first

- [../plan.md](../plan.md) §3.3, §3.5, §4 (invariants 1–5).
- [../investigation.md](../investigation.md) §3.2, §3.4.
- [entry.md](entry.md) decisions D6, D8, D9, D18.
- `apps/editor/src/components/Artboard.tsx` (whole file: props, mount/preview effects,
  `screenToRoot`, marquee, pin drag, empty/loading/error states, mesh overlay, PinLayer).
- `apps/editor/src/components/ArtboardPane.tsx`, `PinLayer.tsx`, `artboard/meshPath.ts`.
- `apps/editor/src/import/mountArtwork.ts`.
- `apps/editor/src/state/placement.ts`, `layerModel.ts`, `editorState.ts` (task 07).
- `apps/editor/src/state/viewport.ts` (`fitViewport`, `cameraRect`).
- `apps/editor/src/styles/app.css` §artboard.

---

## Confirmed context

- `mountArtwork` parses the sanitized source, sets `viewBox`/`x`/`y`/`width`/`height` to the
  working viewBox, forces `overflow: visible`, and replaces the host’s children with one nested
  `<svg data-testid="artwork-root">`.
- The preview effect patches mounted `<path>` `d` values from `rig.previewPaths`; a `null` entry
  restores `record.originalPathData`.
- `meshWireframePath(mesh)` produces artboard-space geometry today because the single artwork was
  1:1 with the artboard; with layers it must live inside the placement group.
- `screenToRoot` uses the artboard root CTM; marquee selection compares artboard-space pin
  positions.
- `fitViewport(artwork.workingViewBox, width, height)` is called when `viewport.fitted`.
- Pin drag and marquee only ever involve the active document today.

---

## Contract

### 1. Props and structure

`Artboard` receives project-level props:

```ts
export interface ArtboardLayer {
  readonly id: string;
  readonly name: string;
  readonly visible: boolean;
  readonly placement: Placement;
  readonly phase: ImportPhase;
  readonly errorMessage: string | null;
  readonly artwork: ImportedArtwork | null;
  readonly rig: RigEditorState | null;
}

export interface ArtboardProps {
  artboard: ViewBox;
  layers: readonly ArtboardLayer[];
  activeLayerId: string | null;
  meshVisible: boolean;
  viewport: ViewportState;
  // existing interaction callbacks for the active layer:
  onViewportChange; onMountError(layerId, message); onOpenSvg; onLoadRig;
  onSelectPin; onSelectPins; onTogglePinSelection; onAddPin(layerLocalX, layerLocalY);
  onBeginPinDrag; onMovePins; onEndPinDrag; onCancelPinDrag;
  onDragReadout;
}
```

New component `apps/editor/src/components/LayerCanvas.tsx` (one instance per layer) owns the
per-layer hooks so hook counts stay stable:

```tsx
interface LayerCanvasProps {
  layer: ArtboardLayer;
  isActive: boolean;
  meshVisible: boolean;
  onMountError: (layerId: string, message: string) => void;
  onSelectPin: (id: string) => void;
  onSelectPins: (ids: readonly string[]) => void;
  onTogglePinSelection: (id: string) => void;
  onBeginPinDrag: (id: string) => void;
  onMovePins: (positions: Readonly<Record<string, readonly [number, number]>>) => void;
  onEndPinDrag: () => void;
  onCancelPinDrag: () => void;
  onDragReadout: (point: { x: number; y: number } | null) => void;
  // pointer handlers are provided by Artboard and passed down for pin/key events
}
```

Render:

```xml
<svg class="artboard-canvas" data-testid="artboard-svg">
  <g data-testid="artwork-layers">
    <g data-layer-id="layer-N" data-layer-name="…"
       data-testid="layer-group-<id>"
       transform="translate(x y) scale(s)">
      <g class="artwork-layer" data-testid="artwork-layer-<id>"> <!-- mount host --> </g>
      <!-- active only, when meshVisible -->
      <g class="mesh-overlay" data-testid="mesh-overlay">
        <path class="mesh-wireframe" data-testid="mesh-wireframe" d="…" />
      </g>
      <!-- active only -->
      <PinLayer … />
    </g>
  </g>
  <rect class="selection-marquee" … />
</svg>
```

- Hidden layers render with `display="none"` (or are omitted; keep the group with
  `data-visible="false"` and `display: none` so layer order/state stays observable).
- The active layer’s mounted root gets `data-testid="artwork-root-<id>"` and
  `data-active="true"`; inactive roots `data-active="false"`. Do not emit duplicate
  `data-testid="artwork-root"` values. Change `mountArtwork(container, artwork, options?: {
  testId?: string })` with default `'artwork-root'`; `LayerCanvas` passes
  `artwork-root-<id>`.
- Empty/loading/error states apply when there is no renderable active layer
  (`activeLayerId === null` or the active layer has no artwork):
  - no layers → existing empty state with `Open SVG…`/`Load Rig…` (labels may remain until task
    09 changes the copy);
  - active layer `loading` → existing loading state;
  - active layer `error` → existing error state, plus a `Dismiss`/retry affordance already
    available today.
  Other layers stay mounted behind these overlays.
- The selection marquee stays outside the layer groups (artboard coordinates).

### 2. Coordinate mapping

- `screenToLayer(layerId, clientX, clientY)` uses that layer group’s `getScreenCTM().inverse()`;
  fallback: `screenToRoot` then `pointToLayer(placement, rootPoint)`.
- Pin drag/move callbacks report **layer-local** positions; `onAddPin` receives layer-local
  coordinates so `store.addPinAt(x, y)` resolves against the active session’s mesh.
- Marquee selection converts the marquee rect corners to layer-local coordinates with
  `pointToLayer` and compares against active layer pin positions.
- `onDragReadout` shows layer-local X/Y (unchanged formatting).
- The temporary `Space` pan, middle/right drag, wheel zoom, and Escape-cancel behaviour stay
  unchanged and artboard-based.

### 3. Viewport and fitting

- `fitViewport(state.artboard, width, height)` replaces the artwork viewBox, including the
  `viewport.fitted` effect, Fit, `0`, and `Cmd/Ctrl+0`.
- `cameraRect` math is unchanged; only the fitted viewBox changes.
- `App.tsx` `onZoom100` centers on `state.artboard`.

### 4. Mount errors

- `onMountError(layerId, message)` → `store.failLayerImport(layerId, message)` (a mount failure is
  a layer-level failure; the message must name the layer in the UI).
- A mount failure in one layer must not unmount or error the other layers.

---

## Acceptance criteria

- A two-layer project renders both artworks at their placements; the active layer shows pins and
  (when enabled) the mesh wireframe; the inactive layer shows artwork only.
- Adding a pin on the active layer uses layer-local coordinates and lands under the pointer
  regardless of placement/scale.
- Dragging a pin moves it under the pointer at any placement/scale; the readout matches local
  coordinates.
- Marquee selection selects only active-layer pins under the marquee.
- Fit/zoom-to-100% frame the project artboard, not a single layer.
- Hiding a layer removes it from the rendered artboard.
- `npm run typecheck` under `apps/editor/src` is clean (test/e2e errors still owned by task 11).

---

## Validation

```bash
npx tsc --project apps/editor/tsconfig.json --noEmit 2>&1 | grep -v -E '^apps/editor/(test|e2e)/'
rg -n "screenToRoot|artwork-root|mesh-wireframe" apps/editor/src
```

Manual (start the dev server; record whether performed):

```bash
npm run dev:editor
```

- Import `fixtures/ink-gesture.svg`, then `fixtures/sketch.svg`; confirm both render, the second
  is fitted and centered, and pin adds/drags land correctly on each layer after switching via the
  store/console if the Layers tab is not yet available.
- Confirm the mesh overlay aligns with the active artwork at non-identity placement.
- If a browser is unavailable, state “manual check not performed”.

---

## Stop conditions

- `mountArtwork` cannot be given a per-layer test id without breaking its current contract used
  elsewhere. Report the call sites.
- Pointer mapping through the layer group CTM is unavailable in the target browser and the
  fallback math does not match for `scale !== 1`. Report the measured mismatch.
- The layout requires rendering inactive layers’ meshes to look correct. Stop: the contract says
  active-only overlays.

## Do not

- Add the Layers tab or any layer management UI (task 09).
- Add hidden-UI behaviour (task 10).
- Change `PinLayer` visuals, pin hit radii, mesh tolerance, or solver behaviour.
- Change `mountArtwork`’s viewBox/overflow mapping.
- Edit Playwright specs; task 11 owns them.

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[09](09-editor-layers-ui.md).
