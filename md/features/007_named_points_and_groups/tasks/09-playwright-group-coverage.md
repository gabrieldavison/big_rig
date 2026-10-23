# 09 — Playwright coverage for groups and revised pin-name rules

Batch D · Depends on: 00, 05, 08 · Blocks: 10, 11.

## Goal

Add a focused editor Playwright suite for group selection, creation, membership,
rename, deletion, persistence from the fixture, and the group-aware toast. Replace the
old "duplicate names are allowed" assertions with inline collision/blank-name
coverage.

All editor specs must be green after this task.

---

## Read first

- [../plan.md](../plan.md) §3.6 (UI), §3.8, §6.3 (Playwright outline).
- [entry.md](entry.md) decisions D4–D7, D9, A2.
- `apps/editor/test/groups.spec.ts` does not exist yet; use the style of
  `pins.spec.ts`, `inspector-tabs.spec.ts`, `delete-toast.spec.ts`.
- `apps/editor/test/editorHelpers.ts` (`importFixture`, `addPinAt`, `meshCenters`,
  `showInspectorTab`, `detailsText`, `captureConsoleErrors`, `readPins`, `dragPin`).
- `apps/editor/src/components/GroupsPanel.tsx`, `GroupDialogs.tsx`,
  `InlineNameInput.tsx` from tasks 07–08 for the exact test ids.
- `apps/editor/test/inspector-tabs.spec.ts` (blank-name and duplicate-name tests).
- `packages/core/test/rig/example-fixtures.test.ts` and
  `fixtures/ink-gesture.rig.json` from task 05.

---

## Confirmed context

- The fixture now has `group-1`/`Hands` (`pin-3`, `pin-4`) and
  `group-2`/`Lower Body` (`pin-5`, `pin-6`).
- Groups live in the Pins tab below the selected-pin editor, not in a new tab.
- Pins keep test ids `pin-pin-${id}`, `selected-pin-name`,
  `pin-name-input-${id}`, `pin-rename`, `inspector-pin-delete`.
- Group test ids from task 08: `group-${id}`, `group-select-${id}`,
  `group-count-${id}`, `group-add-${id}`, `group-remove-${id}`,
  `group-rename-${id}`, `group-delete-${id}`, `group-name-input-${id}`,
  `group-name-error-${id}`, `group-new`, `group-create-dialog`,
  `group-create-name`, `group-create-error`, `group-create-confirm`,
  `group-create-cancel`, `group-delete-dialog`, `group-delete-only`,
  `group-delete-with-pins`, `group-delete-cancel`.
- `status-dirty` exposes `data-dirty="true"|"false"`; selection-only changes keep it
  false after a clean load.
- The delete toast keeps `delete-toast`, `toast-undo`, `toast-dismiss`,
  `delete-toast-close`; group messages are `Group “X” deleted.` and
  `Group “X” and N point(s) deleted.`
- After task 00, Playwright has only the editor project. It reuses the editor dev
  server on port `24780` (`BIG_RIG_EDITOR_PORT`); there is no simple-animation
  Playwright project.

---

## Contract

### 1. New `apps/editor/test/groups.spec.ts`

Use `captureConsoleErrors` and assert `consoleCapture.errors` is empty at the end of
each test. Import the fixture with `importFixture(page)`; the Pins tab is the default.
Prefer `expect(page.getByTestId(...))` assertions over reading store state.

Cover at least:

1. **Fixture groups render**
   - `group-1` and `group-2` visible in the Pins tab.
   - `group-count-group-1` is `2 pins`; `group-count-group-2` is `2 pins`.
   - Names `Hands` and `Lower Body` are visible; zero-pin state is tested by creating a
     group from one pin? Use the UI to remove members and assert `0 pins` (see 4).

2. **Group selection**
   - Click `group-select-group-1`; `pin-pin-3` and `pin-pin-4` have
     `data-pin-selected="true"`, `pin-pin-6` is not selected.
   - `status-pins`/Details reflects the selected count if the existing UI exposes it;
     `status-dirty` remains `false`.
   - Create an empty group (remove both members later) and click it; selection clears
     and the highlight is removed.

3. **Create from selection and collision**
   - Select two pins on the canvas (plain click + Shift-click).
   - Click `group-new`; expect `group-create-dialog`; the hint mentions the selected
     count.
   - Enter `Hands` (existing); click `group-create-confirm`; expect
     `group-create-error` with `already exists`, the dialog still visible, and no new
     row.
   - Cancel; then create `Arms`; expect a new row (`group-3`) with `2 pins`, dirty
     `true`, and one undo removing the group.
   - Confirm `group-new` is disabled with no pin selection.

4. **Add/remove selected**
   - Select a pin not in `Hands`; click `group-add-group-1`; count becomes `3 pins`;
     undo returns to `2 pins`.
   - Select a member of `Hands`; click `group-remove-group-1`; count becomes `1 pin`;
     undo returns to `2 pins`.
   - Remove the last member and assert `0 pins`; add a selected pin back.
   - With no selection, both add and remove are disabled.

5. **Rename inline**
   - Click `group-rename-group-1`; `group-name-input-group-1` is focused.
   - Fill `Lower Body` and press Enter; `group-name-error-group-1` shows the collision
     and the input stays visible/focused; the row still reads `Hands`.
   - Press Escape; the row still reads `Hands`.
   - Rename to `Upper Body`; row text updates; undo restores `Hands`.

6. **Delete group only**
   - Click `group-delete-group-1`; dialog title/body include the name and member count.
   - Click `group-delete-only`; `group-1` disappears, `pin-pin-3`/`pin-pin-4` remain,
     toast contains `Group “Hands” deleted.`
   - Click `toast-undo`; the group returns with `2 pins`.

7. **Destructive delete with shared members**
   - Create `Right Side` from `pin-3` and `pin-6` (new `group-3`; `pin-3` is shared
     with `Hands`).
   - Delete `Hands` with `group-delete-with-pins`; `pin-pin-3`/`pin-pin-4` disappear,
     `group-1` is gone, `group-3` remains with `1 pin` (pin-6).
   - Toast contains `Group “Hands” and 2 points deleted.`
   - Undo restores both pins and both groups/memberships in one step.

8. **Pin deletion cleanup**
   - Delete `pin-3` through `inspector-pin-delete`; `Hands` count becomes `1 pin`; undo
     restores the pin and the `2 pins` membership.

9. **Pin rename collision/blank**
   - Select `pin-3` (Right Hand), double-click `selected-pin-name`, enter `Left Hand`
     (pin-4's name), press Enter; `pin-name-error-pin-3` contains
     `already exists`; the input remains visible/focused and `selected-pin-name` still
     reads `Right Hand`; `status-dirty` stays `false` on a clean fixture.
   - Press Escape; name unchanged.
   - Reopen, enter whitespace, press Enter; error contains `cannot be empty`; input
     stays open; Escape.
   - Enter a unique `Right Wrist`; commit; undo restores `Right Hand`.

If a test needs a fresh document, use `page.goto('/')` plus `importFixture(page)`
rather than relying on previous test state.

### 2. Update `apps/editor/test/inspector-tabs.spec.ts`

The old contract "duplicate names are allowed" is replaced.

- In `inline rename focuses and selects ...`, the blank-name branch currently expects
  the input to close and the stored name to stand. Change it to:
  - fill whitespace, press Enter;
  - expect `pin-name-error-pin-1` (or the current pin id) with
    `A pin name cannot be empty.`;
  - expect the input still visible and focused;
  - press Escape; expect the input gone and the stored name unchanged;
  - keep the undo/redo assertions that prove no history entry was added.
- Replace `inline rename rejects empty input and allows duplicate names` with
  `inline rename rejects empty and duplicate names with inline errors`:
  - rename pin-2 to `Same` successfully;
  - select pin-1, rename to `Same`; expect the inline error, the field open/focused,
    and the name still `Pin 1`;
  - Escape; no history entry (undo reverts the earlier successful rename, not the
    failed one);
  - blank-name branch as above;
  - keep the existing final console-error/status assertions.
- Do not weaken the focus/select-on-mount, blur-commit, or Escape-revert assertions.

### 3. Adjacent specs

- `inspector-history.spec.ts`: verify valid rename/undo/redo behavior still passes. If a
  blank-name assertion was copied there, update it to the new inline-error behavior.
- `delete-toast.spec.ts`: pin toast wording and revision/document guards must remain
  unchanged. Add no group cases here; groups belong in `groups.spec.ts`.
- `pins.spec.ts`, `status-details.spec.ts`, `example-fixtures.spec.ts`: verify they pass
  with the new Groups section and the task-05 fixture. Do not change assertions unless
  the groups section changes an exposed count/label intentionally.
- `editorHelpers.ts`: add a helper only if it removes duplicated group interaction
  across tests; do not change existing helper semantics.

---

## Validation

```bash
npm run build
npx playwright test --project=editor apps/editor/test/groups.spec.ts
npx playwright test --project=editor apps/editor/test/inspector-tabs.spec.ts apps/editor/test/inspector-history.spec.ts apps/editor/test/delete-toast.spec.ts apps/editor/test/pins.spec.ts apps/editor/test/status-details.spec.ts apps/editor/test/example-fixtures.spec.ts
npm run test:e2e:editor
```

Checks:

- The new groups spec passes; no console/page errors.
- The updated inspector-tabs spec passes.
- All editor specs pass, including pin, history, toast, status, and fixture specs.
- The e2e editor project is green.
- Test count and slowest spec are reported.
- If a reused server on port `24780` is stale, use an isolated
  `BIG_RIG_EDITOR_PORT` and say so in the handoff; do not kill unrelated processes.

Then run the broader gates required by the batch:

```bash
npm run typecheck
npm test
npm run build
```

---

## Acceptance criteria

- `groups.spec.ts` covers fixture groups, selection, create/collision, add/remove,
  rename/collision, both delete branches, shared-member warning, pin-deletion cleanup,
  and pin rename collision/blank behavior.
- The old duplicate-name allowance assertion is gone; collision/blank behavior is
  asserted through the inline error while the field stays open.
- Group selection remains clean (`data-dirty` false on a clean fixture).
- Destructive deletion and undo are proven with an overlapping group.
- All editor e2e tests pass.

---

## Out of scope / do not change

- Do not add a group tab, group shortcut, or canvas group tool.
- Do not change production behavior to make a test pass; report a contract mismatch.
- Do not change fixture data; task 05 owns it.
- Do not change the simple-animation app or any historical feature docs.
- Do not add screenshot baselines or new dependencies.

---

## Stop conditions

- The fixture does not expose the two groups → stop; task 05 is incomplete.
- A group UI test id from task 08 is missing → fix task 08 or report the mismatch; do
  not weaken the test to use text-only selectors unless there is no stable hook.
- Destructive deletion cannot be undone as one step → stop and report.
- Group selection dirties the document or adds history → stop and report.
- An adjacent spec fails for an unrelated pre-existing reason → separate it in the
  handoff; do not paper over it.

---

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the editor e2e pass/skip counts, the slowest spec,
and any spec whose expectations changed beyond the duplicate/blank-name contract.
