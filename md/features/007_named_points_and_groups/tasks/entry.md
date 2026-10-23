# Tasks: big_rig — Named points and named point groups

**Feature:** `007_named_points_and_groups`
**Status:** Implemented (2026-10-23). All tasks 00–11 are complete; see the progress
log below.
**Contract:** [../investigation.md](../investigation.md), [../plan.md](../plan.md)
**Versioning:** additive `groups` field in the current v2 rig format; no version bump
or migration entry (approved in the plan).

---

## Scope of this backlog

**In scope**

- Make a pin's existing `name` its programmatic address: trimmed, non-empty, unique
  (exact, case-sensitive), with typed errors and deterministic load-time
  normalization.
- Add named many-to-many groups of pins to core types, sessions, snapshots, the rig
  schema, serializer, loader, and migration validation.
- Add `pinByName`, `getGroup`, `pinsInGroup`, `createGroup`, `renameGroup`,
  `addPinsToGroup`, `removePinsFromGroup`, `deleteGroup`, and rest-relative
  `translateGroup`.
- Add the Groups section to the editor Pins tab, including create/rename/delete
  dialogs, membership actions, selection, and group-aware undo toast.
- Update the example fixture, fixture generator/test, simple-animation demo, and
  living docs.
- Add core, editor store, and Playwright coverage.
- **Prerequisite (task 00):** remove the stale `runtime-example`/`animation-demo`
  workspace, Playwright, lockfile, and living-doc references left after those legacy
  demos were deleted. This is repository hygiene, not named-group behavior.

**Out of scope, do not start:** rig-format version bump/migration, nested groups,
group transforms/anchors/weights, group-level solver constraints, a separate group
selection state or inspector tab, new `@big-rig/view` APIs, timeline/keyframe changes,
solver/export geometry changes, historical `md/features/001-006` rewrites, or a formal
accessibility audit.

---

## Decisions taken for this backlog

| # | Decision | Source |
|---|---|---|
| D1 | **A pin name is the programmatic address.** Internal `pin-N` IDs remain stable for poses, mesh vertices, history, and editor selectors. | Plan §3.1, §3.3 |
| D2 | **A group name is the programmatic address.** Internal `group-N` IDs are a serialized detail. | Plan §3.1, §3.3 |
| D3 | Names are trimmed, non-empty, and unique per namespace, exact and case-sensitive. Pin and group namespaces are separate. | Plan §3.2 |
| D4 | Loaded duplicate/blank names are auto-disambiguated deterministically (`Name 2`, `Pin N`) with one `rig-names-disambiguated` warning; manual editor collisions are blocked. | Plan §3.2 |
| D5 | Groups are many-to-many named sets; empty groups are allowed. | Plan §3.1, §3.3 |
| D6 | Clicking a group row selects its member pins; group management uses per-row actions. No separate group-selection state. | Plan §3.5–§3.6 |
| D7 | Deleting a group offers **group only** or **group and all member points**; destructive deletion removes shared members from other groups too. | Plan §3.3, §3.6 |
| D8 | Runtime API is lookup + movement. `translateGroup` is rest-relative, skips fixed pins, and uses the bulk `setPins` path. | Plan §3.3, §3.7 |
| D9 | Group management lives in a Groups section of the existing Pins tab. | Plan §3.6 |
| D10 | Groups persist as an optional top-level `groups` field in v2; no version bump or migration entry. | Plan §3.4 |
| D11 | The example fixture and simple-animation demo are updated to prove groups end to end. | Plan §3.7 |
| D12 | The schema/`checkReferences` also enforces **pin-name** uniqueness, not only group names, because names are addresses. | Derived from Plan §3.2 and Investigation §3.7; see assumption A3 |
| D13 | `createSessionFromParsed` **validates** directly supplied names/groups; only the load path normalizes. | Derived from Plan §3.2; see assumption A1 |
| D14 | Generated group IDs follow `group-N`, continuing from the highest loaded `group-N`; loaded custom IDs are preserved. | Same pattern as pins; implementation detail |
| D15 | Blank pin rename keeps the inline field open with an error instead of silently closing. | Plan §3.6 ("exits only on success/cancel"); see assumption A2 |
| D16 | `createGroup` returns `PinGroup | null`; the create dialog pre-validates blank/duplicate names inline and the store remains the authority. | Plan §3.5 signature + §3.6 inline validation |
| D17 | The deleted `runtime-example`/`animation-demo` workspaces and Playwright projects are removed before feature work; full e2e is editor-only. | User decision, 2026-10-23; current repo only contains `apps/editor` and `apps/simple-animation` |

---

## Tasks and dependencies

| # | Task | Depends on | Blocks | Batch |
|---|---|---|---|---|
| [00](00-stale-demo-cleanup.md) | Remove stale runtime-example/animation-demo refs | — | 05, 09, 10, 11 | 0 |
| [01](01-core-data-model.md) | `PinGroup` type + session snapshot plumbing | — | 02, 03, 04 | A |
| [02](02-naming-and-load-normalization.md) | Pin-name rules, typed errors, load/migrate normalization | 01 | 03, 04 | A |
| [03](03-rig-persistence-groups.md) | Rig schema, serialization, load, group reference validation | 01, 02 | 05, 06 | A |
| [04](04-session-group-api.md) | Session group lookup/mutation/deletion/translation | 01, 02 | 05, 06 | A |
| [05](05-example-fixture-and-demo.md) | Fixture groups, fixture test, simple-animation demo | 00, 03, 04 | 09 | B |
| [06](06-editor-store-group-commands.md) | Editor store group commands, rename results, delete result | 04, 05 | 07, 08, 09 | C |
| [07](07-inline-name-field.md) | Reusable inline name field + pin collision UX | 06 | 08, 09 | C |
| [08](08-groups-panel-ui.md) | Groups section, create/delete dialogs, group toast | 07 | 09 | C |
| [09](09-playwright-group-coverage.md) | Playwright groups suite + revised pin-name specs | 00, 05, 08 | 10, 11 | D |
| [10](10-living-docs.md) | README, rig format, UI, technical docs | 00, 09 | 11 | E |
| [11](11-final-integration-gate.md) | Full validation, fixture idempotence, review record | 00–10 | — | F |

Task 00 is a prerequisite cleanup and does not touch feature behavior. Tasks 01–04 are
strictly ordered. Tasks 05–08 are ordered because the editor tests use the regenerated
fixture and the group UI depends on the shared name field.

---

## Batches and exit checks

Work one task at a time. Do not start a task until its dependencies are green and its
progress entry is in this file.

### Batch 0 — prerequisite cleanup (00)

```bash
npm install --package-lock-only
npm run typecheck
npm run build
npm test
npx playwright test --project=editor --list
```

- Root build succeeds without the deleted workspaces.
- Playwright lists only the editor project.
- Lockfile/docs no longer reference the deleted apps.
- No dependency versions or source behavior changed.

### Batch A — core (01 → 02 → 03 → 04)

```bash
npm run typecheck --workspace @big-rig/core
npx vitest run packages/core/test
npm test
```

- Core typecheck and the full core suite are green.
- The committed fixture remains byte-identical through tasks 01–04; group persistence
  is optional and the fixture is regenerated only in task 05.
- Expected deliberate changes: name conflicts now throw, duplicate/blank rig names
  normalize on load, and `deletePin` cleans group membership.
- Do **not** add temporary shims to keep an intermediate tree green; the tasks are
  ordered so each should typecheck.

### Batch B — fixture and demo (05)

```bash
npm run build
node scripts/generate-example-fixtures.mjs
node scripts/generate-example-fixtures.mjs
npx vitest run packages/core/test/rig/example-fixtures.test.ts
npm run typecheck
npm run build
```

- Two generator runs are byte-identical.
- `git diff --exit-code fixtures/ink-gesture.posed.svg` is empty.
- The rig diff is the intentional `groups` addition.
- Fixture test, typecheck, and build pass.

### Batch C — editor state and UI (06 → 07 → 08)

```bash
npm run typecheck
npm test
npm run build
```

- Store group tests, typecheck, unit tests, and editor build pass.
- Playwright is intentionally **not** green yet: task 07 changes blank-name behavior
  and task 08 adds the Groups UI, while `inspector-tabs.spec.ts` still asserts the old
  duplicate/blank rules. Task 09 updates those specs deliberately.
- Do not weaken or delete the old assertions early.

### Batch D — browser (09)

```bash
npm run build
npx playwright test --project=editor apps/editor/test/groups.spec.ts
npm run test:e2e:editor
npm run typecheck
npm test
npm run build
```

- The new groups spec, updated inspector specs, and the full editor project are green.
- Report pass/skip counts and the slowest spec.
- If port `24780` is held by a stale server, use an isolated config/env and say so.

### Batch E — docs (10)

```bash
rg -n "groups|pinByName|pinsInGroup|translateGroup|rig-names-disambiguated" README.md docs fixtures/README.md apps/simple-animation/README.md
rg -n "duplicate names|allows duplicate|human-readable label" README.md docs fixtures/README.md apps/simple-animation/README.md
git status --porcelain md/features/001_initial_implementation md/features/002_ui_refactor md/features/003_cage_and_interactive_arap md/features/004_localised_pin_influence md/features/005_render_api md/features/006_remove_mls
```

- Current docs no longer claim duplicate pin names are allowed or that `name` is only a
  display label.
- All changed relative links resolve.
- No historical feature docs changed.

### Batch F — final gate (11)

```bash
rm -rf packages/core/dist packages/view/dist
npm run build
npm run typecheck
npm test
npm run test:e2e
npm run bench
```

- All commands green.
- Fixture regeneration is idempotent and the posed SVG diff is empty.
- No dependency changes, no historical-doc edits, no compatibility shims, no commits.
- The independent review has no unresolved high/medium findings.

---

## Execution rules

1. **Read the task in full** plus the plan/investigation sections it cites before
   editing.
2. **One writer at a time.** The tasks are sequenced; do not run two implementation
   workers concurrently or let two agents edit the same files.
3. **No compatibility shims.** Do not keep deprecated names, aliases, or fallback
   behavior for the old duplicate-name rule. This is a development-stage breaking
   change approved by the user.
4. **Do not hand-edit generated artifacts.** `fixtures/ink-gesture.rig.json` and
   `fixtures/ink-gesture.posed.svg` come from
   `scripts/generate-example-fixtures.mjs`.
5. **Keep internal IDs stable.** Poses, mesh references, history, and existing editor
   selectors continue to use `pin-N`; group membership stores pin IDs, not names.
6. **Validate before mutating.** No partial group/pin state on a name/reference error.
7. **One history entry per editor group mutation.** Destructive group deletion and pin
   deletion each capture one session snapshot.
8. **Do not change solver semantics.** `translateGroup` is ordinary pin movement;
   groups are never solver input.
9. **Do not touch `md/features/001-006`** or their assets. Historical records stay as
   written.
10. **No commits.** Leave the working tree dirty unless the user asks for a commit.
11. **e2e environment caveat.** After task 00, Playwright has only the editor project
    and server. It reuses a running editor server (`reuseExistingServer: !CI`) on port
    `24780` (`BIG_RIG_EDITOR_PORT`). `simple-animation` runs manually on port `4783`
    and has no Playwright project. If a sibling checkout or stale editor server holds
    the port, use an isolated port and say so in the handoff.
12. **Stop and report** on any stop condition instead of working around it. Report
    **Summary / Relevant files / Changes / Validation / Risks / uncertainties** only,
    with measured numbers where the task asks.
13. **Append one progress line** to the log below when a task completes.

---

## Assumptions

| # | Assumption | Status / where to resolve |
|---|---|---|
| A1 | `createSessionFromParsed` validates directly supplied names/groups instead of silently normalizing them; only `loadRig`/`migrateRig` normalize. | Derived from Plan §3.2. If the user prefers normalization for direct callers, change task 02/04 before implementation. |
| A2 | Blank pin rename keeps the field open with an inline error (rather than closing), so the old `inspector-tabs.spec.ts` blank assertion is intentionally updated in task 09. | Derived from Plan §3.6 ("exits only on success/cancel"). Recorded in task 07/09. |
| A3 | The schema rejects duplicate **pin** names as well as group names. | Plan §3.2 + Investigation §3.7 say the schema keeps enforcing uniqueness. Task 03. |
| A4 | The create dialog pre-validates duplicate/blank group names; the store's `createGroup` returns `null` on failure and sets a status message. | Plan §3.5 signature + §3.6 inline validation. Task 08. |
| A5 | Replacing the example fixture bytes is acceptable; the posed SVG must remain byte-identical. | Plan §3.7/§6.4, approved. Task 05 asserts. |
| A6 | Group selection uses `store.selectPins(group.pinIds)` + `notify`; no group-selection state is added. | Plan §3.5–§3.6, D6. |
| A7 | `simple-animation` has no Playwright project; it is validated by typecheck/build and an optional manual browser check. | After task 00, `playwright.config.ts` has only the editor project. Tasks 00/05/11. |
| A8 | `translateGroup` skips fixed pins silently (no `pin-fixed` warning). | Plan §3.3/§3.7. Task 04. |
| A9 | Group IDs continue from the highest loaded `group-N`; custom loaded IDs are preserved. | Same deterministic pattern as pin IDs. Task 04. |
| A10 | The existing README's "v1" wording, if touched by the groups edit, is corrected to v2; unrelated README wording is not rewritten. | Pre-existing inconsistency noted in investigation; task 10 limit. |
| A11 | Plan §6.5's runtime/animation e2e projects no longer exist; task 00 removes their stale references and the final e2e gate is editor-only. | User decision, 2026-10-23; verified `apps/` contains only editor and simple-animation. |

**No unresolved contract questions.** The remaining implementation choices are covered
by the tasks. If implementation contradicts a plan decision, stop and report rather
than re-deciding in code.

---

## Progress log

Workers append one short entry per completed task: task number, date, validation
result, deviations.

- 00 — 2026-10-23 — stale runtime-example/animation-demo refs removed; `npm run build` (core→view→editor→simple-animation), typecheck, 415 unit tests, editor-only Playwright list green. No dependency version changes.
- 01 — 2026-10-23 — `PinGroup` + optional `RigState.groups`, immutable snapshot/session plumbing; core typecheck, 6 new group plumbing tests, 374 core tests green. No deviations.
- 02 — 2026-10-23 — typed name errors, pin-name enforcement, `normalizeName`/`normalizeRigNames`, migrate/load normalization + one `rig-names-disambiguated` warning; core typecheck, 19 new name tests, 393 core / 440 full unit tests green. No deviations.
- 03 — 2026-10-23 — `rigGroupSchema`/optional `groups`, tightened pin-name schema, reference/name validation, deterministic serialization, group load mapping; 17 new persistence tests, 410 core / 457 full tests green; committed fixture bytes unchanged.
- 04 — 2026-10-23 — session group lookup/mutation/deletion/`translateGroup` (rest-relative via `setPins`), deletePin membership cleanup, initial-group validation; 32 group API tests, 436 core / 483 full tests green; fixture bytes unchanged.
- 05 — 2026-10-23 — fixture regenerated with `Hands`/`Lower Body` (group-1/2, pin-3…6), fixture test updated, simple-animation uses `translateGroup`, READMEs updated; rig 197,274 bytes, posed SVG 39,339 bytes and byte-identical; generator idempotent; fixture test + typecheck green. Manual browser check not run.
- 06 — 2026-10-23 — editor store group commands + typed rename results + group delete result; 12 new store tests (20 in editorState), 495 full unit tests, typecheck/build green; destructive delete and pin-deletion membership cleanup each undo in one step. Playwright intentionally not run.
- 07 — 2026-10-23 — reusable `InlineNameInput` with inline pin-name errors; Enter/blur commit only on success, Escape cancels; existing pin test ids/F2 preserved. Typecheck, 495 unit tests, build green.
- 08 — 2026-10-23 — Groups section in Pins tab, create/delete dialogs, inline group rename, group-aware delete toast, styles; all specified test ids present. Typecheck, 495 unit tests, build green; manual browser smoke not run.
- 09 — 2026-10-23 — new `groups.spec.ts` (9 tests), updated inspector-tabs duplicate/blank inline-error tests and inspector-history blank branch; editor e2e 97 passed / 2 skipped (99), slowest `delete-toast.spec.ts` ~9.4s; typecheck/495 unit tests/build green. Deviation: group row hook is `group-1` (task-09 ids) rather than task-08's literal `group-group-1`; both task docs conflict and task-09 wins.
- 10 — 2026-10-23 — README, rig-format, UI guidelines, and technical approach updated for names/groups/normalization/API/UI; fixture and simple-animation READMEs verified. Link check clean; residue greps clean; historical 001–006 untouched. Docs only.
- 11 — 2026-10-23 — final gate: clean build (core→view→editor→simple-animation), typecheck, 496 unit tests, 12 bench tests, editor e2e 97 passed / 2 skipped (31.9s; slowest `delete-toast.spec.ts` ~9.4s). Fixture generator idempotent; rig 197,274 bytes, posed SVG 39,339 bytes byte-identical; rig diff is only the `groups` block. Independent review found no high/medium findings; one low-severity prototype-key hazard in `translateGroup` was fixed with a null-prototype record plus a regression test, and all gates re-ran green. No dependency changes, no historical-doc edits, no commits.

---

## First task

Start with [00 — Remove stale runtime-example / animation-demo references](00-stale-demo-cleanup.md).
It is a prerequisite cleanup: after it, `npm run build` and editor-only Playwright are
runnable. Then continue with
[01 — Core `PinGroup` type and snapshot plumbing](01-core-data-model.md), which is
self-contained and must leave existing pin/session behavior unchanged apart from
carrying an optional group list through snapshots.
