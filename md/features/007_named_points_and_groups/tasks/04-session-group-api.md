# 04 — Session group lookup, mutation, deletion, and translation

Batch A · Depends on: 01, 02 · Blocks: 05, 06.

## Goal

Implement the core group API on `RigSession`: lookup by name, create/rename,
membership add/remove, group deletion with optional point deletion, cleanup when a
pin is deleted, and rest-relative `translateGroup`. Validate groups supplied
directly to `createSessionFromParsed` before a session is constructed.

After this task core consumers can address pins and groups by name and move a group
with one call. No editor UI or fixture changes exist yet.

---

## Read first

- [../plan.md](../plan.md) §3.1–§3.3 (all session invariants), §4.2–§4.6, §5.1–§5.2,
  §6.1 (groups tests).
- [../investigation.md](../investigation.md) §3.1–§3.5, §7.
- [entry.md](entry.md) decisions D1, D2, D5, D6, D8, D9.
- `packages/core/src/session/session.ts` (`RigSession`, `RigSessionImpl`,
  `nextPinNumber`, `addPin`, `updatePin`, `deletePin`, `setPins`, `snapshot`,
  `restore`, `createSessionFromParsed`, `createSession`).
- `packages/core/src/session/names.ts` from task 02 (`NameConflictError`,
  `InvalidNameError`, `assertValidName`, `assertNameAvailable`).
- `packages/core/src/session/immutable.ts` (`cloneGroup`, `cloneSnapshot`).
- `packages/core/src/session/pins.ts`, `packages/core/src/session/field.ts`.
- `packages/core/test/session/groups.test.ts` (created in task 01),
  `packages/core/test/session/interactive.test.ts`, `packages/core/test/session/pins.test.ts`.

---

## Confirmed context

- `Pin` has a stable internal ID and a display `name`; poses reference IDs.
- `setPins(positions)` is keyed by pin ID, skips fixed pins with a `pin-fixed` warning,
  invalidates the prepared system when posedness changes, clears the warm start when
  all pins are at rest, and invalidates the field (`session.ts:569`).
- `deletePin(id)` currently only filters the pin and invalidates solve state
  (`session.ts:518`).
- `snapshot()`/`restore()` carry `groups` after task 01.
- `createSessionFromParsed` accepts initial `groups` after task 01, but does not
  validate them yet.
- Task 02 added typed pin-name errors and initial pin-name validation.

---

## Contract

### 1. Group errors and helpers (`packages/core/src/session/groups.ts`, new)

```ts
export class GroupNotFoundError extends Error {
  readonly groupName: string;
  constructor(groupName: string);
}

export class GroupMemberNotFoundError extends Error {
  readonly groupName: string;
  readonly pinName: string;
  constructor(groupName: string, pinName: string);
}
```

Messages must include the group and pin/name and be actionable, for example:

- `Group “Hands” does not exist.`
- `Pin “Right Hand” does not exist, so it cannot be added to group “Hands”.`

Add internal helpers:

- `nextGroupNumber(groups): number` scanning IDs matching `/^group-(\d+)$/`, returning
  highest + 1 (same pattern as `nextPinNumber`).
- `resolvePinNames(pins, groupName, names): string[]` resolving exact pin names to
  IDs in input order, throwing `GroupMemberNotFoundError` before any mutation, and
  de-duplicating repeated names while preserving first occurrence.
- A helper to remove a set of pin IDs from every group while preserving group order
  and remaining membership order.

Export `GroupNotFoundError` and `GroupMemberNotFoundError` from
`packages/core/src/session/index.ts`. Keep any other helper module-local unless the
task explicitly needs it.

### 2. `RigSession` API (`packages/core/src/session/session.ts`)

Add exactly:

```ts
/** Look up a pin by its unique name. */
pinByName(name: string): Pin | undefined;
/** Look up a group by its unique name. */
getGroup(name: string): PinGroup | undefined;
/** Resolve a group's pins in membership order. Throws GroupNotFoundError. */
pinsInGroup(name: string): readonly Pin[];

/**
 * Create a group. Member names must exist and are stored as pin IDs.
 * An empty member list is allowed in core.
 */
createGroup(name: string, pinNames?: readonly string[]): PinGroup;

/** Rename a group by its current name. */
renameGroup(name: string, newName: string): void;

/** Add pins by name; already-present members are ignored. */
addPinsToGroup(name: string, pinNames: readonly string[]): void;

/** Remove pins by name; existing pins that are not members are ignored. */
removePinsFromGroup(name: string, pinNames: readonly string[]): void;

/**
 * Delete a group. With deletePins false, pins and other groups are untouched.
 * With deletePins true, every member pin is deleted, including pins shared with
 * other groups; those groups lose the deleted members.
 */
deleteGroup(name: string, options?: { deletePins?: boolean }): void;

/**
 * Rest-relative translation: every movable member's position becomes
 * rest + (dx, dy). Fixed members are skipped. Repeated calls do not accumulate.
 * Uses the same bulk pin update path as setPins.
 */
translateGroup(name: string, dx: number, dy: number): void;
```

Lookups use the **exact stored string**; do not trim lookup arguments. Create/rename
trim their name argument. Membership pin-name arguments are exact stored strings.

### 3. Lookup

- `pinByName(name)` returns the first pin whose `name === name`.
- `getGroup(name)` returns the first group whose `name === name`.
- `pinsInGroup(name)` finds the group; if missing throw `GroupNotFoundError`.
  Return pins in `pinIds` order. If a member ID is unexpectedly missing, skip it
  defensively rather than returning a hole.

### 4. Create and rename

**`createGroup(name, pinNames = [])`**

1. `const trimmed = assertValidName(name, 'group')`.
2. `assertNameAvailable(trimmed, this._groups.map(g => g.name), 'group')`.
3. Resolve every pin name before mutation with `resolvePinNames`; unknown name
   throws `GroupMemberNotFoundError`; duplicate input names are de-duplicated.
4. Generate `id = \`group-${nextGroupNumber(this._groups)}\``.
5. Append `{ id, name: trimmed, pinIds }` to a new frozen group array.
6. Return the created group. An empty `pinNames` list is valid.

Do not validate group names against pin names; the namespaces are separate.

**`renameGroup(name, newName)`**

1. Find the group by exact `name`; missing → `GroupNotFoundError`.
2. `const trimmed = assertValidName(newName, 'group')`.
3. If `trimmed === group.name`, return without mutation.
4. `assertNameAvailable(trimmed, other group names, 'group')` (exclude the group
   being renamed).
5. Replace only that group's name; membership and order are unchanged.

### 5. Membership

**`addPinsToGroup(name, pinNames)`**

- Find group; missing → `GroupNotFoundError`.
- Resolve all names before mutation; unknown → `GroupMemberNotFoundError`.
- De-duplicate input names; ignore pins already in the group.
- Append new IDs in input order. If there are no new IDs, leave state untouched.
- Validate every name before changing any group.

**`removePinsFromGroup(name, pinNames)`**

- Find group; missing → `GroupNotFoundError`.
- Resolve all names before mutation; an unknown pin name still throws
  `GroupMemberNotFoundError` even though the operation is removal.
- Remove matching IDs; existing pins that are not members are ignored.
- Preserve the order of remaining members. No-op if nothing matched.

### 6. Pin deletion cleanup

`deletePin(id)` must remove the deleted pin ID from every group after removing the
pin. Keep all groups, including groups that become empty. Do this in the same
mutation as the pin removal; one snapshot restores both. Preserve group order and
remaining member order.

### 7. Group deletion

`deleteGroup(name, options = {})`

1. Find the group by exact name; missing → `GroupNotFoundError`.
2. `deletePins = options.deletePins === true`.
3. Compute the new pin/group arrays before assigning:
   - Always remove the target group.
   - With `deletePins: false`, `_pins` and every other group are unchanged.
   - With `deletePins: true`:
     - remove every member pin ID from `_pins` (including fixed/shared pins);
     - remove those IDs from every other group;
     - keep other groups even if they become empty.
4. Assign the new frozen arrays together. No partial mutation on error.
5. Invalidate solve state only when at least one pin was removed. Group-only deletion
   must not invalidate the field/prepared system.

The operation is one logical bulk mutation; do not append per-pin `pin-fixed`
warnings or partially apply.

### 8. Translation

`translateGroup(name, dx, dy)`

1. Validate `dx`/`dy` are finite before doing anything else; non-finite → `RangeError`
   with a message such as `Group translation deltas must be finite numbers.`
2. Find the group; missing → `GroupNotFoundError`.
3. Build a position record keyed by pin ID for each member that exists and is not
   fixed: `[pin.rest.x + dx, pin.rest.y + dy]`.
4. If the record is empty, return without mutation.
5. Call `this.setPins(record)` so posedness, prepared-system invalidation, warm-start
   clearing, field invalidation, and warning behavior are identical to ordinary bulk
   pin movement. Do not manipulate `_pins` directly.

Because positions are rest-relative, two calls with the same delta leave the same
positions (no accumulation). Fixed members are skipped without a `pin-fixed` warning.

### 9. Initial groups from `createSessionFromParsed`

Before constructing the session, validate `options.groups` (default `[]`):

- IDs are non-empty and unique (duplicate → `RangeError` with a clear message).
- Names are already trimmed and non-empty (`InvalidNameError` if not), unique within
  the group namespace (`NameConflictError('group', name)`).
- Every `pinId` exists in `options.pins` (`GroupMemberNotFoundError` using the member
  ID as the `pinName` detail), and no group contains the same pin ID twice
  (`RangeError`).
- Validation happens before `new RigSessionImpl`; no invalid session is created.

`createSession` forwards groups to `createSessionFromParsed`, so the same validation
applies. Loaded rigs already satisfy these rules via the task-03 schema.

---

## Tests

Extend `packages/core/test/session/groups.test.ts` (keep the task-01 plumbing tests):

**Lookup and create**

- `pinByName`/`getGroup` exact match; unknown → `undefined`.
- `pinsInGroup` returns membership order; unknown group throws
  `GroupNotFoundError`.
- Create with member names stores pin IDs in order; create empty is allowed.
- Blank/duplicate group name throws typed errors and leaves state unchanged.
- Unknown member name throws `GroupMemberNotFoundError` and creates nothing.
- Duplicate member input is de-duplicated.

**Membership**

- Many-to-many: one pin in two groups.
- Add selected names; duplicate add is ignored; unknown name rejects atomically.
- Remove names; non-member existing pin is ignored; unknown name throws atomically.
- Removing all members leaves an empty group.

**Pin/group deletion**

- `deletePin` removes the ID from every group and keeps empty groups.
- `rebuildMesh` preserves every group and its membership because membership stores
  pin IDs and rebuild preserves pin IDs; assert groups are unchanged after a
  successful rebuild (use the existing mesh-rebuild helpers/tests as a model).
- `deleteGroup(name, { deletePins: false })` keeps all pins and other groups.
- `deleteGroup(name, { deletePins: true })` deletes all members, removes the target
  group, and removes the deleted IDs from other groups. Include a shared pin and
  assert the other group remains with the remaining members.
- `snapshot()` before destructive deletion; `restore()` restores both pins and groups.
- Missing group throws `GroupNotFoundError` and changes nothing.

**Translation**

- Rest-relative positions: with a movable pin at a posed position, translating sets
  `rest + (dx, dy)` rather than `position + delta`.
- Two identical calls do not accumulate.
- Fixed members are skipped and no `pin-fixed` warning is added.
- An empty/all-fixed group is a no-op.
- Non-finite `dx` or `dy` throws `RangeError`.
- Use `vi.spyOn(session, 'setPins')` to prove `translateGroup` delegates to the bulk
  pin path, and assert the passed record contains only movable member IDs.
- After translation, `session.getDeformationField()` reflects the new pose (or is no
  longer identity for a previously rest session).

**Initial groups**

- Valid initial groups are accepted and frozen.
- Duplicate group names, blank names, duplicate IDs, unknown member IDs, and duplicate
  members are rejected before a session is created.
- A group with no members is accepted.

---

## Validation

```bash
npm run typecheck --workspace @big-rig/core
npx vitest run packages/core/test/session/groups.test.ts
npx vitest run packages/core/test/session
npx vitest run packages/core/test
npm test
```

Checks:

- Core typecheck passes.
- New group API tests pass.
- Existing session/interactive/pins/field tests pass.
- `example-fixtures.test.ts` still passes; no fixture change in this task.
- `npm test` has no new failures.

---

## Acceptance criteria

- `pinByName`, `getGroup`, `pinsInGroup`, and all group mutation methods exist with
  the contract signatures.
- Names are exact addresses; create/rename trim and enforce the shared name rules.
- Group operations validate before mutation; no partial group state on error.
- Pin deletion cleans memberships and keeps groups.
- Destructive group deletion removes shared pins from other groups in one snapshot.
- `translateGroup` is rest-relative, skips fixed pins, does not accumulate, rejects
  non-finite deltas, and uses `setPins`.
- Initial groups from `createSessionFromParsed` are validated.

---

## Out of scope / do not change

- Do not add editor store commands or UI.
- Do not add `@big-rig/view` APIs.
- Do not change the group schema/serializer/loader unless a task-03 bug is found;
  report it instead of silently widening the contract.
- Do not change solver behavior or `setPins` semantics.
- Do not add group transforms, anchors, nested groups, or weights.
- Do not regenerate fixtures or edit docs.

---

## Stop conditions

- `translateGroup` cannot reuse `setPins` without changing `setPins` semantics → stop
  and report the required change.
- Destructive group deletion cannot be made atomic with the current session state
  shape → stop and report.
- Exact-name membership resolution conflicts with an existing API that trims names →
  stop and report the conflict.
- Initial-group validation rejects a document shape the task-03 schema accepts → stop
  and report the mismatch.

---

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the translation invalidation evidence and the new
test count.
