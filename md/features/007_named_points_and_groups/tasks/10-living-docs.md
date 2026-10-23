# 10 — Living documentation for names and groups

Batch E · Depends on: 00, 09 · Blocks: 11.

## Goal

Update the living documentation to describe names as programmatic addresses, named
groups, the editor Groups workflow, the optional `groups` rig field, load-time name
normalization, and rest-relative group translation. Historical feature docs stay
untouched.

This task changes documentation only.

---

## Read first

- [../plan.md](../plan.md) §3.1–§3.8 (the implemented contract), §7 (documentation
  table).
- [../investigation.md](../investigation.md) §3.1–§3.10, §7.
- [entry.md](entry.md) decisions D1–D11, A1–A2.
- `README.md` sections `What it is`, `Quick start`, `Editor workflow`,
  `Documentation`, `Known limitations`.
- `docs/rig-format.md` (`pins[]`, `poses[]`, `Example`, `Validation and migration`,
  `Serialization`, `Public API example`, `Versioning policy`).
- `docs/ui-guidelines.md` (`Inspector`, `Keyboard`, `Feedback and recovery`,
  `Accessibility`).
- `docs/technical-approach.md` (`Solvers and the deformation field`,
  `Pin constraints`, `Export structure preservation` if relevant).
- `fixtures/README.md`, `apps/simple-animation/README.md` (already updated by task 05;
  verify consistency).
- The final implementation in `packages/core/src/session`, `packages/core/src/rig`,
  and `apps/editor/src/components`.

---

## Confirmed context

- The rig format remains v2; `groups` is an optional additive field and there is no
  migration entry or version bump.
- Pin names are trimmed, non-empty, exact/case-sensitive unique; internal pin IDs are
  still used by poses, mesh vertices, history, and editor selectors.
- Group names are trimmed, non-empty, exact/case-sensitive unique, separate from pin
  names; group IDs are serialized but lookup is by name.
- Load normalization renames duplicate/blank names deterministically and emits one
  `rig-names-disambiguated` warning.
- The editor Groups section lives in the Pins tab, with New group, Select, Add selected,
  Remove selected, Rename, and Delete actions. Deleting a group offers group-only or
  group-and-all-points; destructive deletion removes shared members from other groups.
- Core API: `pinByName`, `getGroup`, `pinsInGroup`, `createGroup`, `renameGroup`,
  `addPinsToGroup`, `removePinsFromGroup`, `deleteGroup`, `translateGroup`.
- `translateGroup` is rest-relative, skips fixed pins, and uses ordinary bulk pin
  movement, not a group solver constraint.
- The fixture contains `Hands` (`pin-3`, `pin-4`) and `Lower Body` (`pin-5`, `pin-6`).
- The simple-animation demo animates those groups with `translateGroup` and
  `view.render({ mode: 'interactive' })`.

---

## Contract

### 1. `README.md`

- In the editor workflow, add a concise Groups step/section:
  - group rows live in the Pins tab;
  - create from the current selection;
  - click a group to select its member pins;
  - add/remove selected pins, rename inline, delete group-only or with all points;
  - deleting points also removes them from other groups.
- State that pin and group names are addresses used by runtime code, while internal
  IDs remain stable for poses/tests.
- Update the `simple-animation` description to say it translates fixture groups from
  rest rather than manually mapping pin IDs.
- If an edited sentence calls the saved rig "v1", correct it to v2; do not rewrite
  unrelated README content.
- Keep the existing install/commands/quick-start structure.

### 2. `docs/rig-format.md`

- In `### pins[]`, change the `name` description from a display label to:
  - unique within the rig;
  - trimmed, non-empty, exact/case-sensitive;
  - the programmatic address;
  - internal `id` remains the stable reference for poses/mesh.
- Add a `### groups[] (optional)` section after `poses[]` (or in the same field-table
  order used by the serializer):
  - field table for `id`, `name`, `pinIds`;
  - group IDs unique and stable; group names unique and the address;
  - many-to-many membership; empty groups allowed; member order preserved in the file;
  - pin and group namespaces are separate.
- Update the top-level field table to include optional `groups`.
- Add a short example block showing `Hands`/`Lower Body` with the fixture pin IDs. Do
  not paste the full fixture.
- In `Validation and migration`:
  - names are normalized before schema validation;
  - duplicates/blanks become deterministic suffixes/`Pin N`/`Group N` and emit
    `rig-names-disambiguated`;
  - the schema rejects duplicate names/IDs and unknown/duplicate members after
    normalization;
  - old v2 rigs without `groups` load with an empty group list;
  - no version bump, no migration entry.
- In `Serialization`: groups are written only when non-empty, in session order with
  membership order; the serializer rejects inconsistent references and never emits a
  document the loader rejects.
- In `Public API example` → `Core`: add a compact example:
  ```ts
  session.pinByName('Right Hand');
  session.pinsInGroup('Hands');
  session.translateGroup('Hands', dx, dy);
  session.createGroup('Hands', ['Right Hand', 'Left Hand']);
  ```
  Explain that names are exact addresses and `translateGroup` is rest-relative/skips
  fixed pins.
- In `Versioning policy`: state that `groups` is additive in v2 and no migration is
  required.

### 3. `docs/ui-guidelines.md`

- In `Inspector`, document the Groups section:
  - placement below the selected-pin editor in the Pins tab;
  - header count and `New group…`;
  - row name button selects members; count shows `0 pins` explicitly;
  - Add selected / Remove selected disabled rules;
  - inline Rename with conflict/blank errors;
  - Delete opens a dialog with group-only and group-and-points actions;
  - long names ellipsise with a title; the section scrolls with the Pins panel.
- In `Keyboard`, state there is no new group shortcut; F2 remains single-pin rename;
  Escape precedence is Dialog → inline field → pin selection → tool.
- In `Feedback and recovery`, add the group delete toast wording:
  - `Group “Hands” deleted.`
  - `Group “Hands” and 4 points deleted.`
  Explain it uses the same undo/document/revision guard as pin deletion.
- In `Accessibility`, mention the name field error association (`aria-invalid`,
  `role="alert"`), action labels including the group name, and the delete dialog's
  explicit destructive wording.
- Do not claim a formal accessibility audit.

### 4. `docs/technical-approach.md`

- In the pin constraints section (or immediately before/after it), add a short note:
  - pin names are addresses; internal IDs remain the solver/mesh/pose reference;
  - groups are presentation/runtime metadata and are never sent to ARAP;
  - group translation is ordinary rest-relative pin movement through the bulk pin
    path, so prepared-system/warm-start invalidation is identical to `setPins`;
  - fixed pins are skipped;
  - names/groups do not change solver semantics.
- If the export structure section enumerates preserved metadata, mention that
  transformed SVG `groups` are unrelated to rig pin groups (avoid confusion).
- Do not change measured performance numbers or solver descriptions.

### 5. `fixtures/README.md` and `apps/simple-animation/README.md`

- Verify task 05's updates are accurate:
  - groups `Hands`/`Lower Body`, their pin IDs, and member names;
  - rig/posed byte counts;
  - rest-relative translation, fixed-pin skipping, last-call-wins;
  - `view.render({ mode: 'interactive' })`.
- Fix only inconsistencies with the implemented behavior. Do not introduce new claims.

---

## Tests / verification

Documentation has no unit tests. Verify:

1. Every changed relative link resolves. A quick check from the repository root
   (adjust the file list if other living docs changed):

   ```bash
   for f in README.md docs/rig-format.md docs/ui-guidelines.md \
            docs/technical-approach.md fixtures/README.md \
            apps/simple-animation/README.md; do
     grep -oE '\]\([^)#]+' "$f" | sed 's/^](//' | while read -r target; do
       case "$target" in http*|mailto:*|'') continue;; esac
       test -e "$(dirname "$f")/$target" || echo "$f: missing $target"
     done
   done
   ```

2. No historical feature docs changed:

   ```bash
   git status --porcelain md/features/001_initial_implementation md/features/002_ui_refactor md/features/003_cage_and_interactive_arap md/features/004_localised_pin_influence md/features/005_render_api md/features/006_remove_mls
   ```

   Expected: no output.

3. Residue/consistency greps:

   ```bash
   rg -n "groups|pinByName|pinsInGroup|translateGroup|rig-names-disambiguated" README.md docs fixtures/README.md apps/simple-animation/README.md
   rg -n "duplicate names|allows duplicate|human-readable label" README.md docs fixtures/README.md apps/simple-animation/README.md
   ```

   The second grep should return only intentional historical notes, if any; no current
   docs should say duplicate pin names are allowed.

4. Confirm the documented API names and UI test ids match the implementation.

---

## Acceptance criteria

- README describes named points/groups and the Groups editor workflow, and the
  simple-animation description matches `translateGroup`.
- `docs/rig-format.md` documents the optional `groups` field, name rules,
  normalization/warning, validation, serialization, and API examples.
- `docs/ui-guidelines.md` documents the Groups section, row actions, dialogs, inline
  errors, Escape precedence, and toast wording.
- `docs/technical-approach.md` states that names/groups are metadata and group
  translation is ordinary pin movement.
- Fixture and demo READMEs are consistent with the measured bytes and behavior.
- No relative links are broken and no historical feature docs changed.

---

## Out of scope / do not change

- Do not change code, tests, fixtures, or generated artifacts.
- Do not document unimplemented APIs or UI.
- Do not add a formal accessibility audit, performance claims, or version bump.
- Do not rewrite historical `md/features/001-006` records.
- Do not add new dependencies or a documentation build system.

---

## Stop conditions

- Documentation and implementation disagree on an API name, test id, or behavior →
  stop and report the mismatch instead of changing code in this task.
- A documented byte count cannot be verified from the regenerated fixture → stop and
  report the measured value.
- A relative link is broken by a pre-existing unrelated target → report it separately;
  do not delete unrelated content.
- The docs would need to claim a new solver/group behavior that the plan excludes →
  stop and report.

---

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the link-check result and the residue-grep result.
