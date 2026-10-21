# 13 — Warnings badge and Document-tab focus

Batch D (Interaction) · Depends on: 05, 09 · Blocks: 14.

## Goal

Turn the status-bar warnings count into an explicit, accessible badge that opens the Document tab
and moves focus to the warnings list. The badge is hidden at zero; Details always reports the
count.

## Read first

- [entry.md](entry.md) — global contracts and decisions D6/D12.
- [plan.md](../plan.md) §3.4 (status/warnings/Details), §3.3 (Document warnings), §5.6
  (warnings and diagnostics), §3.9 (no colour-only meaning).
- `apps/editor/src/components/StatusBar.tsx` (task 05), `Inspector.tsx` / `DocumentPanel.tsx`
  (tasks 07/09), `App.tsx` (`activeInspectorTab`), and `state/editorState.ts`
  (`dismissWarning`, `warnings`).
- `apps/editor/test/editor.spec.ts`, `inspector-history.spec.ts`, `rig-save-load.spec.ts` for
  warning assertions.

## Confirmed context

- Status bar currently renders a plain warnings count (`status-warnings`) always.
- Details (task 05) has `details-warnings` always.
- Warnings live in the Document tab and are dismissible by ID; `warning-list` has
  `tabIndex={-1}` from task 09.
- Tabs are owned by `App`; adding a pin is the only current auto-switch.

## Contract

1. **Badge:**
   - When `warnings.length > 0`, render a button `status-warnings` with a warning icon, visible
     text `Warnings: <n>`, and an explicit accessible name such as
     “Warnings: 2. Show warnings in the Document tab.”
   - When zero, render nothing (no empty/zero badge). `details-warnings` still shows `0`.
   - Do not rely on colour alone: icon + text.
   - Target at least 24px high.
2. **Activation:**
   - Clicking the badge sets the active inspector tab to `document` and requests focus on the
     warnings list.
   - Implement the focus request with a token/counter in `App` (for example
     `warningsFocusRequest`), passed to `DocumentPanel`. After the tab becomes visible, focus the
     warnings list (`tabIndex={-1}`) or its heading. Do not use a fragile arbitrary timeout.
   - If the Document tab is already active, activating the badge still focuses the list.
   - Do not change any other auto-switch behavior.
3. **Dismissal:**
   - Dismissing a warning updates the badge count; dismissing the last warning removes the badge.
   - If focus was inside the removed warnings UI, move it to a stable focusable control (the
     Details button) rather than leaving focus on a removed element.
   - Existing warning messages/codes and dismissal behavior are unchanged.
4. **Details:** keep `details-warnings` always visible and in sync. Do not duplicate the full list
   in Details.
5. **Tests:**
   - Update every assertion that expected `status-warnings` to be `0` or a persistent count:
     assert the badge is absent at zero, and read `details-warnings` via the Details helper.
   - Add a test: import the unsupported-content fixture, click the badge, assert the Document tab
     is selected, the warnings list is visible and focused, and the count matches.
   - Add a test: dismiss warnings until zero; the badge disappears, Details reports zero, and
     focus is not lost.
   - Add a test: clicking the badge when Document is already active focuses the list.
   - Keep the existing warning-content assertions (codes/messages/Dismiss).

## Validation

```bash
npm run typecheck
npm test
npm run test:e2e:editor
npm run build
```

Manual check: badge is noticeable without dominating; keyboard activation opens and focuses the
list; Escape/dismiss behavior remains sensible; zero warnings leaves no empty badge; Details
always reports the count; no console errors.

## Acceptance criteria

- Badge is an accessible button only when warnings exist.
- Activation opens and focuses the Document warnings list reliably.
- Dismissing the last warning removes the badge and preserves focus.
- Details count always matches; no colour-only cue.
- Warning coverage still passes.

## Out of scope / do not change

- Do not change warning generation, deduplication, or dismissal semantics.
- Do not add toast notifications for warnings or a second warning list.
- Do not auto-open the Document tab except on badge activation.
- Do not change the Details popover structure.

## Stop conditions

- Focus cannot move to the warnings list reliably after a tab switch → stop and report the
  approach; do not leave focus on a hidden or removed element.
- Hiding the badge at zero breaks a required status signal → re-check the plan; do not keep a
  zero badge silently.
- Dismissing a warning changes the warning IDs or reorders unrelated warnings → stop.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the focus-request mechanism and the updated warning tests.
