# 08 — Groups section, create/delete dialogs, and group delete toast

Batch C · Depends on: 07 · Blocks: 09.

## Goal

Add the Groups section to the existing Pins tab: group rows with select/add/remove/
rename/delete actions, a create dialog that uses the current pin selection, a delete
dialog with group-only and group-and-points choices, and a group-aware undo toast.

No new inspector tab, group-selection state, or global shortcut is introduced.

---

## Read first

- [../plan.md](../plan.md) §3.5–§3.6 (editor commands and UI), §3.8, §4.5, §5.5.
- [entry.md](entry.md) decisions D5–D7, D9.
- `apps/editor/src/components/PinsPanel.tsx`, `PinEditor.tsx`,
  `InlineNameInput.tsx` from task 07, `Inspector.tsx`, `Dialog.tsx`, `Toast.tsx`,
  `StatusBar.tsx`.
- `apps/editor/src/App.tsx` (local dialog/toast state, `beginPinRename`,
  `commitActiveRename`, `handleDelete`, Inspector props, delete Toast render).
- `apps/editor/src/state/editorState.ts` (`GroupDeletionResult`,
  `NameMutationResult`, group commands from task 06).
- `apps/editor/src/styles/app.css` (inspector panel, pin editor, dialog, toast,
  button, token classes).

---

## Confirmed context

- `PinsPanel` currently renders only the pin count/empty state and `PinEditor`; it has
  no pin rows. Groups belong below the selected-pin editor in the same panel.
- `Inspector` keeps both panels mounted and has exactly two tabs, `pins` and
  `document`.
- `App` owns inspector tab/collapse state, `editingPinId`, `renameRequest`, dialogs
  (`dirty-dialog`, `mismatch-dialog`), and `deleteToast`.
- `Dialog` provides title/body/actions, Escape→cancel, initial focus by test id, focus
  trap, and shell inertness. `Toast` is generic; the App owns timing and guards.
- Existing delete toast is anchored by `documentRef` and `rig.revision`; it dismisses
  on any revision/document change and after 8 s.
- Task 06 store commands: `createGroup`, `renameGroup`, `addSelectedToGroup`,
  `removeSelectedFromGroup`, `deleteGroup`; task 07 `InlineNameInput`.
- `state.rig.session.groups` is the source of truth; do not add derived group state to
  `EditorState`.

---

## Contract

### 1. `GroupsPanel` (`apps/editor/src/components/GroupsPanel.tsx`, new)

```ts
interface GroupsPanelProps {
  groups: readonly PinGroup[];
  selectedPinIds: readonly string[];
  disabled: boolean;
  editingGroupId: string | null;
  renameRequest: number;
  onSelectGroup: (group: PinGroup) => void;
  onRequestCreate: () => void;
  onBeginRename: (group: PinGroup) => void;
  onEndRename: () => void;
  onRenameGroup: (name: string, newName: string) => NameMutationResult;
  onAddSelected: (name: string) => void;
  onRemoveSelected: (name: string) => void;
  onRequestDelete: (group: PinGroup) => void;
}
```

Render below `PinEditor` in the Pins panel, only when `artwork !== null`:

- Section header: `Groups (N)` and a `New group…` button
  (`data-testid="group-new"`). Disable it when `disabled` or
  `selectedPinIds.length === 0`; use a title such as
  `Select at least one pin to create a group`.
- Empty list: a hint with `data-testid="groups-empty"` (`No groups yet`); keep the
  header and New group button.
- Each row (`data-testid={\`group-${group.id}\`}`):
  - Name button `data-testid={\`group-select-${group.id}\`}`, `title={group.name}`,
    ellipsised with CSS. Clicking calls `onSelectGroup`; it must not add history or
    dirty the document.
  - Count `data-testid={\`group-count-${group.id}\`}` with explicit `0 pins`,
    `1 pin`, or `N pins`.
  - `Add selected` (`group-add-${id}`): disabled when `disabled`, no pins are
    selected, or every selected pin is already a member.
  - `Remove selected` (`group-remove-${id}`): disabled when `disabled`, no pins are
    selected, or no selected pin is a member.
  - `Rename` (`group-rename-${id}`): starts the inline field. Disabled when
    `disabled`.
  - `Delete` (`group-delete-${id}`): requests the delete dialog. Disabled when
    `disabled`.
  - When `editingGroupId === group.id`, replace the name button with
    `InlineNameInput`:
    - `testId={\`group-name-input-${group.id}\`}`
    - `label="Group name"`
    - `initialValue={group.name}`
    - `request={renameRequest}`
    - `onCommit={(newName) => onRenameGroup(group.name, newName)}`
    - `onExit={onEndRename}`
    - `errorTestId={\`group-name-error-${group.id}\`}`
  - Add an `aria-label` that includes the group name for each action.
- The section scrolls with the existing Pins panel; do not add a nested scrollbar.
- At narrow widths, row actions wrap; no new breakpoint is required.

### 2. Create group dialog (`apps/editor/src/components/GroupDialogs.tsx`, new)

`CreateGroupDialog` props:

```ts
interface CreateGroupDialogProps {
  groups: readonly PinGroup[];
  selectedPinCount: number;
  onCancel: () => void;
  /** Store command; returns the created group or null. */
  onCreate: (name: string) => PinGroup | null;
  onCreated: (group: PinGroup) => void;
}
```

Use the existing `Dialog`:

- `testId="group-create-dialog"`, title `New group`,
  `initialFocusTestId="group-create-name"`, `onCancel`.
- Body: explain that the current `N` selected pins become the initial members.
- Name input `data-testid="group-create-name"`, `aria-label="Group name"`,
  `autoComplete="off"`, `spellCheck={false}`.
- Inline error `data-testid="group-create-error"`, `role="alert"`.
- Actions: `Cancel` (`group-create-cancel`) and `Create group`
  (`group-create-confirm`).
- Validation before calling `onCreate`:
  - trim;
  - blank → `A group name cannot be empty.`;
  - exact duplicate of an existing group name → `A group named “X” already exists.`;
  - on invalid, keep the dialog open and focus the input.
- Call `onCreate(trimmed)`. If it returns a group, call `onCreated(group)` and close;
  if it returns `null`, show `The group could not be created; check the name and try
  again.` and keep the dialog open.
- Enter in the name input submits; Escape cancels through `Dialog`.

`App` owns the open/closed state (`createGroupOpen`). `onRequestCreate` opens it only
when at least one pin is selected. `onCreated` calls `store` status? `createGroup`
already sets the status; optionally call `setInspectorTab('pins')` and
`setInspectorCollapsed(false)`.

### 3. Delete group dialog (`GroupDialogs.tsx`)

`DeleteGroupDialog` props:

```ts
interface DeleteGroupDialogProps {
  group: PinGroup;
  onCancel: () => void;
  onDeleteOnly: () => void;
  onDeleteWithPins: () => void;
}
```

Use `Dialog`:

- `testId="group-delete-dialog"`, title `Delete group “${group.name}”?`,
  `initialFocusTestId="group-delete-cancel"`, `onCancel`.
- Body: `Group “X” has N pins.` and an explicit note:
  `Deleting the points also removes them from any other groups that contain them.`
- Actions:
  - `Delete group only` (`group-delete-only`), neutral.
  - `Delete group and N point(s)` (`group-delete-with-pins`), danger; singular
    `point` for one.
  - `Cancel` (`group-delete-cancel`), initial focus.
- Escape cancels through `Dialog`.

`App` owns `pendingGroupDelete: PinGroup | null`. `onRequestDelete` sets it. The
delete handlers call `store.deleteGroup(group.name, false|true)`, close the dialog,
end any group rename for that group, and set the delete toast when a result is
returned.

### 4. App wiring

- Add local state:
  - `createGroupOpen: boolean`
  - `pendingGroupDelete: PinGroup | null`
  - `editingGroupId: string | null`
  - `groupRenameRequest: number`
- Add callbacks:
  - `selectGroup(group)`: `selectPins(group.pinIds)` then
    `store.notify(...)`:
    - empty group: `Group “X” is empty.`
    - otherwise: `Selected N pin(s) in “X”.`
    This is not a history entry and must not dirty the document.
  - `beginGroupRename(group)`: activate the Pins tab, expand the inspector, set
    `editingGroupId`, bump `groupRenameRequest`.
  - `endGroupRename()`: clear `editingGroupId`.
  - `requestCreateGroup()`: no-op if no selected pins; otherwise open the dialog.
  - `requestDeleteGroup(group)`: set `pendingGroupDelete`.
  - `handleDeleteGroup(name, deletePins)`: call `store.deleteGroup`, close the
    dialog, clear `editingGroupId` if it matches, and set the group delete toast.
- Extend `commitActiveRename` to blur either an active pin-name field
  (`[data-testid^="pin-name-input-"]`) or group-name field
  (`[data-testid^="group-name-input-"]`) before selection changes.
- Clear `editingGroupId` when the artwork changes and when the edited group no longer
  exists. Selection changes must not blindly clear a group rename unless the group
  list changed; a group rename is not tied to pin selection.
- F2 stays pin-only. Do not add a group shortcut.
- Escape precedence is unchanged: `Dialog` consumes Escape; an inline field handles
  Escape; otherwise the app clears pin selection before resetting the tool.
- Pass all new props through `App → Inspector → PinsPanel → GroupsPanel`.

### 5. Delete toast

Extend the local `DeleteToastState` in `App.tsx` to a discriminated union:

```ts
type DeleteToastState =
  | {
      kind: 'pin';
      name: string;
      revision: number;
      documentRef: ImportedArtwork;
    }
  | {
      kind: 'group';
      name: string;
      memberCount: number;
      deletedPins: boolean;
      revision: number;
      documentRef: ImportedArtwork;
    };
```

- Keep the existing document/revision guards and the 8 s timeout.
- `handleDelete` sets `kind: 'pin'`; `handleDeleteGroup` sets `kind: 'group'`.
- Message:
  - pin: `Pin “X” deleted.`
  - group only: `Group “X” deleted.`
  - destructive: `Group “X” and N point(s) deleted.`
- Keep the same test ids (`delete-toast`, `toast-undo`, `toast-dismiss`,
  `delete-toast-close`) and the same Undo action behavior.
- The Undo action calls `store.undo()` only when the toast still matches the current
  document/revision, then dismisses the toast.

### 6. Styles (`apps/editor/src/styles/app.css`)

Add styles near the pin editor/inspector section:

- `.groups`, `.groups__header` for the heading + New group button;
- `.group-list`, `.group-row`, `.group-row__main`, `.group-row__name`,
  `.group-row__count`, `.group-row__actions`, `.group-empty`;
- name ellipsis with `min-width: 0`, `overflow: hidden`, `text-overflow: ellipsis`,
  `white-space: nowrap`;
- action buttons use existing `.ui-button--small`; allow wrapping;
- inline errors use `.inline-name-error` from task 07.
- Reuse existing tokens (`--space-*`, `--border-*`, `--text-*`, `--danger-*`,
  `--radius-*`). Do not add a new color palette.

---

## Tests

This task relies on task 09 for browser coverage. Do not add a React test harness.

Run only non-browser checks. The old `inspector-tabs.spec.ts` duplicate/blank
assertions are still expected to fail until task 09.

---

## Validation

```bash
npm run typecheck
npm test
npm run build
```

Checks:

- Root typecheck passes (App/Inspector/PinsPanel/GroupsPanel prop chains).
- `npm test` has no new failures.
- Editor build passes.
- No console-level type errors in the dialog content union.
- Do not run Playwright yet.

Manual smoke when a browser is available (optional, report if not run):

```bash
npm run dev:editor
```

Import `fixtures/ink-gesture.svg`, open Pins, confirm the Groups section shows
`Hands`/`Lower Body`, selecting a group selects its pins, and both delete branches
show the expected dialog. Do not claim a visual check that was not performed.

---

## Acceptance criteria

- The Pins tab contains a Groups section below the selected-pin editor with a count,
  New group button, and one row per group.
- Group row click selects members without dirtying or adding history.
- Add/remove selected are disabled when they would be no-ops.
- New group uses the current selection, validates names inline, and keeps the dialog
  open on conflict.
- Rename uses the shared inline field and shows group-specific errors.
- Delete offers group-only and group-and-points; the destructive option states the
  shared-member consequence and the count.
- Group delete uses the same toast/revision/document guard as pin delete with
  group-aware wording.
- No new inspector tab, global shortcut, or separate group-selection state.

---

## Out of scope / do not change

- Do not add a third inspector tab or move groups to Document.
- Do not add a group selection state to `EditorState`/`EditorStore`.
- Do not add group transforms, anchors, nested groups, or weights.
- Do not change solver/pin movement behavior.
- Do not change the fixture, generator, demo, or docs.
- Do not update Playwright specs; task 09.
- Do not change the pin editor's F2 behavior or the existing pin delete toast wording.

---

## Stop conditions

- A group row cannot select members without adding history or dirtying the document →
  stop and report.
- The delete toast cannot keep its existing revision/document guard while adding a
  group variant → stop and report.
- The create dialog cannot validate inline without duplicating store rules in a way
  that can drift → propose a shared validation helper instead of silently diverging.
- Extending `commitActiveRename` breaks the pin rename focus/blur contract → stop and
  report.

---

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the exact group create/delete test ids and whether
the optional browser smoke was run.
