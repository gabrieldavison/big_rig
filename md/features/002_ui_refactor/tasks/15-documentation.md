# 15 — Documentation: UI guidelines and README

Batch F (Documentation) · Depends on: 14 · Blocks: 16.

## Goal

Rewrite the editor UI documentation to match the implemented interaction model, and update the
README’s editor workflow, layout description, shortcuts, and limitations. No code changes.

## Read first

- [entry.md](entry.md) — global contracts and decisions.
- [plan.md](../plan.md) §1–§3 (outcome, scope, design contract), §5 (flows), §7.3 (review
  evidence), §10 (definition of done).
- `docs/ui-guidelines.md` (current claims), `README.md` (Quick start, Editor workflow,
  Repository layout, Documentation, Known limitations).
- The implemented UI and `reviews/assets/after-*.png` from task 14.
- `docs/technical-approach.md` and `docs/rig-format.md` only to avoid contradicting them; do not
  rewrite them.

## Confirmed context

The current UI guidelines describe the pre-refactor UI and are now wrong in many places:

- Geneva-first typography, 12px body, bevel controls, 152px tools / 232px inspector;
- a permanent toolbar with `Embed source`;
- a permanent shortcut table in the tool palette;
- duplicate pin lock/delete in tool palette, pin row, and selected-pin editor;
- mesh visibility as an inspector checkbox;
- a 15-metric status bar;
- no tabs, Details popover, Help dialog, save-options popover, delete toast, or inspector
  collapse;
- “pin add/select/move/lock/delete behave the same from artboard, pin list, or selected-pin
  controls” — no longer true (one editor + keyboard).

The README similarly says “three-pane editor”, describes the status bar as showing source hash,
mesh counts, dilation, solver, timings, and warning count, and does not mention the new
interactions.

## Contract

1. **Rewrite `docs/ui-guidelines.md`** as the implemented contract. Required sections:
   - **Direction:** contemporary desktop utility with a subtle classic-Mac influence; structure
     and restraint, no fake window chrome/bevels; system font, 13px base, neutral surfaces,
     1px rules, restrained accent.
   - **Shell and layout:** header (document identity + file commands), 64px tool rail, dominant
     artboard with canvas toolbar, docked `Pins`/`Document` inspector, compact status bar with
     Details; 1180/1024 reflow and the supported/unsupported width boundary.
   - **Tokens and controls:** the final token values/roles, control heights, radii, spacing,
     hover/pressed/focus/disabled, one shadow for overlays, reduced motion.
   - **Tools and selection:** Select/Add Pin/Pan, sticky Add Pin, Space/middle-button pan,
     selection in canvas/list/editor, pin shapes and states, cursor behavior.
   - **Keyboard:** grouped shortcuts including Tab/Shift+Tab cycling (scoped to the pin context),
     F2, L, Delete/Backspace, Escape precedence, undo/redo, reset, fit/zoom, Help; note global
     suppression in inputs/dialogs and platform-aware modifier labels.
   - **Inspector:** Pins tab (list, inline rename, editor with fixed/strength/X/Y/rest/delete,
     empty states) and Document tab (artwork, mesh, solver, warnings, advanced disclosures).
   - **Status, Details, and warnings:** what stays visible; what is in Details; badge behavior;
     warning dismissal.
   - **Save/load/export/help:** save-options popover and Embed source; dirty prompts; mismatch
     dialog; Help dialog.
   - **Feedback and recovery:** delete undo toast + revision/document guard; busy/loading/error states;
     dialogs, focus trap/restore, inert background.
   - **Accessibility:** landmarks, tabs/popovers/dialogs/toasts semantics, focus visibility,
     24px targets, colour independence, reduced motion, contrast spot checks. State clearly that
     no formal WCAG certification or screen-reader session was performed.
   - **Preservation and non-goals:** no engine/rig/export changes; no animation, mobile, dark
     mode, new pin types, or dependencies.
   - Link to the feature plan/investigation and keep links valid.
2. **Update `README.md`:**
   - Quick start: current first-run experience (empty state with Open SVG, then import; the
     status bar is compact; Details holds diagnostics).
   - Editor workflow: header commands, tool rail, Pins/Document tabs, selected-pin editor
     (strength numeric, X/Y), inline rename, delete toast/undo, Details popover, save options,
     Help dialog, inspector collapse, 1024px limitation.
   - Shortcuts: update to the final contract and remove the claim that shortcuts are listed in
     the tool palette.
   - Repository layout: replace “three-pane editor” with the document-first description.
   - Documentation index: update the UI-guidelines summary.
   - Known limitations: keep true engine limitations; add that widths under 1024px are not a
     supported layout, and do not claim formal WCAG/screen-reader verification.
3. **Do not edit** `docs/technical-approach.md` or `docs/rig-format.md` unless a UI reference is
   factually wrong. If one is wrong, make the minimal correction and list it.
4. **No code, tests, fixtures, or package changes.**
5. Keep the docs concise and concrete; do not paste the whole plan.

## Validation

```bash
npm run typecheck
npm test
npm run test:e2e:editor
```

Documentation checks:

- Relative links in both files resolve to existing paths (`grep -o ']([^)]*)'` and check).
- No stale claims remain: search for `152px`, `232px`, `Geneva`, `bevel`, `Embed source`
  checkbox, “shortcut table”, “three-pane”, `status bar shows the source hash`, `10–12px`.
- The described controls/IDs match the implementation (spot-check against the final source).
- Screenshot references (if any) point to files that exist.

## Acceptance criteria

- UI guidelines describe the implemented shell, controls, interactions, states, and
  accessibility honestly, with no pre-refactor claims.
- README quick start/workflow/layout/shortcuts/limitations match the implementation.
- Links resolve; no code or test changes; all validation commands still pass.

## Out of scope / do not change

- Do not document unapproved features or claim formal accessibility certification.
- Do not rewrite engine/rig-format documentation.
- Do not add design-tool files, images, or new docs beyond what the plan requires.
- Do not change code to match the docs; report a mismatch instead.

## Stop conditions

- The implementation differs materially from the approved plan → stop and report the mismatch;
  do not document a contradiction as if it were approved.
- A required claim cannot be verified (for example screen-reader behavior) → document it as
  unverified, not as passing.
- Documentation changes would require touching code outside docs/README → stop.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. List the rewritten sections, updated README sections, and any
unverified claims.
