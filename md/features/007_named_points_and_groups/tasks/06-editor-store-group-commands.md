# 06 — Editor store group commands and name-mutation results

Batch C · Depends on: 04, 05 · Blocks: 07, 08, 09.

## Goal

Add group commands to the editor store, make pin/group rename return a result for
inline validation, clean selection after destructive group deletion, and return a
revision-stable result for the group delete toast. No UI components change yet.

---

## Read first

- [../plan.md](../plan.md) §3.5 (store commands and behavior), §3.8 (status, dirty,
  warnings), §4.5 (history), §5.4, §6.2 (store tests).
- [entry.md](entry.md) decisions D4, D6, D7, D9.
- `apps/editor/src/state/editorState.ts`:
  - `RigEditorState` (`:52`), `EditorStore` (`:153`), `PinDeletionResult` (`:243`);
  - `HistoryEntry`, `captureEntry`, `commitRig`, `commitEdit`, `beginTransaction`
    (`:358`–`:516`);
  - `applySelection`, `normalizeSelection`, `restoredSelection` (`:665`–`:752`);
  - selection commands (`:1153`–`:1177`);
  - `deletePin`/`renamePin` (`:1380`–`:1453`), `undo`/`redo` (`:1597`).
- `apps/editor/test/editorState.test.ts` (`importedStore`, `rigOf`, fixture helpers).
- `apps/editor/test/editorHelpers.ts` for fixture paths.
- The task-05 fixture now exposes `Hands` and `Lower Body`.

---

## Confirmed context

- The store captures history as a core session snapshot plus `selectedPinId` and
  `selectedPinIds`; session groups are therefore already covered automatically.
- `commitRig(rig, statusMessage?, markDirty?)` replaces the rig, increments
  `revision`, refreshes warnings, clears `busy`, and sets `dirty` only when
  `markDirty === true`.
- `captureBeforeEdit()` returns `null` during an active drag/strength transaction;
  `commitEdit(entry)` is the normal history push.
- `publishPinEdit(rig, selectedPinId, status, markDirty, selectedPinIds)` publishes a
  pin-set change, schedules a preview when posed, and updates selection.
- `deletePin` captures history, calls `session.deletePin`, clears the deleted pin from
  selection, publishes, flushes a posed preview synchronously, and returns
  `{ id, name, revision }` for the toast guard.
- `renamePin` currently returns `void`, trims, rejects blank/unchanged silently, and
  allows duplicates.
- Selection-only changes use `applySelection` → `commitRig(..., markDirty=false)`, so
  they do not dirty the document or add history.
- Group row selection is specified as `store.selectPins(group.pinIds)` plus a status
  message; no separate group-selection state exists.
- The fixture is imported through `loadRig` in tests using
  `store.loadRig({ rig, svg })` where both are `{ fileName, text }` objects.

---

## Contract

### 1. Result types (`apps/editor/src/state/editorState.ts`)

Add near `PinDeletionResult`:

```ts
export type NameMutationResult =
  | { status: 'ok' }
  | { status: 'conflict'; message: string }
  | { status: 'invalid'; message: string };

/** Alias used by group commands; both names are acceptable in call sites. */
export type GroupMutationResult = NameMutationResult;

export interface GroupDeletionResult {
  name: string;
  memberCount: number;
  deletedPins: boolean;
  /** Final `rig.revision` after deletion and any destructive-delete flush. */
  revision: number;
}
```

Change `renamePin` to return `NameMutationResult` (was `void`). Existing call sites may
ignore the return value; task 07 consumes it.

### 2. `EditorStore` additions

```ts
/** Create a group from the current selection; null when selection is empty. */
createGroup(name: string): PinGroup | null;
/** Rename a group; reports conflicts/invalid names for the inline field. */
renameGroup(name: string, newName: string): GroupMutationResult;
/** Add all currently selected pins to a group. No-op when none are new. */
addSelectedToGroup(name: string): void;
/** Remove all currently selected pins from a group. No-op when none are members. */
removeSelectedFromGroup(name: string): void;
/** Delete a group, optionally deleting all member pins as one undo step. */
deleteGroup(name: string, deletePins: boolean): GroupDeletionResult | null;
```

All group commands and `renamePin` must return early when `state.busy !== null`
(group controls are disabled while a mesh operation runs).

### 3. Pin rename semantics

`renamePin(id, name)`:

1. No rig/pin → `{ status: 'invalid', message: 'Pin does not exist.' }` (no state
   change).
2. Trim. Blank → `{ status: 'invalid', message: 'A pin name cannot be empty.' }`.
3. Same as current name → `{ status: 'ok' }` and no history.
4. Capture the history entry, call `session.updatePin(id, { name: trimmed })`, then
   `commitEdit(entry)` and `commitRig(..., \`Renamed ${old} to ${trimmed}.\`, true)`.
5. On `NameConflictError` → `{ status: 'conflict', message }`.
6. On `InvalidNameError` → `{ status: 'invalid', message }`.
7. Any other error → `{ status: 'invalid', message: errorMessage(error) }`.
8. On a failed rename: push no history, keep `dirty` unchanged, and set
   `statusMessage` to the error message (use `commitRig(..., markDirty=false)`); do not
   leave a partially renamed pin.

### 4. `createGroup(name)`

- If no rig, `selectedPinIds.length === 0`, or `busy` → return `null` without history.
  (The UI also disables the action; this is defense in depth.)
- Collect the selected pins' current names.
- Capture history, call `session.createGroup(name, selectedNames)`, `commitEdit`, then
  `commitRig({ ...rig, warnings: [...rig.session.warnings] }, \`Created group “${group.name}”.\`, true)`.
- Keep the current pin selection unchanged.
- On a typed/unknown error: append an operation warning or set `statusMessage` to
  `Cannot create group: ${message}`, push no history, keep `dirty` unchanged, and
  return `null`.
- The create dialog pre-validates blank/duplicate names; the store remains the final
  authority and must not create a group on conflict.

### 5. `renameGroup(name, newName)`

1. No rig/group → `{ status: 'invalid', message: 'Group does not exist.' }`.
2. Trim. Blank → `{ status: 'invalid', message: 'A group name cannot be empty.' }`.
3. Same trimmed name → `{ status: 'ok' }`, no history.
4. Capture history, call `session.renameGroup(name, trimmed)`, `commitEdit`, then
   `commitRig(..., \`Renamed group “${name}” to “${trimmed}”.\`, true)`; return
   `{ status: 'ok' }`.
5. `NameConflictError` → `{ status: 'conflict', message }`, no history, `dirty`
   unchanged, status message set to the error.
6. `InvalidNameError`/`GroupNotFoundError` → `{ status: 'invalid', message }`, same
   no-history behavior.
7. Membership and selection are unchanged.

### 6. Membership commands

`addSelectedToGroup(name)`:

- No rig/group/busy → return.
- Compute selected pins whose IDs are **not** already in the group.
- If none → return without history/dirty/status.
- Capture history; call `session.addPinsToGroup(name, newPinNames)`; `commitEdit`;
  `commitRig(..., \`Added ${n} pin(s) to “${name}”.\`, true)`.
- Leave selection unchanged.
- On error: set status to `Cannot update group “${name}”: ${message}`, push no history,
  keep dirty unchanged.

`removeSelectedFromGroup(name)`:

- No rig/group/busy → return.
- Compute selected pins whose IDs are members.
- If none → return without history/dirty/status.
- Capture history; call `session.removePinsFromGroup(name, memberNames)`; `commitEdit`;
  `commitRig(..., \`Removed ${n} pin(s) from “${name}”.\`, true)`.
- Leave selection unchanged.
- Same error handling as add.

Use singular wording for one pin (`Added 1 pin…`).

### 7. `deleteGroup(name, deletePins)`

1. No rig, no group, or busy → return `null`.
2. Capture `memberCount = group.pinIds.length` and the member ID set.
3. Capture the history entry, call `session.deleteGroup(name, { deletePins })`,
   `commitEdit(entry)`.
4. **Group-only** (`deletePins === false`): call
   `commitRig({ ...rig, warnings: [...rig.session.warnings] }, \`Deleted group “${name}”.\`, true)`.
   Selection and pins are unchanged.
5. **Destructive** (`deletePins === true`):
   - Compute `remaining = selectedPinIds.filter(id => !memberIds.has(id))`.
   - If the current primary was deleted, choose the last remaining ID
     (`remaining[remaining.length - 1] ?? null`); otherwise keep the primary.
   - Build the status `Deleted group “${name}” and ${memberCount} point(s).`
   - Use `publishPinEdit(rig, selectedPinId, status, true, remaining)` so posedness,
     previews, selection, and dirty state follow the existing pin-deletion path.
   - If the remaining pins are posed, call `flushPreviewNow()` synchronously before
     returning so the result revision matches the toast guard.
6. On error: set status `Cannot delete group “${name}”: ${message}`, push no history,
   keep dirty unchanged, return `null`.
7. Return `{ name, memberCount, deletedPins, revision: state.rig?.revision }`; if the
   rig disappeared, return `null`.

The whole destructive operation remains one history entry. `deletePin` already captures
one snapshot; core removes the deleted ID from every group, so undo restores both.

### 8. Status, warnings, dirty

- Successful group create/rename/add/remove/delete → concise `statusMessage`, dirty
  true, one history entry.
- Failed group operations → no history, dirty unchanged, status/warning message.
- Group selection is done outside the store with `selectPins` + `notify`; it must not
  use the group commands and must not mark dirty or add history.
- Do not change the existing selection normalization or history restore behavior;
  `restoredSelection` already drops unknown pin IDs after undo.

---

## Tests (`apps/editor/test/editorState.test.ts`)

Add a `group commands` describe block. Use `importedStore`, `rigOf`, `addPinAt`, and
the fixture `store.loadRig` path.

**Create/select**

- Add two pins, select both, `createGroup('Hands')` returns a group with both member
  IDs; dirty is true; one undo removes the group and keeps the pins.
- Empty selection returns `null` and leaves history/dirty unchanged.
- Duplicate group name returns `null`, creates nothing, and pushes no history.
- Load the task-05 fixture with `store.loadRig({ rig, svg })`; `state.rig.session.groups`
  contains `Hands`/`Lower Body`, `dirty` is false. `store.selectPins(hands.pinIds)` and
  `store.selectPins([])` do not dirty and do not add undo history.

**Membership**

- Select a non-member, `addSelectedToGroup`; count increases, dirty true, undo
  restores membership.
- Calling add again with the same selection is a no-op (no new undo entry).
- Select a member, `removeSelectedFromGroup`; count decreases, undo restores.
- Removing a non-member selection is a no-op.
- Wire selection to a group's members (`store.selectPins(group.pinIds)`) and verify
  the same pin selection used by the canvas.

**Rename / pin names**

- `renameGroup` success sets the new name and is undoable.
- Rename to an existing group returns `{ status: 'conflict' }`, leaves names
  unchanged, pushes no history (undo removes the previous successful group operation,
  not the failed rename), and keeps dirty unchanged.
- Blank group name returns `{ status: 'invalid' }`.
- Pin rename to another pin's name returns `{ status: 'conflict' }`; names/history/
  dirty are unchanged.
- Blank pin rename returns `{ status: 'invalid' }`.
- Valid pin rename still trims and creates one undo entry.

**Delete**

- Group-only deletion: group removed, all pins remain, undo restores the group.
- Destructive deletion with an overlapping group: create `Hands` (pins A+B) and
  `Right Side` (B+C), select A/B/C, delete `Hands` with `deletePins: true`; pins A/B
  are removed, `Right Side` keeps C and is otherwise intact, selection becomes C (or
  empty if no remaining), and one undo restores both groups and all pins.
- `deleteGroup` returns `memberCount`, `deletedPins`, and the final revision; a second
  deletion of the same name returns `null`.
- Pin deletion through `deletePin` removes the pin from every group and is one undo
  step; a group that becomes empty remains.
- Group-only deletion keeps the selection; destructive deletion drops deleted IDs and
  keeps a valid primary.

Do not run Playwright in this task.

---

## Validation

```bash
npm run typecheck
npx vitest run apps/editor/test/editorState.test.ts
npm test
npm run build
```

Checks:

- Root typecheck passes (App may ignore the new `renamePin` return).
- Store tests pass.
- `npm test` has no new failures.
- Editor build passes.
- Playwright is intentionally not run; task 09 updates the duplicate-name spec after
  the UI change in task 07.

---

## Acceptance criteria

- `EditorStore` exposes the five group commands and `renamePin` returns a
  `NameMutationResult`.
- Successful group operations dirty the document and add exactly one history entry.
- Failed renames do not push history or change dirty state.
- Selection handling is explicit: group selection is clean; destructive deletion
  removes deleted IDs.
- `deleteGroup` returns a revision suitable for the same toast guard as pin deletion.
- Pin deletion already cleans group membership through core and is undoable as one
  step.

---

## Out of scope / do not change

- Do not add React components, dialogs, toast rendering, or CSS.
- Do not add a group-selection state to `EditorState`.
- Do not change `HistoryEntry`; group data travels inside `SessionSnapshot`.
- Do not change group/session semantics or persistence.
- Do not update Playwright specs.
- Do not add a toast type yet; task 08 extends the App toast state.

---

## Stop conditions

- A group command cannot return a stable revision without changing the history/toast
  contract → stop and report.
- `deleteGroup` cannot keep destructive deletion to one history entry with the current
  `commitRig` flow → stop and report.
- Making `renamePin` return a result breaks a non-editor caller in a way that needs a
  new API → report it.
- The fixture-loaded store cannot expose groups because task 05 is incomplete → stop
  and report.

---

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the store test count and the destructive-delete
undo behavior.
