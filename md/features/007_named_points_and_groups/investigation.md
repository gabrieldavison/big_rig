# Investigation: big_rig — Named points and named point groups

**Feature:** `007_named_points_and_groups`
**Date:** 2026-10-23
**Status:** Investigation complete. Contract agreed with the user on 2026-10-23; see
[`plan.md`](plan.md). Implementation has not started.
**Scope of this document:** evidence for making pin names programmatic addresses, adding named
many-to-many point groups, exposing group lookup/movement to runtime consumers, and managing
groups in the editor.

---

## 1. Aim

The user wants to:

- name individual pins and use those names as user-addressable IDs in code;
- define named groups of pins, select them in the editor, and manage membership;
- delete a group either as a grouping only, or together with its contained points;
- address groups programmatically, for example to animate several points at once in
  `apps/simple-animation`.

The user explicitly does not need rig-format versioning or backward compatibility work at this
stage; the app is still in development and interfaces may change.

---

## 2. Repository and sources inspected

| Area | Paths / symbols |
| --- | --- |
| Pin model | `packages/core/src/rig/types.ts` (`Pin`, `PinInput`, `PinPatch`, `RigState`, `Pose`) |
| Serialized rig shape | `packages/core/src/rig/schema.ts` (`rigPinSchema`, `rigDocumentShapeSchema`, `checkReferences`) |
| Rig persistence | `packages/core/src/rig/{serialize,load,migrate,errors}.ts` |
| Session | `packages/core/src/session/{session,immutable,pins,field}.ts` (`RigSession`, `RigSessionImpl`, `createSessionFromParsed`) |
| Public core surface | `packages/core/src/index.ts` and the `rig/session` barrels |
| Editor state | `apps/editor/src/state/editorState.ts` (`RigEditorState`, `EditorStore`, history, selection, pin commands) |
| Editor Pins UI | `apps/editor/src/components/{PinsPanel,PinEditor,PinLayer,Inspector}.tsx` |
| Editor shell/dialogs | `apps/editor/src/{App.tsx}`, `apps/editor/src/components/{Dialog,Toast}.tsx` |
| Runtime examples | `apps/simple-animation/{src/main.ts,README.md}`, `packages/view/src/view.ts` |
| Fixtures | `fixtures/ink-gesture.rig.json`, `fixtures/ink-gesture.svg`, `fixtures/README.md`, `scripts/generate-example-fixtures.mjs` |
| Tests | `packages/core/test/{rig,session}/**`, `apps/editor/test/**` (especially `inspector-tabs.spec.ts`, `inspector-history.spec.ts`, `delete-toast.spec.ts`, `example-fixtures.spec.ts`) |
| Living docs | `README.md`, `docs/{rig-format,ui-guidelines,technical-approach}.md` |
| Conventions | `AGENTS.md`, `md/features/001-006/**` (feature document and task structure) |

---

## 3. Confirmed evidence

### 3.1 Pins already have a name, but it is only a display label

`packages/core/src/rig/types.ts` defines:

```ts
export interface Pin {
  readonly id: string;          // stable `pin-1`, `pin-2`, … unless loaded
  readonly name: string;        // human-readable label
  readonly rest: Vec2;
  readonly position: Vec2;
  readonly fixed: boolean;
  readonly strength: number;
  readonly meshVertex: number;
}
```

`packages/core/src/session/session.ts` creates names as `input.name ?? \`Pin ${number}\`` and
`updatePin` replaces `name` without uniqueness or non-empty validation. The serialized
`rigPinSchema` uses `name: z.string()` (empty is currently allowed).

### 3.2 Programmatic addressing currently uses internal IDs

- `RigSession.setPins(positions)` keys the position map by pin **ID**
  (`packages/core/src/session/session.ts`).
- `RigSession.setPinPosition(id, x, y)`, `setPinFixed(id, …)`, `updatePin(id, …)`,
  `deletePin(id)` all take IDs.
- `@big-rig/view` exposes `setPin(id, x, y)` and `setPins(positions)` and delegates to the same
  ID-based session API (`packages/view/src/view.ts`).
- `apps/simple-animation/src/main.ts` iterates `session.pins`, skips fixed pins, and builds
  `positions[pin.id] = [pin.rest.x + …, pin.rest.y + …]`.

There is no lookup by name and no group concept in core, view, or the editor.

### 3.3 Pin names are editable in the editor, but duplicates are currently allowed

`apps/editor/src/components/PinEditor.tsx` has an inline rename field. It rejects blank names and
commits once on Enter/blur. `apps/editor/src/state/editorState.ts` `renamePin` trims and rejects
empty names but does not check collisions.

The existing Playwright test explicitly asserts that duplicate names are allowed:
`apps/editor/test/inspector-tabs.spec.ts:232` (`inline rename rejects empty input and allows
duplicate names`). That test encodes the old contract and must change.

`apps/editor/test/inspector-history.spec.ts` also asserts default names (`Pin 1`, `Pin 2`) and
rename behavior, so default-name generation must remain deterministic and collision-free.

### 3.4 The editor already has multi-pin selection and group dragging

`apps/editor/src/state/editorState.ts` carries `selectedPinIds` and a primary `selectedPinId`.
Selection commands are `selectPin`, `selectPins`, and `togglePinSelection`. Dragging any selected
pin moves all selected movable pins through `movePins` as one history transaction
(`beginPinDrag`/`endPinDrag`/`cancelPinDrag`). The canvas marquee adds pins to the selection
(`apps/editor/src/components/Artboard.tsx`, `PinLayer.tsx`).

This is the natural foundation for "select a group of points": a group row can simply become a
selection preset; no new geometric selection model is required.

### 3.5 Session snapshots and history make group state undoable with little new machinery

`RigSession.snapshot()` returns `SessionSnapshot` (`RigState`), and `restore()` replaces the session
state. The editor's history entries store a session snapshot plus selection
(`HistoryEntry` in `editorState.ts`). `cloneSnapshot` deep-clones and freezes the state
(`packages/core/src/session/immutable.ts`).

Adding `groups` to `RigState` and `cloneSnapshot` therefore makes group create/rename/membership/
delete/translate operations undoable through the existing history mechanism, provided each editor
command captures one snapshot.

### 3.6 Persistence is additive-friendly, but name uniqueness is not currently checked

The current rig format is v2 (`RIG_VERSION = 2`, `docs/rig-format.md`). Top-level fields are
`format`, `version`, `source`, `mesh`, `pins`, `solver`, optional `poses`, and `meta`.
`checkReferences` validates duplicate pin IDs, pin `meshVertex` ranges, and stale pose references,
but not names. `serializeRig` writes pins in session order and validates before writing.

A new optional top-level `groups` array can be added without a format-version bump: old rigs omit
it and load with no groups; new rigs without groups can omit it, following the existing `poses`
pattern. Because the user explicitly waived versioning concerns, no migration or version bump is
planned.

### 3.7 Load-time normalization is needed because duplicate names may already exist

If pin names become unique addresses, existing rigs with duplicate or blank names cannot simply be
rejected without making the new feature awkward. The chosen policy is deterministic load-time
disambiguation, with a session warning. This requires a normalization step before schema validation
so the schema can keep enforcing uniqueness.

The existing schema is the single source of truth and `migrateRig` validates after version
migration (`packages/core/src/rig/migrate.ts`). Any normalization must run before
`parseRigDocument`/`migrateRig` validation, or the schema must stop enforcing uniqueness. The plan
chooses the former.

### 3.8 The committed fixture and simple-animation demo are a direct proving ground

`fixtures/ink-gesture.rig.json` has six uniquely named pins:

| ID | Name | Fixed |
| --- | --- | --- |
| `pin-1` | `Torso` | yes |
| `pin-2` | `Chest` | yes |
| `pin-3` | `Right Hand` | no |
| `pin-4` | `Left Hand` | no |
| `pin-5` | `Left Leg` | no |
| `pin-6` | `Right Foot` | no |

`scripts/generate-example-fixtures.mjs` rebuilds the rig through the public core pipeline, and
`packages/core/test/rig/example-fixtures.test.ts` compares the serialized document byte-for-byte
with the committed fixture. Adding groups to the fixture requires updating both the generator and
that test. The posed SVG is unaffected by grouping metadata.

### 3.9 Validation/error conventions are established

The codebase uses typed errors with stable codes per domain: `RigError` family in
`rig/errors.ts`, `PinInsertionError` in `session/pins.ts`, `MeshRebuildError` in `session.ts`,
`SolveError` in `solvers/errors.ts`. The editor already catches and renders failures as status/
warning messages. New name/group errors should follow this pattern rather than generic strings.

### 3.10 Existing test and documentation surfaces that change

- `apps/editor/test/inspector-tabs.spec.ts` currently asserts duplicate pin names are allowed.
- `apps/editor/test/editorHelpers.ts` and many editor specs select pins by `data-testid="pin-pin-N"`;
  pin IDs remain stable, so those tests should not need broad changes.
- `packages/core/test/rig/{example-fixtures,roundtrip,validation}.test.ts` cover rig bytes,
  reference validation, and fixture round-trips.
- `apps/editor/test/{inspector-history,delete-toast,pins,status-details}.spec.ts` cover the Pins
  tab, selection, deletion, and rename behavior.
- Living docs that describe pins, the Pins tab, the rig format, and the simple-animation demo:
  `README.md`, `docs/rig-format.md`, `docs/ui-guidelines.md`, `apps/simple-animation/README.md`,
  possibly `docs/technical-approach.md`, `fixtures/README.md`.

---

## 4. Options considered

| Decision | Options | Choice and reason |
| --- | --- | --- |
| Pin address identity | Existing name as address; separate key + display name; keep `pin-N` only | **Existing name as address.** Directly matches "name individual points … user addressable IDs"; lowest schema/UI complexity. Stable internal `pin-N` IDs remain for poses, mesh references, tests, and history. |
| Group membership | Many-to-many; one group per pin | **Many-to-many.** Groups are named sets of pin references; pins may appear in several groups. |
| Shared pins on destructive group delete | Delete all members; delete only exclusive members | **Delete all members.** Chosen explicitly by the user; the dialog warns that shared pins are removed from other groups too. |
| Group address | Group name; name + internal ID | **Group name as address.** Internal `group-N` IDs exist for serialization/reference, but public lookup is by name. |
| Duplicate names on load | Reject; auto-disambiguate; keep duplicates with a warning | **Auto-disambiguate deterministically on load.** The editor blocks manual collisions. |
| Group movement API | Lookup only; lookup + movement; lookup + view conveniences | **Lookup + movement in core.** Add `translateGroup`; no new view-package API. |
| Translation baseline | Rest-relative; current-relative; both | **Rest-relative.** Avoids frame-to-frame drift and matches the existing animation loop's `rest + offset` model. |
| Editor placement | Pins-tab section; new tab; canvas-only | **Groups section in the Pins tab.** Keeps related pin work together and avoids adding a third tab. |
| Group row interaction | Select member pins; separate group selection; both | **Select member pins.** Per-row actions handle rename/membership/delete without a separate group-selection state. |
| Delete group UX | Dialog group-only vs group+points; group-only always; remember last choice | **Dialog with both options.** Destructive choice is explicit and shows the member count. |
| Rig versioning | Bump version/migrate; additive current version | **Additive current v2 field, no bump.** User explicitly waived versioning for this development-stage feature. |

---

## 5. Decisions agreed with the user (2026-10-23)

1. **Pin name is the programmatic address.** Internal pin IDs remain unchanged.
2. **Group name is the programmatic address.** Internal group IDs remain a serialized detail.
3. **Names are trimmed, non-empty, and unique, compared exactly and case-sensitively.**
4. **Loaded duplicate/blank names are auto-disambiguated deterministically** (`Name 2`, …) with a
   warning; **manual rename collisions are blocked in the editor**.
5. **Groups are many-to-many named sets of pins.** Empty groups are allowed.
6. **Clicking a group row selects its member pins.** Group management uses per-row actions.
7. **Deleting a group offers "group only" or "group and all member points".** The destructive
   choice deletes shared members too.
8. **Runtime API is lookup + group movement.** `translateGroup(name, dx, dy)` is **rest-relative**
   and skips fixed pins.
9. **Group management lives in a Groups section of the existing Pins tab.**
10. **Groups are persisted as an optional top-level `groups` field in the current rig format.**
    No version bump and no migration table entry.
11. **The example fixture and simple-animation demo are updated** to prove editor-defined groups
    and group translation end to end.

---

## 6. Assumptions

- A pin name is user-facing text and may contain spaces. Exact/case-sensitive uniqueness is
  sufficient; no slug normalization is introduced.
- Group membership is an unordered set. The serialized `pinIds` order may preserve insertion order
  for determinism, but consumers should not rely on membership order.
- "Delete points in a group" means delete the pin records themselves, including their mesh
  constraints, exactly as the existing Delete Pin action does.
- When a pin is deleted through the normal pin deletion path, it is removed from all groups and
  those groups remain (possibly empty). This is more predictable than silently deleting groups.
- The existing `poses` feature stays untouched. Poses reference pin IDs, not names.
- No external consumer depends on the current "duplicate pin names allowed" behavior; the repo is
  private and the existing test is the only explicit assertion.
- Changing the committed example rig bytes is acceptable when the generator and tests are updated
  consistently.

---

## 7. Unknowns and risks

| Risk / unknown | Mitigation / note |
| --- | --- |
| Name collisions during loaded-rig normalization could surprise users. | Emit a `rig-names-disambiguated` warning with the original and final names; document the rule. |
| Adding a second address (name) alongside internal IDs could create API ambiguity if methods accept either. | Keep internal-ID mutators unchanged (`setPinPosition`, `updatePin`, `deletePin`) and add explicit name-based lookup/group helpers instead of accepting both in one parameter. |
| Renaming a pin changes the programmatic address and can break external animation code. | Document that names are addresses and that renames are API-breaking; the editor blocks collisions but still permits renames. |
| Destructive group deletion can remove pins shared with other groups. | The dialog explicitly states the count and that shared pins are removed from other groups; the operation is one undo step. |
| Load-time normalization must run before Zod validation without weakening the schema. | Add a dedicated normalization helper and call it in the load/migrate path before `parseRigDocument`; keep the schema as the final authority. |
| Existing tests encode the old duplicate-name rule. | Update `apps/editor/test/inspector-tabs.spec.ts` and add collision coverage. |
| Fixture byte comparisons will fail when groups are added. | Update `scripts/generate-example-fixtures.mjs`, `packages/core/test/rig/example-fixtures.test.ts`, and regenerate the rig; document the new group entries. |
| Group translation and existing pin-set changes must interact correctly with warm starts and prepared ARAP systems. | Implement `translateGroup` through the existing bulk `setPins` update path so solve invalidation, posedness changes, and warm-start clearing stay consistent. |

---

## 8. Open questions

None blocking. The remaining implementation choices are covered by the contract in
[`plan.md`](plan.md); any change to that contract should be raised before implementation.
