# Editor UI refactor — task backlog

Feature: `002_ui_refactor`  
Parent artifacts: [investigation.md](../investigation.md) · [plan.md](../plan.md)  
Status: **backlog ready — implementation not started**

This backlog turns the approved interaction contract in `plan.md` into bounded, ordered
implementation tasks. It does not implement anything and does not change the approved contract.

## Repository facts (confirmed at planning time, 2026-10-20)

- The editor is `apps/editor` (React 19 + Vite). `App.tsx` composes the shell; document state
  lives in `apps/editor/src/state/editorState.ts`; the core engine is `packages/core`.
- The editor Playwright suite is eight spec files under `apps/editor/test/` plus
  `apps/editor/e2e/editor.smoke.spec.ts` — **33 `test(...)` cases**. Playwright runs them in the
  `editor` project against `http://localhost:4780` with the default Desktop Chrome viewport
  (1280×720 unless a test overrides it).
- The suite depends heavily on `data-testid` hooks (roughly 95 distinct IDs). Helpers such as
  fixture import, pin drag, path-data comparison, and mesh-centre lookup are duplicated in
  several specs. Task 01 consolidates them **without changing assertions** so later tasks can
  migrate selectors in one place.
- `rig.revision` is a monotonic render token incremented by `commitRig`, including
  selection-only commits. The approved delete-toast guard reuses it (plus an artwork identity
  check), so selecting a pin after deletion dismisses the toast; toolbar Undo remains.
- Existing commands: `npm run typecheck`, `npm test` (Vitest), `npm run test:e2e:editor`,
  `npm run build`, and `npm run test:e2e` for both apps.
- Baseline screenshots already exist under `reviews/assets/baseline-*.png`.

## Global contracts

These apply to every task. Do not change them without stopping and reporting a contradiction.

1. **Scope is the editor UI only.** Do not change `packages/core`, `apps/runtime-example`,
   `fixtures/`, the rig format, solver defaults, or export output.
2. **Preserve behaviour.** Import (file input and drag-and-drop), sanitization, warnings, load,
   save (paired/embedded), source-hash mismatch, export, history, mesh rebuild, solver changes,
   pin add/drag/lock/nudge/delete/reset, and dirty prompts must keep their current semantics.
3. **No new dependencies.** Icons are inline SVG; popovers, tabs, and toasts use React and native
   DOM APIs. Do not add an icon package, component library, CSS framework, or test library.
4. **Preserve test hooks.** Keep an existing `data-testid` when its control still exists. When a
   control moves into a new component, move the ID with it. Update every affected spec in the
   same task. Intentional removals must be listed in the task.
5. **Every task leaves the repository green:** `npm run typecheck`, `npm test`, and
   `npm run test:e2e:editor`. Run `npm run build` at each batch exit (and in any task that changes
   imports or CSS bundling in a risky way). A task is not complete while a test is failing.
6. **One writing worker at a time.** Do not let two agents edit the same files concurrently.
   Do not create commits, rewrite history, or change the user's git state.
7. **Desktop-first.** 1440px is the primary review size; 1024px is the narrow supported size.
   Do not add a mobile drawer, touch gestures, dark mode, or theme switching.
8. **Accessibility baseline.** Semantic landmarks, visible focus, 24px minimum control targets,
   keyboard operation, semantic tabs/popovers/dialogs/toasts, focus trap and restoration for
   modals, reduced-motion support, and no meaning conveyed by colour alone.
9. **No scope expansion.** Do not add deformation capabilities, animation, keyframes, pin types,
   radius influence, named-pose UI, or design-token extraction across apps.
10. **Plan wins.** If a task description and `plan.md` disagree, stop and report rather than
    silently choosing one.

## Task index

| # | Task | Batch | Depends on | Status |
| --- | --- | --- | --- | --- |
| [01](01-baseline-and-test-harness.md) | Baseline verification and shared E2E helpers | A — Foundations | — | Planned |
| [02](02-design-tokens-and-controls.md) | Design tokens and base control styles | A — Foundations | 01 | Planned |
| [03](03-shared-ui-primitives.md) | Shared primitives: icons, popover, tabs, toast, dialog focus | A — Foundations | 02 | Planned |
| [04](04-document-first-shell.md) | Document-first shell: header, tool rail, canvas toolbar | B — Shell | 03 | Planned |
| [05](05-compact-status-and-details.md) | Compact status bar and Details popover | B — Shell | 04 | Planned |
| [06](06-save-options-popover.md) | Save options popover and Embed source | B — Shell | 03, 04 | Planned |
| [07](07-inspector-tabs-and-pin-list.md) | Inspector tabs, pin list, inline rename | C — Inspector | 03, 05 | Planned |
| [08](08-selected-pin-editor.md) | Selected-pin editor: strength numeric, X/Y position | C — Inspector | 07 | Planned |
| [09](09-document-panel.md) | Document tab: artwork, mesh, solver, warnings | C — Inspector | 07, 08 | Planned |
| [10](10-tool-mode-and-keyboard.md) | Tool-mode signalling, Escape/Tab/F2, shortcut help | D — Interaction | 04, 08 | Planned |
| [11](11-empty-busy-and-drag-states.md) | Empty/loading/error/busy states and drag readout | D — Interaction | 04, 09 | Planned |
| [12](12-delete-undo-toast.md) | Delete undo toast with revision guard | D — Interaction | 03, 08, 10 | Planned |
| [13](13-warnings-badge.md) | Warnings badge and Document-tab focus | D — Interaction | 05, 09 | Planned |
| [14](14-responsive-and-state-polish.md) | 1180/1024 layout, inspector collapse, state polish, screenshots | E — Responsive | 10–13 | Planned |
| [15](15-documentation.md) | Rewrite UI guidelines and update README | F — Documentation | 14 | Planned |
| [16](16-final-verification.md) | Full verification, manual accessibility pass, independent review | F — Verification | 15 | Planned |

## Dependency graph

```text
layer 1   01
layer 2   02
layer 3   03
layer 4   04
layer 5   05 ∥ 06
layer 6   07
layer 7   08
layer 8   09
layer 9   10 ∥ 11 ∥ 13
layer 10  12
layer 11  14
layer 12  15
layer 13  16
```

Reading the graph: `05` and `06` can run in either order after `04`; `10` can run after `08`;
`11` and `13` can run after `09`; `12` needs `10` for the keyboard delete path. Tasks 14–16 are
strictly sequential. Parallel markers are advisory only: do not let two writing agents edit the
same files concurrently.

## Suggested batches and exit checks

| Batch | Tasks | Exit check |
| --- | --- | --- |
| A — Foundations | 01 → 02 → 03 | Baseline is recorded; the editor still passes all 33 existing tests; the new token layer and primitives compile; the upgraded dialogs have focus-trap/restore coverage. |
| B — Shell (Gate A) | 04 → 05 → 06 | The editor uses the document-first shell with no fake title bar or bevel buttons; header, tool rail, canvas toolbar, compact status bar, Details popover, and save-options popover work; all file/import/export/embed flows still pass. |
| C — Inspector (Gate B) | 07 → 08 → 09 | `Pins` / `Document` tabs are keyboard-operable; pin list selection and inline rename work; strength numeric, X/Y position, fixed state, and delete work; mesh/solver/warnings live in the Document tab; existing pin/history/save-load tests pass. |
| D — Interaction (Gate C) | 10 → 11 → 12 → 13 | Sticky Add Pin, Escape/Tab/F2, shortcut help, actionable empty/error states, drag readout, delete undo toast, and warnings badge are covered; no undo toast race. |
| E — Responsive (Gate D) | 14 | 1440px and 1024px layouts are checked; no horizontal overflow at 1024px; inspector collapse works; before/after screenshots are captured; keyboard/focus/contrast/reduced-motion checks recorded. |
| F — Documentation and verification (Gate E) | 15 → 16 | `docs/ui-guidelines.md` and README match the implementation; typecheck, unit, editor E2E, build, and (optionally) full E2E pass; fixture export/round-trip unchanged; independent review recorded. |

Each batch exit check is a hard gate. Report and stop rather than bypassing a failure.

## Execution rules

- Read this entry, the task's **Read first** list, and the relevant `plan.md` sections before
  editing. Verify current code reality; do not trust an old selector or assumption.
- Implement one task per worker session. Do not pull later tasks forward. A worker may fix a
  narrowly scoped integration issue discovered by its own tests, but must not expand scope.
- Update tests and implementation in the same task. Keep `data-testid`s stable unless the task
  explicitly removes a control.
- Run the task's validation from the repository root. Record the exact commands and results in a
  progress note here after the task passes.
- Do not edit `investigation.md` or `plan.md`. This backlog is the execution contract.
- Do not commit, initialize git, or rewrite history.
- Review gates (tasks 14–16) produce evidence and stop for an orchestrator/human decision. They
  must not waive a failed check.
- Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
  **Risks / uncertainties**.

## Decisions taken during task breakdown

These are implementation-level decisions for open points in `plan.md` §9. They do not change the
agreed interaction contract. Treat them as instructions, but stop if one turns out to conflict
with the plan. D10 (revision guard) and D11 (scoped Tab cycling) were explicitly confirmed by the
user during task breakdown on 2026-10-20.

| # | Decision |
| --- | --- |
| D1 | Icon shapes are defined in task 03 and refined during task 14 screenshot review. All icons are inline SVG, 16–20px, 1.5px stroke, `currentColor`. |
| D2 | The active tool is signalled by the pressed rail button, the cursor, and a status-bar message on activation. There is no persistent canvas mode chip. |
| D3 | The delete toast lives for **8 seconds**, has no hover pause, and is never the only recovery path: toolbar Undo remains. |
| D4 | The selected-pin editor shows a read-only name heading plus a **Rename** action; the inline list input is the primary rename surface. |
| D5 | The inspector defaults to **open** at 1024px. Collapse state is local UI state and is not persisted. |
| D6 | Details groups document, mesh, solver, selected pin, and a separate About block. The warnings count is always shown there; the status badge is hidden at zero. |
| D7 | Numeric X/Y edits are store-authoritative. Finite values are committed even if outside the mesh/viewBox; the UI invents no new warning. Invalid/non-finite drafts revert. |
| D8 | Import timings are removed from the editor UI. They remain available in code/tests but are not part of the approved Document tab or Details content. |
| D9 | Diagnostics that move into Details keep their existing `status-*` test IDs inside the popover. Tests open Details before reading them. New Details-only values use `details-*` IDs. |
| D10 | The delete-toast guard reuses `rig.revision` (user-approved), plus an `ImportedArtwork` identity check so an import/load that resets revision to `0` cannot leave a stale toast. A selection-only commit bumps the revision and therefore dismisses the toast; toolbar Undo remains available. |
| D11 | `Tab` / `Shift+Tab` pin cycling is scoped to focus that is already in the pin list or artboard pin workflow. Elsewhere `Tab` keeps native focus navigation, because §3.9/§5.7 require Tab to reach inspector fields and dialogs. Global Tab hijacking would make the keyboard contract self-contradictory. |
| D12 | The warnings badge is a button only when `warnings.length > 0`; at zero it is absent. `details-warnings` always reports the count. |
| D13 | Both inspector tab panels stay mounted; the inactive panel is `hidden`. This preserves local drafts and makes warnings focus deterministic without serializing state. |
| D14 | Task 01 adds a test-only helper module, `apps/editor/test/editorHelpers.ts`. It is not a spec (`testMatch` only matches `*.spec.ts`) and does not change production code. |
| D15 | Save options is implemented in batch B (task 06) rather than batch D. This keeps the `Embed source` control available continuously while the permanent header checkbox is removed; batch ordering is guidance, not the approved scope. |

## Assumptions and unresolved items

These are **not confirmed facts**. Do not build beyond them.

| # | Item | Status / handling |
| --- | --- | --- |
| A1 | The existing 33 editor tests are the behavioural baseline. | Task 01 records exact counts; later tasks preserve behaviour rather than old selectors. |
| A2 | Playwright runs headless Chromium; visual/contrast review is evidence, not certified WCAG. | Task 14 captures screenshots; task 16 records that formal WCAG and screen-reader sessions were not performed. |
| A3 | Default Playwright viewport is 1280×720, not 1440×900. | Responsive/evidence tests set explicit viewports. |
| A4 | Fixture values (1377 vertices / 2154 triangles, hash `68e26c4a…`, byte-identical posed export) must remain unchanged. | Tasks must not touch core/fixtures; task 16 verifies the committed fixture test. |
| A5 | Human visual review may be unavailable in the execution environment. | Task 14/16 may record headless evidence and mark human live review unverified; they must not claim it passed. |
| A6 | The editor remains desktop mouse + keyboard software; current Chrome/Safari/Firefox are the target. | No legacy-browser work. |
| A7 | The runtime example keeps its own appearance and is not coupled to editor CSS. | No edits under `apps/runtime-example`; task 16 runs the full E2E suite. |
| A8 | The repository now has a git worktree but tasks must not commit. | Use `git diff`/`git status` for review evidence only. |

## Progress

- [x] 01 Baseline verification and shared E2E helpers
- [x] 02 Design tokens and base control styles
- [x] 03 Shared primitives
- [x] 04 Document-first shell
- [x] 05 Compact status bar and Details popover
- [x] 06 Save options popover
- [x] 07 Inspector tabs and pin list
- [x] 08 Selected-pin editor
- [x] 09 Document panel
- [x] 10 Tool mode and keyboard
- [x] 11 Empty, busy, error, and drag states
- [x] 12 Delete undo toast
- [x] 13 Warnings badge
- [x] 14 Responsive and state polish
- [x] 15 Documentation
- [x] 16 Final verification

## Progress notes

Append one short note per completed task: date, commands/checks, deviations, and open risks.
Do not mark a task complete until its validation passes.

<!-- Task notes start here. -->

### 2026-10-20 — Task 01: baseline and shared E2E helpers (complete)

**Pre-edit baseline (recorded before any edit).** Environment: Node v24.18.0, npm 11.16.0,
Playwright 1.64.1 (headless Chromium, `editor` project, `devices['Desktop Chrome']` viewport
**1280×720**, `baseURL` `http://localhost:4780`), HEAD `845ca89`, working tree clean except
`?? md/features/002_ui_refactor/` (`git status --porcelain` before edits).

| Command | Result |
| --- | --- |
| `npm run typecheck` | **pass** (exit 0; root, core, editor, runtime-example) |
| `npm test` | **pass**: 34 test files, **288 tests** |
| `npm run test:e2e:editor` | **pass**: **32 tests** (1 smoke + 31 spec tests) |
| `npm run build` | **pass** (exit 0; core, editor, runtime-example bundles) |

Count correction: the backlog claims 33 editor tests; the real collected count is **32**
(9 + 1 + 1 + 5 + 1 + 8 + 6 = 31 in `apps/editor/test/*.spec.ts`, plus 1 in
`apps/editor/e2e/editor.smoke.spec.ts`). Assertion A1 and the batch-A exit check should read
“32 existing tests”. Tests were not changed to reach 33.

**Work done.** Added the test-only `apps/editor/test/editorHelpers.ts` (not collected by
Playwright — `testMatch` needs `*.spec.ts` — or Vitest — `include` needs `*.test.ts`) and moved
the duplicated helpers there with their original waits. Exports: `INK_GESTURE`,
`INK_GESTURE_RIG`, `INK_GESTURE_POSED`, `fixturePath`, `ConsoleCapture`,
`captureConsoleErrors`, `FilePayload`, `filePayload`, `importFile`, `expectImported`,
`importFixture`, `importExportableFixture`, `MeshCenter`, `meshCenters`, `AddPinOptions`,
`addPinAt`, `DragPinOptions`, `dragPin`, `allPathData`, `numericTokens`, `maxTokenDelta`,
`waitForPose`, `waitForRest`, `statusText`, `statusNumber`, `setRangeValue`, `SavedRig`,
`saveRig`, `loadRigFiles`. All seven editor specs import from `./editorHelpers`;
`apps/editor/e2e/editor.smoke.spec.ts` is untouched.

**Explicit variants kept (no weakened waits).**

- `importFixture(page)`: goto + import + `expectImported` (artwork/mesh/wireframe `d=/^M/`) +
  fitted-viewport poll (`status-zoom` > 100). `importExportableFixture(page)`: the export specs'
  variant that waits for `Export SVG` to be enabled instead. Specs that import error/other files
  keep the smaller `importFile` + `expectImported` pair.
- `dragPin(..., { leadIn: true, steps: 4 })` preserves the nine-move/two-stage drag used by
  `inspector-history` and `rig-save-load`; the bare call keeps `pins`' single move with
  `steps: 3`.
- `addPinAt(page, point, { expectPin: 'pin-pin-1' })` preserves `inspector-history`'s extra pin
  visibility wait; `pins`/`rig-save-load` keep the version without it.
- `filePayload(name, mimeType, source)` accepts inline text or raw bytes, because `example-fixtures`
  used path-based payloads. Its two-line local `filePayloadFromPath` wrapper keeps byte-exact
  `readFileSync` input.
- `rig-save-load` keeps a local `loadSavedRig(page, rigText, { svg })` builder that composes
  payloads and delegates to the shared `loadRigFiles(page, files)`; only that spec needs the
  option-object shape, so no rig-specific API was added to the shared module.
- Spec-specific helpers stay local: `addPinAndMove` (`export` uses `steps: 4`, `m3` uses
  `steps: 6` plus a double-`requestAnimationFrame` settle), `posedArtworkPoint`, `solveDuration`,
  `waitForLoad`, `committedPathData`, `pinElements`. They were not in the shared list and their
  timing differs.
- `editor.spec.ts`'s local `numericValue` (stripped every non-digit) now uses the shared
  `statusNumber` (strips only `,`). Values are identical for the current `status-vertices`,
  `status-triangles`, and `status-warnings` markup (`toLocaleString()` / raw count).

**Post-refactor validation (same four commands, from the repository root).**

| Command | Result |
| --- | --- |
| `npm run typecheck` | **pass** (exit 0) |
| `npm test` | **pass**: 34 test files, **288 tests** |
| `npm run test:e2e:editor` | **pass**: **32 tests** (10.7s), identical test names/files to baseline |
| `npm run build` | **pass** (exit 0) |

Grep checks: `async function importFixture` and `function captureConsoleErrors` are defined only in
`editorHelpers.ts`; all seven specs import from `./editorHelpers`; `git diff --stat` shows only
`apps/editor/test/**` (and this note), with no production, fixture, docs, or package changes.
`apps/editor/e2e/editor.smoke.spec.ts` is unmodified.

**Open risks.** The refactor relies on helper-internal rewrites being byte-equivalent; the suite
passing 32/32 with identical names is the evidence. Later tasks must move selectors in
`editorHelpers.ts` as well as in the specs.

### 2026-10-20 — Task 02: design tokens and base control styles (complete)

**Scope.** CSS only: `apps/editor/src/styles/tokens.css` replaced with the plan §3.7 system and
`apps/editor/src/styles/app.css` re-pointed at it. No DOM, class-name, layout-grid, or behaviour
changes; no test, core, fixture, `docs/`/README, or package edits (only this backlog note).
`.title-bar`, `.toolbar`, `.panel--tools`, the 152px/232px three-pane grid, and `.status-bar` are
restyled in place.

**Final tokens (no aliases remain).** `--font-ui`, `--font-size-body` (13px),
`--font-size-secondary` (12px), `--font-size-meta` (11px); `--text-1/2/3`;
`--surface-0/1/2/3`; `--border-1/2/strong`; `--accent`, `--accent-soft`, `--warning-ink`,
`--warning-bg`, `--danger-ink`, `--danger-bg`; `--radius-sm` (3px), `--radius-md` (4px);
`--space-1..5` (4/8/12/16/24px); `--control-h` (28px), `--control-h-compact` (24px),
`--input-h` (26px); plus `--motion-duration` (120ms) and `--shadow-modal` (the single modal
shadow). `--chrome-*`, `--bevel-*`, `--font-system`, `--font-size-small/tiny`, `--border`,
`--border-inset`, and `--border-width` were deleted (no temporary aliases were needed).
`--accent-soft` is used by the selected pin row, `--border-strong` by the 1px artboard-page
outline, and `--space-5` is defined for the primitives in task 03.

**Control states now implemented.** 28px standard / 24px compact buttons with 1px `--border-1`,
3px radius, white face, `cursor: pointer`, hover darkening to `--surface-3`, pressed/`aria-pressed`
at `--surface-3` with `--border-2` (no bevel inversion), muted disabled state that keeps its box,
filled-accent primary with white text (hover/pressed darken via `color-mix`, no new token), danger
variant using `--danger-ink`; 26px white inputs/selects with 3px radius; `accent-color` on range
and checkboxes; `:focus-visible` = 2px accent outline, 2px offset (never removed); 120ms
background/border transitions only, with the existing `prefers-reduced-motion: reduce` rule kept.
Rules are 1px, gradients/textures are absent, and only `.dialog` carries a shadow.

| Command | Result |
| --- | --- |
| `npm run typecheck` | **pass** (exit 0) |
| `npm test` | **pass**: 34 test files, **288 tests** |
| `npm run test:e2e:editor` | **pass**: **32 tests** (10.8s) |
| `npm run build` | **pass** (exit 0; only the pre-existing 500 kB chunk-size warning) |
| `grep -R -e "--chrome-" -e "--bevel-" apps/editor/src` | no matches |
| `grep -R -e "gradient" -e "texture" apps/editor/src/styles` | no matches |
| `grep` of the built `apps/editor/dist/assets/*.css` | no `--chrome-`/`--bevel-`/`gradient`/`texture` |

**Deviation 1 — legacy status strip stays at `--font-size-meta` (11px).** At 12px the status bar
wraps to a third row once pins/selection values appear at 1280px (`status-bar` 39px → 58px),
which shrinks `.artboard-pane` (607px → 588px) mid-session and makes the artboard re-fit its
camera (670–675% → 651%). `inspector-history.spec.ts › changing solver type re-solves the current
pose` is numerically sensitive to the pin drag magnitude in artwork units, and the re-fit pushed
ARAP into one collapsed triangle → `solver-fallback-mls` → identical MLS/ARAP poses and a failing
`maxTokenDelta > 0.000001` (deterministic, reproduced 2/2 before the change, 5/5 pass after).
Keeping the legacy meta strip at the 11px meta register is defensible (its items are technical
meta: hash, rig file, timings, counts) and removes a canvas-thrash that would otherwise refit the
view on every pin selection. Task 05 replaces this strip with the compact status bar and should
choose the final type size then.

**Deviation 2 — two legacy compact buttons wrap.** `Lock Pin` / `Delete Pin` in the 152px tools
panel are `ui-button--small` with `flex: 1`, so at 12px a two-word label does not fit 48px of
content width and the button becomes 31px tall (single-line wraps, no clipping or overflow).
Every other compact control measures 24px (artboard `Fit`/`100%`, pin-row `Rename`/`Lock`/`Delete`,
warning `Dismiss`); the target is a minimum, so 31px still satisfies it. Making them 24px would
need an 11px label or a layout change to the 152px panel, both out of scope here (task 04 replaces
the panel with the tool rail).

**Measured geometry (headless Chromium, 1280×720).** Standard button 28px, compact button 24px,
text input 26px, toolbar 56.4px (was 48px; two 28px button rows cannot fit 48px), status bar 35px
(was 39px), title bar 24px, grid unchanged at 152px / 1fr / 232px, artboard canvas 894×602.6.

**Risks.** (a) The old toolbar grew ~8px, which changes the fitted zoom (670% vs 675%) and the
artboard area; any further height change in tasks 04–05 will keep nudging solver-sensitivity tests
that compare path data, so those specs should be treated as viewport-sensitive. (b) `color-mix`
is used only for the primary button's hover/pressed shade and needs a current Chrome/Safari/Firefox
(the documented target set). (c) Disabled inputs now use muted colours instead of `opacity: 0.6`,
so contrast must be re-checked in task 14. (d) Visual review was headless-only (screenshots of the
empty state, imported document, selected pin, focus ring, and dirty dialog); no human live review.

### 2026-10-20 — Task 03: shared primitives (complete)

**Work done.** Added `components/icons.tsx` (14 inline, dependency-free 18px SVG icons with 1.5px
`currentColor` strokes, `aria-hidden` by default; canonical `…Icon` exports plus contract-name
aliases), `components/Popover.tsx`, `components/TabBar.tsx`, and `components/Toast.tsx`. Upgraded
`Dialog.tsx` with `initialFocusTestId`, `[data-autofocus]`/`[autofocus]`/first-focusable fallbacks,
Tab/Shift+Tab containment, Escape captured before app shortcuts, focus capture/restoration, and
`.app-shell` inertness with the prior value restored. Added `.app-shell { display: contents }` in
`App.tsx` and base `.popover`, `.tab-list`, `.tab`, `.toast`, `.toast__actions`, `.toast__close`
styles; only popover/dialog carry the restrained modal shadow. Both dialogs now pass
`initialFocusTestId` (`dirty-save`, `mismatch-cancel`) and the redundant `autoFocus` props are gone.
No primitive is consumed by the shell yet.

**Focus behaviour.** Initial target by test ID, then `[data-autofocus]`, then `[autofocus]`, then
the first focusable control. Tab wraps last→first and Shift+Tab first→last. Escape is handled in a
window capture listener, so `onCancel` runs and propagation stops before the app-level Escape
handler; unmount removes `inert` and restores the previously active control if still connected.

**Validation (repository root).**

| Command | Result |
| --- | --- |
| `npm run typecheck` | **pass** (exit 0) |
| `npm test` | **pass**: 34 files, **288 tests** |
| `npm run test:e2e:editor` | **pass**: **34 tests** (32 existing + 2 new dialog tests) |
| `npm run build` | **pass** (pre-existing 500 kB chunk-size warning only) |

**Deviations / notes.** `Popover` sets `id={testId}` so consumers can point `aria-controls` at the
stable hook without an extra prop. `Toast` renders both a visible `Dismiss` action and an
icon-only close control named “Dismiss notification”; timing stays with the consumer. No changes
outside `apps/editor/src/App.tsx`, `apps/editor/src/components/**`,
`apps/editor/src/styles/app.css`, the new `apps/editor/test/dialog.spec.ts`, and this note.
**Risks.** Dialog inertness/focus restoration were validated in headless Chromium only; later
tasks that add a second simultaneous surface (popover over a dialog) must re-check Escape ordering.

### 2026-10-20 — Task 04: document-first shell (complete)

**Work done.** Added `AppHeader` (44px; `app-title`/`header-document-name`/`header-dirty`;
`import-button`, `load-rig`, `save-rig`, `export-svg`; temporary `embed-source`; error banner
with `error-banner`/`dismiss-error` below the header), `ToolRail` (64px nav, Select/Add Pin/Pan
with icons and labels; no Help yet), `CanvasToolbar` (`undo-button`, `redo-button`, `reset-pose`,
new `fit-view` and `zoom-100`) and `ArtboardPane` (`main aria-label="Artboard"`). `Artboard` is
now the non-landmark `div.artboard-host`; all `artboard-*`/`mesh-*`/`pin-*`/`artwork-*` IDs stay.
App owns Fit (fitted true) and 100% (zoom 1, centred on `workingViewBox`, fitted false) without
changing `viewport.ts`. Deleted `Toolbar.tsx`/`ToolPalette.tsx` and the old title bar, dense
toolbar, tools-panel, shortcut table, rail pin actions, and artboard view controls.

**Moved/removed test IDs:** moved `undo-button`, `redo-button`, `reset-pose` and added
`fit-view`/`zoom-100` in the canvas toolbar. Removed `selected-pin-label`, `pin-lock-toggle`,
`pin-delete` and `core-version`; `pins.spec` now uses the Selected pin heading,
`pin-row-lock-pin-1`, and `inspector-pin-delete`. `core-version` returns in task 05 Details.
The temporary `embed-source` checkbox is **still present** in the header for tasks 04–05.

| Command | Result |
| --- | --- |
| `npm run typecheck` | **pass** (exit 0) |
| `npm test` | **pass**: 34 files, **288 tests** |
| `npm run test:e2e:editor` | **pass**: **34 tests** (11.2s) |
| `npm run build` | **pass** (pre-existing 500 kB chunk-size warning only) |

Headless check at 1440×900: header 44px on one line (identity 993.9px, commands 408.1px, no
overlap); rail 64px; artboard 1078×832; inspector 296px; status 22px. No title bar/toolbar/old
view controls/shortcut list/rail pin actions/core version; Fit/100% disabled with no artwork;
no console errors. The existing E2E suite covers import, drag-drop, load/save (paired and
embedded), export, history, dialogs, and the error banner.

**Risks.** The header/artboard geometry changed (old title bar + toolbar ≈ 80px became a 44px
header), so viewport-sensitive solver tests remain sensitive to further shell height changes.
Visual review was headless-only; no human live review.

### 2026-10-20 — Task 05: compact status bar and Details popover (complete)

**Work done.** `StatusBar` is now a 30px `<footer aria-label="Status">` with only the polite
`status-message` live region (ellipsis + title), plain `status-warnings`, `status-zoom`,
`status-pins`, `status-solver-type`, `status-dirty` (`data-dirty`), and the `details-button`
trigger (`aria-expanded`, `aria-controls="details-popover"`). Added `DetailsPopover` using the
task-03 `Popover` primitive, with Document / Mesh / Solver / Selected pin / Warnings / About
sections. Moved diagnostics keep their `status-*` IDs; Details-only values use `details-*`.
Empty state uses `No document`/`—`, warnings always shows `details-warnings`, and About restores
`core-version` plus “SVG puppet warp”. CSS opens the popover upward, keeps the 30px line on one
row, and constrains the panel (`max-height`, scrolling, ellipsized values with titles).

**Tests/helpers.** Added `openDetails`, `closeDetails`, `detailsText`, `detailsNumber`, and
`detailsAttribute` to `editorHelpers.ts`. Updated every spec that read a moved `status-*` value
(`editor`, `pins`, `inspector-history`, `rig-save-load`, `example-fixtures`, smoke) to open
Details first. Added `status-details.spec.ts` (4 tests: all groups/values, Escape close + focus
return without clearing selection, outside-click close with unchanged document, empty state).
Existing test IDs inside Details were preserved; editor.spec’s old `core-version` count-0 check
now opens Details instead.

| Command | Result |
| --- | --- |
| `npm run typecheck` | **pass** (exit 0) |
| `npm test` | **pass**: 34 files, **288 tests** |
| `npm run test:e2e:editor` | **pass**: **38 tests** (34 existing + 4 new) |
| `npm run build` | **pass** (pre-existing 500 kB chunk-size warnings only) |

**Headless manual check (1440×900 and 1280×720).** Status bar exactly 30px on one line at both
widths; workspace/artboard rects are unchanged when Details opens (no layout shift); popover
380×551 sits above the footer and inside the viewport; no document-page or status-bar horizontal
overflow; Escape closes, restores focus to `details-button`, and leaves the document paths
byte-identical; no console/page errors. Details values for the imported fixture: source
`ink-gesture.svg`, hash `68e26c4a…`, vertices 1,371, triangles 2,142, dilation `0.5 u`,
generator `silhouette-cdt v1`, solver MLS / tolerance `0.000001` / weights `uniform`,
warnings 0, core `0.1.0`.

**Implementation note/risk.** The popover primitive already restores focus on Escape. For an
outside pointerdown the browser’s default focus action runs after the primitive’s close handler,
so `DetailsPopover` restores focus on the next frame; the shared `Popover` primitive was left
unchanged. The popover is non-modal and overlays the inspector while open; it does not trap focus
or intercept canvas input. Status height grew 22px → 30px, which shifts the artboard by 8px, but
the viewport-sensitive solver/history suite still passes. Warnings remains a non-interactive
count chip until task 13. Visual review was headless-only; no human live review.

### 2026-10-20 — Task 06: save options popover and Embed source (complete)

**Work done.** `AppHeader` now renders one save group:
`div.app-header__save-group[role=group][aria-label="Save"]` containing `save-rig` (unchanged
`ui-button`, same disabled rules `!canSaveRig || loading`, accessible name “Save Rig”, same
`onClick={onSaveRig}`), the new caret `save-options-button` (`aria-label="Save options"`,
`aria-haspopup="dialog"`, `aria-expanded`, `aria-controls="save-options-popover"`,
`SaveCaretIcon size={16}`, `ui-button` with the right-hand radii squared off — measured
**25×28px** at 1280/1440/1024), and the `SaveOptionsPopover`. The caret only toggles local
open state; it never calls `saveRig`. The temporary header `embed-source` checkbox and its
`.app-header__embed` rule were removed, so `embed-source` exists only inside the popover.

**Popover.** New `components/SaveOptionsPopover.tsx` wrapping the task-03 `Popover`
(`testId="save-options-popover"`, `label="Save options"`, class `save-options-popover`);
test IDs: `save-options-popover`, `embed-source`, `save-options-state`,
`save-options-explanation`. Contents: `Save options` heading, the moved `Embed source`
checkbox (label + `<input>`, same ID), the mode text `save-options-state` (`Paired source` /
`Embedded source`), and one sentence covering both modes. The checkbox calls only
`store.setEmbedSource(value)` via the existing `onEmbedSourceChange` prop — App.tsx is
unchanged. Escape, outside pointerdown, and the caret toggle all close it; the primitive
restores focus on Escape, and (as in `DetailsPopover`) an `open → closed` effect re-focuses the
caret on the next frame so an outside click also lands focus back on the caret. Closing never
saves.

**CSS.** `.app-header__commands { align-self: stretch }` + a stretched
`.app-header__save-group { position: relative }` so the shared `.popover` opens *below* the
44px header (measured top 48px, 300×134px, right-aligned, inside the viewport at 1024/1280/1440)
without changing header height (44px unchanged). Save Rig + caret read as one split control.

**Tests/helpers.** `editorHelpers.ts` adds `openSaveOptions`, `closeSaveOptions`, and
`setEmbedSource(page, embed)` (asserts `save-options-state`). `rig-save-load.spec.ts`: the
paired and embedded round-trip tests now open the popover, assert the state text, toggle
`embed-source`, and assert the save message says `paired source` / `embedded source`; the
embedded test also reopens the options after saving to prove the mode survives. Three new tests:
(a) the caret opens options with no download event within 1.5s while `save-rig` still downloads
exactly once (with options open); (b) Escape, outside click, and caret-toggle close the popover,
restore focus to the caret, never download, and a reload shows options closed with
`Paired source` (no persistence); (c) toggling embed (paired→embedded→paired→embedded) leaves
`status-dirty`/`header-dirty` clean, adds no history (undo disabled unchanged), keeps path data
identical, and produces no download. The dirty-prompt Save Rig path is untouched.

| Command | Result |
| --- | --- |
| `npm run typecheck` | **pass** (exit 0) |
| `npm test` | **pass**: 34 files, **288 tests** |
| `npm run test:e2e:editor` | **pass**: **41 tests** (38 existing + 3 new) |
| `npm run build` | **pass** (pre-existing 500 kB chunk-size warning only) |

**Headless manual check (1440×900, 1280×720, 1024×768).** One Save Rig button plus a 25×28 caret;
caret opens options without downloading; toggling embed leaves `status-dirty=false`, the status
message unchanged (`Imported ink-gesture.svg`), and focus on the checkbox; Escape closes and
focuses the caret; `Enter` on the focused caret reopens options (does not save); popover fully
inside the viewport; no console/page errors. The popover overlays the canvas toolbar while open,
as other non-modal popovers overlay their neighbours.

**Risks.** Behaviour was validated in headless Chromium only (no human live review; visual
polish belongs to task 14). The caret is left enabled without a document because the embed
preference is not document state; save itself stays disabled. Task 10 must keep `Escape`
handling ordered so popovers close before any global shortcut.

### 2026-10-20 — Task 07: inspector tabs and pin list (complete)

**Tab state ownership.** `activeInspectorTab` (`'pins' | 'document'`, default `'pins'`),
`editingPinId`, and the monotonic `renameRequest` token are React state in `App` (plan §4.2:
inspector UI state is not persisted). `App` passes them plus setters through `Inspector` to
`PinsPanel` / `PinList` / `PinEditor`. The pin-list draft itself stays local to the inline input
component. Adding a pin is the **only** auto-switch (`store.addPinAt` returns the new pin);
import, load, selection, delete, lock, and rename never switch tabs.

**Work done.** Added `components/PinsPanel.tsx`, `components/PinList.tsx`, `PinEditor.tsx`, and
`DocumentPanel.tsx`; `Inspector.tsx` is now the container (aside landmark, heading, busy notice,
`TabBar`, both panels). Both panels stay mounted; the inactive one is `hidden` (D13), so an
in-progress inline draft and local document drafts survive a tab switch. `TabBar` gained an
optional `getIds` prop (default behaviour unchanged, `testIdPrefix` now optional) so the required
`pins-tab` / `pins-panel` naming is possible without a new primitive.

**Removed test IDs:** `pin-row-rename-*`, `pin-row-lock-*`, `pin-row-delete-*`,
`inspector-pin-name` (removed with the row actions and the name input). **Added:** `pins-tab`,
`document-tab`, `pins-panel`, `document-panel`, `pin-row-select-*` (kept), `pin-row-name-*`
(double-click target), `pin-row-name-input-*`, `selected-pin-heading`, `pin-rename`,
`pins-empty-import`, `pins-empty-add`. **Kept:** `pin-list`, `pin-row-*`, `inspector-pins-empty`,
`inspector-selected-empty`, `inspector-pin-fixed`, `inspector-pin-strength*`,
`inspector-pin-position`, `inspector-pin-rest`, `inspector-pin-delete`, and every
Artwork/Mesh/Solver/Warnings ID (now inside `document-panel`, unchanged markup).

| Command | Result |
| --- | --- |
| `npm run typecheck` | **pass** (exit 0) |
| `npm test` | **pass**: 34 files, **288 tests** |
| `npm run test:e2e:editor` | **pass**: **45 tests** (41 existing + 4 new) |
| `npm run build` | **pass** (pre-existing 500 kB chunk-size warning only) |

**Tests.** `editorHelpers.ts` adds `showInspectorTab(page, 'pins' | 'document')`.
`inspector-history` now covers rename by double-click and by `pin-rename` (focus + whole-text
selection), Enter/blur commit, Escape revert, empty rejection, and one-history-entry-per-commit;
lock uses `pin-row-select-*` + `inspector-pin-fixed`; the solver test selects pin 2 from the row
and locks it with the checkbox; mesh density, solver, warnings, and status-warning reads switch
to `document-tab`. `pins` locks via the editor checkbox and asserts the new
`inspector-selected-empty` copy. `editor.spec` switches to `document-tab` for the mesh checkbox,
mesh readouts/timings, viewBox note, and warning lists. `rig-save-load` switches tabs around
warning reads and keeps `pin-row-select-pin-1` + `inspector-pin-position`. New
`inspector-tabs.spec.ts` (4 tests): default Pins + tab/panel semantics + both panels mounted +
empty states + mouse/keyboard (arrow/Home/End/wrap, Tab into the active panel); add-pin switches
to Pins while canvas selection does not; inline rename focus/selection/Enter/blur/Escape/empty;
empty rejection and duplicate names allowed (no duplicate-name rule, no warning).

**Accessibility/structure.** `aside aria-label="Inspector"` + `aria-busy` unchanged;
`role="tablist"` with `aria-label="Inspector sections"`, `role="tab"`/`aria-selected`/
`aria-controls`, `role="tabpanel"`/`aria-labelledby`; selected pin row keeps `aria-pressed` and
its `Movable · 100%` / `Fixed · 100%` text, with `--accent-soft` background plus a 2px inset
accent rule (not colour-only).

**Headless manual check (1280×720 and 1440×900).** Selected row measured
`background rgb(230,237,248)` (= `--accent-soft`) and `box-shadow rgb(36,86,166) 0 0 0 2px inset`;
row 37px, tab 28px, row select button 37px, inline input 24px (all ≥24px); inline input focused
with the name selected on open; rename commit = one undo entry; Escape and empty drafts leave the
stored name and add no entry; selected pin visible in list, canvas, and editor heading
(`Wrist` / `Movable`); Document tab toggles the mesh overlay and shows density `1.0 units`; Pins
panel hidden while Document is active and returns with `ArrowLeft`; no console/page errors.

**Deviation.** `TabBar` (task 03, previously unconsumed) gained an optional `getIds` prop and an
optional `testIdPrefix`; the default derived IDs are unchanged. This was required by the
`pins-tab` / `document-tab` ID contract.

**Risks.** Task 10 adds global F2/`L`/Tab cycling and must re-use `beginPinRename` /
`renameRequest` so an already-open field re-focuses. Task 08 replaces the interim strength
slider/position readouts inside `PinEditor`; task 09 rewrites `DocumentPanel` and removes the
mesh visibility checkbox and import timings. The role queries for Document controls now require
the tab to be active (hidden panels are out of the accessibility tree), so future specs must call
`showInspectorTab`. Visual review was headless-only; contrast/geometry review belongs to task 14.

### 2026-10-20 — Task 08: selected-pin editor (complete)

**Work done.** `PinEditor` now carries the complete selected-pin editor. The read-only
`inspector-pin-position` summary is removed. Final controls: `selected-pin-heading` + `pin-rename`
(kept from task 07), `inspector-pin-fixed`, strength slider `inspector-pin-strength` (0–1, step
0.01, aria-label “Pin strength (0 to 1)”, percentage `aria-valuetext`), numeric strength
`inspector-pin-strength-value` (the ID moved to the number input), position `inspector-pin-x` /
`inspector-pin-y` (number, step 0.001, labels “Position X” / “Position Y”, root viewBox units),
`inspector-pin-rest`, and `inspector-pin-delete`. Fixed pins expose the visible reason
`inspector-pin-fixed-reason` and disabled position inputs with the same title. No store action
was added; `App` only passes the existing `store.movePin` into `Inspector`/`PinsPanel`/`PinEditor`.

**Commit/revert semantics.** Strength and X/Y drafts are local strings formatted with up to 2/3
decimals and trailing zeros trimmed. Enter blurs, and blur commits once (`setPinStrength` once;
X/Y use `movePin(id, nextX, currentY)` / `movePin(id, currentX, nextY)` once). Escape reverts to
the current store value and suppresses the blur commit. Empty/non-finite drafts revert; finite
strength values clamp 0–1 through the store and the field shows the clamped value; X/Y are not
clamped to the mesh/viewBox and add no UI warning (D7). Values sync from the store whenever the
field is not focused, so drag and nudge update the display while an active draft is preserved.
The slider keeps the existing `beginPinStrengthEdit`/`endPinStrengthEdit` transaction (one entry
per drag); numeric fields intentionally do not open a transaction.

**Tests.** `inspector-history` strength assertions now use `toHaveValue` (`0.35` / `1`); it adds
slider→numeric and numeric→slider sync, one-entry undo/redo for numeric strength, Escape revert
for strength/X/Y, fixed X/Y disabled + visible reason, one-entry X/Y commits with undo returning
the prior values, invalid-draft revert, and drag/nudge updating X/Y. `rig-save-load` replaced the
old position text assertion with X/Y input value assertions. `pins.spec` had no remaining
`inspector-pin-position` reads after task 07, so it needed no selector change.

| Command | Result |
| --- | --- |
| `npm run typecheck` | **pass** (exit 0) |
| `npm test` | **pass**: 34 files, **288 tests** |
| `npm run test:e2e:editor` | **pass**: **46 tests** (45 existing + 1 new) |
| `npm run build` | **pass** (pre-existing 500 kB chunk-size warnings only) |

**Risk.** Visual review was headless/automated only; contrast and 1024px layout review belong to
task 14. Task 10 must re-use these focused-field semantics when adding Escape/Tab handling so a
global shortcut does not commit a draft before it reverts.

### 2026-10-20 — Task 09: document panel (complete)

**Work done.** Moved the mesh overlay toggle to `CanvasToolbar` as one `mesh-visibility` button
between the history/view separator and Fit: `aria-pressed={meshVisible}`, accessible name “Mesh
overlay”, visible `Mesh` label + mesh icon, and title “Mesh overlay (M)”. `App` passes the existing
`store.setMeshVisible` through `ArtboardPane`; `M` still calls `store.toggleMesh`. No checkbox
remains in Document and toggling is still UI-only (no dirty/rig/history change). Removed the
`meshVisible`/`onMeshVisibleChange` plumbing from `Inspector`/`DocumentPanel`.

**Document content.** Artwork: `artwork-file-name`, `artwork-path-count` (new), `artwork-viewbox`,
`viewbox-decision`, conditional `viewbox-decision-note`; no hashes, timings, or `import-timing`.
Mesh: `inspector-vertices`, `inspector-triangles`, `mesh-dilation`, `mesh-density`,
`inspector-mesh-build-time`, `inspector-mesh-dilation`/`inspector-mesh-density`, and collapsed
`mesh-advanced` with `inspector-mesh-simplify`, `inspector-mesh-raster`, min hole, generator
(no overlay checkbox). Solver: all existing type/iterations/fallback/inversion controls plus
tolerance/weights/current readouts inside the collapsed `solver-advanced` disclosure, disabled
while busy. Warnings: counted heading; `warning-list` (empty “No warnings.” or severity/code/
message/`Dismiss warning: …` rows) is `tabIndex={-1}` with a visible `:focus` ring and is not
auto-focused; warnings stay in Document. Removed the long history/save/load/named-pose footer and
its `.panel__hint--footer` rule. The inspector shell no longer scrolls; each `.inspector-panel`
scrolls independently under the fixed heading/tabs.

**Tests.** `editor.spec`: removed the `import-timing` assertion, added path count/no-timing/no-
footer checks; replaced the checkbox test with a toolbar-button test covering name/`aria-pressed`,
wireframe show/hide, no dirty change, still-usable Fit/100%, and `M`; added collapsed advanced
disclosures (keyboard open) and warning-list `tabindex=-1`/not-auto-focused coverage.
`inspector-tabs` now expects the solver disclosure summary as the first Tab target in the empty
Document panel. Existing mesh-density/solver/warning reads already used the Document tab.

| Command | Result |
| --- | --- |
| `npm run typecheck` | **pass** (exit 0) |
| `npm test` | **pass**: 34 files, **288 tests** |
| `npm run test:e2e:editor` | **pass**: **47 tests** (46 existing + 1 new) |
| `npm run build` | **pass** (pre-existing 500 kB chunk-size warnings only) |

**Headless manual check (1024×768 and 1440×900).** Mesh toggle only in the canvas toolbar;
Document has no overlay checkbox, timings, hashes, or footer; disclosures are closed on load and
open by keyboard; warning list focuses programmatically and dismiss updates the count;
`.panel--inspector` overflow is `hidden` while `#document-panel` is `auto`; mesh button and tab
are >=24px;
no console/page errors. Mesh rebuild/solver changes remain undoable via the existing specs.

**Risk.** Visual/contrast review is still headless-only and belongs to task 14. Future warning-badge
work (task 13) can focus `warning-list` directly without an auto-focus hook.

### 2026-10-20 — Task 10: tool mode and keyboard (complete)

**Work done.** `App` now has one `activateTool` helper used by rail clicks, V/P/H, the empty
Pins “Add Pin” action, and Escape tool exits. It calls `setTool` plus `store.notify` with the
exact Select / Add Pin / Pan messages. Add Pin remains sticky; adding still selects the new pin
and keeps the mode. `ToolRail` gained a bottom `help-button` (`aria-label="Keyboard shortcuts"`,
`aria-haspopup="dialog"`, `aria-expanded`) and `ShortcutHelpDialog` reuses `Dialog`
(`shortcut-help-dialog`, Close action, grouped Tools / Pins / View / History, platform-aware
`⌘`/`Ctrl` labels). `?`/Shift+/ opens it. Escape is consumed by `Dialog`; an App effect restores
focus to `help-button` after close even when opened by `?` from unrelated focus. Global shortcuts
remain suppressed by the existing `[role="dialog"]` check.

**Escape order (no modal/input).** (1) `Artboard`’s window-capture drag cancel consumes Escape
and keeps the selection; (2) a selected pin is cleared; (3) Add Pin/Pan returns to Select and
notifies with the Select message; (4) Select with no selection is a no-op (status unchanged).
Popovers and dialogs capture Escape and stop propagation first; the existing Details/save-options
tests confirm focus return without clearing selection or double-firing.

**Tab scope (D11).** `PinList` handles Tab/Shift+Tab only when the event target is inside a
`.pin-row__select` button. It selects/focuses the next/previous row in list order with wrapping.
No global Tab listener exists; Tab from the header/tabs/fields/dialogs stays native. The inline
rename input is not a row button, so it is never hijacked.

**F2 / L / Delete.** F2 is handled before the editable-target guard only for a focused inline
rename input; elsewhere it requires non-input/non-dialog focus and a selected pin, then switches
to Pins and bumps `renameRequest` so an open field re-focuses. Escape in the field still reverts.
`L` keeps its existing lock/unlock path and remains suppressed while editing. Delete/Backspace is
unchanged for task 12.

**Tests.** Added `apps/editor/test/keyboard.spec.ts` (6 tests: rail/V/P/H messaging; sticky Add
Pin with two separated placements; Escape drag→selection→tool→no-op; Tab/Shift+Tab wrapping plus
native header Tab; F2 Pins switch/focus/re-focus/revert; `?` groups, platform modifier text,
global-shortcut suppression, Escape focus restore). Extended the existing `pins.spec.ts` Escape
test with the Add Pin → Escape → Select/status assertion.

| Command | Result |
| --- | --- |
| `npm run typecheck` | **pass** (exit 0) |
| `npm test` | **pass**: 34 files, **288 tests** |
| `npm run test:e2e:editor` | **pass**: **53 tests** (47 existing + 6 new) |
| `npm run build` | **pass** (pre-existing 500 kB chunk-size warnings only) |

**Help content.** Tools: Select V, Add Pin P, Pan H, temporary pan Space. Pins: Tab/Shift+Tab
cycle, F2 rename, arrows nudge 1, Shift+arrows nudge 5, L lock/unlock, Delete/Backspace delete,
Escape cancel/deselect/exit tool. View: M mesh, 0/Ctrl+0 (⌘+0) fit, +/= zoom in, -/_ zoom out.
History: Ctrl/⌘+Z undo, Ctrl/⌘+Shift+Z redo, Ctrl/⌘+Shift+R reset pose. A visible Close button is
the dialog’s initial focus so the shortcut list never traps focus on a hidden control.

**Risks.** The approved Tab contract intentionally cycles inside pin-row buttons with wrapping;
with a single pin, Tab wraps to the same row instead of advancing to the pin editor. This is the
literal task contract, but it is worth re-checking in task 14/16 if the pin editor must be reached
by Tab directly from a row. Visual review remains headless-only. No commits were made.

### 2026-10-20 — Task 11: empty, busy, error, and drag states (complete)

**Work done.** The empty card keeps `artboard-empty` and now renders the `No artwork loaded`
heading, primary `empty-open-svg` (“Open SVG…”), secondary `empty-load-rig` (“Load Rig…”), and
the exact hint “or drop an .svg file anywhere”. `App` passes the same hidden-input callbacks used
by the header, so both actions still flow through the existing `requestAction` dirty prompt and no
file-input logic was duplicated. The import error card keeps `import-error`/`role=alert` and adds
`error-open-svg` (“Choose another SVG…”) on the same input path. `status-busy` is rendered whenever
`phase === 'loading'` or `busy !== null`; its spinner is `aria-hidden` and the existing
`status-message` live region carries the text. The header Import/Load/Save/Export buttons, and the
canvas Undo/Redo/Reset Pose buttons via their passed disabled flags, are disabled while working;
the inspector busy state and one-paint yields are unchanged. Drag coordinates stay in local React
state (`App`), are sent from `Artboard` on pointer-down/move, and render as `drag-readout`
(“X 0.000 · Y 0.000”, `aria-live="off"`) outside the polite message region.

**State matrix.**

| State | Canvas | Status bar | Header / document controls |
| --- | --- | --- | --- |
| Empty | `artboard-empty` card with Open SVG, Load Rig, drop hint | “Ready. Import an SVG to begin.” | Import/Load enabled; Save/Export/Undo/Redo/Reset disabled |
| Loading (`phase`) | `import-loading`, `role=status`, “Importing and meshing…” | `status-busy` spinner + “Importing <file>…” | Import/Load/Save/Export/Undo/Redo/Reset disabled |
| Ready | Artwork + pins | Normal message/metrics | Document controls follow canSave/canExport/canUndo/canRedo |
| Busy (mesh) | Prior artwork remains; inspector `aria-busy=true` and `inspector-busy` notice | `status-busy` spinner + “Rebuilding mesh…” | Import/Load/Save/Export/Undo/Redo/Reset + inspector fields disabled |
| Import error | `import-error`, `role=alert`, message + `error-open-svg`; no banner | “Import failed” | Import/Load enabled |
| Load/export error (document kept) | Artwork unchanged, no canvas error | Error message, warning count | `error-banner`/`dismiss-error` below header |

**Readout lifecycle.** Movable pointer-down seeds the readout at the pin’s current root position;
each pointer move updates it (local state only, no store commit or history entry); pointer-up,
pointer-cancel, lost pointer capture, and Escape-cancel clear it immediately. Fixed pins do not
start a drag/readout. A busy/loading phase also clears it.

**Tests/validation.** `editor.spec` adds empty-action/import, loading-busy, and mesh-busy coverage
(a MutationObserver snapshot proves `status-busy`, `inspector-busy`, and disabled controls are seen
before the rebuild finishes, then re-enabled after); the malformed-import test now recovers through
`error-open-svg`. `pins.spec` adds live readout appear/update/clear plus Escape-clear coverage.

| Command | Result |
| --- | --- |
| `npm run typecheck` | **pass** (exit 0) |
| `npm test` | **pass**: 34 files, **288 tests** |
| `npm run test:e2e:editor` | **pass**: **57 tests** (53 existing + 4 new) |
| `npm run build` | **pass** (pre-existing 500 kB chunk-size warnings only) |

**Headless manual check (1280×720).** Empty and error cards are centred and obvious with visible
action groups; the status readout is legible beside the message; during a drag it showed
`X 57.661 · Y 19.255` and disappeared on release; controls re-enabled; no console/page errors.
Screenshots were written under the ignored `test-results/` directory. Visual review was
headless-only; contrast/1024px review remains for task 14.

**Risks.** The busy indicator adds one small status-bar item while working, so the message width
shrinks momentarily; no layout-height change. Visual review remains headless-only.

### 2026-10-20 — Task 12: delete undo toast with revision guard (complete)

**Work done.** `deletePin(id)` and `deleteSelectedPin()` now return the exported
`PinDeletionResult` `{ id, name, revision } | null`. The name is captured before deletion. When
the remaining pins are still posed, `deletePin` calls the existing synchronous `flushPreviewNow()`
after `publishPinEdit()` has scheduled its coalesced preview, so the returned revision is already
final; a later animation frame cannot invalidate a fresh toast. Deletion still adds exactly one
history entry, keeps the selection clear/status/dirty/solve side effects, and has no transaction
or `historyHead` field.

`App` has one `handleDelete(id?)` wrapper used by `inspector-pin-delete` and by global
Delete/Backspace. It stores `deleteToast = { name, revision, documentRef: state.artwork }`. The
`Toast` primitive gained optional `dismissTestId`/`closeTestId` overrides (defaults unchanged) so
the required `toast-dismiss` hook can coexist with the `delete-toast` container; its built-in
timer-free contract is unchanged. `.delete-toast` is a click-through fixed wrapper above the 30px
status bar, with a neutral 1px-bordered toast, restrained shadow, 24px actions, and no animation
(the global reduced-motion rule still applies).

**Exact guards.** The toast renders and Undo is available only while both hold:

```text
state.rig?.revision === deleteToast.revision
state.artwork === deleteToast.documentRef
```

Any revision change (edit, selection, undo/redo, preview commit) or document replacement
(import/load, including a reset to revision `0`) clears it immediately; if either guard already
fails before render, the toast is not shown. The Undo click re-checks both guards before calling
`store.undo()`, then clears the toast. Toolbar Undo is unchanged. Auto-dismiss is 8 seconds with
the timer cleared on unmount/replacement and no hover pause (D3).

**Tests.** Added `apps/editor/test/delete-toast.spec.ts` (8 tests): inspector delete with a
pre-deletion rename, toast text/name, role/status/live/accessibility names, toast Undo + toolbar
undo/redo coherence; posed delete (drag pin 1, add pin 2, delete pin 2, wait past a preview frame,
Undo restores pin and pose); Delete and Backspace; Dismiss keeps the deletion and toolbar Undo
restores; a later add dismisses the toast and toolbar Undo reverts the add before the deletion;
selection change dismisses (approved D10 behavior) while toolbar Undo still recovers; import with
the dirty discard prompt clears the toast and the new document revision is 0; one real 8-second
auto-dismiss wait. Existing `pins`/`inspector-history` delete tests needed no selector changes.

| Command | Result |
| --- | --- |
| `npm run typecheck` | **pass** (exit 0) |
| `npm test` | **pass**: 34 files, **288 tests** |
| `npm run test:e2e:editor` | **pass**: **65 tests** (57 existing + 8 new, 21.8s) |
| `npm run build` | **pass** (pre-existing 500 kB chunk-size warnings only) |

**Headless manual check (1280×720).** Deleted via keyboard, confirmed the toast sits entirely
above the status bar and does not intersect the canvas toolbar; toast Undo restored the pin and
cleared the toast; deleting again and Dismiss kept the deletion; posed delete, later-edit and
selection dismissal, load/import clearing, and accessible names are covered by the spec. No
console/page errors. Visual review remains headless-only; contrast/1024px review is task 14.

**Risk.** The toast is a fixed overlay above the status bar, so a very short viewport could put it
over the lower canvas (never the status bar or toolbar), and the 8-second test intentionally waits
in real time. No `historyHead` token was needed; the posed-flush test is the evidence that the
revision guard alone prevents the wrong Undo.

### 2026-10-20 — Task 13: warnings badge (complete)

**Work done.** `StatusBar` now renders `status-warnings` only when `warnings.length > 0`: a 24px
`ui-button--small` badge with the warning icon, visible `Warnings: <n>`, warning-ink/warning-bg
styling, and the accessible name `Warnings: <n>. Show warnings in the Document tab.` At zero it
is absent. `details-warnings` is unchanged and always reports the count. `App` owns
`warningsFocusRequest`, a monotonic token; activating the badge sets
`inspectorTab = 'document'` and increments the token. `Inspector` passes the token and an
`onWarningsFocusExit` callback to
`DocumentPanel`, which focuses `warning-list` (`tabIndex={-1}`) from an effect after the active
panel is unhidden — no timeout. A repeat activation re-focuses the list. On Dismiss, if focus was
inside the warnings UI, DocumentPanel moves it to the always-present `details-button` (owned by
`App` and passed to `StatusBar`) before the row is removed. No other auto-switch, warning
generation/dedup/dismiss path, list order, or Details structure changed.

**Tests/helpers.** `editorHelpers.ts` adds `warningBadgeCount` and
`expectWarningsBadgeAbsent`. Every former `status-warnings` `0`/persistent assertion now checks
the badge absence plus `details-warnings` where relevant (`editor`, `inspector-history`,
`inspector-tabs`, `status-details`, `example-fixtures`, `rig-save-load`, `pins`). The existing
unsupported/unsafe/missing-viewBox warning-content assertions remain. New `warnings-badge.spec.ts`
(3 tests): badge opens Document and focuses the list with matching count/name; activation while
Document is already active re-focuses; dismissing every warning via keyboard removes the badge,
keeps focus on `details-button`, and Details reports `0`.

| Command | Result |
| --- | --- |
| `npm run typecheck` | **pass** (exit 0) |
| `npm test` | **pass**: 34 files, **288 tests** |
| `npm run test:e2e:editor` | **pass**: **68 tests** (65 existing + 3 new, 22.8s) |
| `npm run build` | **pass** (pre-existing 500 kB chunk-size warnings only) |

**Headless manual check (1280×720).** Unsupported fixture: badge `Warnings: 2`, accessible name
`Warnings: 2. Show warnings in the Document tab.`, icon present, measured **24px** high; click
selected Document and focused the warning list; Details reported `2`; two keyboard dismissals
left focus on `details-button`, removed the badge, and Details reported `0`; no console/page
errors. Visual review remains headless-only; contrast/1024px review belongs to task 14.

**Risk.** The badge disappears at zero per D6/D12, so warnings are then discoverable only in the
Document tab; Details still always reports the count. Focus after any dismissal goes to Details
(not only the last warning) whenever the dismissed row held focus, which is the stable-control
contract but is slightly more proactive than leaving focus on the remaining list.

### 2026-10-20 — Task 14: responsive layout, inspector collapse, state polish, evidence (complete)

**Work done.** Added the 1180px and 1024px layouts in `app.css`. At `max-width: 1180px` the
workspace stays `64px / minmax(0, 1fr) / 264px`, header command gaps tighten, and status gaps
tighten. At `max-width: 1024px` the header wraps into two rows (identity then file commands),
all five file controls remain visible at >=24px, the inspector stays docked at 264px with
independent vertical scrolling, the solver and drag-readout status items are hidden by CSS
class (data remains in the DOM and Details), and no mobile drawer/touch/theme layout was added.
Long document names use a `title` plus ellipsis; artwork/pin names expose full values via
`title`; warning text wraps (`overflow-wrap: anywhere`). Body/document horizontal overflow was
measured as `1440/1440`, `1180/1180`, and `1024/1024` (`scrollWidth/clientWidth`); measured
geometry: 1440 header 44px / rail 64 / artboard 1078 / inspector 296 / status 30; 1180 same rail
64 / artboard 850 / inspector 264; 1024 header 65px in two rows (identity bottom 29, commands top
33) / artboard 694 / inspector 264 / status 30.

**Inspector collapse.** `App` owns `inspectorCollapsed` (default open at every supported width,
including 1024 — D5). `inspector-collapse` (accessible name “Collapse inspector”, 26×24) sits in
the tab header and precedes the tab list in DOM order so Tab from an active tab still enters its
panel; CSS places it on the right. Collapsing hides (never unmounts) the aside, removes the grid
column, expands the artboard, and moves focus to the floating 28px `inspector-open` “Inspector”
button in the artboard pane. The collapsed aside is kept mounted with `visibility: hidden` and
`inert` (not `display: none`), so the Document panel's scroll position is preserved as well as
the tab, selected pin, both mounted panels, and local state; the responsive test asserts the
scroll offset across collapse/expand. Expanding restores focus to the active tab. The warnings
badge expands a collapsed inspector before focusing the warnings list; F2 also reopens it for
rename.

**State audit/fixes.** Added the single-pin PinList fix: with fewer than two pins Tab/Shift+Tab no
longer calls `preventDefault`, so native focus leaves the row (regression test in
`keyboard.spec.ts`); wrapping still applies with 2+ pins. Added non-colour pressed/selected rules
(accent inset/rule for tool buttons, tab underline + weight, pin-row inset ring), active states
for tabs/pin rows/toast close, hover/active/focus for disclosures, 24px checkbox label/range
targets, and 120ms background/border transitions only (tab colour transition removed). Existing
pin shape/state text, dirty text, warning icon+text, error text+action, and >=24px controls were
retained; pin hit diameter remains 26px.

**Token change for contrast.** `--text-3` moved `#777773` → `#6c6c67` (11px meta on surface-0
3.98:1 → 4.67:1; on surface-1 4.30:1 → 5.05:1). Added `--border-control: #92928c` for
button/input outlines (3.13:1 on white, 3.00:1 on surface-1) because `--border-1` is a 1.42:1
separator; `--border-1` remains for decorative panel/header rules and `--border-1` separators are
not the sole control boundary. Other spot checks: body `#1c1c1b` on `#fafaf9` 16.33:1, secondary
`#5f5f5b` 6.14:1, white on `#2456a6` 7.10:1, warning `#6b4b00` on `#fff8dc` 7.49:1, danger
`#8a1f1f` on `#fff0f0` 8.26:1, focus accent on surface-1 6.80:1.

**Tests/evidence.** Added `responsive.spec.ts` (5 tests: 1440 shell/artboard widest; 1180 rail 60–64,
264 inspector, one-row status; 1024 no document overflow, 264 inspector, two-row header, all file
commands >=24px, hidden solver but reachable Details/warnings badge; collapse/expand growth,
focus, selection/tab preservation; long file name + long warning id no overflow with full titles).
Added `ui-evidence.spec.ts`, gated by `UI_WRITE_EVIDENCE=1` (`test.skip` otherwise; ordinary suite
runs skip it and write nothing), writing 12 non-zero PNGs:
`after-empty-1440`, `after-loaded-1440`, `after-selected-1440`, `after-details-1440`,
`after-warnings-1440`, `after-help-1440`, `after-delete-toast-1440`, `after-save-options-1440`,
`after-loaded-1024`, `after-selected-1024`, `after-inspector-collapsed-1024`,
`after-header-reflow-1024` under `md/features/002_ui_refactor/reviews/assets/`. No pixel snapshot
gating was added.

**Recorded manual/headless checks.** A temporary headless Chromium keyboard pass covered
keyboard-activated import, pin selection/rename/lock/strength/X-Y/nudge/delete/undo, tab arrows,
Details, save options, Help, and the dirty dialog; canvas pin placement remains the documented
pointer surface. Visible focus measured 2px solid accent on header/tool/tab/Details/collapse
controls (pin rows use the inset focus ring). Reduced-motion emulation measured
`transition-duration: 1e-05s` on `.ui-button`, `.tab`, `.status-bar`, `.pin-row`; animations
collapse to one 0.01ms iteration. No console/page errors were observed. The screenshots were
compared with the pre-refactor baselines: the 152px tools panel/232px inspector/verbose status
became the 64px rail/296px (264px narrow) inspector/compact status; the old 1024 screenshot's
clipped inspector values and long status strip are replaced by the two-row header, docked 264px
inspector, wrapped values, and single-row status. **No human live visual review was performed**;
the evidence is headless Chromium screenshots and automated/manual-key measurements.

| Command | Result |
| --- | --- |
| `npm run typecheck` | **pass** (exit 0) |
| `npm test` | **pass**: 34 files, **288 tests** |
| `npm run test:e2e:editor` | **pass**: **74 passed + 2 skipped** (76 collected; evidence suite skips without the env flag) |
| `npm run build` | **pass** (pre-existing 500 kB chunk-size warnings only) |
| `UI_WRITE_EVIDENCE=1 npx playwright test apps/editor/test/ui-evidence.spec.ts` | **pass**: 2 tests, 12 PNGs written (non-zero, 1440×900 / 1024×768) |
| `npx playwright test apps/editor/test/responsive.spec.ts` | **pass**: 5 tests |

**Risks/uncertainties.** The darker `--border-control` is a neutral-family visibility change, not
a hue/palette redesign, but it is visible and should be reviewed at Gate D; if the reviewer treats
it as a material palette change, the fallback is to restore `#d4d4d0` control borders and accept
that their 1.42:1 boundary does not meet 3:1. `--border-1` separators remain below 3:1 as
decorative rules. 26px pin hit areas and all state work were validated headlessly only; formal
WCAG/screen-reader certification and a live human visual review remain for task 16. Supported
layout is still >=1024px; the 1024 rules continue to apply below it but no smaller layout is
claimed.

### 2026-10-20 — Task 15: documentation (complete)

**Work done.** Rewrote `docs/ui-guidelines.md` as the implemented contract with the required
sections: Direction; Shell and layout (44px header, 64px rail, dominant artboard and canvas
toolbar, docked Pins/Document inspector, 30px status + Details, 1180/1024 reflow, supported vs
unsupported widths, inspector collapse); Tokens and controls (final token table, 28/24/26px
heights, 3/4px radii, 4–24px spacing, hover/pressed/focus/disabled, overlay shadow, reduced
motion); Tools and selection (Select/Add Pin/Pan, sticky Add Pin, Space/middle pan, shared
selection, pin shapes and cursors); Keyboard (grouped map, scoped Tab cycling, F2, L,
Delete/Backspace, Escape precedence, undo/redo, reset, fit/zoom, Help, input/dialog suppression,
platform labels); Inspector (Pins list, inline rename, selected-pin editor fixed/strength/X-Y/
rest/delete, empty states, Document artwork/mesh/solver/warnings and advanced disclosures);
Status, Details, and warnings; Save/load/export/Help; Feedback and recovery (delete toast and
revision/document guard, history/dirty, busy/loading/error, dialog focus trap/restore/inert);
Accessibility (landmarks, semantics, focus, 24px targets, colour independence, reduced motion,
contrast spot checks, explicit no WCAG certification/screen-reader session); Preservation and
non-goals; review-evidence links to plan/investigation/backlog and the 12 after screenshots.

`README.md` updated: quick start (empty state Open SVG, compact status, Details diagnostics),
editor workflow (header commands, rail, Pins/Document tabs, selected-pin editor strength numeric
and X/Y, inline rename, delete toast/undo, Details, save options, Help, inspector collapse,
1024px limitation), a new final-contract Keyboard shortcuts section (no “listed in the tool
palette” claim; scoped Tab and suppression noted), repository layout (“document-first editor”),
UI-guidelines index summary, and known limitations (kept engine limits; added the <1024px
unsupported layout and the absence of formal WCAG/screen-reader verification).

**Doc correction outside the two files (minimal, UI reference only).** `docs/rig-format.md` said
the editor shows the source-hash prefix “in the status bar”; it now says “in the **Details**
popover.” No other technical-approach/rig-format edits; no code, test, fixture, or package
changes.

**Documentation checks.** All relative links in both files resolve (scripted `](…)` check,
including every screenshot). Stale-token grep for `152px`, `232px`, `Geneva`, `bevel`,
“shortcut table”, “three-pane”, “status bar shows the source hash”, `10–12px`, and “tool palette”
returns no matches. Spot-checked every cited `data-testid`, aria-label (`Tools`, `Artboard`,
`Inspector`, `Status`, `Canvas toolbar`, `Save options`, `Document details`, `Collapse inspector`,
`Keyboard shortcuts`, `Mesh overlay`), control label, and screenshot path against the final
source under `apps/editor/src`.

| Command | Result |
| --- | --- |
| `npm run typecheck` | **pass** (exit 0) |
| `npm test` | **pass**: 34 files, **288 tests** |
| `npm run test:e2e:editor` | **pass**: **74 passed + 2 skipped** (76 collected; evidence suite skips without `UI_WRITE_EVIDENCE=1`) |

**Unverified claims / notes.** Accessibility remains documented as checked by automation,
headless keyboard pass, measurements, and contrast spot checks only — no formal WCAG audit or
screen-reader session. Two small visual details are documented as implemented rather than as
plan wording: the header `Import…` also uses the filled primary treatment (the empty state
therefore shows two accent-filled actions), and the delete toast and floating `Inspector`
restore button use lighter elevation shadows beyond the shared `--shadow-modal` overlay shadow.
No interaction, layout, flow, or semantic contract differs from the approved plan. No commits
were made.

### 2026-10-20 — Task 16 review fixes (in progress)

**Findings/fixes.** Two high-severity independent-review findings were fixed without changing
other behavior. (1) `TabBar` handled Arrow/Home/End keys now call `preventDefault()` and
`stopPropagation()` before activating, so App's window-level arrow nudge no longer moves the
selected pin while switching inspector tabs. (2) `PinList` no longer wraps Tab/Shift+Tab with
two or more pins: it moves to an adjacent row only while one exists, and at the first/last row
native Tab leaves the list (reaching the tab list or selected-pin editor). The single-pin native
behavior is unchanged.

**Files.** `apps/editor/src/components/TabBar.tsx`, `apps/editor/src/components/PinList.tsx`,
`apps/editor/test/keyboard.spec.ts`, `README.md`, `docs/ui-guidelines.md`.

**New regressions.** `keyboard.spec.ts` replaces the wrapping assertions with interior cycling
plus native Tab/Shift+Tab release at both list ends (first row leaves to the tab list; last row
leaves to the pin editor); the single-pin native-Tab test remains. A new test loads a clean rig,
selects a movable pin, presses ArrowRight then Shift+ArrowLeft on the tab list, and asserts the
tab switches while pin X/Y, path data, dirty state, and selection stay unchanged with no history
entry added. Documentation now states that pin cycling stops at the list ends instead of wrapping.

| Command | Result |
| --- | --- |
| `npm run typecheck` | **pass** (exit 0) |
| `npm test` | **pass**: 34 files, **288 tests** |
| `npm run test:e2e:editor` | **pass**: **75 passed + 2 skipped** (77 collected; evidence suite skips without `UI_WRITE_EVIDENCE=1`) |
| `npm run build` | **pass** (pre-existing >500 kB chunk-size warnings only) |

Task 16 remains incomplete pending the remaining review/validation work.

### 2026-10-20 — Task 16 final verification and acceptance

**Review outcome.** The independent review found two high-severity keyboard defects; both were
fixed and re-verified (see the review-fixes note above). The re-review reported **no remaining
high-severity blocker**. The full findings and resolutions are recorded in
[`../reviews/final-review.md`](../reviews/final-review.md). A plan-vs-task divergence was also
resolved: a successful import now selects the Pins tab (plan §5.1.5), with a regression test.

**Final automated verification (from the repository root).**

| Command | Result |
| --- | --- |
| `npm run typecheck` | **pass** |
| `npm test` | **pass** — 34 files, **288 tests** |
| `npm run test:e2e:editor` | **pass** — **76 passed + 2 skipped** (78 collected; evidence suite skips without `UI_WRITE_EVIDENCE=1`) |
| `npm run test:e2e` | **pass** — **83 passed + 2 skipped** (85 collected; runtime example 7/7 passed) |
| `npm run build` | **pass** (pre-existing >500 kB chunk-size warning only) |
| `UI_WRITE_EVIDENCE=1 npx playwright test apps/editor/test/ui-evidence.spec.ts` | **pass** — 12 non-zero PNGs |

**Evidence paths.** `reviews/assets/after-{empty,loaded,selected,details,warnings,help,delete-toast,save-options}-1440.png`
and `after-{loaded,selected,inspector-collapsed,header-reflow}-1024.png`. Baselines remain
`baseline-*.png`.

**Measured layout/contrast.** No document-level horizontal overflow at 1440, 1180, or 1024
(`scrollWidth == clientWidth`). 1024px: two-row header, 264px inspector, artboard 694px, status
30px. Contrast spot checks: body 16.33:1; secondary 6.14:1; meta 5.05:1 on surface-1 / 4.67:1 on
surface-0; white on accent 7.10:1; warning ink on warning bg 7.49:1; danger ink on danger bg
8.26:1; focus accent 6.80:1; control borders 3.13:1 on white / 3.00:1 on surface-1. Reduced-motion
emulation collapses transitions and animations. The single-pin and multi-pin Tab traps were
removed, and tab arrow keys no longer nudge pins.

**Plan §10 acceptance checklist.**

- [x] Document-first shell; no fake title-bar/window chrome or bevel buttons.
- [x] Import, load, save, export, drag-and-drop, unsaved prompts, and mismatch confirmation still work.
- [x] Add Pin is sticky; Select, Pan, and temporary Space pan work.
- [x] Pin list selection and inline rename; selected-pin editor edits fixed state, strength, and X/Y.
- [x] Delete shows an accessible undo toast that cannot revert a different edit.
- [x] Pins/Document tabs are keyboard-operable with stable mounted state.
- [x] Warnings badge opens and focuses the Document warnings list; hidden at zero.
- [x] Details exposes all moved diagnostics and restores focus.
- [x] Shortcut-help dialog replaces the permanent shortcut table.
- [x] Save-options popover exposes `Embed source`; Save Rig stays direct.
- [x] Empty, loading, busy, ready, selected, dragging, warning, error, and destructive states are clear.
- [x] Hover, pressed, focus, disabled, and selected states are visible and colour-independent.
- [x] 1024px layout has no horizontal clipping; header and status reflow.
- [x] Keyboard operation, focus trap/restore, labels, contrast spot checks, and reduced motion pass in headless verification.
- [x] Existing editor workflows and new interaction coverage pass (76 editor E2E passed).
- [x] `npm run typecheck`, `npm test`, `npm run test:e2e:editor`, `npm run test:e2e`, and `npm run build` pass.
- [x] Fixture export and rig round-trip output are unchanged (`example-fixtures.spec.ts`).
- [x] `docs/ui-guidelines.md` and README reflect the implemented UI.
- [x] Before/after screenshots exist at 1440px and 1024px.
- [x] No changes under `packages/core`, `apps/runtime-example`, or `fixtures/`; no rig/export schema or naming changes. `docs/rig-format.md` has one allowed UI-reference correction (source-hash prefix is now in Details).

**Deviations and unverified items.** No human live visual review, cross-browser pass,
screen-reader session, or formal WCAG certification was performed; the accessibility evidence is
headless automation, measurements, and contrast spot checks, and the docs say so. Non-blocking
review items left open: ArrowUp/ArrowDown on a focused tab still reaches the global pin nudge;
Dialog `inert` bookkeeping is not nest-safe (unreachable today); toast Undo checks render-time
guards; DocumentPanel drafts resync without a focus guard; popover outside-press click-through is
cosmetic. No commits were created.
