# 11 — Empty, loading, error, busy, and drag states

Batch D (Interaction) · Depends on: 04, 09 · Blocks: 14.

## Goal

Make the editor’s non-ready states actionable and honest: a real empty state, a recoverable import
error, a visible busy state in the status bar, disabled document controls during work, and a live
X/Y readout while dragging a pin.

## Read first

- [entry.md](entry.md) — global contracts.
- [plan.md](../plan.md) §3.6 (destructive actions, feedback, dialogs), §5.1 (start from empty),
  §5.3 (drag/nudge), §3.9 (states/accessibility).
- `apps/editor/src/components/Artboard.tsx`, `App.tsx`, `components/AppHeader.tsx` (task 04),
  `components/StatusBar.tsx` (task 05), `state/editorState.ts` (`beginImport`, `failImport`,
  `busy`, `updateMeshOptions`), and `apps/editor/test/editor.spec.ts`.
- Baseline empty/loading screenshots under `reviews/assets/`.

## Confirmed context

- The empty artboard shows a small card with text only; Import exists only in the header.
- Failed import shows an `import-error` card with no action; the error banner has Dismiss.
- `beginImport` sets `phase='loading'` and `runImport` yields one paint before synchronous work.
- Mesh rebuild sets `busy`, status message, and yields one paint; the inspector exposes
  `aria-busy` and disables controls.
- Pin drag updates the store position; no X/Y readout is exposed to the status bar.

## Contract

1. **Empty state** (`artboard-empty`, keep ID):
   - Heading “No artwork loaded”.
   - Primary **Open SVG…** (`empty-open-svg`) triggers the existing SVG file input.
   - Secondary **Load Rig…** (`empty-load-rig`) triggers the existing rig file input.
   - Hint: “or drop an .svg file anywhere”.
   - The actions respect the dirty prompt (they use the same `requestAction` path as the header).
   - Do not duplicate file-input logic; App passes callbacks to `Artboard`.
2. **Loading state:**
   - Keep `import-loading` with `role="status"` and “Importing and meshing…”.
   - Add a spinner/working indicator in the status bar (`status-busy`, `aria-hidden` on the
     visual spinner; the `status-message` live region carries the text).
   - Disable Import, Load, Save, Export, and other document-mutating controls while
     `phase === 'loading'` or `busy !== null`. Undo/redo are already guarded by the store; make
     their disabled state consistent.
   - Keep the one-paint yield before synchronous work.
3. **Busy state (mesh rebuild):**
   - The status bar shows the busy indicator and the existing “Rebuilding mesh…” message.
   - Inspector `aria-busy` and disabled controls remain.
   - Do not show a modal or block the whole window.
4. **Error state:**
   - Failed import stays in the canvas (`import-error`, `role="alert"`) with the message and a
     clear recovery action **Choose another SVG…** (`error-open-svg`) that opens the import file
     input.
   - The dismissible error banner remains below the header (`error-banner`, `dismiss-error`).
   - A failed load/export that keeps the current document uses the banner, not the canvas error
     state.
5. **Drag readout:**
   - While dragging a movable pin, the status bar shows `drag-readout` with live root coordinates
     formatted to 3 decimals (for example `X 38.359 · Y 36.482`).
   - Clear it on pointer up, pointer cancel, lost capture, or Escape-cancel.
   - Do not add per-frame history entries; the existing transaction behavior stays.
   - Keep the readout out of the polite live region (avoid constant announcements); it may use
     `aria-live="off"`.
6. **Selected state:** keep the canvas dashed ring, list selection, and editor consistency. Do not
   add new selection visuals beyond what tasks 07/08 provide.
7. **CSS:** style the empty/error cards and action group, the status spinner, and the readout.
   Use tokens; no decorative shadows/gradients.

## Tests

- `apps/editor/test/editor.spec.ts`:
  - Empty state: Open SVG opens the file chooser path and imports; Load Rig opens the rig input;
    drag/drop hint is visible. Use `setInputFiles` after the action if the native chooser is
    awkward; assert the same behavior.
  - Failed import: `import-error` shows the recovery action; choosing another valid SVG recovers.
  - Mesh busy: trigger a density change and observe `status-busy`/`inspector-busy` before the
    rebuild completes; controls are disabled during it.
- `apps/editor/test/pins.spec.ts`: drag readout appears, updates, and clears; Escape-cancel clears
  it; no extra history entry (existing one-drag test still passes).
- Add a test that a busy rebuild does not leave controls disabled afterward.
- Keep all existing error/warning/import assertions.

## Validation

```bash
npm run typecheck
npm test
npm run test:e2e:editor
npm run build
```

Manual check: empty state is the obvious starting point; loading/error/busy states are visible
without layout jumps; the drag readout is legible and disappears; controls re-enable; no console
errors.

## Acceptance criteria

- Empty state has working Open SVG / Load Rig actions and a drop hint.
- Loading, busy, and error states are visible, honest, and recoverable; document controls disable
  during synchronous work.
- Drag readout is live and cleared on every end/cancel path.
- Existing history/drag semantics are unchanged.
- All tests pass.

## Out of scope / do not change

- Do not add the delete toast (task 12) or warnings badge (task 13).
- Do not add new import/validation behavior or error codes.
- Do not block the UI with a modal busy overlay.
- Do not change core mesh/solver work or timing.

## Stop conditions

- Busy-state control disabling would discard an in-progress edit or break undo → stop and report.
- Drag readout requires per-frame store commits or history entries → stop; it must stay local.
- Empty-state actions cannot share the dirty-prompt path without duplicating file logic → report
  before adding a second flow.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the final state matrix and the readout lifecycle.
