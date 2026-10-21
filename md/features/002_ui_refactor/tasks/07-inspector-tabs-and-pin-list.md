# 07 — Inspector tabs, pin list, inline rename

Batch C (Inspector) · Depends on: 03, 05 · Blocks: 08, 09, 10.

## Goal

Introduce the `Pins` / `Document` inspector tabs and replace the dense Pins/Selected-pin sections
with a compact selectable pin list that supports inline rename. Keep the existing Document
sections (Artwork, Mesh, Solver, Warnings) temporarily inside the Document tab; task 09 refines
them.

## Read first

- [entry.md](entry.md) — global contracts and decisions D4/D13.
- [plan.md](../plan.md) §3.3 (inspector), §3.9 (tabs/accessibility), §5.2 (add/select/edit),
  §4.1–4.2 (component tree/state ownership).
- `apps/editor/src/components/Inspector.tsx` (all 711 lines), `App.tsx`, `components/TabBar.tsx`
  (task 03), `state/editorState.ts` (`selectPin`, `renamePin`, `deletePin`, history), and
  `apps/editor/test/inspector-history.spec.ts`.
- Current row/selected-pin styles in `app.css`.

## Confirmed context

- `Inspector` is one scroll column: Pins, Selected pin, Artwork, Mesh, Solver, Warnings, footer.
- Pin rows have select, Rename, Lock, Delete buttons. Rename uses the selected-pin name input
  (`inspector-pin-name`) and focuses it via local `focusName`.
- `renamePin(id, name)` trims, rejects empty/unchanged, and commits one history entry.
- Selection is `rig.selectedPinId`; adding a pin selects it. Selection-only commits change
  `rig.revision` but not history.
- Tests depend on `pin-row-pin-1`, `pin-row-select-pin-1`, `pin-row-rename-pin-1`,
  `pin-row-lock-pin-1`, `pin-row-delete-pin-1`, `inspector-pin-name`, and the selected-pin
  readouts.

## Contract

1. **Lift inspector UI state into `App`:**
   - `activeInspectorTab: 'pins' | 'document'` (default `pins`).
   - `editingPinId: string | null` and a monotonically increasing `renameRequest` token so F2 /
     Rename can focus the inline field even if it is already editing.
   - Pass these plus setters through `Inspector` to `PinsPanel` / `PinList`.
   - Adding a pin successfully switches to the Pins tab. Do **not** auto-switch for any other
     action.
2. **Tabs:**
   - Use `TabBar` with IDs `pins-tab`, `document-tab`; `aria-label="Inspector sections"`.
   - Panels `pins-panel` / `document-panel` with `role="tabpanel"`, `aria-labelledby`, and
     `aria-controls` matching the tabs.
   - Both panels stay mounted; the inactive panel gets `hidden` (decision D13).
   - Keyboard: Left/Right/Home/End activate tabs; Tab moves into the active panel.
   - Keep the `aside aria-label="Inspector"` landmark and `aria-busy` behavior.
3. **`PinList` (`pin-list`, `aria-label="Pin list"`):**
   - One row per pin (`pin-row-${id}`), with a single selectable button
     (`pin-row-select-${id}`) showing name and `Movable · 100%` / `Fixed · 100%`.
   - Selected row: `aria-pressed="true"`, `accent-soft` background, and a 2px inset accent rule.
     Do not rely on colour alone; the state text remains.
   - Clicking the row selects the pin.
   - Inline rename: double-click the name or activate the editor’s **Rename** action. Render
     `<input data-testid="pin-row-name-input-${id}" aria-label="Pin name">` in place of the name;
     focus and select its text.
   - `Enter`/blur commits through `renamePin`; `Escape` reverts and exits edit; empty/whitespace
     names are rejected and revert to the current name. One commit = one history entry.
   - Remove `pin-row-rename-*`, `pin-row-lock-*`, and `pin-row-delete-*`. Lock/delete are not
     duplicated in rows.
   - If the pin list is empty, keep an empty state; if no pin is selected, keep a “Select a pin”
     explanation in the editor region.
4. **Selected-pin editor (interim):**
   - Keep the existing fixed checkbox, strength slider + value, position/rest readouts, and
     Delete Pin button for now (task 08 upgrades strength/position).
   - Replace the selected-pin **Name** text input with a read-only heading:
     `selected-pin-heading` shows the pin name and `Movable`/`Fixed`; add a visible
     `pin-rename` button that selects the pin and starts inline rename in the list.
   - Remove `inspector-pin-name` and its draft/focus code.
5. **Empty states:**
   - No artwork: keep `inspector-pins-empty` text “Import an SVG to add pins” and add an
     `Import…` action (`pins-empty-import`).
   - No pins: keep `inspector-pins-empty` text “No pins yet” and add an `Add Pin` action
     (`pins-empty-add`) that activates the Add Pin tool.
   - No selection: keep `inspector-selected-empty` text “Select a pin” plus a short explanation.
6. **Document tab:** move the existing Artwork, Mesh, Solver, and Warnings sections into
   `DocumentPanel` unchanged. Keep their IDs and behavior. Do not remove the mesh checkbox or
   timings yet; task 09 does that.
7. **CSS:** style the tab bar, panel, compact rows, selected row, inline input, and empty-state
   actions. Keep targets at least 24px. No layout animation.

## Tests to update / add

- `apps/editor/test/inspector-history.spec.ts`:
  - Rename via double-click and via `pin-rename`; assert the inline input is focused; commit with
    Enter, revert with Escape, reject empty.
  - Lock via `inspector-pin-fixed` after selecting the pin; delete via `inspector-pin-delete`.
  - Update the solver test that used `pin-row-lock-pin-2` to select the pin and use the checkbox.
  - Update the mesh test’s rename step to inline rename.
- `apps/editor/test/rig-save-load.spec.ts`: keep `pin-row-select-pin-1`; selected-pin position is
  still the readout in this task.
- `apps/editor/test/editor.spec.ts`: the mesh visibility checkbox and warning list now live in the
  Document tab; switch to `document-tab` before asserting them. Import/file assertions stay.
- `apps/editor/test/inspector-history.spec.ts`: mesh-density and solver tests switch to the
  Document tab before using their controls; warning-list reads do the same.
- `apps/editor/test/pins.spec.ts`: row lock/delete references (if any remain after task 04) move
  to the editor.
- Add a tab test: default Pins tab; switch to Document and back; arrow keys/Home/End; panels are
  `role="tabpanel"`; adding a pin switches to Pins; selection does not switch tabs.
- Add inline-rename tests for duplicate names allowed? Do not add a duplicate-name rule; only
  empty rejection is in the contract.

## Validation

```bash
npm run typecheck
npm test
npm run test:e2e:editor
npm run build
```

Manual check: selected pin is visible in list, canvas, and editor; rename commits once in
history; Escape reverts; empty name does not commit; tabs work with mouse and keyboard; Document
sections still function; no console errors.

## Acceptance criteria

- Tabs are semantic and keyboard-operable; both panels remain mounted.
- Pin list supports selection and inline rename; no per-row lock/delete/rename buttons.
- Editor shows selected pin name/state and a Rename action; old name input is gone.
- Empty states are accurate and actionable.
- All previously passing workflow tests pass with updated selectors.

## Out of scope / do not change

- Do not add strength numeric or X/Y inputs (task 08).
- Do not move mesh/solver/warnings or the mesh toggle yet (task 09).
- Do not add the warnings badge/tab focus (task 13) or global F2 (task 10).
- Do not change `renamePin` semantics, history, or core.

## Stop conditions

- Inline rename cannot commit once per edit or loses focus on re-render → stop and report.
- Keeping both panels mounted conflicts with focus/validation behavior → report before switching
  to unmounting.
- A test requires row-level lock/delete to remain → stop; the plan removes those duplicates.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. List the removed/moved test IDs and the tab state ownership.
