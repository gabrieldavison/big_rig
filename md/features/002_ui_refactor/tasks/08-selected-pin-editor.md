# 08 — Selected-pin editor: strength numeric and X/Y position

Batch C (Inspector) · Depends on: 07 · Blocks: 09, 10, 12.

## Goal

Complete the selected-pin editor: fixed state, strength slider plus a synchronized numeric input,
editable X/Y position for movable pins, rest readout, and delete. Numeric edits must commit once
per field and be undoable; Escape reverts drafts.

## Read first

- [entry.md](entry.md) — global contracts and decisions D4/D7.
- [plan.md](../plan.md) §3.3 (selected-pin editor), §5.2 (add/select/edit), §5.3 (drag/nudge),
  §8 (numeric history risk).
- `apps/editor/src/components/Inspector.tsx`, `state/editorState.ts` (`movePin`,
  `setPinStrength`, `beginPinStrengthEdit`/`endPinStrengthEdit`, `beginPinDrag` history
  transactions), and `apps/editor/src/components/PinLayer.tsx`.
- `apps/editor/test/inspector-history.spec.ts`, `apps/editor/test/rig-save-load.spec.ts`,
  `apps/editor/test/pins.spec.ts`.

## Confirmed context

- The selected-pin editor currently has: fixed checkbox, strength range + `0.00` output,
  Position/Rest readouts (formatted text), and Delete Pin.
- `setPinStrength` clamps 0–1 and commits one history entry. Slider focus/blur wraps the
  interaction in a transaction so a drag is one entry.
- `movePin(id, x, y)` sets an absolute root position, rejects fixed pins, and commits one history
  entry. It is the same action used by drag/nudge.
- Position is currently read-only; there are no X/Y inputs.
- A selected pin can be locked, which snaps it to rest in the store.

## Contract

1. **Heading and state:**
   - Keep `selected-pin-heading` showing the name and `Movable`/`Fixed`.
   - Keep `pin-rename` and the inline list rename from task 07.
2. **Fixed:**
   - Keep the `inspector-pin-fixed` checkbox with label “Fixed (locked at rest)”.
   - Toggling commits one history entry and the canvas pin shape changes as today.
3. **Strength:**
   - Slider `inspector-pin-strength` (`0–1`, step `0.01`), aria-label
     “Pin strength (0 to 1)”, `aria-valuetext` percentage.
   - Numeric input `inspector-pin-strength-value` (type number, min 0, max 1, step 0.01).
     **This ID now belongs to the numeric input**; update tests from `toHaveText` to
     `toHaveValue`.
   - Both controls stay synchronized: moving the slider updates the input; committing the input
     updates the slider. Format the numeric draft without forcing trailing zeros; the current
     value can be shown as `0.35` or `1`.
   - Slider interactions keep the existing begin/end transaction so a drag is one history entry.
   - Numeric commit on Enter/blur calls `setPinStrength` once (one history entry). Escape reverts
     to the current store value. Non-finite values revert; out-of-range finite values clamp to
     0/1 through the store and the input reflects the clamped value.
4. **Position X/Y:**
   - Inputs `inspector-pin-x` and `inspector-pin-y` (type number, step 0.001), labelled
     `Position X` / `Position Y` (root viewBox units).
   - Render the current `pin.position.x/y` with up to 3 decimals (trim trailing zeros is fine).
   - Enabled only for movable pins; disabled with a visible reason/title for fixed pins.
   - Commit on Enter/blur with `movePin(id, nextX, currentY)` or
     `movePin(id, currentX, nextY)`. Invalid/non-finite drafts revert. Escape reverts the draft.
   - Do not clamp to the mesh/viewBox and do not invent a warning (decision D7); the store is
     authoritative.
   - Sync from the store while the field is not focused; do not overwrite an in-progress draft.
     A drag/nudge must update the displayed values.
   - One commit per field = one history entry. Do not push per keystroke.
5. **Rest:** keep `inspector-pin-rest` with the formatted rest coordinates.
6. **Delete:** keep `inspector-pin-delete`, label “Delete Pin”, and current behavior. The undo
   toast is added in task 12.
7. **Remove `inspector-pin-position`** (the read-only summary is replaced by the inputs). Update
   every test that read it.
8. **Disabled/busy:** all fields respect the existing `disabled` condition (no artwork or busy).
   Keep `aria-busy` on the inspector.
9. No new store actions are required unless a genuine gap is found; report any addition.

## Tests to update / add

- `apps/editor/test/inspector-history.spec.ts`:
  - Update strength assertions to `toHaveValue`; keep undo/redo one-entry checks.
  - Add slider → numeric and numeric → slider synchronization.
  - Add X/Y commit for a movable pin; assert one undo returns the prior position.
  - Add Escape revert for strength and X/Y drafts.
  - Add fixed-pin position inputs are disabled.
  - Keep delete tests; the toast is not asserted yet.
- `apps/editor/test/rig-save-load.spec.ts`: replace `inspector-pin-position` text assertions with
  X/Y input value assertions (tolerance for formatting).
- `apps/editor/test/pins.spec.ts`: use the editor fields only where it previously used the
  readout.
- Add a test that dragging/nudging updates the X/Y inputs.
- Keep all existing behavior assertions; do not loosen tolerances beyond formatting.

## Validation

```bash
npm run typecheck
npm test
npm run test:e2e:editor
npm run build
```

Manual check: selecting a pin shows its position; editing X/Y moves it once; Escape restores;
fixed disables X/Y; strength slider/numeric mirror each other; undo/redo is not flooded; no
console errors.

## Acceptance criteria

- Strength slider and numeric input are synchronized and one commit per interaction.
- X/Y inputs edit movable pins, are disabled for fixed pins, and commit one undoable move.
- Escape reverts drafts; invalid input reverts; no new warnings invented.
- Selected pin, list, and canvas stay consistent.
- Existing pin/history/save-load tests pass with the new position controls.

## Out of scope / do not change

- Do not add a combined X/Y transaction, numeric mesh fields, or new validation warnings.
- Do not change core pin/solver semantics or `movePin` behavior.
- Do not add the delete toast yet (task 12).
- Do not move mesh/solver/warnings (task 09).

## Stop conditions

- Numeric commits flood history or produce duplicate entries → stop and report; do not mask it.
- Escape cannot revert without committing first → stop.
- Position editing cannot stay in sync with drag while respecting an active draft → report the
  conflict and a proposed approach.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the final control IDs and the commit/revert semantics.
