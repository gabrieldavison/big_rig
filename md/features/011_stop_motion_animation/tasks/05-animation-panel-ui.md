# 05 — Animation inspector tab and panel

Batch D · Depends on: 02, 03, 04 · Blocks: 06.

**Status:** Not started.
**Files expected to change:** `apps/editor/src/components/Inspector.tsx`,
`apps/editor/src/components/AnimationPanel.tsx` (new), `apps/editor/src/App.tsx`,
`apps/editor/src/styles/*.css` (the editor stylesheet).

## Goal

Expose the animation feature through a new **Animation** inspector tab: a frame list, transport
controls (prev / play-pause / next), a scrub slider, an FPS input, and the **Export Frames…**
button. This is pure UI wiring over the store slice from tasks 02 and 04.

---

## Read first

- [../plan.md](../plan.md) §1, §3 (Store actions), §5 (step 3).
- [entry.md](entry.md) decisions D6, D9; amendments A-3, A-4.
- `apps/editor/src/components/Inspector.tsx` (`InspectorTabId` L16, `INSPECTOR_TABS` L18, `onChange`
  guard L172, panel mounting pattern L181+).
- `apps/editor/src/components/TabBar.tsx` (generic tablist contract).
- `apps/editor/src/components/LayersPanel.tsx` (style reference for a panel), `apps/editor/src/App.tsx`
  (`inspectorTab` state L95, `Inspector` props).

---

## Confirmed context

- `InspectorTabId` is `'pins' | 'layers' | 'document'` (L16) with an explicit `onChange` guard
  `id === 'pins' || 'layers' || 'document'` (L172). `INSPECTOR_TABS` is a `as const` array (L18).
  Panels stay mounted but hidden; each takes `active={activeTab === …}`.
- `App.tsx` holds `inspectorTab` in local `useState<InspectorTabId>('pins')` (L95) and reads editor
  state via the store. The new panel reads `state.animation` and calls the store actions added in
  tasks 02/04.
- Editor styles use `ui-button`, `panel`, `panel__heading` etc. (see `LayersPanel`/`PinsPanel`).

---

## Contract

### 1. `Inspector.tsx`

- `export type InspectorTabId = 'pins' | 'layers' | 'document' | 'animation';`
- Add `{ id: 'animation', label: 'Animation' }` to `INSPECTOR_TABS`.
- Widen the `onChange` guard to accept `'animation'`.
- Render `<AnimationPanel active={activeTab === 'animation'} … />` alongside the other panels.

### 2. `apps/editor/src/components/AnimationPanel.tsx` (new)

Props:

```ts
interface AnimationPanelProps {
  active: boolean;
  animation: AnimationState;
  onAddFrame(): void;
  onDuplicateFrame(): void;
  onDeleteFrame(index: number): void;
  onSelectFrame(index: number): void;
  onStep(delta: -1 | 1): void;
  onSetFps(fps: number): void;
  onTogglePlay(): void;
  onExportFrames(): void;
}
```

Rendered with `active={active}` and the same hidden-when-inactive behavior as the other panels
(`data-testid="animation-panel"`). Contents:

- **Hint** (session-only note): a small line — “Animation is not saved with the project.” —
  `data-testid="animation-hint"`.
- **Frame list**: one row per frame (`data-testid="animation-frame-<index>"`), labeled `frame-1`,
  `frame-2`, …; the active row is highlighted. Each row: select (`animation-select-<index>`),
  duplicate (`animation-duplicate-<index>`), delete (`animation-delete-<index>`). Empty state text
  “No frames yet.”
- **Add frame** button `data-testid="animation-add"` (calls `onAddFrame`).
- **Transport**: prev `animation-prev`, play/pause `animation-play` (label reflects `playing`),
  next `animation-next`; a scrub `<input type="range">` `animation-scrub` with `min 0`,
  `max frames.length - 1`, `value activeIndex`, `onChange → onSelectFrame`.
- **FPS** number input `animation-fps` (`value fps`, `min 1`, `max 60`, `onChange → onSetFps`).
- **Export Frames…** button `data-testid="animation-export"` (calls `onExportFrames`), disabled when
  `frames.length === 0`.

Follow the existing accessibility pattern: buttons are real `<button>`, the frame list is
keyboard-operable, the scrub/fps inputs use the same input styling as other panels. Add minimal CSS
for the frame list and transport (reuse `ui-button`/`ui-button--small`).

### 3. `App.tsx`

- Render `AnimationPanel` inside `Inspector`, threading the `state.animation` slice and the store
  actions (`store.animationAddFrame`, etc.) through `Inspector`'s props. Keep the default tab
  `'pins'`.

---

## Validation

```bash
npx tsc --project apps/editor/tsconfig.json --noEmit
npm run build --workspace @big-rig/editor
```

- Editor typechecks and `vite build` succeeds (chunk-size advisory only).
- Manual `npm run dev:editor`: import a fixture, add a pin, open the Animation tab, add/duplicate/
  delete frames, scrub, play, change FPS, and Export Frames (manual check; not an automated gate).

---

## Stop conditions

- `npm run build --workspace @big-rig/editor` fails for a reason unrelated to the new panel (report;
  do not fix here).
- `TabBar`/`Inspector` tablist contract does not accommodate a fourth tab (report; do not bypass
  the `onChange` guard).

## Do not

- Change the store, helpers, export, or onion-skin logic here (done in 01–04).
- Add frame reordering controls (A-4).
- Serialize animation state or add keyboard transport.
- Change the default inspector tab from `'pins'`.

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[06](06-e2e-docs-final-gate.md).
