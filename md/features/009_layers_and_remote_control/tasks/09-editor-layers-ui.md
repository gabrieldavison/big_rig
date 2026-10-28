# 09 — Layers inspector tab and project shell

Batch D · Depends on: 07, 08 · Blocks: 10, 11.

**Status:** Not started.

## Goal

Expose the layer model: a `Layers` inspector tab for selecting, renaming, hiding, reordering,
placing, adding, and deleting layers; a project-level header and status bar; and a delete
confirmation. After this task the editor is usable for multi-layer work from the UI.

---

## Read first

- [../plan.md](../plan.md) §3.4–§3.5, §4.
- [../investigation.md](../investigation.md) §3.1.
- [entry.md](entry.md) decisions D7–D10, D17.
- `apps/editor/src/components/Inspector.tsx`, `TabBar.tsx`, `PinsPanel.tsx`, `DocumentPanel.tsx`,
  `InlineNameInput.tsx`, `Dialog.tsx`, `GroupDialogs.tsx` (dialog patterns).
- `apps/editor/src/components/AppHeader.tsx`, `StatusBar.tsx`, `ArtboardPane.tsx`,
  `CanvasToolbar.tsx`.
- `apps/editor/src/App.tsx` (tab state, dialogs, toasts, inspector collapse).
- `apps/editor/src/styles/app.css` (`.panel__section`, `.groups__*`, `.status-bar__*`).
- `apps/editor/src/state/editorState.ts` (task 07 API).
- `docs/ui-guidelines.md` §tabs, §controls, §keyboard (read-only for conventions).

---

## Confirmed context

- `InspectorTabId = 'pins' | 'document'` and `INSPECTOR_TABS` live in `Inspector.tsx`; both panels
  stay mounted and inactive panels are `hidden`.
- Tabs are wired in `App.tsx` with local `inspectorTab` state; adding a pin or importing selects
  the Pins tab.
- `AppHeader` shows `documentName` (currently the artwork file name), `Clean`/`Unsaved`, and file
  commands; its save caret/`SaveOptionsPopover` were removed in task 07.
- `StatusBar` shows message, drag readout, warnings, zoom, pin count, solver, and dirty state; it
  reads `state.rig` today and must read the active layer.
- Group rename uses `InlineNameInput` with `NameMutationResult` feedback; reuse that pattern for
  layer rename.
- Destructive confirmations use `Dialog` (see `DeleteGroupDialog`).

---

## Contract

### 1. `LayersPanel` (`apps/editor/src/components/LayersPanel.tsx`)

Props:

```ts
interface LayersPanelProps {
  active: boolean;                    // tab visibility (panel stays mounted)
  layers: readonly LayerEditorState[];
  activeLayerId: string | null;
  busy: string | null;
  editingLayerId: string | null;
  renameRequest: number;
  onSelectLayer: (id: string) => void;
  onBeginRename: (id: string) => void;
  onEndRename: () => void;
  onRenameLayer: (id: string, name: string) => NameMutationResult;
  onSetLayerVisible: (id: string, visible: boolean) => void;
  onSetLayerPlacement: (id: string, patch: Partial<Placement>) => void;
  onMoveLayer: (id: string, direction: 'up' | 'down') => void;
  onRequestDeleteLayer: (id: string) => void;
  onAddLayer: () => void;
}
```

Rendering and behaviour:

- Panel heading `Layers`, subheading count (`N layers`), `Add layer…` button (`layer-add`).
- Rows ordered **top layer first** (reverse of `state.layers`).
- Row contents, all with stable test ids:
  - visibility toggle (`layer-visibility-<id>`), `aria-pressed`;
  - active selection button (`layer-select-<id>`, `aria-current="true"` when active) showing the
    name; inline rename input (`layer-name-input-<id>`) when `editingLayerId === id`, committed on
    Enter/blur, escaped on Escape, with `NameMutationResult` conflict/invalid feedback;
  - rename trigger (`layer-rename-<id>`);
  - reorder up/down (`layer-up-<id>`, `layer-down-<id>`), disabled at the ends;
  - delete (`layer-delete-<id>`), disabled while `busy !== null`.
- The active row expands placement controls: numeric inputs for
  `x` (`layer-placement-x`), `y` (`layer-placement-y`), and `scale` (`layer-placement-scale`).
  Values commit on change/blur; reject non-finite values and `scale <= 0` silently by restoring
  the current value (no invalid state is written; a short hint explains the allowed range). Step
  for `scale` is `0.01`; `x`/`y` step `1`.
- Empty state: `No layers yet. Import an SVG to add one.` with an `layer-add-first` button.
- A layer in `phase: 'error'` shows its message inline and keeps its delete action.
- Rows must not steal focus on unrelated store updates: keep rename drafts local to
  `InlineNameInput` conventions used by pins/groups.

### 2. Inspector

- `InspectorTabId = 'pins' | 'layers' | 'document'`.
- Tabs in order `Pins | Layers | Document`, ids `pins-tab`/`pins-panel`,
  `layers-tab`/`layers-panel`, `document-tab`/`document-panel` (keep the existing id scheme).
- All three panels stay mounted; inactive ones are `hidden`.
- `Inspector` passes the layer props through; `Document` and `Pins` keep their current props but
  receive the active layer’s `artwork`/`rig` from `App`.
- Import completion still activates the Pins tab (existing behaviour); adding a layer from the
  Layers tab activates Layers for the new layer (the add action switches the tab to `layers`).

### 3. App wiring

- `inspectorTab` type widens; `warningsFocusRequest` still opens Document.
- New local state: `editingLayerId`, `layerRenameRequest`, `pendingLayerDelete`.
- `onAddLayer` → triggers the existing SVG file input (same as `Import…`).
- Layer delete confirmation: `Dialog` with `data-testid="delete-layer-dialog"`, title
  `Delete layer “<name>”?`, body naming the pin count (`This removes the layer and its N pins.`),
  actions `Cancel` (`delete-layer-cancel`) and `Delete layer` (`delete-layer-confirm`), destructive
  styling as used by the group delete dialog. Confirm → `store.removeLayer(id)`; cancel leaves
  everything unchanged.
- If the active layer is removed, the toast (if any) is cleared and the inspector tab stays valid.
- Clear `editingLayerId` when the layer disappears or the project is replaced.

### 4. Header and status bar

- Header `documentName` = `state.projectFileName ?? 'Untitled project'`; add a compact layer count
  (`3 layers`) next to the document name with `data-testid="header-layer-count"` (hidden when 0).
- Save button label `Save Project` (`data-testid="save-rig"` unchanged), disabled when there are no
  ready layers; Export unchanged (`export-svg`) with the same gate.
- Import button label `Add layer…` is acceptable, but keep `data-testid="import-svg"` and the
  header grouping. `Load Rig…` becomes `Load Project…` (test id `load-rig` unchanged).
- Status bar:
  - active layer name (`data-testid="status-active-layer"`, `—` when none);
  - layer count (`data-testid="status-layers"`);
  - pin count from the active layer (existing `status-pins` id);
  - keep message, warnings, zoom, solver, dirty, drag readout, Details.
- Empty project: status bar shows `—` for layer/pin counts and the empty-state message.
- `DetailsPopover` may include the project file name and artboard viewBox; keep the existing
  fields for the active layer.

### 5. Copy and accessibility

- Layer rows are buttons/inputs with visible focus; `aria-pressed` on visibility, `aria-current`
  on selection, and an accessible name on every icon-only control.
- Placement inputs have labels and `inputMode="decimal"`; invalid values do not commit.
- Dialog focus starts on Cancel (non-destructive) and Escape cancels.

---

## Acceptance criteria

- With two layers: the tab lists both (top layer first), selecting a row changes which layer’s
  pins are editable, visibility toggles the artwork, reorder changes paint order, delete asks for
  confirmation and keeps the project usable.
- Rename rejects duplicates/blank names with inline feedback and does not corrupt the layer list.
- Placement x/y/scale changes move the artwork and its pins together; the mesh overlay follows.
- Adding a layer from the panel imports an SVG as a new layer and activates it.
- Header/status bar show project and active-layer information; saving/exporting stay disabled until
  a layer is ready.
- No duplicate `data-testid` values are introduced.

---

## Validation

```bash
npx tsc --project apps/editor/tsconfig.json --noEmit 2>&1 | grep -v -E '^apps/editor/(test|e2e)/'
rg -n "data-testid=\"(layer-|status-active-layer|status-layers|delete-layer)" apps/editor/src
```

Manual (record whether performed): import two SVGs, switch layers, rename, reorder, hide, change
placement, delete one; confirm pins/mesh follow the active layer and the header/status update.

---

## Stop conditions

- The existing tab/panel id scheme cannot accept a third tab without breaking the pinned-tab
  focus behaviour. Report the conflict and the failing behaviour.
- A placement edit cannot be applied atomically with the active layer’s rendering (for example
  pin/hit-test offsets drift). Report measured coordinates.
- The delete confirmation needs to remove pins from another layer to satisfy the interaction.
  Stop: layer deletion is layer-scoped.

## Do not

- Add hidden-UI mode (task 10), remote control (task 13), or project-level undo.
- Change pin/group panels’ behaviour or ids.
- Persist inspector tab, collapse, or edit state.
- Add drag-and-drop reordering; up/down buttons only.

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[10](10-editor-hidden-ui.md).
