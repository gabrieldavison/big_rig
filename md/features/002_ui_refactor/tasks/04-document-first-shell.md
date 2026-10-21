# 04 — Document-first shell: header, tool rail, canvas toolbar

Batch B (Shell) · Depends on: 03 · Blocks: 05, 06, 10, 11.

## Goal

Replace the fake title bar, dense main toolbar, and oversized tool palette with the approved
document-first shell: a compact header with document identity and file commands, a slim icon+label
tool rail, and a canvas toolbar floating inside the artboard. Keep the old inspector and status
bar temporarily so this task stays bounded; they are replaced in tasks 05–09.

## Read first

- [entry.md](entry.md) — global contracts, especially D2/D9 and the temporary-staging note below.
- [plan.md](../plan.md) §3.1 (shell/layout), §3.2 (tools), §3.6 (error feedback), §3.9
  (landmarks), §4.1 (component tree).
- `apps/editor/src/App.tsx`, `components/Toolbar.tsx`, `ToolPalette.tsx`, `Artboard.tsx`,
  `StatusBar.tsx`, `Inspector.tsx`, and `styles/app.css`.
- `apps/editor/src/state/viewport.ts` for fit/100% math.

## Confirmed context

- `App.tsx` renders `.title-bar` (fake close square, app name, core version), `Toolbar`,
  `.workspace` with `ToolPalette | Artboard | Inspector`, `StatusBar`, hidden file inputs,
  dialogs, error banner, and drop overlay.
- `Toolbar` contains Import, Save, Load, a permanent `Embed source` checkbox, Export, Undo,
  Redo, Reset, and a long note.
- `ToolPalette` contains tools, duplicate selected-pin lock/delete actions, an 11-row shortcut
  table, and a footer note.
- `Artboard` returns `<main className="artboard-pane">` and renders its own Fit/100% controls
  (`artboard-view-controls`) plus the SVG surface.
- **Staging rule:** until task 06 creates the save-options popover, task 04 must keep a
  temporary `embed-source` checkbox in the header so embedded-save tests remain green. Task 06
  removes it. Do not ship batch B without task 06.

## Contract

1. **Add `components/AppHeader.tsx`:**
   - `<header className="app-header">`, 44px high, document identity on the left, file commands
     on the right.
   - `h1` brand `big_rig` keeps `data-testid="app-title"`.
   - Document identity: file name or `No document` (`header-document-name`) and dirty text
     `Unsaved` / `Clean` (`header-dirty`). Use the existing `state.dirty`; do not add persistence.
   - Commands in one visible group, preserving IDs and accessible names: `import-button`
     “Import…”, `load-rig` “Load Rig…”, `save-rig` “Save Rig”, `export-svg` “Export SVG”.
     Keep current disabled rules (`loading`, `canSaveRig`, `canExport`).
   - Keep the temporary `embed-source` checkbox here for tasks 04–05 only. Label it
     “Embed source” and keep `data-testid="embed-source"`.
   - Remove the long explanatory note; move essential explanations to titles/Help later.
   - Render the error banner immediately below the header (same `error-banner`/`dismiss-error`
     IDs and `role="alert"`).
2. **Add `components/ToolRail.tsx`:**
   - `<nav aria-label="Tools">`, 64px wide, vertical.
   - Select, Add Pin, Pan buttons with inline SVG icons + short labels; keep
     `tool-select`, `tool-add-pin`, `tool-pan` and `aria-pressed`. Keep titles/shortcut hints.
   - Remove selected-pin lock/delete, the shortcut table, and the footer note from the rail.
   - Do **not** add a dead Help button; task 10 adds it with the help dialog.
3. **Add `components/CanvasToolbar.tsx`** and `components/ArtboardPane.tsx`:
   - `ArtboardPane` is the `<main aria-label="Artboard">` landmark and positions the floating
     `CanvasToolbar` at the top of the artboard area.
   - `CanvasToolbar` contains Undo, Redo, Reset Pose (IDs `undo-button`, `redo-button`,
     `reset-pose`), Fit (`fit-view`, accessible name “Fit”), and 100% (`zoom-100`, accessible
     name “100%”). Do not add Mesh yet; task 09 moves it here.
   - Move Fit/100% out of `Artboard`. App owns the callbacks: Fit sets `fitted: true`; 100% sets
     `zoom: 1`, centers on `artwork.workingViewBox`, `fitted: false`. Preserve the viewport math
     and disabled behavior when no artwork exists.
   - `Artboard` changes its root from `<main className="artboard-pane">` to a non-landmark host
     `<div className="artboard-host" ref={mainRef}>`; all `artboard-*`, `mesh-*`, `pin-*`, and
     `artwork-*` IDs stay unchanged. Remove the old `artboard-view-controls` block.
4. **Layout:** update `App.tsx` composition to header / workspace (rail, artboard pane,
   inspector) / status bar, with the error banner below the header. Preserve the `.app-shell`
   wrapper from task 03 (it carries `display: contents` and the dialog `inert` behavior); include
   the header, workspace, error banner, and status bar inside it. Update `.app`, `.workspace`,
   and new classes in `app.css` for a 44px header, 64px rail, flexible artboard, 296px inspector,
   and the current status bar height. Remove `.title-bar`, `.toolbar`, `.toolbar__*`,
   `.panel--tools`, `.tool-list`, `.tool-button*`, `.shortcut-list`, `.pin-action-list`, and dead
   CSS. Keep `.panel--inspector` and the existing inspector/status content for now.
5. **Preserve all file flows:** hidden file inputs, drag/drop, dirty prompt, mismatch dialog,
   error banner behavior, and `embedSource` state.
6. **Core version:** remove `core-version` from the header/title bar. It returns in the Details
   popover in task 05. Update the smoke test in this task; task 05 adds it back inside Details.

## Tests to update in this task

- `apps/editor/e2e/editor.smoke.spec.ts`: no `core-version` assertion until task 05; keep title,
  `app-title`, and h1.
- `apps/editor/test/editor.spec.ts`: header command names/IDs; Fit/100% still work; remove any
  title-bar/toolbar expectations; tool IDs unchanged.
- `apps/editor/test/pins.spec.ts`: replace `selected-pin-label` with the inspector heading or
  `status-selected-pin` (both still exist); replace `pin-lock-toggle` with
  `pin-row-lock-pin-1` (Inspector still has it until task 07); replace `pin-delete` with
  `inspector-pin-delete`.
- Keep `embed-source` assertions unchanged (temporary checkbox).
- `inspector-history`, `rig-save-load`, `export`, `m3-visual-export`, and `example-fixtures`
  should only need changes where they referenced removed chrome. Verify each before editing.

## Validation

```bash
npm run typecheck
npm test
npm run test:e2e:editor
npm run build
```

Manual check at 1440×900: no fake title-bar close square, no bevel buttons, no permanent shortcut
table, no duplicate lock/delete in the rail; header commands remain on one line; artboard is
visually dominant; import/load/save/export/drag-drop still work; error banner appears below the
header; no console errors.

## Acceptance criteria

- The shell is document-first and has only one header/toolbar system.
- Header, rail, canvas toolbar, and landmarks match the plan; IDs are preserved or moved.
- Fit/100%, undo/redo/reset, file commands, embed save, and drag/drop still work.
- All 33 editor tests pass (updated only for intentionally moved/removed controls).
- No core/fixture/runtime changes.

## Out of scope / do not change

- Do not redesign the inspector or status bar yet (tasks 05–09).
- Do not add the Mesh toggle, Help button, Details popover, save-options popover, or tabs.
- Do not change import/load/save/export logic or history semantics.
- Do not remove the temporary embed checkbox yet; task 06 owns its replacement.

## Stop conditions

- Moving Fit/100% requires changing viewport math or breaks zoom/pan → stop and report.
- The shell cannot keep the artboard dominant at 1440px without hiding essential commands →
  stop and report the layout conflict.
- A test depends on removed chrome in a way that cannot be updated without changing behaviour →
  stop; do not delete coverage.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. List every test ID that moved or was removed and the temporary embed
checkbox status.
