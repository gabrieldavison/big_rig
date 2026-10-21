# 03 — Shared primitives: icons, popover, tabs, toast, dialog focus

Batch A (Foundations) · Depends on: 02 · Blocks: 04–13.

## Goal

Build the small set of shared UI primitives the new shell needs, and upgrade the existing modal
`Dialog` with a real focus trap, initial focus, focus restoration, and background inertness.
Primitives are consumed by later tasks; only `Dialog` has a current consumer and must be fully
tested here.

## Read first

- [entry.md](entry.md) — global contracts and decisions.
- [plan.md](../plan.md) §3.1–3.6 (shell, tools, inspector, status, feedback/dialogs), §3.7
  (iconography, motion), §3.9 (accessibility contract), §4.2 (state ownership).
- `apps/editor/src/components/Dialog.tsx`, `App.tsx` (dialog usage), `tokens.css`, and the modal
  styles in `app.css`.
- `apps/editor/src/components/Toolbar.tsx`, `ToolPalette.tsx`, `StatusBar.tsx` for the control
  patterns the primitives must support.

## Confirmed context

- `Dialog` currently renders a backdrop and a labelled `role="dialog"` panel, handles Escape when
  `onCancel` exists, and relies on `autoFocus` on one action. It has no focus trap, no focus
  restoration, and does not make the background inert.
- The two current dialogs are the unsaved-changes prompt and the source-mismatch prompt. Their
  IDs/text must be preserved.
- No popover, tab, toast, or icon module exists. `visually-hidden` already exists.
- No DOM test environment (jsdom) is installed; do not add one.

## Contract

1. **`components/icons.tsx`** — inline SVG React components:
   - Select, AddPin, Pan, Undo, Redo, Reset, Mesh, Fit, Zoom100, Help, Details, SaveCaret,
     Warning, Close.
   - 16–20px (`width`/`height` props with sensible defaults), `stroke="currentColor"`,
     `strokeWidth={1.5}`, `fill="none"` unless a mark needs fill, `aria-hidden="true"` by default.
   - No icon font, package, or runtime dependency.
2. **`components/Popover.tsx`** — non-modal anchored popover primitive:
   - Props: `open`, `onClose`, `triggerRef`, `testId`, `label`, `children`, optional `className`.
   - Returns `null` when closed. When open, renders a labelled `role="dialog"` with
     `aria-modal="false"` (or an equivalent accessible non-modal container) and `data-testid`.
   - Escape closes; a pointerdown outside both popover and trigger closes; focus returns to the
     trigger for Escape/outside dismissal. Escape must stop propagation so the app-level Escape
     handler does not also clear the pin selection.
   - Does not trap focus and does not manage `aria-expanded`; the consumer owns trigger
     attributes (`aria-expanded`, `aria-controls`).
   - Use `position: absolute` inside a positioned wrapper; add base `.popover` styles.
3. **`components/TabBar.tsx`** — tab list primitive:
   - Props: `items: { id: string; label: string }[]`, `activeId`, `onChange`, `ariaLabel`,
     `testIdPrefix`.
   - Renders `role="tablist"` with `role="tab"` buttons, `aria-selected`, `aria-controls`,
     stable IDs, and roving `tabIndex` (active tab 0, others -1).
   - ArrowLeft/ArrowRight/Home/End move and activate; the consumer renders
     `role="tabpanel"` panels with `aria-labelledby`.
   - Do not unmount panels in the primitive; the consumer decides.
4. **`components/Toast.tsx`** — transient message primitive:
   - Props: `testId`, `children`, `actions`, `onDismiss`, optional `tone`.
   - `role="status"`, `aria-live="polite"`, visible text; includes a `Dismiss` action and a close
     control with an accessible name.
   - No internal timeout; the consumer owns timing and history guards.
5. **`Dialog.tsx` upgrade:**
   - Add `initialFocusTestId?: string`. On mount, focus the element with that test ID inside the
     dialog; fall back to `[data-autofocus]`, `[autofocus]`, then the first focusable element.
   - Trap `Tab` / `Shift+Tab` inside the dialog, wrapping at both ends.
   - Escape continues to call `onCancel` when provided and must not bubble to app-level
     shortcuts.
   - Capture `document.activeElement` on mount and restore it on unmount (if still connected).
   - While mounted, set `inert` on the `.app-shell` wrapper (add the wrapper in `App.tsx`) and
     restore its previous `inert` value on unmount. The `.app-shell` wrapper should use
     `display: contents` so it does not change layout.
   - Preserve `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, `data-testid`, and all
     current dialog text/IDs.
   - Pass `initialFocusTestId="dirty-save"` and `initialFocusTestId="mismatch-cancel"` from
     `App.tsx`; remove the ad-hoc `autoFocus` props if they are now redundant.
6. **Styles:** add `.popover`, `.tab-list`, `.tab`, `.toast`, `.toast__actions` base styles using
   the new tokens; one restrained shadow for popover/dialog only. Add a `display: contents`
   `.app-shell` rule. Keep reduced-motion behavior.
7. Do not consume Popover/TabBar/Toast in the shell yet unless a current control needs it. Do not
   add dead placeholder controls.

## Validation

```bash
npm run typecheck
npm test
npm run test:e2e:editor
npm run build
```

Add `apps/editor/test/dialog.spec.ts` (use `editorHelpers.ts` from task 01) covering:

- Unsaved-changes dialog: while dirty, choose another file; the dialog is modal; initial focus is
  `dirty-save`; Tab and Shift+Tab stay inside; `.app-shell` is inert; Escape closes it and focus
  returns to the previously focused Import control.
- Source-mismatch dialog: load a rig against a different SVG; initial focus is `mismatch-cancel`;
  Escape cancels; focus returns to the invoking Load Rig control.
- The dialog remains labelled and exposes `aria-modal="true"`.
- No console errors.

Popover/TabBar/Toast have no current consumer; their behaviour is covered by tasks 05, 06, 07, and
12. Confirm they compile and are exported.

## Acceptance criteria

- Icons are inline, token-coloured, and dependency-free.
- Popover, TabBar, and Toast have stable, documented props and base styles.
- Dialog traps focus, sets initial focus, restores focus, and makes the background inert.
- Existing unsaved/mismatch flows and all 33 existing tests still pass, plus the new dialog tests.
- No visual/behavioural changes outside dialogs and unused primitive styles.

## Out of scope / do not change

- Do not build the new header, tool rail, status bar, inspector tabs, Details popover, save
  options, shortcut help, or delete toast yet.
- Do not change the unsaved/mismatch dialog wording or IDs.
- Do not add dependencies or a DOM test environment.
- Do not change core, fixtures, docs, or the runtime example.

## Stop conditions

- Focus trap/restoration cannot be made reliable with the current dialog structure → stop and
  report; do not ship a partial trap.
- `inert` on the shell interferes with dialog rendering or React updates → report and propose an
  alternative before changing the contract.
- A primitive requires a dependency or a cross-app token change → stop.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the primitive prop signatures and the dialog focus behaviour.
