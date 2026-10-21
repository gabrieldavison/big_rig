# Investigation: big_rig — Editor UI Refactor

**Feature:** `002_ui_refactor`  
**Status:** Investigation complete; interaction contract agreed  
**Date:** 2026-10-20  
**Artifacts:** `investigation.md`, `plan.md`  
**Baseline evidence:** `reviews/assets/baseline-*.png`

---

## 1. Aim

Refactor the **editor UI only** so that it follows the supplied application-design guidelines: clear, calm, capable, direct, and thoughtfully made, with a contemporary utility aesthetic and only a subtle early-Macintosh influence.

The agreed direction is a **full interaction redesign**, not a skin:

- document-first workspace with a dominant artboard;
- a contextual, docked inspector;
- consolidated controls and condensed technical diagnostics;
- clearer empty, loading, error, busy, selection, and destructive-action states;
- usable desktop layout down to **1024px**;
- preserved deformation, rig, and export behaviour.

The engine, mesh generation, solver, rig format, and runtime example are out of scope.

---

## 2. Repository and sources inspected

| Path | Finding |
|---|---|
| `../../../README.md` | Describes the editor as a React + Vite three-pane editor. Documents the current toolbar, inspector, status bar, shortcuts, and known limitations. |
| `../../../docs/ui-guidelines.md` | Existing UI contract. Already claims classic-Mac-inspired tokens, HIG principles, pin states, undo/reset, progressive disclosure, and accessibility. Needs to be rewritten to match the new interaction model. |
| `../../../docs/technical-approach.md` | Engine/technical contract; no UI changes required. |
| `../../../md/features/001_initial_implementation/` | Original investigation, plan, task backlog, reviews, and acceptance. Historical context only; new artifacts live under `002_ui_refactor`. |
| `apps/editor/src/App.tsx` | Owns import/load/save/export, dirty prompts, mismatch dialog, global shortcuts, drag-and-drop, and the shell composition. |
| `apps/editor/src/components/Toolbar.tsx` | File/history commands plus a long explanatory note and an `Embed source` checkbox. |
| `apps/editor/src/components/ToolPalette.tsx` | Tools, selected-pin lock/delete actions, an 11-row shortcut table, and an explanatory footer. |
| `apps/editor/src/components/Inspector.tsx` | Five stacked sections: Pins, Selected pin, Artwork, Mesh, Solver, Warnings, plus a long footer. Contains duplicate pin actions and technical readouts. |
| `apps/editor/src/components/StatusBar.tsx` | Fourteen always-visible metrics plus a status message. |
| `apps/editor/src/components/Artboard.tsx` | Artboard, zoom/pan, mesh overlay, pin layer, view controls, empty/loading/error states. |
| `apps/editor/src/components/PinLayer.tsx` | Shape- and colour-coded pins with screen-constant hit areas. |
| `apps/editor/src/components/Dialog.tsx` | Custom modal for unsaved changes and source mismatch. Handles Escape but has no focus trap or focus restoration. |
| `apps/editor/src/styles/tokens.css` | Geneva-first stack, 10–12px type, neutral chrome ramp, bevel tokens. |
| `apps/editor/src/styles/app.css` | Three-pane grid, fake title-bar widget, bevel buttons, dense panels, modal/overlay styles, reduced-motion rule. |
| `apps/editor/src/state/editorState.ts` | Store and typed API for tools, pins, history, mesh/solver, save/load/export. |
| `apps/editor/test/*.spec.ts`, `apps/editor/e2e/*.spec.ts` | Playwright editor workflows. Roughly 95 `data-testid`s are in use. |
| `apps/runtime-example/` | Separate consumer with its own visual language. Inspected only to confirm it is not coupled to the editor shell; excluded from this refactor. |

Baseline screenshots were captured from the running editor in Chromium:

- `reviews/assets/baseline-empty-1440.png`
- `reviews/assets/baseline-loaded-1440.png`
- `reviews/assets/baseline-selected-1440.png`
- `reviews/assets/baseline-advanced-1440.png`
- `reviews/assets/baseline-selected-1024.png`

---

## 3. Current UI: confirmed evidence

### 3.1 Shell and density

At 1440×900 the editor renders as:

- a 24px fake title bar with a decorative close square, app name, and “SVG puppet warp · core 0.1.0”;
- a 30px toolbar with Import, Save Rig, Load Rig, a permanent `Embed source` checkbox, Export SVG, Undo, Redo, Reset Pose, and a long explanatory note;
- a fixed 152px tools pane, flexible artboard, and fixed 232px inspector;
- a 22px status bar with one message plus 14 metrics.

The artboard is visually dominant, which is correct, but the surrounding chrome consumes substantial attention and horizontal space.

### 3.2 Empty state

Confirmed in `baseline-empty-1440.png` and `Artboard.tsx`:

- the empty state is a small card reading “No artwork loaded — Choose Import… or drop an .svg file anywhere in the window.”;
- there is no primary action button in the canvas;
- the only visible Import button is in the toolbar;
- Load Rig is available but visually equal to every other command;
- the inspector shows four empty sections and a long footer.

The next useful action is not presented as the obvious next step.

### 3.3 Loaded and selected states

Confirmed in `baseline-loaded-1440.png`, `baseline-selected-1440.png`, and `baseline-advanced-1440.png`:

- the inspector is a long single scroll column: Pins, Selected pin, Artwork, Mesh, Solver, Warnings, footer;
- with six pins, the selected-pin editor is below the pin list and can fall outside the viewport;
- pin lock/delete actions appear in the tools pane, in every pin row, and in the selected-pin editor;
- `Select / Move` is the tool label, while the keyboard help calls it “Select”;
- artwork metadata includes raw viewBox numbers, source-space decision text, and import timings;
- mesh/solver advanced sections are collapsed, which is good, but the primary inspector is still dense;
- the long footer duplicates save/load/history explanations already available in tooltips and dialogs.

### 3.4 Status bar

Confirmed in `StatusBar.tsx` and all screenshots:

- always-visible items: Source, Hash, Rig, Zoom, Vertices, Triangles, Dilation, Warnings, Pins, Selected, Solver, Solve, Mesh, Preview, History;
- at 1440px the bar is a single dense line;
- at 1024px it wraps to three lines and crowds the canvas (see `baseline-selected-1024.png`);
- several items are diagnostics rather than live task state;
- the message and the metrics compete for attention.

### 3.5 1024px behaviour

Confirmed in `baseline-selected-1024.png`:

- the inspector is still 232px but its content overflows horizontally; the position readout is clipped;
- the toolbar wraps the explanatory note onto a second line;
- the status bar wraps to three lines;
- the artboard remains usable but the surrounding chrome is disproportionate;
- there is no inspector collapse or compact mode.

### 3.6 Controls and feedback

Confirmed in `app.css`:

- `.ui-button` uses a light/dark border bevel and `cursor: default`;
- there is no `:hover` state, only `:active` and `[aria-pressed="true"]`;
- small buttons are 18px high and normal buttons 21px high;
- inputs are 19px high;
- focus is a 2px accent outline, which is good;
- disabled controls are muted, which is good;
- the title bar includes a decorative window-close square;
- the dialog has a flat offset shadow and no focus trap.

### 3.7 Interaction behaviour

Confirmed in `App.tsx`, `Artboard.tsx`, `PinLayer.tsx`, and `editorState.ts`:

- tools: Select / Move (`V`), Add Pin (`P`), Pan (`H`), temporary pan with Space;
- Add Pin remains active after adding a pin;
- clicking a pin selects it; dragging a movable pin deforms live; fixed pins cannot be dragged;
- click on empty canvas with Select deselects;
- Escape cancels a drag first, otherwise clears selection;
- Delete/Backspace deletes the selected pin immediately, but the delete is undoable through history;
- rename and strength are edited in the inspector;
- position is read-only; only dragging and arrow nudging move a pin;
- strength is a slider only;
- mesh visibility is a checkbox in the inspector;
- warnings are a list in the inspector;
- the shortcut table is always visible in the tools pane;
- unsaved changes and source mismatch use modal dialogs;
- the dirty flag is text in the status bar.

### 3.8 Tests and testability

Confirmed in `apps/editor/test/` and `apps/editor/e2e/`:

- the editor has extensive Playwright coverage for import, pins, drag, reset, history, save/load, export, warnings, errors, and drag-and-drop;
- tests rely on roughly 95 `data-testid` hooks plus roles/labels;
- several tests depend on the current placement and text of controls (for example `pin-lock-toggle`, `pin-row-lock-*`, `pin-row-delete-*`, and the `Show mesh overlay` checkbox);
- there is no visual-regression baseline for the editor shell;
- there is no formal accessibility or screen-reader test.

A full interaction redesign will require updating tests and, in some cases, moving or renaming hooks. The implementation must keep the behavioural coverage, not merely the old selectors.

---

## 4. Guideline audit

| Principle | Current evidence | Gap | Agreed response |
|---|---|---|---|
| Make the task obvious | Artboard is dominant; empty state is passive; toolbar has a long note. | The next action is not prominent; the shell explains itself in prose. | Actionable empty state; visible command groups; shorter labels; guidance moved to contextual help. |
| Recognition over recall | Tools and primary actions are visible; shortcuts are always listed. | The shortcut table dominates the tools pane; some actions are explained only in `title` tooltips. | Visible labels + icons; shortcut help dialog; keep supplementary tooltips. |
| Direct manipulation | Pin drag deforms live; reset is exact. | Position is not directly editable; drag feedback has no coordinate readout. | Keep drag; add X/Y numeric editing and live drag coordinates. |
| Consistency | Pin actions and terminology are repeated. | Lock/delete exist in three places; “Select / Move” vs “Select”; mixed technical/user language. | One pin editor; one delete location plus keyboard; consistent terms; user-facing diagnostics behind Details. |
| User control | Undo/redo, cancelable drags, explicit reset. | Delete gives no immediate recovery affordance; tab/popover interactions do not exist yet. | Undo toast for deletion; explicit cancel semantics for draft fields; stable tab state. |
| Feedback | Live deformation, busy state, warnings, error banners. | No hover feedback; bevel press is the only tactile cue; diagnostics are static. | Hover/pressed/focus/disabled states; live coordinate readout; warnings badge; status Details. |
| Recoverable errors | Undo history, drag cancel, load validation, unsaved prompt. | Delete is undoable but not visibly recoverable at the moment of action. | Undo toast; keep dialogs for unsaved changes and source mismatch. |
| WYSIWYG | Preview uses export reconstruction; reset restores exact source. | No change required. | Preserve; do not substitute a raster preview. |
| Stable interface | Fixed shell; selection state visible; disabled actions stay present. | Tabs and popovers could introduce surprise movement if implemented carelessly. | Stable tab and layout; no automatic tab switching except when adding a pin; no layout animation. |
| Visual restraint | Neutral chrome; classic influence. | Fake window widget, bevels, 10–12px type, 14 status metrics, long footer, always-visible shortcut table. | Remove costume; modern type; diagnostics on demand; concise sections. |
| Classic influence | Strong via title bar and bevel buttons. | Over-indexed on obsolete chrome; under-indexed on layout, hierarchy, and tactile restraint. | Keep compact structure, crisp rules, restrained accent, and clear states; drop fake window/bevel simulation. |
| Accessibility | Semantic landmarks, labels, focus outline, reduced motion. | 10–12px body text, 18–21px targets, dialog lacks focus trap, SVG pins not keyboard-focusable, no tab/popover semantics yet. | 13px base, 24px minimum targets, focus trap/restore, tab/popover patterns, keyboard-operable pin list, contrast checks. |

---

## 5. State-by-state audit

| State | Primary task | Current friction | Redesign response |
|---|---|---|---|
| Empty | Know how to start. | Passive card; no primary button. | “Open SVG” primary action, “Load rig” secondary, drag-and-drop hint. |
| Importing / meshing | Understand that work is happening. | Spinner and text are present; rest of shell remains visually busy. | Busy state in status bar and canvas; controls disabled; honest message. |
| Ready / rest | Understand the document and next action. | Technical readouts dominate; file commands and history compete. | Header document identity; grouped commands; canvas toolbar for view/history. |
| Pin selected | Edit the pin. | Editor can be below the fold; actions duplicated; strength only a slider. | Pins tab with compact list + selected-pin editor; slider + numeric; X/Y inputs. |
| Dragging | See the result. | Live deformation works; no numeric feedback. | Keep live preview; show coordinates while dragging; Escape cancels. |
| Add Pin mode | Place several pins. | Mode is not strongly signalled; no easy mode exit. | Active tool styling; stays in mode; Escape clears selection then returns to Select. |
| Advanced mesh/solver | Tune values without clutter. | Already collapsed, but mixed with technical readouts. | Document tab with primary values, advanced disclosures, diagnostics in Details. |
| Warnings | Understand and dismiss issues. | List is buried in the inspector; count is in the status bar. | Warnings badge; click opens Document tab warnings and focuses the list. |
| Error | Recover. | Error banner and failed-import card exist. | Keep; add clear recovery action and consistent placement. |
| Save with embedded source | Understand what Save will write. | Permanent checkbox is noisy; explanation lives in a title/toolbar note. | Save options popover beside Save Rig; current embed state visible; explanation in popover. |
| Unsaved changes | Decide before replacing the document. | Modal is appropriate; focus handling is incomplete. | Keep modal; add focus trap, initial focus, restore focus, background inertness. |
| Source mismatch | Decide whether to load. | Modal is appropriate; technical hashes are shown. | Keep modal; explain consequence in plain language; keep hashes in a details block. |
| 1024px | Keep editing. | Inspector clips; toolbar/status wrap heavily. | Compact rail/inspector; header reflow; status essentials; no horizontal overflow. |

---

## 6. Options considered

### 6.1 Refactor depth

- **Visual refresh only** — low risk, but leaves the duplicate controls, dense diagnostics, and weak empty state. Rejected.
- **Visual + information architecture** — good balance, but the user selected a full interaction redesign.
- **Full interaction redesign** — selected. Changes the shell, tool model, inspector structure, feedback patterns, and tests while preserving the feature set.

### 6.2 Workspace model

- **Keep the three-pane layout** — familiar, but the fixed tool pane and always-visible shortcut table are the main source of clutter.
- **Command bar with floating panels** — powerful but risks hidden/overlapping controls and unnecessary complexity.
- **Document-first with docked contextual inspector** — selected. Keeps the artboard dominant, keeps controls visible, and gives the inspector a clear job.

### 6.3 Pin editing

- **Modal pin editor** — rejected; modal editing interrupts the direct-manipulation workflow.
- **Dedicated panel only** — workable, but loses quick list scanning.
- **Inline list + contextual inspector** — selected. The list handles selection and inline rename; the inspector handles properties.

### 6.4 Destructive actions

- **Confirmation dialog** — rejected as the default; slows repeated pin work.
- **Current immediate delete with history only** — recoverable but not visibly so.
- **Undo toast** — selected. Fast, visible, and consistent with the existing undo model.

### 6.5 Diagnostics

- **Keep all metrics in the status bar** — rejected; overload.
- **Document tab disclosure** — useful but duplicates the status-bar role.
- **Status bar Details popover** — selected. Essentials remain visible; diagnostics are one action away.

### 6.6 Keyboarding help

- **Keep the inline shortcut table** — rejected; dominates the tool rail.
- **Tooltips only** — rejected; insufficient for discoverability.
- **Help dialog from a `?` button** — selected. Shortcuts are documented without permanent clutter.

### 6.7 Add Pin mode

- **Return to Select after each pin** — safer for one-off placement but slower for rigging.
- **Stay in Add Pin mode** — selected. Clear active state and Escape exit mitigate accidental pins.

### 6.8 Numeric position

- **Read-only position** — current behaviour; limits precision.
- **X/Y numeric inputs** — selected. Uses the existing movable-pin API and supports precise placement.

### 6.9 Embed source

- **Permanent header checkbox** — current; noisy.
- **Document tab setting** — hides a save-time decision.
- **Save options popover beside Save Rig** — selected. Keeps the option near the action without permanent clutter.

---

## 7. Agreed decisions

1. **Scope is editor only.** `apps/editor` and `docs/ui-guidelines.md` are in scope. `packages/core`, `apps/runtime-example`, fixtures, rig format, and engine behaviour are not.
2. **Full interaction redesign.** Replace the shell and inspector structure, not just the tokens.
3. **Document-first layout.** Header with document identity and file commands; slim tool rail; dominant artboard; docked inspector with `Pins` and `Document` tabs; compact status bar.
4. **Subtle classic influence.** Use structure, compact spacing, crisp rules, and restrained accent. Remove the fake title-bar widget and bevel-button simulation. Use a contemporary system UI font, not Geneva as the primary face.
5. **Consolidate pin controls.** Lock/delete live in the selected-pin editor; keyboard Delete remains. The tool rail no longer duplicates them. Pin rows support selection and inline rename.
6. **Undo toast for deletion.** Deleting a pin shows a short, accessible toast with Undo. The toast dismisses when another edit changes the history head, so Undo cannot revert the wrong action.
7. **Numeric pin editing.** Selected-pin X/Y inputs are editable for movable pins; strength gets a slider plus a numeric input. Commits happen on Enter/blur; Escape reverts the draft.
8. **Add Pin stays active.** The active tool is visibly pressed; adding a pin selects it and keeps the mode. Escape clears selection first, then returns to Select.
9. **Diagnostics move to Details.** The status bar keeps message, warnings badge, zoom, pins, solver, dirty state, and Details. Hash, rig identity, counts, dilation, and timings live in the Details popover.
10. **Warnings badge.** The count is visible; activating it opens the Document tab and focuses the warnings list.
11. **Shortcut help dialog.** The permanent shortcut table is removed; a `?` button opens a grouped, keyboard-accessible help dialog.
12. **Save options popover.** `Embed source` moves beside Save Rig in a save-options popover; Save Rig remains a direct action.
13. **1024px reflow.** Compact rail, narrower inspector, header wrapping, status essentials, no horizontal clipping. No mobile/touch-first layout.
14. **Accessibility baseline.** 13px base type, 24px minimum targets, semantic tabs/popovers, focus trap and restoration for dialogs, keyboard-operable pin list, visible focus, reduced motion, no colour-only meaning.
15. **Preserve behaviour and coverage.** All deformation, rig, export, history, and error semantics remain. Existing `data-testid`s are preserved where possible; tests are updated where the structure intentionally changes.
16. **No new dependencies.** Icons are inline SVG; popovers/tabs/toasts use native React/DOM patterns.

---

## 8. Assumptions

- The user wants **all existing capabilities retained**; this is a redesign, not a feature reduction.
- The editor remains **desktop-first mouse + keyboard** software; 1024px is the narrow target.
- Modern browsers (current Chrome, Safari, Firefox) are sufficient; no legacy browser support.
- No dark mode, theme switcher, custom font loading, or design-tool dependency is required.
- The runtime example keeps its current appearance; it is documented as a separate proof surface.
- Core, mesh, solver, rig format, and export output must remain byte-identical for the same inputs.
- The saved fixture workflows (`ink-gesture.rig.json`, `ink-gesture.posed.svg`) remain valid.
- Test hooks may move with their controls, but the behavioural test coverage must not regress.
- Technical diagnostics remain available; they are condensed, not removed.
- Warnings remain dismissible and visible; they are not hidden behind a purely colour-coded badge.

---

## 9. Unknowns, risks, and open points

These are implementation-level details, not unresolved scope questions. If implementation reveals a material change to the agreed contract, stop and ask.

| Item | Risk / open point | Proposed handling |
|---|---|---|
| Test churn | ~95 test IDs and many workflow tests depend on the current DOM. | Preserve IDs where possible; update tests in the same batch as the UI change; run the editor suite after each batch. |
| Undo toast race | A later edit could make Undo revert the wrong action. | Record the post-delete revision; dismiss the toast on any revision change; only offer Undo while the deletion is the history head. |
| Numeric field history | Per-keystroke commits could flood history. | Commit once on Enter/blur; Escape restores the current value; use the existing move/strength transaction APIs where appropriate. |
| Tab semantics | Tabs can hide context or move focus unexpectedly. | Use `role="tablist"`, `aria-selected`, `aria-controls`, arrow-key navigation, and stable tab state; do not auto-switch except when adding a pin. |
| Popover focus | Save options and Details must be keyboard-operable and dismissible. | Shared popover primitive: `aria-expanded`, Escape closes, outside click closes, focus returns to the trigger. |
| Dialog focus | Current `Dialog.tsx` has no trap or restore. | Add initial focus, focus trap, background `inert`, Escape-to-cancel, and focus restoration. |
| 1024 clipping | Long labels and technical values can overflow. | Use `minmax(0, …)`, `overflow-wrap`, a compact inspector, and a 1024 screenshot check. |
| Warnings badge | A count alone can become a colour-only cue. | Include an icon and text (“Warnings: 2”), and make the button label explicit. |
| Over-consolidation | Moving actions can make them hard to find. | Keep all commands visible; use labels, not icon-only controls for essential actions; shortcut help lists everything. |
| Visual contrast | New palette is not formally audited. | Check key text/background pairs during review; document that a formal WCAG audit remains unverified. |
| Visual regression | No editor-shell baseline exists. | Capture 1440 and 1024 screenshots for review; do not add brittle pixel snapshots as the primary gate. |
| Runtime separation | Shared tokens could accidentally couple the apps. | Keep editor tokens in `apps/editor/src/styles/`; do not import editor CSS into the runtime. |
| Tool mode expectations | Sticky Add Pin can create accidental pins. | Strong pressed state, crosshair cursor, Escape exit, and a visible mode label in the canvas or status bar. |

---

## 10. References

- [Repository README](../../../README.md)
- [Current UI guidelines](../../../docs/ui-guidelines.md)
- [Technical approach](../../../docs/technical-approach.md)
- [Rig format](../../../docs/rig-format.md)
- [Initial investigation](../001_initial_implementation/investigation.md)
- [Initial plan](../001_initial_implementation/plan.md)
- [Initial acceptance](../001_initial_implementation/acceptance.md)
- Baseline screenshots: `reviews/assets/baseline-*.png`
