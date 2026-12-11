# UI guidelines

This is the implemented interaction and visual contract for the `big_rig` editor. It describes
what the editor does today; the [refactor plan](../md/features/002_ui_refactor/plan.md) and
[investigation](../md/features/002_ui_refactor/investigation.md) record why the contract looks
like this.

Related: [README](../README.md) · [Technical approach](technical-approach.md) ·
[Rig format](rig-format.md) · [Review evidence](../md/features/002_ui_refactor/reviews/assets/)
(1440px/1024px screenshots).

## Direction

A contemporary desktop utility with a subtle classic-Mac influence. Structure and restraint
carry the influence: a system font at 13px, neutral surfaces, 1px rules, small radii, a single
restrained accent, and no ornament that competes with the artwork.

There is no fake window chrome: no title-bar close square, menu bar, window widgets, simulated
inset shading, gradients, or textures. Panels, the header, the status bar, and the canvas are
flat; only detached overlays (popovers, dialogs, the delete toast, the
collapsed-inspector restore button) carry a shadow. The artwork is the document and stays
visually dominant at every supported width.

## Shell and layout

```
┌───────────────────────────────────────────────────────────────┐
│ big_rig · scene.rig.json · 2 layers · Clean   Add Load Save Export│ 44px header
├───────────────────────────────────┬───────────────────────────┤
│ Undo Redo Reset | Mesh Fit 100% ? Hide │ Pins | Layers | Document │
│                                   │                           │
│            artboard               │         inspector         │
│                                   │       296px / 264px       │
├───────────────────────────────────┴───────────────────────────┤
│ status · Warnings 2 · Zoom · Bridge · Layer · Layers · Pins · Clean │ 30px status
│                                             Details           │
└───────────────────────────────────────────────────────────────┘
```

- **Header — 44px at desktop widths (two rows at 1024px).** An `h1` “big_rig”, the project name
  (ellipsised with a full-value title), a compact layer count, and `Clean`/`Unsaved` text. One
  file-command group: `Add layer…` (the primary filled action), `Load Project…`, `Save Project`,
  and `Export SVG`. A non-blocking error banner sits directly below the header with a `Dismiss`
  action. The banner is hidden with the rest of the header in hidden-UI mode.
- **Artboard — the flexible main region.** A floating canvas toolbar sits at the artboard's
  top-right: `Undo`, `Redo`, `Reset Pose`, a separator, then `Mesh` (overlay toggle, pressed
  state), `Fit`, `100%`, a separator, and an icon-only `?` **Help** button that opens the
  shortcut dialog. The toolbar floats inside the artboard's top-right corner, above the
  artwork layer. There is no tool rail and no canvas mode: pin placement is a double-click
  gesture and panning is a drag gesture, so the artboard keeps the full column. The canvas is
  visually infinite: there is no page rectangle, border, or background fill, and pan/zoom are
  unbounded.
- **Inspector — docked right.** 296px at wide sizes, 264px at 1180px and below. It has a fixed
  heading and tab header; each tab panel scrolls independently. The heading is an uppercase
  “Inspector” label, a busy notice when working, a tab list (`Pins` / `Layers` / `Document`), and
  a `Collapse inspector` control on the right.
- **Status bar — 30px.** See [Status, Details, and warnings](#status-details-and-warnings).

### Reflow and supported widths

| Width | Behaviour |
| --- | --- |
| 1281px and wider | Flexible artboard / 296px inspector; header on one 44px row. |
| ≤ 1180px | Inspector becomes 264px; header and status gaps tighten; canvas toolbar inset shrinks. |
| ≤ 1024px | Header wraps into two rows (identity, then all five file controls, each ≥24px high); inspector stays docked at 264px and scrolls internally; the `Solver` status item and the live drag readout are hidden by CSS (the solver value stays in the DOM and in Details; X/Y remain editable in the pin editor); the status bar stays a single 30px row. |
| < 1024px | **Unsupported.** The 1024px rules continue to apply, but no smaller layout is claimed or tested. There is no mobile drawer, touch-first layout, or theme switch. |

1440px is the primary review size and 1024px is the narrow supported size. Supported widths have
no horizontal document overflow; long document names, pin names, and warning text ellipsise or
wrap (`overflow-wrap: anywhere`) with a `title`/accessible full value.

The inspector can be collapsed at any supported width; it defaults to open, including at 1024px.
Collapse hides the inspector without unmounting it (`inert`, not `display: none`), keeps its
tab, selection, local drafts, and scroll position, gives the space to the artboard, and moves
focus to a floating `Inspector` button. Expanding restores focus to the active tab. Collapse
state is local UI state and is not persisted.

## Tokens and controls

Final tokens live in `apps/editor/src/styles/tokens.css`.

| Token | Value / role |
| --- | --- |
| `--font-ui` | `-apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif` |
| `--font-size-body` | 13px (body, headings, selected-pin name) |
| `--font-size-secondary` | 12px (controls, list rows, status bar) |
| `--font-size-meta` | 11px (non-essential labels: dirty state, units, pin state) |
| `--text-1` / `--text-2` / `--text-3` | `#1c1c1b` / `#5f5f5b` / `#6c6c67` |
| `--surface-0` / `--surface-1` / `--surface-2` / `--surface-3` | `#f1f1ef` app and infinite canvas / `#fafaf9` panels and header / `#ffffff` inputs and pin strokes / `#ececea` hover and pressed |
| `--border-1` / `--border-2` / `--border-strong` | `#d4d4d0` separators / `#a8a8a2` overlay outlines and separators / `#6f6f6a` hover outline and strong separators |
| `--border-control` | `#92928c` control outlines (3.13:1 on white, 3.00:1 on `--surface-1`) |
| `--accent` / `--accent-soft` | `#2456a6` / `#e6edf8` (selection, focus, primary action, selected pins and marquee) |
| `--warning-ink` / `--warning-bg` | `#6b4b00` / `#fff8dc` |
| `--danger-ink` / `--danger-bg` | `#8a1f1f` / `#fff0f0` |
| `--radius-sm` / `--radius-md` | 3px controls / 4px panels, popovers, dialogs |
| `--space-1` … `--space-5` | 4 / 8 / 12 / 16 / 24px |
| `--control-h` / `--control-h-compact` / `--input-h` | 28px standard / 24px compact / 26px inputs |
| `--motion-duration` | 120ms (background and border transitions only) |
| `--shadow-modal` | `0 8px 24px rgba(28, 28, 27, 0.16)` |

**Controls.** Standard buttons are 28px high; compact actions (canvas toolbar, tabs,
editor actions, status controls, toast actions) are 24px. Buttons have a 1px `--border-control` outline, 3px
radius, white face, and `cursor: pointer`. Hover darkens to `--surface-3` with a
`--border-strong` outline. Pressed and `aria-pressed` use `--surface-3` with an inset 1px
outline and never invert the border colours. Disabled controls are muted but keep their box and
label.
The primary variant is filled `--accent` with white text and is used sparingly; the danger
variant keeps a neutral face with `--danger-ink` text.

Inputs and selects are 26px high, white, 1px outlined, 3px radius, with a hover outline and an
accent border on focus. The range input and checkboxes use `accent-color: var(--accent)`; their
label rows and range targets are at least 24px high. The strength field pairs a slider with a
64px numeric input.

**Focus.** `:focus-visible` is a 2px `--accent` outline with a 2px offset and is never removed.
Pin rows use the same ring inset (`outline-offset: -2px`) so rows do not clip in the list, and
the programmatically focusable warnings list shows a visible 2px accent ring.

**States are never colour-only.** Fixed vs movable pins differ in shape and carry text
(`Movable · 100%` / `Fixed · 100%`). Selection adds a dashed ring, a thicker pin stroke, an
accent-soft row with a 2px inset accent rule, and `aria-pressed`. The active tab adds an accent
underline plus weight. Dirty state is always the words
`Clean`/`Unsaved`. Warnings pair an icon, a count, and text.

**Overlays and motion.** `--shadow-modal` is the single shared overlay shadow, used by popovers
and modal dialogs. The delete toast and the floating `Inspector` restore button use a lighter
elevation shadow; panels, header, status bar, canvas, and controls carry none.
Transitions are limited to 120ms background/border changes; there is no layout animation or
decorative movement. `prefers-reduced-motion: reduce` collapses every animation and transition
to near-zero.

**Icons.** Inline SVG only: 16–20px, 1.5px `currentColor` strokes, `aria-hidden` unless the
control is icon-only (the save caret, collapse, toast close, and Help have accessible names).
Commands use text labels; canvas pins use shape plus text. No icon font or dependency.

## Canvas gestures and selection

| Gesture | Input | Behaviour |
| --- | --- | --- |
| Select | Press a pin | Selects it; drag a movable pin to pose. Press empty canvas to deselect. |
| Help | `?` or the canvas-toolbar `?` button | Opens the grouped keyboard-shortcut dialog. |
| Add pin | Double-click artwork | Inserts a pin at the inverse-mapped rest position; the new pin is selected and the Pins tab activates. Double-clicking an existing pin does not add another pin; the click selects it. |
| Temporary pan | Hold `Space` + left-drag | Drags the artboard while `Space` is held; the pin layer is non-interactive so a drag starting on a pin pans instead of posing. |
| Pan | Middle-drag, right-drag, or two-finger scroll | Drags the artboard. The context menu is suppressed on the artboard (and at the document level during a pan) so a right-drag is never interrupted. |

A rejected double-click placement uses the “Cannot add pin: …” warning and status message.
There is no crosshair tool cursor: holding `Space` shows grab, an active pan drag shows
grabbing, movable pins use grab/grabbing, fixed pins use the default cursor, and buttons use a
pointer.

Placement is inverse-mapped: a double-click while posed is mapped through the current deformation
field back to rest before insertion. A posed double-click the field cannot invert is rejected
with a warning and a status message (“Cannot add pin: …”). Double-clicks with `Space` held, with
Shift/Alt held, on an empty artboard, or during a drag are ignored. Adding a pin selects it; it
never changes the pose.

**Selection lives on the canvas.** Pressing a pin selects it except during a pan gesture;
`Rename` and `F2` also select the pin and target the inspector editor. Clicking empty canvas
deselects. Selecting a fixed pin shows its editor state; dragging it does not move it and the
status message explains that it is fixed.

**Multi-selection.** `Shift`+click a pin toggles it in or out of the selection without starting a
drag. `Shift`+drag on empty canvas draws a marquee and adds every pin whose centre falls inside
it; `Escape` cancels the marquee. Dragging any selected
movable pin moves all selected movable pins by the same root-coordinate delta (fixed pins are
skipped) as one undo step, and a press-and-release without movement collapses the group to that
pin. `Escape` clears a multi-selection; arrow nudges move every selected movable pin.

**Pin rendering.** Pins are drawn in root viewBox coordinates with radii divided by the current
zoom and non-scaling strokes, so they keep a constant screen size.

| State | Treatment |
| --- | --- |
| Movable | Accent ring with a centre dot; 7px visual radius, 13px hit radius (26px target). |
| Fixed | Neutral square with a cross; same hit size. |
| Selected | Dashed accent focus ring plus a thicker (2px) state stroke. |
| Hover / drag | Movable ring stroke thickens on hover; dragging switches the cursor to grabbing. |

Fixed/movable state is conveyed by shape as well as colour and is also exposed as
`data-pin-fixed` and `pin--fixed`/`pin--movable`; selection is exposed as `data-pin-selected`.

Deleting a pin removes its constraint. Its inserted mesh vertex may remain as an unused Steiner
vertex; that is deterministic and does not alter the rest mesh retroactively.

## Keyboard

| Group | Action | Shortcut |
| --- | --- | --- |
| Pins | Add pin | Double-click artwork |
| Pins | Toggle pin in multi-selection | `Shift`+click a pin |
| Pins | Marquee multi-selection | `Shift`+drag on empty canvas |
| Pins | Select focused pin | `Enter` / `Space` |
| Pins | Rename selected pin | `F2` (exactly one pin selected) |
| Pins | Nudge selected pin | Arrows (1 unit), `Shift`+arrows (5 units) |
| Pins | Lock / unlock selected pin | `L` |
| Pins | Delete selected pin | `Delete` / `Backspace` |
| Pins | Cancel drag or clear selection | `Escape` |
| Animation | Add frame | `K` |
| Animation | Previous / next frame | `[` / `]` |
| View | Toggle mesh overlay | `M` |
| View | Hide / show editor UI | `H` |
| View | Temporary pan | Hold `Space` while dragging |
| View | Pan canvas | two-finger scroll, middle-drag, or right-drag |
| View | Fit artwork | `0`, or `Cmd/Ctrl+0` |
| View | Zoom in / out | `+`/`=` / `-`/`_` |
| History | Undo / Redo | `Cmd/Ctrl+Z` / `Cmd/Ctrl+Shift+Z` |
| History | Reset pose | `Cmd/Ctrl+Shift+R` |
| Help | Keyboard shortcuts | `?` (or `Shift+/`) |

**Selection lives on the canvas.** Click to select one pin, `Shift`+click to toggle pins, or
`Shift`+drag a marquee on empty canvas. Pins are focusable buttons: native `Tab` reaches them in
canvas order, and `Enter`/`Space` selects the focused pin (add `Shift` to toggle). The rest of
the native `Tab` order reaches the tab list, inspector fields, and dialogs without interception;
there is no pin row list and no custom `Tab` cycling.

**`F2`** opens the inline rename for the selected pin (only when exactly one pin is selected),
switching to the Pins tab and reopening a collapsed inspector; pressing it while the field is
already open re-focuses and re-selects the text without discarding the draft. There is no new
keyboard shortcut for groups: `F2` remains single-pin rename, and creating, renaming, or
deleting a group uses its visible controls. `L` and `Delete`/`Backspace` act on the primary
(last-selected) pin; arrow nudges move every selected movable pin and are no-ops without a
selection.

**Escape precedence** is dialog/popover → inline name field → active marquee or pin drag → pin
selection. An open inline pin or group name field consumes `Escape` first (after any dialog or
popover), cancels the draft, and leaves the selection unchanged. With no modal surface or inline
field open, the canvas precedence is:

1. An active marquee is cancelled and the selection is left unchanged.
2. An active pin drag is cancelled: the drag-start pose is restored, the selection is kept, the
   pending history entry is dropped, and the live readout clears.
3. Otherwise any pin selection (single or multi) is cleared.
4. Otherwise `Select` stays active and Escape is a no-op with nothing selected.

Open dialogs and popovers consume Escape first (they listen in the capture phase and stop
propagation), close, and restore focus to their trigger. That includes the Details and
other popovers, so Escape never clears a pin selection while one of them is open.

**Suppression and modifiers.** Global shortcuts are ignored while focus is in an input, textarea,
select, or contenteditable element, and while any dialog (including an open popover) is present;
`F2` is the only exception, and only for an already-open pin-name field. Plain-key shortcuts are
ignored while `Cmd`/`Ctrl`/`Alt` is held. `H` is ignored in text-entry fields and while a dialog or
popover is open; Escape never restores hidden UI. The Help dialog renders `⌘` on macOS and `Ctrl`
elsewhere. Over the artboard, holding `Space` and left-dragging pans temporarily, two-finger
scroll pans the canvas (including horizontal movement), middle- or right-drag pans, and pinch or
Ctrl/Cmd+wheel zooms around the pointer; the artboard suppresses its context menu so a right-drag
is never interrupted. `Space` arms pan whenever the pointer is over the artboard, even if a
toolbar control still has focus; with the pointer elsewhere, `Space` activates the focused
control as usual.

## Inspector

Four tabs share one docked inspector: `Pins` (default), `Layers`, `Document`, and `Animation`.
Tabs use `role="tablist"`/`role="tab"`/`role="tabpanel"` with `aria-selected` and `aria-controls`;
arrow keys, `Home`, and `End` move between them. All panels stay mounted and inactive ones are
`hidden`, so an in-progress draft and scroll position survive a switch. The Document tab remains
the target for the warnings badge; importing selects Pins, while adding a layer from the Layers
tab keeps the user in Layers for the new layer.

**Layers tab.** A `Layers` heading, a `N layers` count, and `Add layer…` (plus a
`No layers yet. Import an SVG to add one.` empty state with `Add layer…`). Rows are ordered
**top layer first**, reverse of the project's bottom→top order. Each row shows:

- a visibility button with `aria-pressed` (`Hide`/`Show`);
- the layer name as the active-selection button (`aria-current="true"` when active) or an inline
  rename input;
- `Rename`, `Up`, `Down`, and `Delete` actions. Up/down are disabled at the ends; Delete is
  disabled while a mesh operation is busy.

Selecting a row makes that layer's pins/mesh interactive. The active row expands placement fields
`X`, `Y`, and `Scale`; they commit on valid change/blur, reject non-finite values and `scale <= 0`
by restoring the current value, and use `inputMode="decimal"`. Rename rejects blank and duplicate
names inline and keeps the draft open for correction. A layer in the error phase shows its message
inline. Delete opens a modal `Delete layer “<name>”?` explaining that the layer and its pins are
removed, with `Cancel` focused and a destructive `Delete layer` action; deleting the last layer
returns to the empty project.

**Pins tab.** A `Pins (n)` heading with the import/empty states, then the selected-pin editor.
There is no pin row list; selection happens on the canvas.

- **Multi-selection summary.** With several pins selected the panel shows `N pins selected` and
  a hint that dragging any selected pin moves the group; single-pin fields stay hidden.
- **Inline rename.** Double-click the selected-pin name, press `F2`, or use `Rename`. `Enter` or
  blur commits one history entry; `Escape` reverts; an empty or whitespace-only name and a name
  already used by another pin are rejected with an inline error. The field stays open with the
  draft intact until the name is valid or the edit is cancelled, and no entry is added on a
  failed commit.
- **Selected-pin editor.** Read-only heading (name + `Movable · 100%`/`Fixed · 100%`) with a
  `Rename` action;
  `Fixed (locked at rest)` checkbox; `Strength` slider plus numeric input (`0–1`, step 0.01,
  synchronized, clamped to 0–1); `Position X`/`Position Y` numeric inputs (step 0.001, root
  viewBox units, disabled for fixed pins with a visible reason); a `Rest` readout; and
  `Delete Pin`.
- **Numeric semantics.** Strength and X/Y drafts commit once on `Enter` or blur, revert on
  `Escape`, and reject empty/non-finite drafts. A finite X/Y value is committed even when it is
  outside the mesh or viewBox; the UI invents no new warning. Unfocused fields follow store
  updates from drags and nudges without overwriting a draft in progress.
- **Empty states.** No artwork: “Import an SVG to add pins” with `Import…`. No pins: “No pins
  yet”. No selection: “No pin selected” plus a hint to select a pin on the canvas.

**Groups section.** Below the selected-pin editor in the Pins tab, a `Groups (n)` heading sits
beside a `New group…` action. The action is disabled without a pin selection; it opens a modal
that explains the current selection becomes the initial membership and validates blank and
duplicate group names inline. Each row shows the group name as a button that selects its member
pins, the member count (including an explicit `0 pins`), and `Add selected`, `Remove selected`,
`Rename`, and `Delete`. `Add selected` is disabled until at least one selected pin is not already
a member; `Remove selected` is disabled when no selected pin is a member. Rename is inline and
keeps the field open with a blank/conflict error. Delete opens a modal titled
`Delete group “Hands”?` with `Delete group only`, `Delete group and N points` (danger), and
`Cancel` (initial focus); deleting the points also removes them from any other groups that
contain them. Long group names ellipsise with a full-value `title`, and the section scrolls with
the rest of the Pins panel. Group rows use the stable `group-<id>` hook (for example `group-1`),
with `group-new` and `group-create-dialog`/`group-create-name` for creation and
`group-delete-dialog`/`group-delete-only`/`group-delete-with-pins` for deletion.

**Document tab.**

- **Artwork:** file name, path count, formatted working viewBox, and the source-space decision
  with its note. No raw hashes or import timings live in the editor.
- **Mesh:** vertices, triangles, **Cage** (`Outer silhouette` default / `Ink with holes`),
  dilation, density, last rebuild, a Cage select and one-line hint, dilation and target-edge
  inputs, and a collapsed `Advanced mesh settings` disclosure (simplify tolerance, raster
  resolution, minimum hole area, generator). The Cage hint explains that changing it rebuilds
  the mesh and reinserts pins, restores that cage's default target edge (`Outer silhouette` 3.0
  units / `Ink with holes` 1.0 unit) so a custom density is discarded, and that a pin that cannot
  be reinserted aborts the rebuild while keeping the previous mesh and pins. The Cage select and
  mesh inputs are disabled while an import or rebuild is busy; the inspector keeps its busy
  notice and `aria-busy` state. The mesh overlay toggle is on the canvas toolbar, not here.
- **Solver:** a collapsed `Advanced solver settings` disclosure (**Influence**, **Max
  iterations**, and static `Type: ARAP`, tolerance, and weights readouts). The **Influence**
  select offers `Whole layer` (default, first) and `Local radius`; it is stored as
  `solver.options.influence` and changing it re-solves from rest as one history entry. Deformation
  is always ARAP. The resolved radius stays an ARAP local-mode-only, read-only Details diagnostic,
  not an inspector control. Advanced sections are collapsed by default and disabled while a
  rebuild runs.
- **Warnings:** counted heading and a list with severity, code, message, and a per-warning
  `Dismiss`. The empty case reads “No warnings.” The list is programmatically focusable but is
  not auto-focused when the tab is opened normally.

**Animation tab.** A session-only stop-motion workflow; a hint states “Animation is not saved with
the project.” The tab contains:

- a frame list (empty state “No frames yet.”) with one row per frame. The row label is the
  monotonic frame id (`frame-1`, …); selecting it re-poses every layer. The active row is
  highlighted and carries `aria-current="true"`, and each row offers `Duplicate` and `Delete`
  (duplicate copies the active frame after itself). There is no reordering;
- **Add frame**, which captures the current whole-scene pin pose after the active frame and
  selects it. Duplicate/delete/step are disabled with an empty timeline;
- transport **Prev** / **Play–Pause** / **Next**, a scrub range input, and a `Frames per second`
  number input clamped to 1–60. Playback applies frames on an interval and stops at the last
  frame or when paused. A session-only **Loop** checkbox wraps playback from the last frame back to
  the first when enabled; when off, playback stops at the last frame; the setting is never saved;
- **Export Frames…**, disabled without frames, which downloads `<project-base>-frames.zip` with
  `frame-001.svg` … entries (one per frame, zero-padded to at least three digits).

The same frame actions are available from the canvas: `K` adds a frame, and `[` / `]` step to the
previous or next frame. These shortcuts are ignored in text fields, open dialogs, and hidden UI.

With a frame after the first active, the previous frame is drawn behind the active artwork as a
faint, non-interactive **onion-skin ghost** (`ghost-layer-<layer-id>`); the first frame shows no
ghost. Frame apply is a full convergence solve, keeps the next live edits, and adds no undo
history; the timeline itself is never persisted in `.rig.json`.

## Status, Details, and warnings

Always visible in the 30px status bar:

- the polite status message (live region, ellipsised with a full-value title);
- a busy spinner while importing or rebuilding;
- a live drag readout (`X 0.000 · Y 0.000`) during a pin drag, cleared on release, cancel, or
  busy;
- the warnings badge, rendered **only when the count is above zero** (`Warnings: 2` plus icon);
- `Zoom`, `Bridge: off|connecting|connected|error`, the active layer name, project layer count,
  active-layer pin count, `Solver`, and `Clean`/`Unsaved`;
- `Details`.

The status bar never carries source hashes, mesh counts, dilation, or timings; those moved to
Details. At 1024px the `Solver` item and the drag readout are hidden by CSS; the solver value
remains in the DOM and in Details, and X/Y remain editable in the pin editor.

**Details** is a non-modal, upward-opening popover with labelled groups:

- **Document:** source file, SHA-256 prefix, project/rig file with hash status, and the artboard viewBox;
- **Mesh:** vertices, triangles, dilation, generator, last rebuild;
- **Solver:** type (`ARAP`), influence (whole-layer default: `Whole layer (global)`; opt-in local
  mode: e.g. `12 units (auto)` or `7.5 units`), tolerance, weights, last solve, last preview;
- **Selected pin:** name and position;
- **Warnings:** the current count (always shown, including zero);
- **About:** core version and “SVG puppet warp”.

It closes on `Escape`, an outside pointer press, or the trigger, and returns focus to the
`Details` button. It never changes the document or the selection.

**Warnings.** Activating the badge opens the Document tab (reopening a collapsed inspector) and
focuses the warnings list; activating it again re-focuses the list. Dismissal removes that
warning as before; when the dismissed row held focus, focus moves to the stable `Details`
control. The badge disappears at zero, but the count remains in Details. Warnings are never
removed silently.

## Save, load, export, and Help

- **Add layer…** and **Load Project…** use hidden file inputs. **Add layer…** imports an SVG as a
  new layer; the first import defines the artboard and later imports are contain-fitted and
  centered. Drag-and-drop remains window-wide and shows a “Drop an .svg file to import” overlay.
- **Load Project…** accepts exactly one v3 project JSON. Invalid projects leave the current
  project untouched. There is no separate SVG selection, hash-mismatch confirmation, or save-time
  options flow.
- **Save Project** downloads `<project-base>.rig.json` with every layer source embedded, clears
  dirty on success, and adds no history. The unsaved-changes prompt offers **Save Project**
  (initial focus), **Discard**, and **Cancel**; a successful save continues the deferred
  import/load.
- **Export SVG** writes one combined document with one placement group per visible layer; hidden
  layers are excluded. The root viewBox starts at the project artboard and expands to include every
  exported layer's placed viewBox and actual placed painted content (paths, shapes, and images;
  strokes included), so artwork outside a layer viewBox is not cropped. The status message reports
  the file name and size.
- **Export Frames…** (Animation tab) writes each frame's combined visible-layer SVG through the
  same WYSIWYG export pipeline into one ZIP named `<project-base>-frames.zip`; entries are
  `frame-001.svg` onwards. It restores the pre-export pose, adds no history, and does not mark the
  project dirty. The status message reports the entry count and file name.
- **Help** (canvas-toolbar `?` button or the `?` key) opens a modal grouped reference — Pins,
  View, History — with platform-aware modifier labels. `Close` is the initial focus; Escape closes
  and focus returns to the Help button. There is no permanent shortcut reference in the shell.

## Hidden UI

Press `H` or the toolbar **Hide editor UI** button to enter a local presentation mode. It hides the
header, inspector, status bar, canvas toolbar, pins, and mesh, leaving the artwork (or the
empty/loading/error state when there is nothing to show) plus a floating **Show UI** button at the
bottom right. The mode is editor-only: it is never saved, never adds history, never changes dirty
state, and does not persist across reloads.

While hidden, pan and zoom remain active (`Space`/middle/right drag, wheel/pinch, Fit and `0`).
Double-click add-pin, pin drag, pin keyboard handling, and marquee are disabled. `H` or the floating
button restores the full UI and focus returns to the toolbar hide button. `H` is ignored while a
modal dialog/popover is open, while typing in a field, or while the Help dialog is open. Hidden
mode hides the header error banner; errors are still recorded in state and become visible when the
UI is restored.

## Feedback and recovery

- **Delete undo toast.** Deleting from the editor or with `Delete`/`Backspace` shows “Pin “Name”
  deleted.” with `Undo`, `Dismiss`, and an icon close. It is a polite `role="status"` region above
  the status bar, has no animation, and auto-dismisses after 8 seconds with no hover pause.
  It renders only while the deletion is still the latest revision **and** belongs to the current
  document; any revision change (including a selection-only commit), undo/redo, or document
  replacement clears it, so Undo can never revert the wrong edit. Toolbar Undo remains the
  always-available recovery path.
- **Group delete toast.** Deleting a group reuses the same toast, revision, and document guard.
  Group-only deletion reads `Group “Hands” deleted.`; destructive deletion reads
  `Group “Hands” and 4 points deleted.` (with the actual member count). `Undo` restores the group
  and, for destructive deletion, every member pin and the other groups' membership in one
  history step.
- **History and dirty state.** History is snapshot-based: every pin add/delete/rename/lock/
  strength/position edit, nudge, reset, mesh change, and solver change adds one entry; a pointer
  drag adds one entry committed at drag end. Undo/redo restores mesh, pins, and pose and keeps a
  selected pin only if it still exists; a new edit invalidates redo. Reset Pose restores the
  original path data byte-for-byte and is undoable. The dirty flag is set by the first real edit,
  is **not** cleared by undo/redo, and clears only on a successful import, save, or load.
- **Loading and busy.** Import shows the loading card (“Importing and meshing…”) and a status
  spinner; Import/Load/Save/Export, canvas history/pose actions, and inspector fields are
  disabled. A mesh rebuild reports a busy status, sets `aria-busy` on the inspector with a
  notice, and yields one paint before the synchronous work.
- **Errors.** A failed import stays in the canvas as an `alert` with the message and a
  `Choose another SVG…` recovery action. Load/export/save failures keep the current document and
  appear in the dismissible error banner below the header and as warnings.
- **Dialogs.** Unsaved-changes, layer-delete, and Help are modal: labelled, `aria-modal`,
  focused on a safe action, Tab/Shift+Tab trapped, background made `inert`, Escape mapped to
  cancel where one exists, and focus restored to the invoking control on close.

## Accessibility

- **Landmarks and semantics.** `header` with an `h1`; `main
  aria-label="Artboard"`; `aside aria-label="Inspector"` (with `aria-busy` and `inert` while
  collapsed); `footer aria-label="Status"`. The canvas toolbar is a labelled `toolbar`. Tabs,
  popovers, dialogs, and toasts use the roles described above; canvas pins are buttons with
  descriptive names and `aria-pressed`; form controls have labels and the strength slider has an
  `aria-valuetext` percentage.
- **Keyboard operation.** Every shell command has a visible control; shortcuts and canvas
  gestures are supplementary. Pin selection, rename, lock, strength, position, nudge, delete,
  undo/redo, inspector tabs, layer actions, hidden UI (`H`), Details, Help, and dialogs are
  keyboard-operable. Canvas pin
  placement remains a pointer surface (double-click); selection, nudge, rename, and delete are
  the keyboard follow-ups.
- **Focus.** Visible on every interactive control, never removed. Dialogs trap focus and restore
  it on close; popovers restore focus to their trigger without trapping. Collapsing/expanding
  the inspector deliberately moves focus to the restore button or the active tab.
- **Targets and labels.** Controls are at least 24px high; the canvas pin hit area is 26px.
  Icon-only controls have accessible names (and tooltips where useful). No state relies on
  colour: shape, text, icons, and `aria-pressed`/`aria-selected` repeat it. Long values wrap or
  ellipsise with full text in a `title`. An invalid inline pin or group name marks its input
  `aria-invalid` and associates the error text through `aria-describedby`; the error is a
  `role="alert"`. Group row action labels include the group name (for example “Add selected
  pins to Hands”, “Rename Hands”), and the delete dialog names the group and states that
  deleting points also removes them from other groups.
- **Motion.** Reduced-motion mode collapses animations and transitions to near-zero.
- **Contrast spot checks.** Measured in the task-14 review: body `#1c1c1b` on `#fafaf9` 16.33:1;
  secondary `#5f5f5b` on `#fafaf9` 6.14:1; meta `#6c6c67` 4.67:1 on `--surface-0` and 5.05:1 on
  `--surface-1`; white on accent `#2456a6` 7.10:1; warning `#6b4b00` on `#fff8dc` 7.49:1;
  danger `#8a1f1f` on `#fff0f0` 8.26:1; focus accent on `--surface-1` 6.80:1; control outlines
  `#92928c` 3.13:1 on white and 3.00:1 on `--surface-1`. `--border-1` rules are decorative
  separators, not the only boundary of a control.

**Verification status.** Accessibility was checked with automated Playwright coverage, a
headless keyboard pass, focus/geometry measurements, and the contrast spot checks above. **No
formal WCAG certification, third-party accessibility audit, or screen-reader session has been
performed.** Treat assistive-technology behaviour as unverified, not as passing.

## Preservation and non-goals

The earlier UI refactor was UI-only; feature 009 later changed the editor to a v3 project model
with scene layers, a project header, hidden-UI mode, and a local remote bridge. Core import,
sanitization, mesh generation, solvers, path reconstruction, and single-layer export behaviour
remain in `@big-rig/core`; the project container and combined export are additive core APIs. See
the [project format](rig-format.md) and [technical approach](technical-approach.md).

Not part of the editor: animation or keyframes, named-pose UI, new pin types or user-facing
radius controls, deformation features beyond pins, mobile/touch layout, dark mode or theme
switching, custom font loading, design-token sharing across apps, icon/component/CSS/test
dependencies, and formal accessibility certification.

## Review evidence

- [Plan](../md/features/002_ui_refactor/plan.md) · [Investigation](../md/features/002_ui_refactor/investigation.md) · [Task backlog](../md/features/002_ui_refactor/tasks/entry.md)
- Screenshots (headless Chromium): [empty, 1440](../md/features/002_ui_refactor/reviews/assets/after-empty-1440.png) ·
  [loaded, 1440](../md/features/002_ui_refactor/reviews/assets/after-loaded-1440.png) ·
  [selected, 1440](../md/features/002_ui_refactor/reviews/assets/after-selected-1440.png) ·
  [details, 1440](../md/features/002_ui_refactor/reviews/assets/after-details-1440.png) ·
  [warnings, 1440](../md/features/002_ui_refactor/reviews/assets/after-warnings-1440.png) ·
  [help, 1440](../md/features/002_ui_refactor/reviews/assets/after-help-1440.png) ·
  [delete toast, 1440](../md/features/002_ui_refactor/reviews/assets/after-delete-toast-1440.png) ·
  [loaded, 1024](../md/features/002_ui_refactor/reviews/assets/after-loaded-1024.png) ·
  [selected, 1024](../md/features/002_ui_refactor/reviews/assets/after-selected-1024.png) ·
  [collapsed inspector, 1024](../md/features/002_ui_refactor/reviews/assets/after-inspector-collapsed-1024.png) ·
  [header reflow, 1024](../md/features/002_ui_refactor/reviews/assets/after-header-reflow-1024.png)

The screenshots are evidence from headless Chromium, not a substitute for a live human visual
review.
