# 11 — Final integration gate and independent review

Batch F · Depends on: 00–10 · Blocks: —.

## Goal

Run the complete repository validation, verify fixture idempotence and compatibility,
review the full diff for accidental scope/regressions, and record the final result.
Do not add new behavior in this task; only integration fixes discovered by the gate.

---

## Read first

- [../plan.md](../plan.md) §4 (invariants), §6.5 (full validation), §8 (exclusions),
  §9 (risks).
- [entry.md](entry.md) execution rules, assumptions, and progress log.
- Every task handoff from 00–10.
- `package.json`, `playwright.config.ts`, `vitest.config.ts`, `scripts/generate-example-fixtures.mjs`.
- `apps/editor/test/groups.spec.ts` and the updated inspector specs.

---

## Gate contract

### 1. Clean build and typecheck

```bash
rm -rf packages/core/dist packages/view/dist
npm run build
npm run typecheck
```

- Build order is core → view → editor → simple-animation.
- No workspace is skipped; `apps/simple-animation` typechecks against
  `session.translateGroup`.

### 2. Unit and benchmark suites

```bash
npm test
npm run bench
```

- All Vitest unit tests pass.
- Benchmarks still run; grouping metadata must not change solver work. No benchmark
  should fail or change its assertions.

### 3. Full browser suite

```bash
npm run test:e2e
```

- The editor project passes; it includes `groups.spec.ts` and the revised
  `inspector-tabs.spec.ts`. After task 00, `npm run test:e2e` is editor-only.
- Report pass/skip counts and the slowest spec.
- If a reused dev server is stale, use an isolated `BIG_RIG_EDITOR_PORT` and say so.

### 4. Fixture idempotence and geometry stability

```bash
npm run build
node scripts/generate-example-fixtures.mjs
node scripts/generate-example-fixtures.mjs
git diff --exit-code fixtures/ink-gesture.posed.svg
```

- Two generator runs are byte-identical.
- The posed SVG diff is empty (groups must not affect geometry).
- The rig diff contains only the intentional `groups` block/key-order effect from the
  serializer.
- `fixtures/README.md` byte counts match the measured files.

### 5. Compatibility and invariants

Run focused checks/tests (use the task-02/03/04 tests):

- A v2 rig without `groups` loads with an empty group list.
- A v2 rig with duplicate/blank pin or group names loads normalized with one
  `rig-names-disambiguated` warning and re-serializes uniquely.
- `migrateRig` directly returns a schema-valid normalized document.
- `pinByName`/`getGroup`/`pinsInGroup` use exact names.
- `translateGroup` is rest-relative, skips fixed pins, does not accumulate, and rejects
  non-finite deltas.
- `deletePin` removes memberships and keeps empty groups.
- Destructive `deleteGroup` removes shared members from other groups in one snapshot.
- Snapshot/restore and editor undo/redo preserve groups.
- No rig version bump or migration entry was added.

### 6. Diff and residue review

```bash
git status --porcelain
git diff --stat
git diff -- package.json package-lock.json
git status --porcelain md/features/001_initial_implementation md/features/002_ui_refactor md/features/003_cage_and_interactive_arap md/features/004_localised_pin_influence md/features/005_render_api md/features/006_remove_mls
```

Confirm:

- No references to the deleted `runtime-example`/`animation-demo` workspaces, Playwright
  projects, or living-doc links remain (task 00).
- No dependency changes.
- No changes to historical feature docs (`001-006`).
- No hand-edited generated fixture/SVG (regenerate instead).
- No compatibility shims, temporary aliases, or `@ts-expect-error` added to keep the
  tree green.
- No new solver behavior, group transforms, nested groups, group weights, new tabs, or
  new view APIs.
- No unrelated formatting churn.
- No commits were created (leave the working tree dirty).
- `md/features/007_named_points_and_groups/tasks/entry.md` progress log has one line
  per completed task.

### 7. Independent review

Ask an independent reviewer to inspect the final diff for:

- correctness of name normalization and schema/name uniqueness;
- atomicity of group mutation and destructive deletion;
- group membership cleanup on pin deletion;
- snapshot/restore/undo behavior;
- `translateGroup` reuse of `setPins` and fixed-pin/invalidation behavior;
- editor selection cleanup and toast revision guards;
- Playwright specs asserting the new contract rather than weakening old coverage;
- docs matching the implementation.

Fix only narrowly scoped integration issues. Re-run every affected gate after a fix.
Do not re-open approved contract decisions in this task.

---

## Validation record

Append one progress line to the entry log with:

- date;
- build/typecheck result;
- unit test count;
- bench count;
- e2e pass/skip count and slowest spec;
- fixture byte counts and idempotence result;
- posed SVG diff result;
- reviewer findings and fixes;
- confirmation of no dependency/historical-doc/commit changes.

---

## Acceptance criteria

- Clean build, typecheck, unit tests, bench, and full e2e are green.
- Fixture regeneration is deterministic; posed SVG is byte-identical.
- All approved contract invariants are verified by tests.
- No dependency changes, historical-doc edits, compatibility shims, or commits.
- Final diff review has no unresolved high/medium findings.
- The progress log is complete and the feature docs reflect the final state.

---

## Out of scope / do not change

- Do not add new features, group transforms, solver changes, or UI scope.
- Do not change the rig version or add migrations.
- Do not rewrite historical feature docs.
- Do not create commits unless the user explicitly asks.
- Do not weaken tests to make the gate pass; stop and report instead.

---

## Stop conditions

- Any gate is red for a reason that is not a narrow integration fix → stop and report
  the failing command and output.
- The posed SVG changes → stop; group metadata must not alter geometry.
- The fixture is not byte-identical across runs → stop and report the nondeterministic
  field.
- A dependency, historical doc, or generated artifact changed unexpectedly → stop and
  report the diff.
- The independent review finds a contract-level issue → report it to the user rather
  than re-deciding the contract in code.

---

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the exact gate commands/results, test/bench/e2e
counts, fixture hashes/bytes, reviewer findings, and confirmation that no commits were
created.
