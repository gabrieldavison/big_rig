# 16 — Final verification, accessibility pass, and independent review

Batch F (Verification) · Depends on: 15 · Blocks: —

## Goal

Prove the refactor is complete and did not regress behavior. Run the full suite, perform the
manual keyboard/accessibility/visual pass, verify fixture/export/rig output is unchanged, obtain an
independent review, and record the final acceptance evidence.

## Read first

- [entry.md](entry.md) — all global contracts, decisions, and progress notes.
- [plan.md](../plan.md) §7 (validation strategy), §8 (risks), §9 (open points), §10
  (definition of done).
- [investigation.md](../investigation.md) §3–§5 (baseline/audit).
- Task 14/15 evidence and the final `docs/ui-guidelines.md` / README.
- `md/features/001_initial_implementation/acceptance.md` for the reporting style (not as a
  contract for this feature).

## Confirmed context

- The editor test suite started at 33 tests; tasks add coverage. Record the final count.
- The committed fixture pair is `fixtures/ink-gesture.svg` + `fixtures/ink-gesture.rig.json`;
  `example-fixtures.spec.ts` asserts the saved pose and byte-identical export against
  `fixtures/ink-gesture.posed.svg`.
- The repository has a git worktree. Do not commit. Use `git status`/`git diff --stat` as
  evidence only.
- Formal WCAG certification and a screen-reader session were not part of scope.

## Contract

1. **Automated verification** (from the repository root):
   ```bash
   npm run typecheck
   npm test
   npm run test:e2e:editor
   npm run test:e2e        # confirms the runtime example is unaffected
   npm run build
   ```
   Record exact pass/fail counts and the final test inventory. If any command fails, stop and
   report; do not waive it.
2. **Fixture/export/rig preservation:**
   - Confirm `example-fixtures.spec.ts` passes (committed rig pose + byte-identical export).
   - Confirm no changes under `packages/core`, `apps/runtime-example`, `fixtures/`, or
     `docs/rig-format.md`/`docs/technical-approach.md` (git diff). If a doc correction was made
     in task 15, list it explicitly.
   - Confirm no rig/export schema or naming changes.
3. **Manual keyboard pass** (use the built app/dev server; record steps/results):
   - Import via empty-state Open SVG and via drag-and-drop.
   - Add two pins with sticky Add Pin; select from canvas and list.
   - Rename via double-click, Rename action, and F2; Enter/blur/Escape/empty-name behavior.
   - Lock/unlock with L and the checkbox; strength slider + numeric; X/Y position; nudge
     arrows/Shift+arrows; fixed pin cannot move.
   - Delete via button and Delete/Backspace; toast Undo/Dismiss; another edit dismisses; toolbar
     Undo remains correct.
   - Pins/Document tabs with mouse and arrows; warnings badge opens/focuses; Details opens/closes
     with focus return; save-options opens/toggles/Escape; Help opens/closes with focus return.
   - Dialogs: unsaved changes and source mismatch — initial focus, Tab containment, Escape,
     focus restoration, inert background.
   - Every interactive control has visible focus; no keyboard trap outside modals.
4. **Visual/accessibility spot checks:**
   - Confirm hover/pressed/focus/disabled/selected states; no colour-only meaning.
   - Confirm 1440×900 and 1024×768 screenshots exist and match the approved direction.
   - Confirm no document-level horizontal overflow at 1024×768.
   - Confirm reduced-motion mode.
   - Record contrast ratios for body/secondary text, accent button, warnings, danger, and
     borders; flag any pair below 4.5:1 (normal text) or 3:1 (large/UI).
   - Confirm no console errors during the manual pass.
   - State clearly that formal WCAG certification and a screen-reader session were not performed.
5. **Independent review:**
   - Run a `reviewer` (or human) review of the final diff: correctness, regressions, accessibility,
     test quality, scope creep, and preservation of core/rig/export behavior.
   - Write `md/features/002_ui_refactor/reviews/final-review.md` with findings, severity, and
     resolutions. Include unresolved risks.
   - If the reviewer is an agent, give it the plan and the diff summary; ask for the standard
     five-section report. Do not let it edit production files.
6. **Acceptance record:**
   - Verify every item in `plan.md` §10 and check it off in `entry.md`, or mark it not met with
     the reason. Include the final test counts, commands, screenshot paths, contrast results, and
     review outcome.
   - Update `entry.md` progress boxes and add the final progress note.
7. **No code changes** are expected in this task. Fix only narrowly scoped integration defects
   found by the final checks, rerun the affected checks, and list them. Do not start new features
   or refactors.

## Acceptance criteria

- Typecheck, Vitest, editor E2E, full E2E, and build pass.
- Fixture export/round-trip and core/runtime/fixture boundaries are unchanged.
- Keyboard-only workflow and focus trap/restore pass; no colour-only state; reduced motion works.
- 1024px has no horizontal overflow; screenshots/evidence are present.
- Independent review is recorded with no unresolved high-severity finding.
- `entry.md` and `plan.md` §10 acceptance items are honestly checked.
- No commits were created.

## Out of scope / do not change

- Do not add features, polish beyond the approved contract, or expand tests into new behavior.
- Do not rewrite core/rig/export code to make a check pass.
- Do not waive a failed gate or claim unperformed human/a11y review.
- Do not commit or rewrite history.

## Stop conditions

- Any required command fails → stop and report; do not mark the task complete.
- A fixture/export/rig diff appears → stop; this is a preservation regression.
- A dialog focus trap, delete-toast guard, or 1024px overflow check fails → stop.
- The independent review finds a high-severity correctness/accessibility issue → stop and route
  it to a fix task before acceptance.
- Human visual review is unavailable → record it as unverified and stop for explicit acceptance;
  do not claim it passed.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include final counts, commands, evidence paths, the review outcome,
the plan §10 checklist, and any unverified items.
