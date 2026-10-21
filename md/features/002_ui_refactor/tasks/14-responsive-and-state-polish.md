# 14 — Responsive layout, inspector collapse, state polish, screenshots

Batch E (Responsive) · Depends on: 10–13 · Blocks: 15.

## Goal

Finish the desktop-narrow experience: 1180px and 1024px reflow, a collapsible inspector, complete
hover/pressed/focus/disabled/selected states, reduced-motion verification, and before/after
evidence at 1440px and 1024px.

## Read first

- [entry.md](entry.md) — global contracts and decisions D5/D6.
- [plan.md](../plan.md) §3.7 (visual system/states/motion), §3.8 (responsive), §3.9
  (accessibility), §7.3 (manual review/evidence), §7.4 (Gate D).
- `apps/editor/src/styles/app.css`, `tokens.css`, `App.tsx`, `AppHeader.tsx`, `ToolRail.tsx`,
  `CanvasToolbar.tsx`, `StatusBar.tsx`, `Inspector.tsx`, `DocumentPanel.tsx`, `PinEditor.tsx`,
  `PinList.tsx`, `Dialog.tsx`, `Popover.tsx`, `Toast.tsx`.
- `apps/editor/test/*.spec.ts`, `playwright.config.ts`, and the baseline screenshots under
  `reviews/assets/`.

## Confirmed context

- The shell is now 44px header / 64px rail / flexible artboard / 296px inspector / 30px status.
- There is no responsive CSS except the reduced-motion rule.
- No inspector collapse exists.
- The baseline 1024px screenshot showed clipped inspector values and a three-line status bar.
- Playwright defaults to 1280×720; evidence must use explicit viewports.

## Contract

1. **1180px and below:**
   - Tool rail stays 60–64px.
   - Inspector becomes 264px with independent vertical scrolling.
   - Header command gaps tighten; the document identity and commands remain visible.
   - Status bar keeps its essential items; no wrapping into more than two lines.
2. **1024px and below (supported narrow target):**
   - Header wraps into two rows: brand/document identity, then the command group.
   - All file commands remain visible and at least 24px high.
   - Inspector stays docked at 264px with internal scrolling; no horizontal clipping of labels,
     inputs, or numeric values.
   - Status bar shows only: message, warnings badge, zoom, pins, dirty state, Details. Hide the
     solver item via CSS class (do not delete the data).
   - Long file names and technical values wrap or ellipsize with a `title`/accessible full value.
     Use `minmax(0, …)`, `min-width: 0`, `overflow-wrap`, and ellipsis as appropriate.
   - No document-level horizontal overflow at 1024×768.
   - Under 1024px is a documented limitation, not a supported target; do not add a mobile layout.
3. **Inspector collapse:**
   - Add `inspector-collapse` in the inspector tab header (accessible name “Collapse inspector”).
   - App owns `inspectorCollapsed` (default open, including at 1024px — decision D5).
   - Collapsed: the workspace grid removes the inspector column and the artboard expands; a
     visible `inspector-open` button (“Inspector”) floats in the artboard pane to restore it.
   - Collapsing/expanding must not lose selected pin, tab, drafts, or scroll-critical state
     (both tab panels stay mounted; the inspector element may be hidden, not unmounted).
   - Focus must move sensibly: to `inspector-open` when collapsing, and to the active tab or
     heading when expanding.
4. **State completeness audit:**
   - Every interactive control has visible hover, pressed, focus-visible, and disabled states
     where applicable; no control relies only on colour.
   - Pin states: movable circle vs fixed square+cross; selected ring + thicker stroke; dragging
     state; text repeats state in the list/editor.
   - Dirty state is text (`Clean`/`Unsaved`), not a colour dot alone.
   - Warnings have icon + text; errors have text + action.
   - All targets are at least 24px; pin hit area remains at least 26px.
   - Transitions are limited to 120ms background/border/focus; no layout animation; reduced-motion
     collapses them.
   - Fix any missing/incorrect states found by inspection; do not redesign beyond the contract.
5. **Evidence:**
   - Add `apps/editor/test/ui-evidence.spec.ts`, gated by `UI_WRITE_EVIDENCE=1`, that captures
     screenshots (ordinary test runs do not write files):
     - 1440×900: empty, loaded, selected pin, Details open, warnings, Help dialog, delete toast,
       save options.
     - 1024×768: loaded, selected, inspector collapsed, header reflow.
   - Write to `md/features/002_ui_refactor/reviews/assets/after-*.png`.
   - Do not make pixel snapshots a gate; the test writes evidence only.
6. **Responsive tests** — add `apps/editor/test/responsive.spec.ts`:
   - 1440×900: header/rail/artboard/inspector/status are visible; artboard is the widest region.
   - 1024×768: document scroll width ≤ client width; inspector width 264; header has two rows;
     solver item hidden; Details still reachable; warnings badge reachable.
   - Collapse/expand: artboard grows, `inspector-open` restores, selected pin/tab preserved,
     focus moves sensibly.
   - Long file name and long warning text do not cause horizontal overflow; full values remain
     available (title or accessible text).
7. **Manual/recorded checks:**
   - Keyboard-only pass: import, add/select/rename/lock/strength/position/nudge/delete/undo,
     tabs, Details, save options, Help, dialogs.
   - Visible focus on every interactive control.
   - No colour-only state.
   - Contrast spot checks for body/secondary text, accent button text, warnings, danger text,
     borders; record approximate ratios. If a pair is below 4.5:1 (normal text) or 3:1
     (large/UI), adjust tokens and re-check.
   - Reduced-motion mode: transitions effectively off; no motion-dependent feedback.
   - No console errors.
   - Compare with the baseline screenshots and record what changed.

## Validation

```bash
npm run typecheck
npm test
npm run test:e2e:editor
npm run build
UI_WRITE_EVIDENCE=1 npx playwright test apps/editor/test/ui-evidence.spec.ts
```

Then run the responsive spec on its own and confirm all screenshots exist with non-zero size.

## Acceptance criteria

- 1180/1024 reflow matches the plan; no horizontal overflow or clipped values at 1024×768.
- Inspector collapse/expand works without losing state; focus moves sensibly.
- Hover/pressed/focus/disabled/selected states are complete and colour-independent.
- Reduced motion and target sizes pass the audit.
- Before/after evidence exists at 1440 and 1024; contrast/keyboard checks are recorded.
- All tests pass.

## Out of scope / do not change

- Do not add a mobile-first drawer, touch gestures, dark mode, or theme switching.
- Do not add breakpoints below 1024px or claim support under 1024px.
- Do not add pixel-regression baselines as a gate.
- Do not change behaviour or data to make layout easier.
- Do not add dependencies.

## Stop conditions

- A 1024px layout cannot fit without clipping or hiding an essential command → stop and report;
  do not silently drop a required action.
- Inspector collapse loses drafts/selection or breaks focus → stop.
- A contrast pair fails and fixing it would change the approved palette materially → report the
  pair and proposed token change for approval.
- No browser is available for screenshots → record the limitation and stop for Gate D; do not
  claim visual review passed.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include screenshot paths, measured overflow results, contrast spot
checks, and any unverified visual/a11y items. This is **Gate D**; stop for orchestrator/human
review before documentation/final verification.
