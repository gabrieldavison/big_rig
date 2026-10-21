# 06 — Save options popover and Embed source

Batch B (Shell) · Depends on: 03, 04 · Blocks: 14.

## Goal

Move the permanent `Embed source` checkbox out of the header and into a save-options popover
beside **Save Rig**. Save Rig stays a direct action; the caret only opens options.

## Read first

- [entry.md](entry.md) — global contracts; temporary embed checkbox note in task 04.
- [plan.md](../plan.md) §3.5 (save/load/export), §5.5 (load/save/export flow), §3.9
  (popovers).
- `apps/editor/src/components/AppHeader.tsx` (task 04), `components/Popover.tsx` (task 03),
  `App.tsx`, `state/editorState.ts` (`embedSource`, `saveRig`, `saveRig` status message).
- `apps/editor/test/rig-save-load.spec.ts` for the current paired/embedded workflows.

## Confirmed context

- The toolbar currently has a permanent `embed-source` checkbox and a Save Rig button.
- `setEmbedSource` changes the option without dirtying the document or saving.
- `saveRig()` downloads `<source-base>.rig.json`; it uses the current `embedSource` value and
  sets the status message. Saving does not add history.
- Task 04 keeps the checkbox temporarily; this task removes it.

## Contract

1. **Header save group:**
   - Keep `save-rig` as the direct action with the same disabled rules and accessible name
     “Save Rig”.
   - Add a separate caret button `save-options-button` with `aria-label="Save options"`,
     `aria-haspopup="dialog"`, `aria-expanded`, and `aria-controls="save-options-popover"`.
     It must **not** call `saveRig`.
   - Use the `SaveCaret` icon from task 03; keep the caret at least 24×28px.
2. **Save-options popover** via `Popover`:
   - `save-options-popover`, labelled “Save options”.
   - Contains the `embed-source` checkbox (move the existing ID here), label “Embed source”.
   - Show the current state as text (`save-options-state`): “Paired source” or
     “Embedded source”.
   - One-sentence explanation: paired saves write `<source-base>.rig.json` next to the SVG;
     embedded saves store the sanitized SVG inside the rig so the rig can load alone.
   - Toggling calls `store.setEmbedSource(value)`; it does not save, download, or mark dirty.
   - Escape, outside click, and the caret toggle close it; focus returns to the caret.
   - Closing the popover never saves.
3. **Remove the temporary header checkbox** from task 04. `embed-source` must exist only inside
   the popover.
4. Preserve the existing save status message and the current embed state after saving. Do not
   change the rig JSON or download naming.
5. **No new persistence.** The popover open state is local UI state.

## Tests to update / add

- `apps/editor/test/rig-save-load.spec.ts`:
  - “saves a paired rig…” and “saves with embedded source…” now open `save-options-button` and
    toggle `embed-source` before saving. Assert the popover state text.
  - Add a test that clicking `save-options-button` does **not** produce a download; clicking
    `save-rig` does.
  - Add a test that Escape/outside-click closes the popover and restores focus to the caret.
  - Keep the paired/embedded round-trip assertions unchanged.
- Check other specs for direct `embed-source` use; update them to open the popover first.
- Ensure the dirty prompt’s Save Rig path still works without opening options.

## Validation

```bash
npm run typecheck
npm test
npm run test:e2e:editor
npm run build
```

Manual check: the header has one Save Rig action plus a small caret; saving with the popover open
does not happen twice; toggling embed does not mark the document dirty; the status message after
saving states the mode; focus is visible; no console errors.

## Acceptance criteria

- Save Rig remains direct; the caret only opens options.
- Embed source is discoverable in the popover with a plain-language explanation.
- Paired and embedded save/load behavior is unchanged and covered.
- Focus/dismissal behavior matches other popovers.
- No permanent embed checkbox remains.

## Out of scope / do not change

- Do not change rig serialization, file naming, hashing, or load validation.
- Do not add other save options, formats, or compression.
- Do not move Save/Load/Export out of the header.
- Do not change the unsaved-changes dialog.

## Stop conditions

- The caret and Save Rig cannot be separated without changing the file download flow → stop and
  report.
- Toggling embed starts dirtying the document or saving implicitly → stop; that changes behavior.
- A test can no longer reach the save options without weakening coverage → stop.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the final Save group structure and the popover test IDs.
