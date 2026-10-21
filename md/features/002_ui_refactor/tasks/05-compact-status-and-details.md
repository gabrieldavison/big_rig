# 05 — Compact status bar and Details popover

Batch B (Shell) · Depends on: 04 · Blocks: 07, 13, 14.

## Goal

Replace the 15-metric status bar with a compact live task bar plus a Details popover that holds
the technical diagnostics. Keep the message, warnings count, zoom, pins, solver, dirty state, and
the Details trigger visible.

## Read first

- [entry.md](entry.md) — global contracts and decisions D6/D9/D12.
- [plan.md](../plan.md) §3.4 (status, warnings, Details), §3.9 (popovers/landmarks), §5.6
  (warnings and diagnostics), §7.2 (coverage).
- `apps/editor/src/components/StatusBar.tsx`, `App.tsx`, `components/Popover.tsx` (task 03),
  `styles/app.css`, and `state/editorState.ts` for the available fields.
- Baseline screenshots under `reviews/assets/baseline-*.png` for the density being replaced.

## Confirmed context

- The current status bar always renders: message, source, hash, rig, zoom, vertices, triangles,
  dilation, warnings, pins, selected pin, solver type, solve time, mesh time, preview time, and
  dirty state.
- All of those values are available from `EditorState` / `RigEditorState` / `ArtworkState`.
- The existing test IDs are `status-*`; D9 keeps them when a value moves into Details.
- The title bar’s `core-version` was removed in task 04; Details restores it.

## Contract

1. **Status bar (always visible):**
   - 30px high; `<footer aria-label="Status">`.
   - Status message (`status-message`) as a polite live region; truncate with ellipsis and a
     `title`/accessible full value.
   - Warnings count (`status-warnings`) — keep it as a plain count chip in this task; task 13
     turns it into the interactive badge.
   - Zoom (`status-zoom`), pins (`status-pins`), solver type (`status-solver-type`), and dirty
     state (`status-dirty` with `data-dirty`) remain.
   - **Details** button (`details-button`) with `aria-expanded` and `aria-controls`.
   - Remove source, hash, rig, vertices, triangles, dilation, selected pin, solve, mesh time,
     and preview time from the bar.
2. **Details popover** (use the task 03 `Popover` primitive; `details-popover`):
   - Trigger opens/closes it; `aria-expanded` reflects state; clicking the trigger again closes.
   - Escape and outside pointerdown close it; focus returns to `details-button`.
   - Escape inside the popover must not also trigger the app-level Escape (selection clear). Use
     `stopPropagation` in the primitive or a shared “popover open” guard; add a regression test.
   - Content groups:
     - **Document** — source file (`status-source-name`), SHA-256 prefix (`status-source-hash`,
       keep the current 8-character-plus-ellipsis format), rig file/mode/hash
       (`status-rig-file`, keep `data-hash-status`).
     - **Mesh** — vertices (`status-vertices`), triangles (`status-triangles`), dilation
       (`status-dilation`), generator name/version (`details-generator`), last rebuild
       (`status-mesh-time`).
     - **Solver** — type (`details-solver-type`), tolerance (`details-tolerance`), weights
       (`details-weights`), last solve (`status-solve`), last preview (`status-preview`).
     - **Selected pin** — name (`status-selected-pin`) and position (`details-pin-position`).
     - **Warnings** — count (`details-warnings`), always shown even at zero.
     - **About** — `core-version` (`core {version}`) and “SVG puppet warp”.
   - Use definition lists / labelled sections; long values wrap or ellipsize with a title.
   - The popover is not modal; do not trap focus. It must be keyboard-reachable and dismissible.
3. **Empty/loading states:** show `—`/`No document` consistently; Details must not crash when
   `artwork`/`rig` are null.
4. **CSS:** add the compact status bar and popover layout; no horizontal overflow at 1280px.
   Non-essential item hiding at 1024px is task 14.
5. **No store changes** are required. Use the existing state fields.

## Test helper additions

Add to `apps/editor/test/editorHelpers.ts`:

- `openDetails(page)` / `closeDetails(page)`;
- `detailsText(page, testId)` — open if needed, read text, close;
- `detailsNumber(page, testId)` — parse digits/commas;
- `detailsAttribute(page, testId, name)` — for `status-rig-file[data-hash-status]`.

Use these in every spec that reads a moved value. Do not leave a test reading a `status-*` ID
that is now only in the closed popover.

## Tests to update in this task

- `apps/editor/test/editor.spec.ts`: vertices/triangles/hash/source/timing-related status reads →
  Details helpers. `status-warnings` and `status-message` stay.
- `apps/editor/test/pins.spec.ts`: solve time and selected pin → Details helpers.
- `apps/editor/test/inspector-history.spec.ts`: vertices/triangles/solve/selected pin → Details
  helpers; solver type stays in the bar.
- `apps/editor/test/rig-save-load.spec.ts`: source/hash/rig/vertices/triangles/selected pin/solve
  → Details helpers; pins/dirty/warnings stay.
- `apps/editor/test/example-fixtures.spec.ts`: rig/source/hash/vertices/triangles → Details
  helpers.
- `apps/editor/e2e/editor.smoke.spec.ts`: open Details and assert `core-version`.
- Add a new test (same spec or `status-details.spec.ts`) for: open, Escape close with focus
  return, outside-click close, trigger toggle, Escape does not clear the selected pin, and all
  groups/values render for the fixture.
- Keep all existing behavioural assertions; only the access path changes.

## Validation

```bash
npm run typecheck
npm test
npm run test:e2e:editor
npm run build
```

Manual check at 1440×900: the status bar is one calm line; Details opens without shifting the
layout; values match the previous bar; keyboard Escape closes it and returns focus; opening it
does not change the document; no console errors.

## Acceptance criteria

- The bar contains only message, warnings count, zoom, pins, solver, dirty, Details.
- Details contains every moved diagnostic with preserved IDs and accessible grouping.
- Popover keyboard/dismissal/focus behavior passes, including the Escape propagation test.
- All editor tests pass with the new access path.
- No document/rig/export behavior changes.

## Out of scope / do not change

- Do not make the warnings chip interactive or hide it at zero (task 13).
- Do not add tabs, the Document panel, save options, or the delete toast.
- Do not remove `status-solver-type` from the bar (the plan keeps it).
- Do not change the import timings or inspector layout yet (tasks 07–09).

## Stop conditions

- A diagnostic has no reliable state source → stop and report; do not invent a value.
- The popover interferes with canvas pointer/keyboard handling → report and fix the primitive
  rather than leaving a modal-like overlay.
- Escape closing Details also deselects a pin and cannot be prevented cleanly → stop and report.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. List the final status-bar items and Details test IDs.
