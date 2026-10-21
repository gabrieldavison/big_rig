# 12 — Delete undo toast with revision guard

Batch D (Interaction) · Depends on: 03, 08, 10 · Blocks: 14.

## Goal

Make pin deletion immediately recoverable with an accessible toast whose **Undo** cannot revert the
wrong edit. The approved guard uses the existing `rig.revision` token plus a document-identity
check, so any later edit or selection that bumps the revision dismisses the toast.

## Read first

- [entry.md](entry.md) — global contracts and decision D10 (revision guard, including the
  selection trade-off approved by the user).
- [plan.md](../plan.md) §3.6 (destructive actions/feedback), §5.4 (delete and recover), §8
  (undo-toast race risk), §3.9 (toasts).
- `apps/editor/src/state/editorState.ts` — `deletePin`, `deleteSelectedPin`, `commitRig`
  (`revision + 1`), `undo`, `redo`, `applyPreparedLoad`, `completeImport`.
- `apps/editor/src/components/Toast.tsx` (task 03), `App.tsx` delete wiring, and the delete tests
  in `pins.spec.ts` / `inspector-history.spec.ts`.

## Confirmed context

- `rig.revision` increments on every `commitRig`, including selection-only commits, preview
  flushes, and edits. Viewport and mesh-visibility changes use `setState` without `commitRig`.
- `deletePin(id)` currently deletes, commits one history entry, clears selection if needed,
  publishes a “Pin deleted.” status message, and re-solves. It returns `void` today.
- Import and load replace the document and reset `rig.revision` to `0`.
- Undo is always available in the canvas toolbar and via Cmd/Ctrl+Z.
- **Approved decision:** reuse `rig.revision` rather than adding a history-head token. Selecting
  a pin after deletion therefore dismisses the toast even though no edit occurred. This is
  acceptable because toolbar Undo remains, and no wrong edit can be reverted.

## Contract

1. **Deletion result (no history-head token):**
   - Change `deletePin(id)` and `deleteSelectedPin()` to return
     `{ id: string; name: string; revision: number } | null` (or an equivalent exported type).
   - Capture the pin name before deletion. Run the deletion and **flush any preview commit it
     schedules** before returning, then read `state.rig.revision`. This matters when deleting a
     pin from a posed document: `publishPinEdit` normally schedules a preview flush, and that
     later commit would otherwise immediately invalidate the toast. Use the existing synchronous
     flush path (the same idea as `endPinDrag`) rather than a timer.
   - Keep all existing side effects (selection clear, status message, dirty, solve/preview).
   - Do not use a transaction for deletion; deletion is a single history entry. Do not add a
     history-head field.
2. **App deletion wrapper:**
   - All deletion paths (inspector button and `Delete`/`Backspace`) go through one App handler.
   - Call the store delete action and use its returned `{ name, revision }` to set local
     `deleteToast = { name, revision, documentRef: state.artwork }`. If it returns `null`, do not
     show a toast.
   - `documentRef` is the `ImportedArtwork` object reference (stable for one document).
3. **Toast:**
   - Render `Toast` (`delete-toast`) with text `Pin “<name>” deleted.` (typographic quotes are
     fine), an **Undo** action (`toast-undo`), and **Dismiss** (`toast-dismiss`).
   - `role="status"` / `aria-live="polite"`; visible text and buttons, not colour-only.
   - Auto-dismiss after **8 seconds**; clear the timer on unmount/replacement. No hover pause
     (decision D3).
   - Dismiss immediately when either:
     - `state.rig?.revision !== deleteToast.revision` (another edit, selection, undo/redo, or
       preview-affecting commit), or
     - `state.artwork !== deleteToast.documentRef` (import/load replaced the document, including
       a reset to revision 0).
   - Undo is enabled only while both guards match; clicking it calls `store.undo()` and clears the
     toast. Toolbar Undo remains the global recovery path.
   - If the revision is already different when the toast is about to render, do not show it.
4. **Do not change delete semantics** (no confirmation, no delay, same one history entry).
5. **Styling:** bottom-centered toast, neutral surface, 1px border, restrained shadow, 24px+
   targets; respect reduced motion. Ensure it does not block the status bar or canvas controls.
6. **Do not use `historyHead`.** If the revision guard proves insufficient to prevent a wrong
   Undo, stop and report; do not silently add a new token without approval.

## Tests

Add `apps/editor/test/delete-toast.spec.ts` (or a clearly named group in `inspector-history`):

- Delete via `inspector-pin-delete`: toast appears with the pin name; Undo restores the pin,
  clears the toast, and the toolbar Undo/redo stacks remain coherent.
- Delete a pin while the artwork is **posed** (drag another pin first): the deletion’s own preview
  flush must not make the toast disappear immediately; Undo restores the pin and the pose.
- Delete via `Delete`/`Backspace`: same.
- Dismiss removes the toast; the deletion remains; toolbar Undo still restores.
- Another edit after deletion (for example add a pin, or move another pin) dismisses the toast;
  toolbar Undo reverts that later edit, not the deletion.
- **Selection change** after deletion dismisses the toast (approved revision behavior).
- Importing/loading another document dismisses the toast even when the new revision is `0`.
- Auto-dismiss after the timeout (use Playwright clock if available; otherwise one real 8-second
  wait is acceptable, but keep the rest of the suite fast).
- Toast is announced (`role="status"`) and has accessible button names.
- Existing delete tests in `pins.spec.ts` and `inspector-history.spec.ts` must still pass; update
  them only where the added toast changes focus/overlap.

## Validation

```bash
npm run typecheck
npm test
npm run test:e2e:editor
npm run build
```

Manual check: delete a pin, undo from the toast, delete again and make another edit (or select a
pin), confirm the toast disappears and toolbar Undo does not resurrect the wrong pin; keyboard
Delete works; load a new document and confirm no stale toast; no console errors.

## Acceptance criteria

- Deletion is immediately recoverable from an accessible toast.
- The toast cannot revert a different edit because any revision change or document replacement
  dismisses it.
- Selection dismissal is documented and tested as the approved behavior.
- Import/load revision reset cannot leave a stale toast.
- Existing delete/undo behavior and one-entry history are preserved.

## Out of scope / do not change

- Do not add a confirmation dialog or change deletion timing.
- Do not add a general notification system or stack multiple toasts.
- Do not change history snapshot semantics, `rig.revision`, or core.
- Do not add a `historyHead` token unless explicitly approved after this task.

## Stop conditions

- The revision guard cannot prevent Undo from reverting a different edit, or the deletion’s own
  preview flush immediately invalidates the toast → stop and report; this is a data-loss-like
  risk. Do not silently add a `historyHead` token without approval.
- Import/load can reset the revision without clearing the toast → stop and fix the document
  identity check.
- The toast steals focus or blocks the canvas → stop; it must be non-modal.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the exact revision/document guards and the dismissal tests.
