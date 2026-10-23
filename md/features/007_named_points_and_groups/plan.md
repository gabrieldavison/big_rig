# Plan: big_rig — Named points and named point groups

**Feature:** `007_named_points_and_groups`
**Status:** Contract approved by the user on 2026-10-23. Implementation not started.
**Date:** 2026-10-23
**Investigation:** [`investigation.md`](investigation.md)
**Versioning:** additive change to the current rig format; no version bump or migration table
entry, as explicitly agreed with the user.

---

## 1. Product outcome

After this feature:

1. A pin's existing `name` is its programmatic address. Names are trimmed, non-empty, and unique
   (exact, case-sensitive). Internal `pin-N` IDs remain stable and continue to be used by poses,
   mesh references, history, and existing editor selectors.
2. A rig can carry named groups of pins. A group is a many-to-many named set; one pin may belong
   to several groups, and a group may be empty.
3. Runtime code can look up a pin by name, look up a group's pins, and move a group with a single
   rest-relative call: `session.translateGroup('Hands', dx, dy)`.
4. The editor's Pins tab can create a group from the current pin selection, select a group's
   members, add/remove selected pins, rename a group, and delete a group with an explicit choice
   between "delete group only" and "delete group and all its points".
5. Group create/rename/membership/delete/translate operations participate in undo/redo through the
   existing session-snapshot history.
6. The committed example rig and `apps/simple-animation` demonstrate named groups end to end.

---

## 2. Scope

### In scope

- Add `PinGroup` to core types and `groups` to `RigState`, `SessionSnapshot`, session creation,
  snapshots, restore, and the rig document.
- Enforce pin-name invariants in core and load-time normalization of existing duplicates/blanks.
- Add name/group lookup and mutation APIs to `RigSession`.
- Add optional top-level `groups` to the v2 rig schema, validation, serialization, and load.
- Add group management UI to the Pins tab, including a delete-group dialog and inline rename
  collision feedback.
- Add group selection plus add/remove-selected membership actions.
- Update the example fixture, fixture generator, fixture tests, simple-animation demo, and living
  documentation.
- Add unit, store, and Playwright coverage for names, groups, deletion, history, and persistence.

### Out of scope

- Rig format version bump, migration steps, or legacy-name compatibility beyond deterministic
  normalization.
- Nested groups, group inheritance, group weights, group anchors, or group-level solver
  constraints.
- A separate group-selection state or a new inspector tab.
- New `@big-rig/view` APIs; lookup and movement live in `@big-rig/core`.
- Timeline/keyframe changes beyond updating the simple-animation example to use groups.
- Changes to the `poses` feature, export geometry, mesh generation, or solver behavior.
- A formal accessibility audit; new controls should follow the existing UI contract but are not a
  separate audit task.

---

## 3. Contract

### 3.1 Core data model (`packages/core/src/rig/types.ts`)

Add:

```ts
/** A named, many-to-many set of pins. `name` is the programmatic address. */
export interface PinGroup {
  /** Stable internal ID (`group-1`, `group-2`, …); serialized for reference. */
  readonly id: string;
  /** Unique, non-empty, human-readable group name; the programmatic address. */
  readonly name: string;
  /** Member pins by stable pin ID, in membership order. */
  readonly pinIds: readonly string[];
}
```

Extend `RigState`:

```ts
export interface RigState {
  // existing fields unchanged
  /** Named pin groups; omitted/empty when the rig has none. */
  readonly groups?: readonly PinGroup[];
}
```

`SessionSnapshot` remains an alias of `RigState`.

### 3.2 Naming rules and normalization

**Canonical name rules**

- A name is trimmed before storage.
- Empty/whitespace-only names are invalid for pins and groups.
- Pin names are unique within the rig.
- Group names are unique within the rig.
- Comparison is exact and case-sensitive (`Hand` and `hand` are distinct).
- Pin and group namespaces are separate: a pin and a group may share a name.
- A pin name is not required to differ from a pin ID.

**Load-time normalization**

Add a `normalizeRigNames` helper in `packages/core/src/rig/` (for example `names.ts`) that operates
on the untyped/migrated document before schema validation. It must:

1. Process pins in document order, then groups in document order.
2. Trim each name.
3. Replace a blank name with a generated base:
   - pin: `Pin ${index + 1}`;
   - group: `Group ${index + 1}`.
4. If the candidate is already used in that namespace, append ` 2`, ` 3`, … until unique
   (`Right Hand 2`, `Right Hand 3`).
5. Return the normalized document plus a summary of changes.

`loadRig` appends one warning when changes occurred:

```ts
{
  code: 'rig-names-disambiguated',
  message: 'Renamed duplicate or empty pin/group names while loading: …',
  severity: 'warning',
}
```

`migrateRig` must also produce a schema-valid document when called directly. It should apply the
same normalization before `parseRigDocument`; the warning is surfaced by `loadRig`, where a
session exists to carry warnings. The normalization must be idempotent.

**Session enforcement**

- `createSessionFromParsed` / `loadRig` normalize or validate supplied names once, before the
  session is constructed.
- `addPin({ name })`:
  - trims and rejects blank/duplicate names with a typed conflict error;
  - when `name` is omitted, chooses the next `Pin N` that is not already used (not merely the next
    unused pin ID), so a user-renamed `Pin 7` cannot collide.
- `updatePin(id, { name })` trims and rejects blank/duplicate names. Renaming to the same name is
  a no-op.
- Group create/rename follows the same rules. Group membership is validated before any mutation.

**Error surface**

Add typed errors near the session domain (for example `packages/core/src/session/groups.ts` or a
small shared `session/errors.ts`):

```ts
export type NameConflictKind = 'pin' | 'group';

export class NameConflictError extends Error {
  readonly kind: NameConflictKind;
  readonly name: string;
}

export class GroupNotFoundError extends Error {
  readonly groupName: string;
}

export class GroupMemberNotFoundError extends Error {
  readonly groupName: string;
  readonly pinName: string;
}
```

The messages must be actionable and include the conflicting name. The editor maps
`NameConflictError` to inline field feedback rather than a generic crash.

### 3.3 Session API (`packages/core/src/session/session.ts`)

Add to `RigSession`:

```ts
readonly groups: readonly PinGroup[];

/** Look up a pin by its unique name. */
pinByName(name: string): Pin | undefined;
/** Look up a group by its unique name. */
getGroup(name: string): PinGroup | undefined;
/** Resolve a group's pins in membership order. */
pinsInGroup(name: string): readonly Pin[];

/**
 * Create a group. Member names must exist and are stored as pin IDs.
 * An empty member list is allowed in core; the editor's create action requires
 * a non-empty selection.
 */
createGroup(name: string, pinNames?: readonly string[]): PinGroup;

/** Rename a group by its current name. Throws NameConflictError on collision. */
renameGroup(name: string, newName: string): void;

/** Add pins by name to an existing group; already-present members are ignored. */
addPinsToGroup(name: string, pinNames: readonly string[]): void;

/** Remove pins by name from an existing group; non-members are ignored. */
removePinsFromGroup(name: string, pinNames: readonly string[]): void;

/**
 * Delete a group. With deletePins false, pins and other groups are untouched.
 * With deletePins true, every member pin is deleted, including pins shared with
 * other groups; those groups lose the deleted members.
 */
deleteGroup(name: string, options?: { deletePins?: boolean }): void;

/**
 * Rest-relative translation: every movable member's position becomes rest + (dx, dy).
 * Fixed members are skipped. Repeated calls do not accumulate. Uses the same bulk
 * pin update path as setPins so solve/warm-start invalidation stays consistent.
 */
translateGroup(name: string, dx: number, dy: number): void;
```

Additional invariants:

- `groups` is immutable/frozen like `pins` and `poses`; every mutation replaces the array.
- `deletePin(id)` removes the pin ID from every group. Groups are kept, even if empty.
- `deleteGroup(name, { deletePins: true })` performs one logical bulk mutation: capture the member
  set, delete all member pins, remove the group, remove the deleted IDs from all other groups.
  It must not partially mutate on invalid input.
- `rebuildMesh` leaves groups untouched because they reference pin IDs, not mesh vertices.
- `snapshot()`/`restore()` carry groups. `cloneSnapshot` deep-clones/freezes them.
- `createSessionFromParsed` and `createSession` accept `groups?: readonly PinGroup[]`.
- `translateGroup` uses the existing `setPins` implementation or an equivalent internal bulk
  update so posedness changes invalidate the prepared ARAP system exactly as normal pin movement
  does. Non-finite `dx`/`dy` throw `RangeError`.

**Programmatic addressing boundary**

Existing ID-based mutators (`setPinPosition`, `setPinFixed`, `updatePin`, `deletePin`) remain
ID-based to avoid an ambiguous "ID or name" parameter. Name-based addressing is explicit through
`pinByName`, `pinsInGroup`, and the group APIs, which accept pin names. This keeps existing code
valid while making names the user-facing address.

### 3.4 Rig format and persistence

**Schema (`packages/core/src/rig/schema.ts`)**

Add:

```ts
export const rigGroupSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  pinIds: z.array(z.string().min(1)),
});

const rigDocumentShapeSchema = z.object({
  // existing fields
  groups: z.array(rigGroupSchema).optional(),
  // existing fields
});
```

Change `rigPinSchema.name` from `z.string()` to `z.string().min(1)`; normalization runs before
validation so legacy blank names still load.

Extend `checkReferences`:

- group IDs unique within the rig;
- group names unique within the rig (exact);
- every `pinIds` entry references an existing pin ID;
- no duplicate pin ID within one group.

Export `RigGroup` and the inferred document type continues to be `RigDocument`.

**Serialization (`packages/core/src/rig/serialize.ts`)**

- Include `groups` only when `session.groups.length > 0`, following the `poses` pattern.
- Write groups in session order and `pinIds` in membership order.
- Validate names/references before writing; never emit a document the loader rejects.
- `sessionIssues` adds checks for duplicate/blank pin and group names and invalid group references.

**Load (`packages/core/src/rig/load.ts`)**

- Normalize names before schema validation and collect the disambiguation warning.
- Convert serialized groups into `PinGroup` values, preserving IDs, names, and member order.
- Old rigs without `groups` load with an empty group list.
- Keep the existing source-hash and viewBox mismatch policies unchanged.

**Migration (`packages/core/src/rig/migrate.ts`)**

- Apply the same name normalization before `parseRigDocument`, so direct `migrateRig` callers get a
  schema-valid document.
- Do not add a version-bump migration entry.

### 3.5 Editor state and commands (`apps/editor/src/state/editorState.ts`)

Add to `EditorStore`:

```ts
/** Create a group from the current selection. Returns null when selection is empty. */
createGroup(name: string): PinGroup | null;
/** Rename a group; returns a result so the inline field can stay open on conflict. */
renameGroup(name: string, newName: string): GroupMutationResult;
/** Add all currently selected pins to a group. */
addSelectedToGroup(name: string): void;
/** Remove all currently selected pins from a group. */
removeSelectedFromGroup(name: string): void;
/** Delete a group, optionally deleting all member pins as one undo step. */
deleteGroup(name: string, deletePins: boolean): GroupDeletionResult | null;
```

Suggested result shapes:

```ts
export type GroupMutationResult =
  | { status: 'ok' }
  | { status: 'conflict'; message: string }
  | { status: 'invalid'; message: string };

export interface GroupDeletionResult {
  name: string;
  memberCount: number;
  deletedPins: boolean;
  revision: number;
}
```

Behavior:

- **Selecting a group** calls `store.selectPins(groupMemberIds)`; it is not a history entry and does
  not mark the document dirty. An empty group clears the selection.
- **Creating** captures a history entry, calls `session.createGroup` with the selected pin names,
  commits dirty, and selects nothing or keeps the current selection (keeping it is simplest).
- **Renaming** captures history, calls `session.renameGroup`, commits dirty, and reports conflict/
  invalid results to the inline field. No history entry is pushed on failure.
- **Add/remove selected** captures history, calls the session API, commits dirty, and leaves the
  selection unchanged. Buttons are disabled when the selection is empty or the operation is a
  no-op.
- **Deleting** captures history, calls `session.deleteGroup`, cleans the editor selection of
  deleted pins, commits dirty, and returns the result for a toast/status message. Group-only
  deletion keeps pins and selection. Destructive deletion deletes all members and updates other
  groups in the same snapshot.
- **Pin rename** returns a result to the inline field. The field stays open with an inline error on
  a conflict and exits only on success/cancel. This requires changing `PinNameInput` (or
  extracting a shared name field) so `onCommit` can return a result and a new `nameError` can be
  rendered.
- **Deleting a pin** already updates groups in the session; the editor history entry covers both
  the pin and the group-membership change.
- Group commands are disabled while `busy` is non-null, following the existing inspector contract.
- Group deletion reuses the existing undo-toast pattern with a group-aware message, guarded by the
  same document/revision checks as pin deletion:
  - `Group “Hands” deleted.`
  - `Group “Hands” and 4 points deleted.`

### 3.6 Editor UI (`apps/editor/src/components/PinsPanel.tsx`, new group components)

Inside the Pins tab, below the existing pin count/empty state and selected-pin editor, add a
**Groups** section:

```
Groups (2)                         [New group…]
┌──────────────────────────────────────────────┐
│ Hands                    2 pins   Select     │
│                          Add selected  Remove │
│                          Rename        Delete │
├──────────────────────────────────────────────┤
│ Lower Body               2 pins   …          │
└──────────────────────────────────────────────┘
```

Concrete behavior:

- Header shows the group count and a `New group…` button.
- `New group…` opens the existing `Dialog` with a name input. It is enabled only when at least one
  pin is selected; the dialog explains that the current selection becomes the initial membership.
  Name validation is inline (blank/duplicate) and the dialog stays open on conflict.
- Each group row shows:
  - the group name as a button that selects its members;
  - member count, with an explicit `0 pins` state;
  - `Add selected` and `Remove selected` actions;
  - `Rename` (inline, same behavior as pin rename);
  - `Delete`, which opens the group-delete dialog.
- `Add selected` is disabled when no pins are selected or every selected pin is already a member.
  `Remove selected` is disabled when no selected pin is a member.
- Group row actions use stable `data-testid` hooks, for example `group-<id>`,
  `group-select-<id>`, `group-add-<id>`, `group-remove-<id>`, `group-rename-<id>`,
  `group-delete-<id>`, `group-name-input-<id>`.
- Long group names ellipsise with a `title`; the section scrolls with the existing Pins panel.
- No new global keyboard shortcut. `Escape` continues to close dialogs/popovers and then clear pin
  selection through the existing precedence.

**Group delete dialog** (`apps/editor/src/App.tsx` or a small component using `Dialog`):

- Title: `Delete group “Hands”?`
- Body: member count and an explicit note that deleting points also removes them from any other
  groups.
- Actions:
  - `Delete group only` (neutral) — keeps all pins.
  - `Delete group and N points` (danger) — deletes every member pin.
  - `Cancel` (initial focus).
- `Escape` cancels through the existing `Dialog` behavior.

**Pin name collision feedback**

- The existing inline field currently exits on Enter/blur even when the store rejects a rename.
  Change it to accept a validation result and render an inline error such as
  `A pin named “Same” already exists.` while keeping the field focused and the draft intact.
- The same component/pattern is reused for group rename with group-specific wording.
- The old test asserting duplicate pin names are allowed is replaced with collision coverage.

### 3.7 View and animation example

No new `@big-rig/view` API.

Update `fixtures/ink-gesture.rig.json` and `scripts/generate-example-fixtures.mjs` to include two
editor-defined groups:

```jsonc
"groups": [
  { "id": "group-1", "name": "Hands",      "pinIds": ["pin-3", "pin-4"] },
  { "id": "group-2", "name": "Lower Body", "pinIds": ["pin-5", "pin-6"] }
]
```

Update `packages/core/test/rig/example-fixtures.test.ts` to build the same groups and expect the
new rig bytes. The posed SVG is unchanged.

Update `apps/simple-animation/src/main.ts` to demonstrate lookup + rest-relative group movement:

```ts
session.resetPose();
view.render();

function frame(now: number): void {
  const t = (now - startedAt) / 1000;
  session.translateGroup('Hands', Math.sin(t * 2) * 4, Math.cos(t * 2) * 4);
  session.translateGroup('Lower Body', Math.sin(t * 1.3) * 2, Math.cos(t * 1.3) * 2);
  view.render({ mode: 'interactive' });
  requestAnimationFrame(frame);
}
```

If a pin belongs to both animated groups, the last group call wins for that frame; document this
in the example README. Fixed pins remain skipped by `translateGroup`.

### 3.8 Status, warnings, and dirty state

- Group create/rename/add/remove/delete set `statusMessage` to a concise description
  (`Created group “Hands”.`, `Added 2 pins to “Hands”.`, etc.) and mark the document dirty.
- Selecting a group's members only updates selection and writes a status message; it does not mark
  the document dirty.
- Load-time name normalization adds `rig-names-disambiguated` to the session warnings and appears
  through the existing warnings UI.
- Group operations that fail validation add an operation warning/status and push no history entry.

---

## 4. Design constraints and invariants

1. **Internal pin IDs never change.** `pin-N` remains the reference used by poses, mesh vertices,
   history snapshots, editor test IDs, and existing APIs.
2. **Group membership stores pin IDs, not names.** Renaming a pin must not alter membership.
3. **Names are addresses.** Any API that accepts a pin/group name uses the exact stored string;
   there is no implicit slugging or case folding.
4. **All name/group mutations are validated before mutation.** No partial group state on error.
5. **Every editor group mutation is one history entry.** Destructive group deletion and pin
   deletion each capture one snapshot.
6. **Group operations do not change solver semantics.** `translateGroup` is ordinary pin movement
   through the bulk `setPins` path; groups are never sent to ARAP.
7. **Serialization is deterministic.** Groups are written in session order with membership order;
   empty `groups` is omitted.
8. **Old rigs remain loadable.** A v2 rig without `groups` loads with an empty group list; a rig
   with duplicate/blank names is normalized rather than rejected.
9. **The schema remains the final authority.** Normalization happens before validation; the
   serializer self-checks with the same schema.
10. **No new view dependency.** `@big-rig/core` stays framework- and DOM-free.

---

## 5. Implementation outline

### 5.1 Core types and snapshot plumbing

- `packages/core/src/rig/types.ts`: add `PinGroup`; extend `RigState`; document the name-as-address
  contract and the `groups` optionality.
- `packages/core/src/session/immutable.ts`: add `cloneGroup`; include groups in
  `cloneSnapshot`; deep-freeze group arrays.
- `packages/core/src/session/session.ts`: add the `_groups` field, getter, mutation methods, name
  lookup, `deletePin` cleanup, and snapshot/restore wiring.
- `packages/core/src/session/groups.ts` (new, if useful): group mutation helpers, validation,
  error types, and `translateGroup` implementation details.
- `packages/core/src/session/session.ts` `SessionInitOptions`/`CreateSessionOptions`: accept
  `groups`.

### 5.2 Naming

- Add `packages/core/src/rig/names.ts` with `normalizeRigNames` and a deterministic
  disambiguation helper shared by pins and groups.
- Enforce pin-name invariants in `addPin`/`updatePin`; make default names collision-free.
- Add name validation to `createGroup`/`renameGroup` and membership resolution.
- Wire normalization into `migrateRig` (before validation) and `loadRig` (collect warning).

### 5.3 Rig schema and persistence

- `packages/core/src/rig/schema.ts`: `rigGroupSchema`, `groups` field, pin-name `min(1)`,
  reference/name checks, exported `RigGroup`.
- `packages/core/src/rig/serialize.ts`: serialize groups, validation, deterministic output.
- `packages/core/src/rig/load.ts`: normalize, warning, convert groups.
- `packages/core/src/rig/index.ts`: export the new types/helpers if they are public.
- `packages/core/src/session/index.ts`: export group error types if session-level.

### 5.4 Editor state

- `apps/editor/src/state/editorState.ts`: add `GroupMutationResult`, `GroupDeletionResult`, and
  group commands; include groups in history/snapshot flows automatically through the session.
- Add selection cleanup for destructive deletion and group-aware delete-toast state.
- Extend `RigEditorState` only if UI needs derived group data; prefer reading
  `rig.session.groups` directly.
- Update store tests in `apps/editor/test/editorState.test.ts` for group commands and undo.

### 5.5 Editor components

- `apps/editor/src/components/PinsPanel.tsx`: add the Groups section and props.
- New `apps/editor/src/components/GroupsPanel.tsx` (or `GroupList.tsx` + `GroupEditor.tsx`):
  group rows, per-row actions, create dialog, rename field, delete dialog trigger.
- Refactor the inline name input from `PinEditor.tsx` into a reusable controlled component that
  supports validation errors and group/pin wording. Preserve the existing pin test IDs or update
  tests deliberately.
- `apps/editor/src/components/Inspector.tsx`: pass group props through.
- `apps/editor/src/App.tsx`: wire group commands, dialog state, toast state, and selection helpers.
- `apps/editor/src/styles/app.css`: group section/row/dialog error styles using existing tokens.
- `apps/editor/src/components/Toast.tsx` remains generic; only the message/state in `App.tsx`
  changes.

### 5.6 Fixture, demo, and docs

- `scripts/generate-example-fixtures.mjs`: add the two groups after pin creation.
- Regenerate `fixtures/ink-gesture.rig.json`; verify `fixtures/ink-gesture.posed.svg` is unchanged.
- `apps/simple-animation/src/main.ts` and `README.md`: use `translateGroup` and document the
  rest-relative, fixed-pin-skipping behavior.
- `fixtures/README.md`: describe the groups in the example rig.
- `README.md`: add groups to the editor workflow/simple-animation description.
- `docs/rig-format.md`: document `groups`, name rules, load normalization, and serialization.
- `docs/ui-guidelines.md`: document the Groups section, per-row actions, inline name errors, and
  the delete-group dialog.
- `docs/technical-approach.md`: mention names as addresses and groups as presentation/runtime
  metadata, not solver input, if the document has a relevant section.
- Historical feature docs (`001-006`) stay untouched.

---

## 6. Validation outline

### 6.1 Core unit tests

**Names**

- Pin name trimming; blank rejection; exact/case-sensitive uniqueness; same name allowed across
  pin/group namespaces.
- Default `Pin N` skips a user-renamed `Pin N` collision.
- `addPin`/`updatePin` conflict and invalid-name errors are typed and actionable.
- Load normalization: duplicate pins become `Name 2`, `Name 3`; blank pins become `Pin N`;
  duplicate/blank groups normalize independently; warning is present; normalization is idempotent.
- Manual group create/rename collision throws and leaves state unchanged.

**Groups**

- Create with existing pin names; empty group allowed; unknown member names rejected atomically.
- Many-to-many membership; add/remove selected; duplicate add ignored; duplicate member input
  deduped.
- `deletePin` removes the pin from every group and keeps empty groups.
- `deleteGroup(name, { deletePins: false })` keeps pins and other groups.
- `deleteGroup(name, { deletePins: true })` deletes all members, removes the group, and removes
  those IDs from other groups.
- `translateGroup` is rest-relative, skips fixed pins, does not accumulate across calls, throws on
  non-finite deltas, and invalidates the field/prepared system like `setPins`.
- Snapshot/restore round-trips groups; restoring an older snapshot undoes destructive deletion.
- `createSessionFromParsed` accepts initial groups.

**Persistence**

- Schema accepts groups; rejects duplicate group IDs/names, unknown pin IDs, duplicate members, and
  blank names after normalization.
- `serializeRig` omits `groups` when empty and writes deterministic group order/membership.
- Round-trip preserves groups and membership through `serializeRig`/`loadRig`.
- A v2 rig without `groups` loads with `session.groups === []`.
- A rig with duplicate/blank names loads normalized and warns; a normalized rig re-serializes with
  unique names.
- Existing invalid-rig behavior is unchanged (no partial editor/document state).

### 6.2 Editor store tests

- Create group from selection, including name validation.
- Select group members replaces selection; empty group clears selection.
- Add/remove selected pins; no-op buttons produce no history entry.
- Rename success, conflict, and invalid results; conflict keeps the draft in the UI and pushes no
  history.
- Delete group only: pins remain, groups removed, undo restores the group.
- Delete group and points: pins and group removed, other groups updated, one undo restores both.
- Pin rename conflict and blank name behavior.
- Pin deletion removes membership and is undoable as one step.
- Group operations mark dirty; group selection does not.
- Toasts dismiss on revision/document changes exactly like pin deletion.

### 6.3 Editor Playwright tests

Add a focused `apps/editor/test/groups.spec.ts` (and update existing specs):

- Import the fixture; Groups section shows `Hands` and `Lower Body` with counts.
- Click a group selects its member pins on the canvas; status/hint reflects the selection.
- `New group…` from a marquee/multi-pin selection creates a group; name collision keeps the dialog
  open with an inline error.
- Add selected / Remove selected update membership and undo correctly.
- Rename inline, including collision feedback; F2/Escape behavior remains intact for pins.
- Delete group only: pins remain; `Delete group and N points`: pins disappear; both branches are
  undoable via the toast/toolbar.
- Destructive deletion warns about shared members (create overlapping groups in the test).
- Pin rename collision keeps the field open and does not create history; blank name still rejected.
- Existing pin tests continue to pass with unique default names.
- Update `apps/editor/test/inspector-tabs.spec.ts:232` from "allows duplicate names" to
  "rejects duplicate names" with inline-error assertions.
- Update `apps/editor/test/example-fixtures.spec.ts` if the loaded rig now exposes groups; pin
  assertions remain unchanged.
- Update `apps/editor/test/inspector-history.spec.ts` and `delete-toast.spec.ts` only where the new
  name rules or toast state require it.

### 6.4 Fixture and demo validation

- Regenerate `fixtures/ink-gesture.rig.json` through
  `node scripts/generate-example-fixtures.mjs` after `npm run build`.
- `packages/core/test/rig/example-fixtures.test.ts` passes with the new groups and unchanged posed
  SVG.
- `npm run typecheck` covers `apps/simple-animation`.
- `npm run build` includes the simple-animation workspace.
- Manually run `npm run dev:simple-animation` and confirm the two groups animate from rest without
  drift and fixed pins do not move.

### 6.5 Full validation commands

Run from the repository root:

```sh
npm run typecheck
npm test
npm run build
npm run test:e2e:editor   # or npm run test:e2e when runtime/animation projects are relevant
```

The existing fixture byte tests, visual comparisons, and editor e2e suite must stay green except
for the intentional duplicate-name test change and regenerated rig bytes.

---

## 7. Documentation updates

| Document | Required change |
| --- | --- |
| `README.md` | Editor workflow step for groups; simple-animation description now uses group translation; mention pin names as addresses. |
| `docs/rig-format.md` | `groups[]` field table, name rules, load normalization/warning, serialization behavior, API examples for `pinByName`/`pinsInGroup`/`translateGroup`. |
| `docs/ui-guidelines.md` | Groups section layout, per-row actions, create/delete dialogs, inline name collision feedback, undo-toast wording. |
| `docs/technical-approach.md` | Short note that names/groups are session/rig metadata and do not affect the solver; group translation is ordinary pin movement. |
| `apps/simple-animation/README.md` | How groups are used, rest-relative translation, fixed-pin skipping, last-call-wins for overlapping groups. |
| `fixtures/README.md` | Example rig now includes `Hands` and `Lower Body` groups. |

---

## 8. Exclusions and non-goals

- No rig-format version bump, migration entry, or backward-compatibility guarantee beyond loading
  existing v2 rigs without groups.
- No group anchors, group transforms, nested groups, group-level strength/weights, or solver
  regions.
- No separate group selection state, new inspector tab, or canvas group tool.
- No new `@big-rig/view` API.
- No changes to animation timelines, keyframes, playback, or export.
- No automatic group creation from selection without an explicit name.
- No group management in the runtime example unless a later feature asks for it.
- No historical feature-doc rewrites.

---

## 9. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Load-time renaming changes programmatic addresses in existing animation code. | Emit `rig-names-disambiguated`, document the deterministic rule, and keep the original names in the warning message. |
| Inline rename field currently exits on store rejection. | Refactor the name input to render inline errors and stay open until success/cancel. |
| Group deletion with points can remove pins from other groups. | Dialog explicitly states the shared-member consequence and the count; the whole operation is one undo step. |
| Groups could drift from pin references during deletion/restore/mesh rebuild. | Centralize membership cleanup in the session; add snapshot/restore and `deletePin` tests. |
| Serialized groups make fixture byte tests fail. | Update the generator and example-fixture test in the same change; regenerate the rig; confirm the posed SVG is byte-identical. |
| Name uniqueness could break existing tests or scripts that rely on duplicate names. | Audit tests and fixtures; only `inspector-tabs.spec.ts` explicitly expects duplicates. Keep pin IDs unchanged for selectors. |
| `translateGroup` could bypass the session's warm-start/prepared-system invalidation. | Implement it through the existing bulk `setPins` path and add a test that a group translation triggers the same solve behavior as per-pin movement. |

---

## 10. Gate

The contract is approved. The next phase may create a task backlog and implement it. Any change to
the name rules, group membership semantics, destructive-delete behavior, persistence shape, or
editor placement should be agreed before implementation.
