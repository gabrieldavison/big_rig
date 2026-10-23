# 02 — Pin-name rules, typed name errors, and load-time normalization

Batch A · Depends on: 01 · Blocks: 03, 04.

## Goal

Make pin names meaningful addresses: trimmed, non-empty, and unique (exact,
case-sensitive), with typed errors. Add deterministic load-time normalization for
legacy rigs with duplicate/blank pin and group names, and normalize inside
`migrateRig` so direct migration callers also get a schema-valid document.

After this task, `addPin`/`updatePin` enforce the name rules and `loadRig` warns with
`rig-names-disambiguated` when it renames anything. Group mutation APIs do not exist
yet; only the normalization helper understands serialized groups.

---

## Read first

- [../plan.md](../plan.md) §3.2 (canonical name rules, load normalization, session
  enforcement, error surface), §3.4 (load/migrate), §5.2.
- [../investigation.md](../investigation.md) §3.1, §3.7, §9.
- [entry.md](entry.md) decisions D3, D4, D12, D13, assumptions A1–A2.
- `packages/core/src/session/session.ts` (`nextPinNumber`, `addPin`, `updatePin`,
  `createSessionFromParsed`).
- `packages/core/src/rig/schema.ts` (`rigPinSchema`, `checkReferences`).
- `packages/core/src/rig/load.ts` (warning assembly, `pinsFromRig`, `loadRig`).
- `packages/core/src/rig/migrate.ts` (`asRecord`, version loop, `migrateRig`).
- `packages/core/src/session/index.ts`, `packages/core/src/rig/index.ts`.
- `packages/core/test/session/pins.test.ts`, `packages/core/test/rig/validation.test.ts`,
  `packages/core/test/rig/migrate.test.ts`, `packages/core/test/rig/example-fixtures.test.ts`.

---

## Confirmed context

- `addPin` uses `const number = nextPinNumber(this._pins)` for the ID and
  `` `Pin ${number}` `` for the default name, with no uniqueness check
  (`session.ts:451`).
- `updatePin` validates only that `patch.name` is a string and replaces it without
  trimming or collision checks (`session.ts:498`).
- `rigPinSchema.name` is `z.string()`; `checkReferences` does not inspect names
  (`schema.ts:86`, `:160`).
- `migrateRig` parses after the version loop (`migrate.ts:190`).
- `loadRig` builds a `warnings` array for source/viewBox issues and passes it to
  `createSessionFromParsed` (`load.ts:192`).
- `createSessionFromParsed` receives pins/poses directly and currently performs no
  name validation (`session.ts:978`).
- Existing editor test `inspector-tabs.spec.ts` still asserts duplicate names are
  allowed; it will be changed in task 09. Do not edit the spec in this task.

---

## Contract

### 1. Typed name errors (`packages/core/src/session/names.ts`, new)

```ts
export type NameConflictKind = 'pin' | 'group';

export class NameConflictError extends Error {
  readonly kind: NameConflictKind;
  readonly name: string;
  constructor(kind: NameConflictKind, name: string);
}

export class InvalidNameError extends Error {
  readonly kind: NameConflictKind;
  constructor(kind: NameConflictKind, message: string);
}
```

Messages must be actionable and include the offending name, for example:

- `A pin named “Same” already exists.`
- `A group named “Hands” already exists.`
- `A pin name cannot be empty.`
- `A group name cannot be empty.`

Add shared helpers in the same file:

```ts
export function normalizeName(raw: string): string; // raw.trim()
export function assertValidName(raw: string, kind: NameConflictKind): string;
export function assertNameAvailable(
  name: string,
  usedNames: Iterable<string>,
  kind: NameConflictKind,
): void;
```

`assertValidName` trims, rejects blank with `InvalidNameError`, and returns the
trimmed name. `assertNameAvailable` compares exact strings and throws
`NameConflictError`. Do not slug, case-fold, or compare against IDs.

Export these from `packages/core/src/session/index.ts`.

### 2. `addPin` / `updatePin` enforcement (`session.ts`)

**`addPin`**

- If `input.name` is supplied and is not a string, throw `TypeError` before any
  mutation.
- Trim the supplied name; reject blank with `InvalidNameError('pin', …)`; reject an
  exact duplicate of an existing pin name with `NameConflictError('pin', name)`.
- When `input.name` is omitted:
  - Keep the existing ID algorithm (`pin-${nextPinNumber(this._pins)}`).
  - Choose the default name by starting at the same number and searching upward for
    the first `Pin N` not already used as a pin name. Example: if IDs are `pin-1..3`
    and a pin was renamed to `Pin 4`, the new pin keeps ID `pin-4` and gets name
    `Pin 5`.
- Validate the name before mesh insertion so a rejected name does not mutate the
  mesh or warn.
- Store the trimmed name.

**`updatePin`**

- If `patch.name` is supplied:
  - require a string (`TypeError` otherwise);
  - trim;
  - reject blank with `InvalidNameError('pin', …)`;
  - if the trimmed name equals the pin's current name, leave the name unchanged and
    do not throw;
  - reject a name used by a different pin with `NameConflictError('pin', name)`.
- Validate the name before validating/applying strength so a conflict cannot leave a
  partial mutation.
- Keep strength semantics unchanged.

### 3. Initial pin validation (`createSessionFromParsed`)

- Validate supplied `pins` once before constructing the session:
  - every name must already equal its trimmed form and be non-empty;
  - pin names must be unique (exact).
- Throw `InvalidNameError`/`NameConflictError` before the session is created.
- Do **not** silently rewrite supplied pin names; normalization is a load concern.
- Do not validate groups here; task 04 adds that.
- `loadRig` supplies already-normalized pins, so its behavior is unchanged.

### 4. `normalizeRigNames` (`packages/core/src/rig/names.ts`, new)

```ts
export interface RigNameChange {
  readonly kind: 'pin' | 'group';
  readonly index: number;
  /** Original value; `''` when the original name was blank. */
  readonly from: string;
  readonly to: string;
}

export interface NormalizeRigNamesResult {
  /** The normalized value, or the original value when nothing could be processed. */
  readonly document: unknown;
  readonly changes: readonly RigNameChange[];
}

export function normalizeRigNames(raw: unknown): NormalizeRigNamesResult;
```

Behavior:

1. If `raw` is a JSON string, parse it; on parse failure return
   `{ document: raw, changes: [] }` unchanged (the normal loader/migrator reports the
   JSON error). If it parses to a non-object, return it unchanged.
2. If `raw` is not a record, return it unchanged.
3. If `record.pins` is an array, process entries in document order. If
   `record.groups` is an array, process entries in document order **after** pins.
4. For each entry that is a record with a string `name`, trim it:
   - blank pin → `Pin ${index + 1}`;
   - blank group → `Group ${index + 1}`.
5. If the candidate is already used in that namespace, append ` 2`, then ` 3`, … until
   unique (`Right Hand 2`, `Right Hand 3`). Pin and group namespaces are separate.
6. Leave non-string names and malformed entries untouched for the schema to reject.
7. Return a new document object with new `pins`/`groups` arrays only when a name
   changed; preserve every other key and field. The function must be idempotent:
   running it twice produces no second batch of changes.
8. Record one `RigNameChange` per changed entry.

Export `normalizeRigNames` and its types through `packages/core/src/rig/index.ts`
(the existing `export *` chain is enough).

### 5. `migrateRig` integration (`packages/core/src/rig/migrate.ts`)

- After the version loop and before `parseRigDocument`, call
  `normalizeRigNames(migrated)` and parse the returned document.
- Keep the public `migrateRig(raw): RigDocument` signature.
- Do not add a migration table entry or bump `RIG_VERSION`.
- Direct callers must receive a schema-valid document for duplicate/blank names.

### 6. `loadRig` integration (`packages/core/src/rig/load.ts`)

- Before `migrateRig(options.rig)`, call `normalizeRigNames(options.rig)`.
- Pass the normalized document to `migrateRig`.
- When `changes.length > 0`, append one warning before source/viewBox warnings:

```ts
{
  code: 'rig-names-disambiguated',
  message:
    `Renamed duplicate or empty pin/group names while loading: ` +
    `${changes.slice(0, 5).map((change) => `${change.kind} “${change.from}” → “${change.to}”`).join(', ')}` +
    `${changes.length > 5 ? ` (+${changes.length - 5} more)` : ''}.`,
  severity: 'warning',
}
```

- A clean rig must not gain this warning. Existing fixture load warnings stay `[]`.

---

## Tests

Add `packages/core/test/session/names.test.ts`:

- `addPin` trims; rejects blank/duplicate; default `Pin N` skips a renamed `Pin N`
  collision; rejected names do not change the pin list or mesh.
- `updatePin` trims; rejects blank; rejects another pin's name; renaming to its own
  name is a no-op; a name conflict with a simultaneous strength patch leaves strength
  unchanged.
- `createSessionFromParsed` rejects blank/duplicate initial pin names and accepts
  valid ones.

Add `packages/core/test/rig/names.test.ts`:

- `normalizeRigNames` unit cases: duplicate pins → `Name 2`/`Name 3`; blank pins →
  `Pin N`; duplicate/blank groups → group suffixes/`Group N`; pin and group
  namespaces are independent; exact case-sensitivity; idempotence; JSON-string input;
  malformed input returned unchanged.
- `migrateRig` directly on a document with duplicate/blank names returns a valid
  normalized document (use `parseRigDocument` on the result if useful).
- `loadRig` on a duplicated/blank-name rig adds exactly one
  `rig-names-disambiguated` warning, loads unique names, and re-serializes a document
  that loads without that warning.
- Loading the unmodified fixture adds no name warning.

Use the committed fixture or `packages/core/test/rig/helpers.ts` rather than copying
the full fixture. If you modify a serialized fixture in-memory, keep the source hash
valid by using `syntheticSession()`/helpers or by only changing pin/group names.

---

## Validation

```bash
npm run typecheck --workspace @big-rig/core
npx vitest run packages/core/test/session/names.test.ts
npx vitest run packages/core/test/rig/names.test.ts
npx vitest run packages/core/test
npm test
```

Checks:

- Core typecheck passes.
- New name/normalization tests pass.
- Existing fixture, validation, migration, and session tests pass.
- `npm test` has no new failures.

---

## Acceptance criteria

- Pin names are trimmed, non-empty, and unique in `addPin`, `updatePin`, and
  `createSessionFromParsed`.
- Default names cannot collide with a user-renamed `Pin N`.
- Legacy duplicate/blank pin and group names normalize deterministically before
  validation in both `loadRig` and `migrateRig`.
- `loadRig` emits one `rig-names-disambiguated` warning only when something changed.
- Normalization is idempotent and does not alter clean rigs.
- Group mutation APIs and schema `groups` support are still absent.

---

## Out of scope / do not change

- Do not add `createGroup`, group lookup, membership, deletion, or translation; task
  04 owns those.
- Do not change `rigPinSchema.name` to `min(1)`, add `groups` to the schema, or add
  group reference checks; task 03 owns that.
- Do not change the editor, fixtures, generator, demo, or docs.
- Do not edit the old Playwright duplicate-name assertion; task 09 does that
  deliberately.
- Do not silently normalize names supplied directly to `createSessionFromParsed`.

---

## Stop conditions

- Enforcing pin-name uniqueness breaks a non-editor test that intentionally relies on
  duplicate names → stop and report the test and intended behavior.
- `normalizeRigNames` cannot be made idempotent without dropping data → stop and
  report.
- `loadRig` cannot surface the warning without changing its public signature → stop
  and report the proposed signature.
- A group-name rule appears to require changing pin-name behavior → stop and report.

---

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the warning message shape and the new test count.
