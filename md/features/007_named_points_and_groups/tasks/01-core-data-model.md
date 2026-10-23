# 01 — Core `PinGroup` type and snapshot plumbing

Batch A · Depends on: — · Blocks: 02, 03, 04.

## Goal

Add the in-memory group data model and carry groups through session construction,
snapshots, and restore. After this task a caller can create a session with initial
groups, read `session.groups`, and round-trip groups through
`snapshot()`/`restore()`. No group mutation API, persistence, naming rule, or editor
UI exists yet.

This task deliberately does **not** validate group contents; validation lands with
task 02 (pin names) and task 04 (groups).

---

## Read first

- [../plan.md](../plan.md) §3.1, §3.3 (the `groups` invariants), §4.1–§4.2, §5.1.
- [../investigation.md](../investigation.md) §3.5.
- [entry.md](entry.md) decisions D1, D2, D5, and assumptions A1.
- `packages/core/src/rig/types.ts` (`Pin`, `RigState`, `SessionSnapshot`).
- `packages/core/src/session/immutable.ts` (`clonePin`, `clonePose`, `deepFreeze`,
  `cloneSnapshot`).
- `packages/core/src/session/session.ts` (`SessionInitOptions`,
  `CreateSessionOptions`, `RigSessionImpl` constructor/getters, `snapshot`,
  `restore`, `createSessionFromParsed`, `createSession`).
- `packages/core/src/session/index.ts`, `packages/core/src/rig/index.ts`,
  `packages/core/src/index.ts`.

---

## Confirmed context

- `RigState` currently has `source`, `mesh`, `pins`, `solver`, optional `poses`, and
  `warnings`; `SessionSnapshot` is a type alias of `RigState`
  (`packages/core/src/rig/types.ts:186`, `:197`).
- `cloneSnapshot` always materializes `poses` as an array even though `RigState.poses`
  is optional (`packages/core/src/session/immutable.ts:119`).
- `RigSessionImpl` stores `_source`, `_mesh`, `_pins`, `_solver`, `_poses`,
  `_warnings`; `snapshot()` passes those exact fields (`session.ts:691`), and
  `restore()` restores them (`session.ts:702`).
- `SessionInitOptions` accepts `pins`, `poses`, and `warnings`; `CreateSessionOptions`
  accepts `poses` (`session.ts:279`, `:318`).
- `createSessionFromParsed` builds the implementation state from those options
  (`session.ts:978`); `createSession` forwards them (`session.ts:1003`).
- No `PinGroup`, `groups`, or group-related symbol exists anywhere in core.

---

## Contract

### 1. Types (`packages/core/src/rig/types.ts`)

Add exactly:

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

Extend `RigState` with:

```ts
/** Named pin groups; omitted/empty when the rig has none. */
readonly groups?: readonly PinGroup[];
```

`SessionSnapshot` stays an alias of `RigState`. Do not add defaults or a required
`groups` field.

### 2. Immutable helpers (`packages/core/src/session/immutable.ts`)

- Add `cloneGroup(group: PinGroup): PinGroup` that copies `id`, `name`, and a fresh
  `pinIds` array (order preserved).
- Extend `cloneSnapshot` to mirror the `poses` convention:

```ts
groups: (snapshot.groups ?? []).map(cloneGroup),
```

- `deepFreeze` already freezes nested arrays/objects; no change is needed beyond
  including the cloned groups in the snapshot object.

### 3. Session storage (`packages/core/src/session/session.ts`)

- Add `readonly groups: readonly PinGroup[];` to the `RigSession` interface.
- `RigSessionImpl` gets a private `_groups: readonly PinGroup[]`; the constructor
  state type gains `groups`, and construction deep-freezes
  `state.groups.map(cloneGroup)`.
- Add a `get groups()` getter returning `_groups`.
- `snapshot()` includes `groups: this._groups`.
- `restore(snapshot)` assigns `this._groups = restored.groups ?? []`.
- `_groups` is immutable like `_pins`/`_poses`: this task adds no mutation methods.

### 4. Session construction options

- `SessionInitOptions` gains:

```ts
/** Named pin groups carried with the state (validated by later tasks). */
groups?: readonly PinGroup[];
```

- `CreateSessionOptions` gains the same `groups?` field.
- `createSessionFromParsed` passes `groups: options.groups ?? []` into the
  constructor state.
- `createSession` forwards `groups: options.groups` to `createSessionFromParsed`.
- Do not normalize or validate supplied groups in this task. Do not auto-create
  groups from pins.

### 5. Exports

No new barrel file is needed: `PinGroup` is exported by the existing
`export * from './types.js'` chain. Verify `PinGroup` and `RigState` are importable
from `@big-rig/core`.

---

## Tests

Add `packages/core/test/session/groups.test.ts` (this file will grow in task 04):

1. `createSessionFromParsed` accepts an initial empty group; `session.groups` returns
   it with the exact id/name and `pinIds: []`.
2. `session.groups`, the group object, and `pinIds` are frozen (`Object.isFrozen`).
3. `snapshot()` includes groups; mutating the source `pinIds` array after construction
   does not change the session or its snapshot.
4. `restore()` of an older snapshot restores the old group list, including when the
   current session has a different group list.
5. Constructing a session with a group that references an existing pin preserves
   membership order. A simple way to obtain a valid pin and mesh is to create a
   throwaway session, `addPin`, then pass that `Pin` plus `session.mesh` into
   `createSessionFromParsed`.
6. `createSession({ svg, groups: [] })` is accepted and yields `groups: []`.

Do not assert normalization, duplicate-name rejection, or deletion cleanup here.

---

## Validation

Run from the repository root:

```bash
npm run typecheck --workspace @big-rig/core
npx vitest run packages/core/test/session/groups.test.ts
npx vitest run packages/core/test
npm test
```

Checks:

- Core typecheck passes.
- The new group test passes.
- The full core suite still passes; existing snapshot/round-trip tests should be
  unaffected because groups default to `[]`.
- `npm test` reports no new failures.

---

## Acceptance criteria

- `PinGroup` and optional `RigState.groups` exist and are exported.
- Sessions can be constructed with initial groups and expose them through
  `session.groups` as immutable data.
- `snapshot()`/`restore()` preserve groups and stay deep-frozen.
- No group creation, rename, membership, deletion, translation, persistence, or
  name validation exists yet.
- No editor, fixture, demo, or documentation file changes.

---

## Out of scope / do not change

- Do not add group mutation methods or lookup helpers.
- Do not add `groups` to the Zod schema, serializer, loader, or migration.
- Do not change pin name rules or `addPin`/`updatePin`.
- Do not touch the editor, fixtures, scripts, or living docs.
- Do not add a `groups` default to `RigState`; keep it optional.

---

## Stop conditions

- A required type change would make `RigState` or `SessionSnapshot` incompatible
  beyond the additive `groups?` field → stop and report the conflict.
- Existing snapshot tests fail for a reason other than the expected additional
  `groups: []` field → stop and report.
- You find another in-memory rig state copy that must carry groups but is not listed
  here → report it before editing.

---

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the new test count and any snapshot shape change.
