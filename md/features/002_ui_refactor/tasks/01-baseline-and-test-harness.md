# 01 — Baseline verification and shared E2E helpers

Batch A (Foundations) · Depends on: — · Blocks: 02–16.

## Goal

Freeze the current editor baseline and remove duplicated Playwright helper code so later UI
tasks can migrate selectors in one place. **No production code and no assertion changes.**

## Read first

- [entry.md](entry.md) — global contracts and decisions.
- [plan.md](../plan.md) §7.1–7.2 (validation strategy and coverage), §8 (test-churn risk).
- [investigation.md](../investigation.md) §3.8 (tests and testability).
- All of `apps/editor/test/*.spec.ts`, `apps/editor/e2e/editor.smoke.spec.ts`, and
  `playwright.config.ts`.

## Confirmed context

- Eight editor specs plus one smoke spec contain **33 tests** in total.
- Helpers are copy-pasted: fixture paths/import, console capture, mesh centres, path-data
  comparison, numeric-token deltas, pin drag/add, rig file payloads, and status-number parsing.
- `playwright.config.ts` matches `e2e/**/*.spec.ts` and `test/**/*.spec.ts`; a non-spec helper
  file under `apps/editor/test/` will not be collected as a test.
- The suite currently passes. Do not “fix” tests that look odd; preserve their intent.

## Contract

1. **Record the baseline before editing.**
   - Run from the repository root: `npm run typecheck`, `npm test`, `npm run test:e2e:editor`,
     `npm run build`.
   - Record exact pass/fail counts, the Playwright viewport, Node/npm versions, and the current
     `git status --porcelain`. Put this in the progress note in `entry.md`.
   - If any command already fails, stop and report; do not start the refactor on a red baseline.
2. **Add `apps/editor/test/editorHelpers.ts`** (test-only). Move the genuinely shared helpers
   there with their current behaviour and wait semantics:
   - fixture constants and `fixturePath(name)` for `fixtures/ink-gesture.svg` and local
     `apps/editor/test/fixtures/*`;
   - `captureConsoleErrors(page)`;
   - `importFixture(page)` / `importFile(page, path)` / `expectImported(page)`;
   - `addPinAt(page, point)` and `dragPin(page, testId, dx, dy)`;
   - `meshCenters(page, count)`;
   - `allPathData(page)`, `numericTokens(d)`, `maxTokenDelta(before, after)`;
   - `waitForPose(page, original)` and `waitForRest(page, original)`;
   - `filePayload(name, mimeType, text)`, `saveRig(page)`, `loadRigFiles(page, files)`;
   - `statusText(page, testId)` and `statusNumber(page, testId)`;
   - `setRangeValue(page, testId, value)`.
   Keep helper signatures small; do not add UI actions that conceal assertions. If a helper has
   a variant (for example different “imported” waits), keep the variant explicit as an option or a
   second helper rather than weakening the wait.
3. **Refactor every editor spec** to import these helpers and delete its local duplicate. Keep
   test names, assertions, timeouts, and user interactions unchanged. Do not rename test IDs.
4. **Leave `apps/editor/e2e/editor.smoke.spec.ts`** as-is; it has no duplicated helpers.
5. **No production files change.** `apps/editor/src/**`, `packages/core/**`,
   `apps/runtime-example/**`, `fixtures/**`, `docs/**`, and `README.md` must be untouched.
6. Do not introduce a test runner, page-object framework, or new dependency. Do not add
   fixtures.

## Validation

```bash
npm run typecheck
npm test
npm run test:e2e:editor
npm run build
```

Also verify:

- `grep -R "async function importFixture\|function captureConsoleErrors" apps/editor/test`
  reports definitions only in `editorHelpers.ts` (or justified local variants).
- Every spec still imports from `./editorHelpers` where it uses a shared helper.
- `git diff --stat` shows only `apps/editor/test/**` and the progress note.

## Acceptance criteria

- Baseline is recorded in `entry.md` with exact commands/results.
- Shared helpers live in one test-only module with no behavioural change.
- All 33 editor tests still pass; typecheck and build pass.
- No production code, fixtures, docs, or package files changed.

## Out of scope / do not change

- Do not update selectors for the upcoming UI changes; that happens in each UI task.
- Do not add new tests or delete existing ones.
- Do not alter Playwright config, ports, or web-server commands.
- Do not touch `packages/core`, fixtures, or the runtime example.

## Stop conditions

- The baseline is already failing → stop and report.
- A helper cannot preserve a test's timing (for example a wait that depends on a local status
  value) → keep that helper local, document why, and continue.
- A refactor would change an assertion or skip a test → stop; do not weaken coverage.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the baseline counts and the list of helper exports.
