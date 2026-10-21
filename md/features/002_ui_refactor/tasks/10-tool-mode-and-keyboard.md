# 10 — Tool-mode signalling, Escape/Tab/F2, shortcut help

Batch D (Interaction) · Depends on: 04, 08 · Blocks: 12, 14.

## Goal

Make tool modes obvious, implement the approved Escape/Tab/F2 keyboard contract, and replace the
removed permanent shortcut table with a keyboard-accessible Help dialog.

## Read first

- [entry.md](entry.md) — global contracts and decision D11 (Tab scoping).
- [plan.md](../plan.md) §3.2 (tools, selection, keyboard), §3.5 (help), §5.2 (add/select/edit),
  §5.7 (keyboard-only workflow), §3.9 (accessibility).
- `apps/editor/src/App.tsx` (global keydown), `components/ToolRail.tsx` (task 04),
  `components/PinList.tsx` (task 07), `components/Dialog.tsx` (task 03), and
  `apps/editor/src/state/editorState.ts` (`setTool`, `selectedPinId`).
- `apps/editor/test/pins.spec.ts` Escape test and `apps/editor/test/dialog.spec.ts`.

## Confirmed context

- `App` currently handles: Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z, Cmd/Ctrl+Shift+R, Cmd/Ctrl+0,
  Delete/Backspace, Escape (always `selectPin(null)`), arrows, V/P/H, L, M, 0, +/-.
- Shortcuts are suppressed inside `input, textarea, select, [contenteditable="true"]` and while a
  `[role="dialog"]` exists. `Artboard` captures Escape during a pin drag and cancels it first.
- Add Pin is already sticky in the store; the rail shows `aria-pressed`, and the surface uses a
  crosshair class, but there is no explicit mode message.
- Task 04 intentionally did not add a Help button.

## Contract

1. **Tool activation messaging:**
   - Add one App helper used by both rail clicks and V/P/H shortcuts. It calls `setTool` and
     `store.notify(...)` with a short mode message:
     - Select: “Select: click a pin to select or drag a movable pin.”
     - Add Pin: “Add Pin: click the artwork.”
     - Pan: “Pan: drag the artboard.”
   - Keep Add Pin sticky after adding a pin; adding a pin still selects it and keeps the mode.
   - Keep the pressed state, crosshair cursor, and 24px rail targets. No persistent canvas chip
     (decision D2).
2. **Help button and dialog:**
   - Add a `?` Help button at the bottom of the tool rail: `help-button`, accessible name
     “Keyboard shortcuts”, `aria-haspopup="dialog"`.
   - Build `ShortcutHelpDialog` using `Dialog` (`shortcut-help-dialog`), grouped:
     - **Tools:** Select `V`, Add Pin `P`, Pan `H`, temporary pan `Space`.
     - **Pins:** `Tab`/`Shift+Tab` cycle, `F2` rename, arrows nudge 1, `Shift`+arrows nudge 5,
       `L` lock/unlock, `Delete`/`Backspace` delete, `Escape` cancel/deselect/exit tool.
     - **View:** `M` mesh, `0`/`Cmd/Ctrl+0` fit, `+`/`=` zoom in, `-`/`_` zoom out.
     - **History:** `Cmd/Ctrl+Z` undo, `Cmd/Ctrl+Shift+Z` redo, `Cmd/Ctrl+Shift+R` reset pose.
   - Use platform-aware modifier labels: `⌘` on macOS, `Ctrl` on other platforms. Do not hard-code
     only one platform.
   - `?` (Shift+/) opens the dialog. Escape closes it; focus returns to `help-button`.
   - Suppress global shortcuts while the dialog is open (existing dialog check) and while typing.
3. **Escape precedence** (when no modal dialog/input):
   1. Artboard’s drag capture cancels an active pin drag (existing; verify it still wins).
   2. Otherwise, if a pin is selected, clear the selection.
   3. Otherwise, if the tool is Add Pin or Pan, return to Select and notify.
   4. Otherwise, no-op.
   - Details/save-options popovers own Escape before the app handler (task 03/05/06); verify no
     double action.
4. **Pin cycling (decision D11):**
   - When focus is on a pin-list row button, `Tab` selects/focuses the next pin in list order and
     `Shift+Tab` the previous, wrapping. Do not hijack Tab outside the pin-list/artboard pin
     context; native focus navigation must still reach the inspector fields, header, and dialogs.
   - Implementation may live in `PinList` (preferred) rather than the global handler.
   - Do not cycle while the inline rename input is focused.
5. **F2 rename:**
   - If a pin is selected and focus is not in an input/dialog, F2 switches to the Pins tab and
     starts inline rename for the selected pin, focusing/selecting the input. Repeating F2 while
     editing refocuses it (use the rename request token from task 07).
   - If no pin is selected, no-op.
6. **L** keeps its existing lock/unlock behavior and is suppressed while editing/renaming.
7. Do not change Delete/Backspace behavior yet; task 12 adds the toast.

## Tests

Add `apps/editor/test/keyboard.spec.ts` (or extend `pins.spec.ts` with a clearly named group):

- Tool activation via rail and `V/P/H` updates `aria-pressed` and the status message.
- Add Pin stays active after two placements; the second pin is selected.
- Escape: while dragging, cancels; with a selection, clears it; with no selection and Add Pin
  active, returns to Select; with Select active, no-op.
- `Tab`/`Shift+Tab` on a pin row selects/focuses the next/previous pin and wraps. `Tab` from a
  header control still moves focus normally (no hijack).
- F2 switches to Pins and focuses `pin-row-name-input-<id>`; Escape reverts.
- `?` opens the help dialog; groups and platform modifier text are present; Escape closes and
  restores focus to `help-button`; no global shortcut fires while it is open.
- Update the existing pins Escape test: after drag cancel and selection clear, add the tool-exit
  assertion; the old second Escape already asserts deselection.

## Validation

```bash
npm run typecheck
npm test
npm run test:e2e:editor
npm run build
```

Manual keyboard pass: V/P/H, two Add Pin placements, Escape steps, Tab cycling and normal Tab
escape, F2 rename, L, `?`, help Escape, no focus traps or lost focus.

## Acceptance criteria

- Tool mode is visible through the pressed rail, cursor, and status message.
- Escape follows the approved order and does not double-fire with popovers/dialogs.
- Tab cycling works in the pin list without breaking normal focus navigation.
- F2 and `?` work; the Help dialog is grouped, platform-aware, and focus-restoring.
- No permanent shortcut table exists.

## Out of scope / do not change

- Do not implement the delete toast (task 12) or warnings badge (task 13).
- Do not change tool semantics, drag math, or pin history.
- Do not add a global Tab hijack or a persistent mode overlay.
- Do not add new shortcuts beyond the approved contract.

## Stop conditions

- Tab cycling cannot be scoped without breaking keyboard access to other regions → stop and
  report; global hijacking is not acceptable.
- Escape ordering conflicts with popovers or the artboard capture → stop and resolve the
  precedence before shipping.
- The Help dialog cannot restore focus reliably → stop; reuse the Dialog fix rather than adding a
  second modal implementation.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the final Escape order, Tab scope, and help-dialog content.
