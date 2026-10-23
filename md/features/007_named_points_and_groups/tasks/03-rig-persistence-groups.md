# 03 — Rig schema, persistence, and group reference validation

Batch A · Depends on: 01, 02 · Blocks: 05, 06.

## Goal

Persist groups as an optional top-level `groups` array in the current v2 rig format,
enforce pin/group name uniqueness and group references in the schema, and load old
v2 rigs without groups as an empty group list. No group mutation API or editor UI
exists yet; tests construct sessions with initial groups.

---

## Read first

- [../plan.md](../plan.md) §3.2 (load normalization), §3.4 (schema, serialization,
  load, migration), §4.7–§4.9, §5.3, §6.1 (persistence tests).
- [../investigation.md](../investigation.md) §3.6–§3.7.
- [entry.md](entry.md) decisions D3, D4, D10, D12, assumption A1.
- `packages/core/src/rig/schema.ts` (`rigPinSchema`, `rigDocumentShapeSchema`,
  `checkReferences`, `parseRigDocument`, exported types).
- `packages/core/src/rig/serialize.ts` (`sessionIssues`, `serializePoses`,
  `serializeRig`).
- `packages/core/src/rig/load.ts` (`pinsFromRig`, `posesFromRig`, `loadRig`).
- `packages/core/src/rig/types.ts` (`PinGroup`, `RigState.groups` from task 01).
- `packages/core/test/rig/roundtrip.test.ts`,
  `packages/core/test/rig/validation.test.ts`, `packages/core/test/rig/helpers.ts`.

---

## Confirmed context

- `RIG_VERSION = 2`; supported versions are `[1, 2]`; there is no v2→v3 step
  (`schema.ts:26`).
- Top-level fields are `format`, `version`, `source`, `mesh`, `pins`, `solver`,
  optional `poses`, `meta` (`schema.ts:139`).
- `rigPinSchema.name` is `z.string()` (`schema.ts:86`); task 02 added normalization
  before validation but did not tighten the schema.
- `checkReferences` validates triangle ranges, duplicate pin IDs, pin `meshVertex`
  ranges, duplicate pose IDs, and pose→pin references (`schema.ts:160`).
- `serializeRig` writes pins in session order, omits `poses` when empty, and self-
  checks through `parseRigDocument` (`serialize.ts:131`).
- `loadRig` converts stored pins/poses and calls `createSessionFromParsed`
  (`load.ts:192`).
- `RigSession.groups` and `SessionInitOptions.groups` exist from task 01.
- The committed fixture has no `groups`; it must continue to load and serialize
  unchanged in this task (task 05 regenerates it with groups).

---

## Contract

### 1. Schema (`packages/core/src/rig/schema.ts`)

Add:

```ts
export const rigGroupSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  pinIds: z.array(z.string().min(1)),
});
```

- Add `groups: z.array(rigGroupSchema).optional()` to
  `rigDocumentShapeSchema`. Place it after `solver` and before optional `poses` in the
  shape for documentation consistency; object key order for serialization is decided
  in §2.
- Change `rigPinSchema.name` from `z.string()` to `z.string().min(1)`.
- Export `export type RigGroup = z.infer<typeof rigGroupSchema>;`.
- `RigDocument` remains inferred from the document shape and thus gains
  `groups?: RigGroup[]`.

### 2. `checkReferences` (`schema.ts`)

Extend the document parameter type to include:

```ts
pins: readonly { id: string; name: string; meshVertex: number }[];
groups?: readonly { id: string; name: string; pinIds: readonly string[] }[];
```

Add checks, in this order, with readable paths:

1. **Pin names**: track exact names while iterating pins; if a name was already used,
   add `['pins', index, 'name']` with
   `Duplicate pin name "X". Pin names must be unique within a rig.` Blank names are
   already rejected by `z.string().min(1)`.
2. **Group IDs**: duplicate group ID → `['groups', index, 'id']`.
3. **Group names**: duplicate exact group name → `['groups', index, 'name']`.
4. **Member references**: for each `pinIds` entry not in the pin-ID set, add
   `['groups', index, 'pinIds', memberIndex]` with the unknown pin ID.
5. **Duplicate members**: within one group, add an issue for a repeated pin ID at
   its member index.

Do not compare pin names with group names; the namespaces are separate. Do not
introduce case folding.

### 3. Serialization (`packages/core/src/rig/serialize.ts`)

- Add `serializeGroups(session): RigGroup[]` that maps `session.groups` in session
  order:

```ts
{ id: group.id, name: group.name, pinIds: [...group.pinIds] }
```

- In `serializeRig`, include groups only when non-empty, after `solver` and before the
  optional `poses` key:

```ts
...(session.groups.length === 0 ? {} : { groups: serializeGroups(session) }),
```

- Extend `sessionIssues` with checks that would make the document invalid:
  - blank or duplicate pin names (exact);
  - duplicate group IDs;
  - blank or duplicate group names (exact);
  - group member IDs that do not exist in `session.pins`;
  - duplicate member IDs within one group.
  Keep the existing pin/mesh checks and readable `groups: …`/`pins: …` prefixes.
- Keep the final `parseRigDocument` self-check. Do not silently drop stale group
  members (unlike poses, groups are session-owned and must stay consistent).
- Determinism: group order is session order; `pinIds` order is membership order; keys
  are written in the object order above.

### 4. Load (`packages/core/src/rig/load.ts`)

- Add `groupsFromRig(document: RigDocument): PinGroup[]` mapping
  `document.groups ?? []` to `{ id, name, pinIds: [...pinIds] }`.
- Pass `groups: groupsFromRig(document)` to `createSessionFromParsed`.
- A v2 rig without `groups` loads with `session.groups === []`.
- Keep the existing source-hash and viewBox mismatch policies unchanged.
- Keep the task-02 name-normalization warning behavior.

### 5. Migration

- No version bump, no migration table entry.
- `migrateRig` already normalizes before parse from task 02; with the schema change it
  now returns a document whose pin/group names are non-empty and unique.
- Do not add compatibility fields or aliases.

### 6. Exports

- `RigGroup` is exported through the existing `export * from './schema.js'` chain.
- No new file is required. `PinGroup` remains the in-memory type.

---

## Tests

Add `packages/core/test/rig/groups.test.ts`:

**Schema**

- A valid document with groups parses and preserves IDs/names/member order.
- `parseRigDocument` rejects (not `migrateRig`, which normalizes):
  - duplicate pin names;
  - blank pin names;
  - duplicate group IDs;
  - duplicate group names;
  - a group member that references an unknown pin ID;
  - duplicate member IDs within one group.
- A pin and a group may share the same name.
- A group with `pinIds: []` is valid.

**Serialization**

- A session with no groups serializes without a `groups` key (the existing fixture
  test must stay green).
- A session with groups serializes them in session order with membership order; use
  `createSessionFromParsed` with initial groups from task 01 plus valid pins.
- Round-trip `serializeRig` → `loadRig` preserves group IDs, names, and membership.
- A serialized document with groups re-parses through `parseRigDocument`.

**Load/migration**

- A v2 document with `groups` omitted loads with `session.groups === []`.
- A v2 document with groups loads them.
- A document with duplicate/blank pin **and group** names loads normalized with one
  `rig-names-disambiguated` warning; its re-serialized form omits no groups and has
  unique names.
- `migrateRig` called directly on a duplicate/blank-name document returns a valid
  `RigDocument`.
- The existing committed fixture still loads and serializes byte-identically in this
  task.

Use `packages/core/test/rig/helpers.ts` (`syntheticSession`, `SQUARE_SVG`,
`FIXED_TIME`) where possible. If you need a group-bearing session, create the pins
first (or reuse a session's pin/mesh) and pass valid `groups` into
`createSessionFromParsed`.

---

## Validation

```bash
npm run typecheck --workspace @big-rig/core
npx vitest run packages/core/test/rig/groups.test.ts
npx vitest run packages/core/test/rig
npx vitest run packages/core/test
npm test
```

Checks:

- Core typecheck passes.
- New schema/persistence tests pass.
- `example-fixtures.test.ts` still passes without changing fixtures.
- Existing validation/round-trip/migrate tests pass; the duplicate-pin-ID test may
  now also report a duplicate-name issue, but its asserted ID issue must remain.
- `npm test` has no new failures.

---

## Acceptance criteria

- `groups` is an optional top-level v2 field with no version bump.
- The schema enforces unique non-empty pin names, unique non-empty group names, unique
  group IDs, existing member IDs, and no duplicate members.
- Serialization omits empty groups, is deterministic, and never emits a document the
  loader rejects.
- Loading old rigs without groups yields an empty group list.
- Loaded groups survive a serialize/load round trip.
- No group mutation API or editor UI exists yet.

---

## Out of scope / do not change

- Do not add group creation/rename/membership/delete/translation methods; task 04.
- Do not regenerate the fixture or change `scripts/generate-example-fixtures.mjs`;
  task 05.
- Do not add a v2→v3 migration, version bump, or compatibility shim.
- Do not silently drop group members during serialization.
- Do not change pose serialization or the source-hash/viewBox policies.
- Do not touch the editor, demo, or docs.

---

## Stop conditions

- Tightening `rigPinSchema.name` makes an existing committed or synthetic rig
  unloadable without a normalization step → stop and report the document.
- The committed fixture cannot remain byte-identical in this task → stop; fixture
  regeneration belongs to task 05.
- A required group field would change the rig version or migration table → stop and
  report.
- The serializer self-check rejects a session that the schema should accept → report
  the exact document and issue.

---

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include whether the fixture bytes stayed unchanged and the
new test count.
