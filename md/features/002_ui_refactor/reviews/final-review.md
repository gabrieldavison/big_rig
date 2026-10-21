# Final review — `002_ui_refactor`

Review date: 2026-10-20  
Reviewer: independent `reviewer` subagent (read-only), plus orchestrator verification  
Scope: final working tree for the editor UI refactor, against `plan.md` and tasks 01–16.

## Verdict

Accepted for the approved scope. No high-severity correctness or accessibility finding remains.
Two high-severity keyboard defects found in the first review were fixed and independently
re-verified. The remaining findings are low severity and non-blocking.

No commits were created.

## What was verified

- The change stays inside `apps/editor` plus the permitted documentation updates.
  `packages/core`, `apps/runtime-example`, `fixtures/`, package files, and Playwright config are
  unchanged. `docs/rig-format.md` has one UI-reference correction (status bar → Details).
- Delete-toast guard: `deletePin`/`deleteSelectedPin` return `{ id, name, revision }` after the
  deletion's own preview flush; the toast is valid only while `rig.revision` and the
  `ImportedArtwork` identity both match. Posed deletion, later edits, selection, undo/redo, and
  import/load replacement all dismiss it; toolbar Undo remains.
- Dialog focus trap, initial focus (`dirty-save`, `mismatch-cancel`), focus restoration,
  `.app-shell` inertness, and Escape consumption.
- Popover Escape/outside dismissal and focus return, including Escape on Details not clearing the
  pin selection.
- Numeric strength/X-Y: one history entry per commit, Escape revert, invalid/non-finite revert,
  store-authoritative values without UI-invented clamping/warnings, fixed-pin disabling, and
  drag/nudge synchronization.
- Tabs remain mounted (inactive `hidden`), add-pin-only tab switching, warnings badge focus and
  dismissal focus handoff, inspector collapse state/focus/scroll preservation.
- File flows: import (input, empty state, drag/drop), load paired/embedded, mismatch/invalid
  preservation, direct Save Rig plus save-options/Embed source, export, dirty prompt.
- Test integrity: assertions were strengthened rather than removed; fixture counts
  (1377 vertices / 2154 triangles) and byte-identical posed export remain asserted. Only the
  gated evidence suite is skipped in ordinary runs.

## Findings and resolutions

| # | Severity | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | High | Arrow/Home/End on the inspector tabs also reached the app-level arrow nudge, silently moving and dirtying the selected pin. | **Fixed.** `TabBar` now stops propagation for handled tab-navigation keys only. Regression test asserts the tab switches while position, path data, dirty state, selection, and history stay unchanged. Re-verified live. |
| 2 | High | With 2+ pins, pin-row Tab/Shift+Tab wrapped and trapped focus in the list; the pin editor was unreachable by Tab (WCAG 2.1.2). | **Fixed.** Cycling now stops at the list ends and native Tab leaves the list. Regressions cover interior cycling, both endpoint releases, and the single-pin case. Re-verified live. |
| 3 | Medium | Docs claimed native Tab reached inspector fields while the wrap prevented it. | **Fixed** by the behavior change and updated README/UI-guidelines wording. |
| 4 | Low–medium | Plan §5.1.5 ("a successful import selects the Pins tab") diverged from task 07's add-only switch and was unrecorded. | **Fixed.** A successful import now selects Pins, with a regression test; the plan/task divergence is recorded in the task notes. |
| 5 | Low | `ArrowUp`/`ArrowDown` on a focused tab still reach the global pin-nudge shortcut (they are not tab-navigation keys). | Open by design; matches the documented "Arrows nudge" global shortcut. Non-blocking. |
| 6 | Low | `Dialog` inert bookkeeping is not nest-safe if two dialogs were ever mounted together. | Unreachable today (dialogs are mutually exclusive). Defensive only. |
| 7 | Low | Toast Undo re-checks render-time guard booleans rather than live store state. | All real edit paths re-render before a click; render/effect guards cover them. Hardening only. |
| 8 | Low | `DocumentPanel` mesh/solver drafts resync on store changes without a focus guard, unlike pin fields. | Benign today because options only change on commit. Non-blocking. |
| 9 | Low | Popover outside-press closes and re-focuses its trigger while the click also reaches the canvas. | Cosmetic for the current surfaces; non-blocking. |

## Automated evidence

| Command | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npm test` | pass — 34 files, 288 tests |
| `npm run test:e2e:editor` | pass — 76 passed, 2 skipped (78 collected; evidence suite needs `UI_WRITE_EVIDENCE=1`) |
| `npm run test:e2e` | pass — 83 passed, 2 skipped (85 collected; runtime example 7/7 passed) |
| `npm run build` | pass (pre-existing >500 kB chunk warning only) |
| `UI_WRITE_EVIDENCE=1 npx playwright test apps/editor/test/ui-evidence.spec.ts` | pass — 12 non-zero screenshots under `reviews/assets/after-*.png` |

Field preservation: `example-fixtures.spec.ts` passes the committed rig pose and byte-identical
`ink-gesture.posed.svg` export assertions. No changes under `packages/core`, the runtime example,
or `fixtures/`.

## Unverified items

- No human live visual review, cross-browser pass, screen-reader session, or formal WCAG
  certification was performed. Evidence is headless Chromium, measured geometry, keyboard
  automation, and contrast spot checks.
- Screenshots are review evidence, not pixel-regression gates.
- Widths below 1024px are unsupported and documented as such.
