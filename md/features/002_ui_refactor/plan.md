# Plan: big_rig — Editor UI Refactor

**Feature:** `002_ui_refactor`  
**Status:** Interaction contract agreed; planning artifacts only  
**Date:** 2026-10-20  
**Investigation:** `investigation.md`

---

## 1. Product outcome

The editor should feel like a well-made desktop utility: the artwork is the document, the next useful action is obvious, and controls are visible, compact, and calm. The refactor is successful when:

1. A new user can start from the empty editor without reading a manual.
2. The artboard remains visually dominant at 1440px and 1024px.
3. Pin selection and editing happen in one predictable place.
4. Technical diagnostics are available on demand, not permanently competing with the document.
5. Every destructive action is visibly recoverable.
6. The whole editor is keyboard-operable, focus is always visible, and no state relies on colour alone.
7. Existing import, pin, pose, mesh, solver, history, save/load, and export behaviour is unchanged.
8. The visual influence reads as thoughtful contemporary software with a subtle classic-Mac structure, not a 1995 costume.

---

## 2. Scope

### In scope

- `apps/editor` UI shell, components, CSS, tokens, and editor-local UI state.
- Document-first layout:
  - app header with document identity and file commands,
  - slim tool rail,
  - dominant artboard with a compact canvas toolbar,
  - docked inspector with `Pins` and `Document` tabs,
  - compact status bar with a Details popover.
- Interaction redesign:
  - Select / Add Pin / Pan tools with sticky Add Pin,
  - inline pin rename,
  - numeric X/Y position editing for movable pins,
  - strength slider plus numeric input,
  - Tab/Shift+Tab pin cycling, F2 rename, L lock/unlock, Delete/Backspace delete,
  - Escape semantics for drag, selection, and tool exit,
  - `?` shortcut-help dialog,
  - delete undo toast,
  - warnings badge and Document-tab focus,
  - save-options popover for `Embed source`,
  - actionable empty state.
- Visual system:
  - modern system typography,
  - neutral surfaces, 1px rules, small radii,
  - clear hover/pressed/focus/disabled states,
  - restrained accent and iconography,
  - removal of fake window chrome and bevel simulation.
- State design:
  - empty, loading, busy, ready, selected, dragging, warnings, error, destructive confirmation,
  - 1024px compact layout.
- Accessibility:
  - semantic tabs, popovers, dialogs, and toasts,
  - focus trap and restoration for modals,
  - 24px minimum targets,
  - visible focus and reduced-motion support,
  - keyboard operation for the complete pin workflow.
- Tests:
  - update existing Playwright workflows for the new DOM,
  - add coverage for the new interactions,
  - add a 1024px no-horizontal-overflow check.
- Documentation:
  - rewrite `docs/ui-guidelines.md`,
  - update the README editor workflow and shortcuts.
- Review evidence:
  - before/after screenshots at 1440px and 1024px.

### Out of scope

- `packages/core`, mesh generation, solvers, deformation field, path reconstruction, export format, rig schema, or migration.
- `apps/runtime-example` and its styles or API.
- New deformation capabilities, animation, keyframes, auto-rigging, or new pin types.
- Mobile/touch-first layout or gestures.
- Dark mode, theme switching, custom font loading, or design-token extraction across apps.
- New npm dependencies, icon packages, component libraries, or CSS frameworks.
- Formal WCAG certification, screen-reader session, or third-party visual-regression service.
- Git commits or repository history changes.
- A task backlog; this plan stops at the approval gate.

---

## 3. Design contract

### 3.1 Shell and layout

```
┌──────────────────────────────────────────────────────────────────────┐
│ big_rig · ink-gesture.svg · Unsaved          Import  Load  Save  Export │
├────────┬────────────────────────────────────────────────┬────────────┤
│        │ [Undo] [Redo] [Reset Pose]      [Mesh] [Fit] [100%]│ Pins | Doc │
│ Tools  │                                                │            │
│ Select │                  Artboard                      │ Pin list   │
│  Pin   │                                                │ + editor   │
│  Pan   │                                                │ or document│
│        │                                                │            │
│   ?    │                                                │            │
├────────┴────────────────────────────────────────────────┴────────────┤
│ Loaded rig · Warnings 2        Zoom 97%  Pins 6  MLS  Clean  Details  │
└──────────────────────────────────────────────────────────────────────┘
```

- **Header:** 44px desktop; contains an `h1` “big_rig”, document name, dirty state, and one visible command group.
- **Commands:** Import…, Load Rig…, Save Rig (with a save-options caret), Export SVG.
- **Canvas toolbar:** floating inside the artboard at top-left/top-right; Undo, Redo, Reset Pose; Mesh overlay toggle, Fit, 100%.
- **Tool rail:** 64px; Select, Add Pin, Pan with 20px inline-SVG icons and short labels; Help `?` at the bottom.
- **Inspector:** 296px at wide sizes, 264px at 1024px; two tabs; scrolls independently.
- **Status bar:** 30px; message on the left; warnings, zoom, pins, solver, dirty state, Details on the right.
- **No fake title-bar close square, menu bar, window widgets, or desktop metaphor.**

### 3.2 Tools, selection, and keyboard

Tools:

| Tool | Shortcut | Behaviour |
|---|---|---|
| Select | `V` | Click a pin to select. Drag a movable pin to pose. Click empty canvas to deselect. |
| Add Pin | `P` | Click the artwork to add a pin. **Stays active** for repeated placement. Added pin is selected. |
| Pan | `H` | Drag to pan. Middle-button drag and `Space` temporary pan also work. |
| Help | `?` | Opens the shortcut-help dialog. |

Selection and editing:

- The selected pin is visible in the artboard, the pin list, and the selected-pin editor.
- Arrow keys nudge by 1 unit; `Shift`+arrow by 5 units.
- `Tab` / `Shift+Tab` cycles pins in list order when focus is not in an input.
- `F2` activates inline rename for the selected pin.
- `L` locks/unlocks the selected pin.
- `Delete` / `Backspace` deletes the selected pin and shows the undo toast.
- `Escape`:
  1. cancels an active pin drag and restores the drag-start pose;
  2. otherwise clears the pin selection;
  3. if nothing is selected, returns to Select from Add Pin or Pan.
- Existing global shortcuts are preserved: undo/redo, reset pose, fit, zoom in/out, mesh toggle.
- Global shortcuts remain suppressed while typing in an input, textarea, select, or contenteditable element, and while a modal dialog is open.

### 3.3 Inspector

Two tabs, with stable state:

**Pins**

- Compact pin list:
  - each row selects the pin;
  - selected row uses `accent-soft` plus a 2px inset accent rule and `aria-pressed`;
  - row shows name and state (`Movable · 100%` / `Fixed · 100%`);
  - double-click or `F2` turns the name into an inline input;
  - `Enter`/blur commits, `Escape` reverts, empty names are rejected;
  - no duplicate lock/delete buttons in every row.
- Selected-pin editor:
  - heading shows the selected pin name and state;
  - a visible **Rename** action activates the inline name field in the list;
  - **Fixed (locked at rest)** checkbox;
  - **Strength** slider (`0–1`) plus numeric input; both remain synchronized;
  - **Position X / Y** numeric inputs for movable pins; disabled for fixed pins;
  - **Rest** readout;
  - **Delete Pin** button.
- Empty states:
  - no artwork: “Import an SVG to add pins” with an Import action;
  - no pins: “No pins yet” with an Add Pin action;
  - no selection: “Select a pin” with a short explanation.

**Document**

- **Artwork:** file name, path count, formatted working viewBox, source-space note. Raw hashes and timings are not here.
- **Mesh:** show/hide overlay is on the canvas toolbar; the Document tab keeps vertices, triangles, dilation, density, last rebuild, dilation/density inputs, and the advanced mesh disclosure.
- **Solver:** solver type, max iterations, fallback and inversion policies, tolerance/weights readouts; advanced settings remain collapsed by default.
- **Warnings:** count, severity, code, message, and per-warning Dismiss. The warnings badge in the status bar opens this tab and focuses the list.
- The long inspector footer is removed; essential explanations live in the relevant section or the shortcut-help dialog.

### 3.4 Status bar, warnings, and Details

Always visible:

- status message (live region);
- warnings badge only when count > 0 (`Warnings: 2` + icon);
- zoom percentage;
- pin count;
- solver type;
- `Clean` / `Unsaved`;
- **Details** button.

Details popover contains:

- document: source file, SHA-256 prefix, rig file/mode/hash status;
- mesh: vertices, triangles, dilation, generator, last rebuild;
- solver: type, tolerance, weights, last solve, last preview;
- selected pin: name and position;
- about: core version, “SVG puppet warp”.

The popover is dismissed by Escape, outside click, or activating the trigger again; focus returns to the trigger.

### 3.5 Save, load, export, and help

- **Import…** and **Load Rig…** keep their existing file inputs, validation, dirty prompt, and mismatch dialog.
- **Save Rig** remains a direct action.
- A caret beside **Save Rig** opens a save-options popover containing **Embed source** and a one-sentence explanation of paired vs embedded output.
- The current embed state is visible in the popover and in the status message after saving.
- **Export SVG** keeps its current output and naming.
- **Help (?)** opens a grouped shortcut dialog:
  - Tools, Pins, View, History;
  - platform-aware `Cmd/Ctrl` labels;
  - Escape closes; focus returns to the Help button.
- No permanent shortcut table remains in the tool rail.

### 3.6 Destructive actions, feedback, and dialogs

- Pin deletion is immediate but recoverable:
  - toast: “Pin ‘Wrist’ deleted.” with **Undo** and **Dismiss**;
  - visible for 8 seconds;
  - `role="status"` / `aria-live="polite"`;
  - dismisses immediately if another edit changes the revision, so Undo cannot revert the wrong action;
  - Undo is enabled only while the deletion is the latest history entry.
- Unsaved-changes and source-mismatch dialogs remain modal. Both must:
  - trap focus;
  - set initial focus to the safest primary action (Cancel for mismatch; Save Rig for unsaved changes);
  - restore focus to the invoking control;
  - make the background inert;
  - close on Escape where a cancel action exists.
- Import/mesh busy state:
  - status message + spinner in the status bar;
  - inspector `aria-busy` and disabled controls;
  - one paint before synchronous mesh work.
- Errors:
  - failed import stays in the canvas with a clear recovery action;
  - non-blocking errors appear in the error banner below the header;
  - warnings never disappear silently.

### 3.7 Visual system

**Direction:** contemporary desktop utility with a subtle classic-Mac influence. Structure and restraint carry the influence; obsolete chrome does not.

**Tokens (proposed; tune during review):**

| Token | Value / role |
|---|---|
| `--font-ui` | `-apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif` |
| `--font-size-body` | 13px |
| `--font-size-secondary` | 12px |
| `--font-size-meta` | 11px (non-essential labels only) |
| `--text-1` | `#1c1c1b` |
| `--text-2` | `#5f5f5b` |
| `--text-3` | `#777773` |
| `--surface-0` | `#f1f1ef` (app background) |
| `--surface-1` | `#fafaf9` (panels/header) |
| `--surface-2` | `#ffffff` (inputs, artboard page, popovers) |
| `--surface-3` | `#ececea` (hover/pressed neutrals) |
| `--border-1` | `#d4d4d0` |
| `--border-2` | `#a8a8a2` |
| `--border-strong` | `#6f6f6a` |
| `--accent` | `#2456a6` (selection, focus, primary emphasis) |
| `--accent-soft` | `#e6edf8` |
| `--warning-ink` / `--warning-bg` | `#6b4b00` / `#fff8dc` |
| `--danger-ink` / `--danger-bg` | `#8a1f1f` / `#fff0f0` |
| `--radius-sm` | 3px (controls) |
| `--radius-md` | 4px (panels/popovers) |
| Spacing | 4 / 8 / 12 / 16 / 24px |

**Controls:**

- Buttons: 28px standard, 24px compact; 1px border; 3px radius; neutral face.
- Hover: slightly darker neutral background.
- Pressed: darker neutral, no border-color bevel inversion.
- Primary: filled accent with white text, used sparingly (empty-state Open SVG; at most one primary action per state).
- Secondary: neutral surface with 1px border.
- Focus: 2px accent outline with 2px offset; never removed.
- Disabled: muted text and background, still present in layout.
- Inputs: 26px high, 1px border, white surface, clear focus.
- Slider: accent thumb/track; paired numeric input for precision.
- Cursor: pointer for buttons, grab/grabbing for movable pins and pan, crosshair for Add Pin.

**Layout and surfaces:**

- 1px rules, no bevels, no gradients, no textures, no drop shadows on panels.
- One restrained shadow for modal/popover separation only.
- Artboard page: white with a 1px border; no decorative shadow.
- Mesh wireframe: muted blue-grey, lower opacity than the artwork.
- Pin states: movable = circular target, fixed = square with cross, selected = dashed focus ring plus thicker state stroke. Shape and text repeat the state.

**Iconography:**

- Inline SVG, 16–20px, 1.5px stroke, `currentColor`.
- Tools use icon + label; commands use text labels; icon-only controls are limited to unmistakable cases with `aria-label` and a tooltip.
- No icon font or dependency.

**Motion:**

- 120ms background/border/focus transitions only.
- No layout animation, decorative movement, or delayed feedback.
- `prefers-reduced-motion: reduce` collapses transitions/animations.

### 3.8 Responsive layout

- Desktop target: 1280px and wider.
- At `max-width: 1180px`:
  - tool rail stays 60–64px;
  - inspector becomes 264px;
  - header command gaps tighten;
  - status bar hides non-essential items.
- At `max-width: 1024px`:
  - header wraps into brand/document and command rows;
  - inspector remains docked at 264px with internal scrolling;
  - status bar shows message, warnings badge, zoom, pins, dirty, Details only;
  - no horizontal overflow or clipped values;
  - long file names and technical values wrap or ellipsize with a title/accessible full value.
- Inspector has a manual collapse toggle; when collapsed, the canvas expands and a visible **Inspector** button restores it.
- No mobile-first drawer/tab layout. Under 1024px is a documented limitation, not a supported target.

### 3.9 Accessibility contract

- Semantic landmarks: header, nav for tools, main for artboard, aside for inspector, footer for status.
- Tabs: `role="tablist"`, `role="tab"`, `aria-selected`, `aria-controls`, `role="tabpanel"`, arrow-key navigation.
- Popovers: `aria-expanded`, `aria-controls`, Escape/outside-click dismissal, focus restoration.
- Toasts: `role="status"`, `aria-live="polite"`, visible text, not colour-only.
- Dialogs: `role="dialog"`, `aria-modal`, labelled title, focus trap, initial focus, restore focus, background inert.
- Pin list is the keyboard path to every pin; canvas pins remain pointer targets with descriptive `aria-label`s.
- Keyboard shortcuts are supplementary; all essential actions have visible controls.
- Text contrast targets at least 4.5:1 for normal text and 3:1 for large text/UI boundaries; spot-check during review.
- Minimum 24px target for controls; pin hit area remains at least 26px.
- No meaning conveyed by colour alone; states use shape, text, and/or icons.
- Zoom/scaling does not clip controls; layout uses `minmax(0, …)` and wrapping.

### 3.10 Preservation and testability

- No changes to `@big-rig/core` behaviour or public API.
- No changes to rig JSON, export SVG, path reconstruction, solver defaults, or fixture output.
- Existing `data-testid`s are preserved where the control still exists. When a control moves into a new component, the test ID moves with it.
- Intentional selector changes are updated in the same implementation batch as the UI change.
- Existing tests remain the behavioural contract: import, warnings, errors, pins, drag, fixed pins, reset, history, mesh, solver, save/load, export, drag-and-drop.
- New tests cover the new interaction contract.
- No commits unless explicitly requested.

---

## 4. Information architecture and component responsibilities

### 4.1 Component tree

```text
App
├─ AppHeader
│  ├─ DocumentIdentity (h1, file name, dirty state)
│  ├─ FileCommands (Import, Load, Save + SaveOptionsPopover, Export)
│  └─ (error banner, when present)
├─ Workspace
│  ├─ ToolRail (Select, Add Pin, Pan, Help)
│  ├─ ArtboardPane
│  │  ├─ CanvasToolbar (Undo, Redo, Reset, Mesh, Fit, 100%)
│  │  ├─ Artboard (canvas, pins, drag/pan, empty/loading/error)
│  │  └─ InspectorCollapseButton (when collapsed)
│  └─ Inspector
│     ├─ InspectorTabs (Pins, Document)
│     ├─ PinsPanel
│     │  ├─ PinList (select, inline rename)
│     │  └─ PinEditor (fixed, strength, position, rest, delete)
│     └─ DocumentPanel
│        ├─ ArtworkSection
│        ├─ MeshSection
│        ├─ SolverSection
│        └─ WarningsSection
├─ StatusBar
│  ├─ StatusMessage
│  ├─ WarningsBadge
│  ├─ Essentials (zoom, pins, solver, dirty)
│  └─ DetailsPopover
├─ ToastRegion
├─ Dialogs (UnsavedChanges, SourceMismatch, ShortcutHelp)
├─ DropOverlay
└─ Hidden file inputs
```

### 4.2 State ownership

- **Document state:** keep in `editorState` / `useEditorStore` (tool, mesh, phase, artwork, rig, warnings, viewport, dirty, busy, history flags, embed source, rig file, pending load, errors). No engine changes.
- **Editor UI state:** local React state in `App` or components:
  - active inspector tab;
  - inspector collapsed;
  - save-options popover open;
  - Details popover open;
  - shortcut-help dialog open;
  - delete toast payload and the revision at deletion;
  - drag coordinate readout in `Artboard`;
  - inline-rename draft in `PinList`.
- **No new persistence:** tabs, collapsed state, popovers, and toast are not serialized into rigs or saved documents.

### 4.3 Likely files to add or change

Add:

- `apps/editor/src/components/AppHeader.tsx`
- `apps/editor/src/components/ToolRail.tsx`
- `apps/editor/src/components/CanvasToolbar.tsx`
- `apps/editor/src/components/InspectorTabs.tsx`
- `apps/editor/src/components/PinsPanel.tsx`
- `apps/editor/src/components/PinList.tsx`
- `apps/editor/src/components/PinEditor.tsx`
- `apps/editor/src/components/DocumentPanel.tsx`
- `apps/editor/src/components/DetailsPopover.tsx`
- `apps/editor/src/components/SaveOptionsPopover.tsx`
- `apps/editor/src/components/ShortcutHelpDialog.tsx`
- `apps/editor/src/components/Toast.tsx`
- `apps/editor/src/components/icons.tsx`

Change:

- `apps/editor/src/App.tsx`
- `apps/editor/src/components/Artboard.tsx`
- `apps/editor/src/components/StatusBar.tsx`
- `apps/editor/src/components/Dialog.tsx`
- `apps/editor/src/components/Inspector.tsx` (replaced or reduced)
- `apps/editor/src/components/Toolbar.tsx` / `ToolPalette.tsx` (replaced by new shell components)
- `apps/editor/src/styles/tokens.css`
- `apps/editor/src/styles/app.css`
- `apps/editor/test/*.spec.ts`
- `apps/editor/e2e/*.spec.ts`
- `docs/ui-guidelines.md`
- `README.md`

Do not change:

- `packages/core/**`
- `apps/runtime-example/**`
- `fixtures/**`
- `docs/rig-format.md`, `docs/technical-approach.md` unless a UI reference becomes factually wrong.

---

## 5. Interaction flows

### 5.1 Start from empty

1. Editor shows an h1, document identity “No document”, file commands, a compact empty state, and status message “Ready. Import an SVG to begin.”
2. Empty state offers **Open SVG…** (primary), **Load Rig…** (secondary), and “or drop an .svg file anywhere”.
3. Open SVG triggers the existing file input; drag-and-drop remains window-wide.
4. Loading shows a spinner and “Importing and meshing…”, disables document controls, and yields one paint before synchronous work.
5. Success renders the artwork, selects the Pins tab, and shows the document name and Clean state.
6. Failure shows an import error in the canvas with a recovery hint and a dismissible banner.

### 5.2 Add, select, and edit a pin

1. Activate Add Pin (`P` or the tool button). The button is pressed; the cursor is a crosshair; the status bar says “Add Pin: click the artwork”.
2. Click the artwork. The pin is inserted, selected, and the Pins tab is active. Add Pin remains active.
3. The pin row shows the name and `Movable · 100%`.
4. Select a pin from the canvas or list; the selected-pin editor appears below the list.
5. Rename via double-click/F2 or the **Rename** action; Enter/blur commits, Escape reverts.
6. Toggle **Fixed**; the pin returns to rest and its shape changes to a square with a cross.
7. Adjust strength with the slider or numeric input; both update the same value.
8. Edit X/Y for a movable pin; Enter/blur commits one undoable move; Escape reverts the draft.
9. Delete via the editor button or Delete/Backspace; the pin disappears and the undo toast appears.

### 5.3 Drag and nudge

1. Select a movable pin and drag. The artwork deforms live; the status bar shows live X/Y coordinates.
2. Releasing the pointer commits one history entry at export tolerance.
3. Escape during the drag restores the drag-start pose and drops the pending entry.
4. Arrow keys nudge by 1 unit; Shift+arrow by 5 units.
5. Locked pins select but do not move; the status message explains how to unlock.

### 5.4 Delete and recover

1. Delete the selected pin from the editor or keyboard.
2. The pin disappears; the artwork re-solves; the status message says “Pin deleted.”
3. A toast appears with the pin name and **Undo**.
4. Undo restores the pin if the deletion is still the latest history entry.
5. Any other edit dismisses the toast; toolbar Undo remains the global recovery path.
6. The toast is announced politely and is not the only feedback.

### 5.5 Load, save, and export

1. **Load Rig…** keeps paired/embedded selection, hash mismatch confirmation, and “leave the current document untouched on failure”.
2. **Save Rig** downloads with the current embed setting; the caret opens save options without triggering a save.
3. **Embed source** is visible with a short explanation; changing it does not modify the rig until Save.
4. **Export SVG** keeps its current file name and structure-preserving output.
5. Dirty state is visible as text in the header and status bar; unsaved-change dialogs remain modal and focused.

### 5.6 Warnings and diagnostics

1. Warnings appear as a badge in the status bar and in the Document tab.
2. Activating the badge opens the Document tab and focuses the warnings list.
3. Dismiss removes that warning as today.
4. Details opens a popover with technical readouts; it does not affect the document.
5. The Details popover is keyboard-dismissible and restores focus.

### 5.7 Keyboard-only workflow

1. Tab to **Open SVG**, activate, choose a file.
2. Press `P`, use the keyboard to move focus to the canvas? The canvas is not a keyboard placement surface; use the pin list/editor after adding with a pointer, or use the Add Pin action with a pointer.
3. Tab to the pin list; arrow/Tab through rows; Enter selects.
4. `F2` rename, `L` lock, arrows nudge, `Delete` delete, `Cmd/Ctrl+Z` undo.
5. `Tab` to the inspector fields; edit strength/position; Escape reverts drafts.
6. `?` opens shortcut help; Escape closes.
7. All file, history, view, and pin actions are reachable from visible controls.

### 5.8 1024px workflow

1. Header wraps to two rows; all commands remain visible.
2. Tool rail remains icon + label at 64px.
3. Inspector stays docked at 264px with internal scrolling; no horizontal clipping.
4. Status bar shows essentials; Details remains available.
5. Canvas toolbar stays inside the artboard and does not overlap pins at rest.
6. Inspector can be collapsed to give the artboard more room.

---

## 6. Implementation outline

These are implementation batches, not a task backlog. Each batch must leave the editor runnable and the relevant tests passing.

### Batch 1 — Foundations and primitives

- Capture the current baseline and run the existing suites.
- Replace tokens: typography, surfaces, borders, accent, spacing, radii, control heights.
- Build inline icon primitives.
- Build shared UI primitives:
  - button/input/select/range styles,
  - tabs,
  - popover,
  - toast,
  - dialog focus trap/restore,
  - visually hidden helper.
- Add tests for keyboard dismissal and focus restoration of primitives where practical.

### Batch 2 — Shell

- Add `AppHeader`, `ToolRail`, `CanvasToolbar`, and the new status bar.
- Remove the fake title bar, bevel buttons, long toolbar note, permanent shortcut table, and duplicate tool-pane pin actions.
- Move file commands, history, reset, mesh, and view controls into their agreed locations.
- Preserve all file inputs, drag-and-drop, error banner, and modal flows.
- Keep the app runnable with the old inspector temporarily if needed; do not leave two competing shells.

### Batch 3 — Inspector

- Introduce the `Pins` / `Document` tabs.
- Build `PinList`, `PinEditor`, and `DocumentPanel`.
- Move pin lock/delete into the editor; add inline rename.
- Move mesh/solver/warnings into the Document tab; keep advanced disclosures.
- Move diagnostics out of the inspector.
- Preserve existing test IDs and add new ones for tabs, rows, and fields.
- Update tests that depended on duplicate controls.

### Batch 4 — Interaction behaviour

- Sticky Add Pin with active-state signalling.
- Numeric position and strength inputs with commit/revert semantics.
- Delete undo toast with revision guard.
- Warnings badge and Document-tab focus.
- Details popover.
- Save-options popover.
- Shortcut-help dialog.
- New keyboard shortcuts and Escape semantics.
- Actionable empty state.
- Update and extend Playwright coverage for every new behaviour.

### Batch 5 — Responsive and state polish

- Implement 1180px and 1024px reflow.
- Add inspector collapse.
- Verify empty/loading/busy/error/warning/selected/dragging states.
- Add hover/pressed/focus/disabled states and reduced-motion behaviour.
- Check long file names, long warnings, and numeric values at 1024px.
- Capture after screenshots.

### Batch 6 — Verification and documentation

- Update `docs/ui-guidelines.md` to the approved contract.
- Update README editor workflow, layout description, and shortcuts.
- Run typecheck, unit tests, editor E2E, build, and a manual keyboard/accessibility pass.
- Confirm fixture export and rig round-trip output are unchanged.
- Perform an independent review of the final diff.

---

## 7. Validation strategy

### 7.1 Commands

Run from the repository root:

```bash
npm run typecheck
npm test
npm run test:e2e:editor
npm run build
```

Optionally run the full `npm run test:e2e` to confirm the runtime example is unaffected.

### 7.2 Automated coverage

Existing workflows must still pass, updated for the new DOM:

- import via file input and drag-and-drop;
- malformed/unsafe/unsupported SVG handling;
- missing viewBox and derived working space;
- pin add, select, drag, lock, nudge, delete, reset;
- posed pin insertion;
- undo/redo and single-entry drags;
- mesh rebuild and solver changes;
- save/load paired and embedded rigs;
- source hash mismatch;
- export.
- status counts and dirty state.

New coverage:

- empty-state Open SVG and Load Rig actions;
- Add Pin stays active after adding;
- inline rename via double-click and F2;
- numeric position editing for movable pins, disabled for fixed;
- strength slider + numeric input synchronization;
- delete toast, Undo, dismissal, and revision guard;
- Pins/Document tab switching and warnings badge focus;
- Details popover keyboard dismissal and focus restoration;
- save-options popover and Embed source;
- shortcut-help dialog;
- Tab/Shift+Tab cycling, F2, L, Escape semantics;
- 1024px no horizontal overflow;
- dialog focus trap and restore.

### 7.3 Manual review

- Capture 1440×900 screenshots: empty, loaded, selected pin, advanced settings, warnings, help dialog, delete toast.
- Capture 1024×768 screenshots: loaded/selected, inspector collapsed, header reflow.
- Keyboard-only pass through import, pin edit, delete/undo, tabs, details, save options, help, and dialogs.
- Confirm visible focus on every interactive control.
- Confirm no colour-only state: fixed vs movable, selected, dirty, warnings, disabled.
- Check contrast for body text, secondary text, accent buttons, warnings, and danger text.
- Check reduced-motion mode.
- Check no console errors.
- Confirm no core/rig/export diff for the fixture workflow.
- Inspect code for accessible names, roles, and labels; no formal screen-reader session is claimed.

### 7.4 Review gates

- **Gate A — shell:** new layout is runnable; file/import/export/history behavior unchanged; no duplicate shell.
- **Gate B — inspector:** pin workflows, mesh/solver, and warnings still work; tests updated.
- **Gate C — interaction:** new behaviors covered; undo toast race and numeric commits verified.
- **Gate D — responsive/accessibility:** 1024 screenshots, keyboard pass, focus/dialog checks.
- **Gate E — final:** full suite, build, docs, independent review, and acceptance notes.

---

## 8. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Extensive Playwright churn | Tests fail broadly during the redesign. | Preserve test IDs where possible; update tests per batch; keep the app runnable after each batch. |
| Undo toast reverts the wrong edit | Data-loss-like surprise. | Revision guard; dismiss on change; only offer Undo while the deletion is the latest entry. |
| Numeric fields flood history | Undo becomes noisy. | Commit on Enter/blur; Escape reverts; reuse transaction APIs for slider interactions. |
| Tabs hide needed context | Users lose track of selected pin or warnings. | Stable tab state; selected pin remains visible in the canvas; warnings badge opens the list; do not auto-switch except on add. |
| Popover focus/dismissal bugs | Keyboard users get stuck. | Shared popover primitive with `aria-expanded`, Escape, outside-click, focus return. |
| Dialog focus escapes | Accessibility regression. | Focus trap, initial focus, restore focus, background inert. |
| 1024px clipping | Values and controls unusable. | Compact layout, `minmax(0, …)`, wrapping, manual screenshot check. |
| Over-consolidation hides actions | Users cannot find lock/delete/rename. | Visible labels, keyboard shortcuts, shortcut help, selected-pin editor, pin list. |
| Fake retro styling persists | Refactor reads as a skin. | Remove title-bar widget and bevels; rely on structure, rules, spacing, and restrained accent. |
| Visual contrast regressions | Readability/accessibility. | Token contrast spot checks; avoid 10px body text; use 11px only for meta. |
| Core regression from UI changes | Deformation/export changes unexpectedly. | No core edits; fixture export/round-trip verification; inspect diff. |
| Runtime coupling | Runtime styles change accidentally. | Keep editor styles local; do not import them into the runtime. |
| Scope creep | Redesign expands into new features. | Exclusions list; any new capability requires explicit approval. |

---

## 9. Open points to resolve during implementation

These are implementation details, not unresolved scope:

- Exact inline-SVG icon shapes for Select, Add Pin, Pan, Undo, Redo, Reset, Mesh, Fit, Help, Details, and Save options.
- Final palette/contrast tuning after screenshot review.
- Whether the active tool also gets a small canvas/status label in addition to the pressed rail button.
- Exact toast duration (8 seconds proposed) and whether it pauses on hover/focus.
- Whether the selected-pin editor shows a read-only name heading plus Rename action, or an always-editable name field; the inline list remains the primary rename surface.
- Whether the inspector defaults open or collapsed at 1024px (default open proposed).
- Details popover content grouping and whether “About” is a separate sub-block.
- Exact behavior when numeric position is outside the mesh or viewBox; the existing store remains authoritative and warnings are not invented in the UI.
- Whether warnings badge is hidden at zero (proposed) while the Details popover always shows the count.
- Test fixture timing and whether any new waits are needed for the toast animation.

If any of these would materially change the agreed interaction contract, stop and ask before implementing.

---

## 10. Definition of done

- [ ] The editor uses the document-first shell and no fake title-bar/window chrome.
- [ ] Import, load, save, export, drag-and-drop, unsaved prompts, and mismatch confirmation still work.
- [ ] Add Pin is sticky; Select, Pan, and temporary Space pan work.
- [ ] Pin list supports selection and inline rename; the selected-pin editor edits fixed state, strength, and X/Y position.
- [ ] Delete shows an accessible undo toast that cannot revert the wrong edit.
- [ ] Pins/Document tabs work with keyboard and stable state.
- [ ] Warnings badge opens and focuses the warnings list.
- [ ] Details popover exposes all moved diagnostics and restores focus.
- [ ] Shortcut help dialog replaces the permanent shortcut table.
- [ ] Save options popover exposes `Embed source`.
- [ ] Empty, loading, busy, ready, selected, dragging, warning, error, and destructive states are clear.
- [ ] Hover, pressed, focus, disabled, and selected states are visible and consistent.
- [ ] 1024px layout has no horizontal clipping; header and status reflow.
- [ ] Keyboard operation, focus trap/restore, labels, contrast spot checks, and reduced motion pass.
- [ ] Existing editor workflows pass; new interaction coverage passes.
- [ ] `npm run typecheck`, `npm test`, `npm run test:e2e:editor`, and `npm run build` pass.
- [ ] Fixture export and rig round-trip output are unchanged.
- [ ] `docs/ui-guidelines.md` and README reflect the implemented UI.
- [ ] Before/after screenshots are captured at 1440px and 1024px.
- [ ] No core, runtime, fixture, or rig-format changes.
- [ ] No unapproved feature, visual flourish, or extra interaction step.
