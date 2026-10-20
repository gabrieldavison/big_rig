# UI guidelines

The editor uses the interaction principles of the 1995 Macintosh Human Interface Guidelines
where they still serve a modern drawing tool. The visual direction is **classic-Mac-inspired
but simple**: Platinum-like neutral chrome, 1px borders, square-ish controls, a Geneva-first
system font stack, and restrained ornamentation. This is a design influence, **not** a claim of
literal 1995 fidelity or pixel-perfect skeuomorphism.

Related: [README](../README.md) · [Technical approach](technical-approach.md) ·
[Investigation §4](../md/features/001_initial_implementation/investigation.md) ·
[Plan §3.1/§7](../md/features/001_initial_implementation/plan.md).

## HIG principles and how they map to the editor

| Principle | Implementation |
| --- | --- |
| Metaphors | A tool palette, artboard, pins, and inspector map to familiar drawing-tool concepts. Pins are visible control points, not hidden parameters. |
| Direct manipulation | Dragging a movable pin deforms the artwork immediately; there is no modal “Apply” step. |
| See-and-point | Tools and primary actions are visible in the toolbar/palette; shortcuts are secondary and documented in the UI. |
| Consistency | Pin add/select/move/lock/delete behave the same whether invoked from the artboard, pin list, or selected-pin controls. Terminology stays stable. |
| WYSIWYG | The editor writes the deformed path data onto the rendered artwork, and the final preview uses the same reconstruction as export. Drag-time tolerance is the only deliberate preview/export difference. |
| User control | The user chooses pins, fixed vs movable state, strength, mesh visibility/density/dilation, solver settings, and when to reset. |
| Feedback and dialog | Hover/active/drag states, live deformation, solver/preview/mesh timings, mesh statistics, warning list, busy/disabled states, and actionable error banners. |
| Forgiveness | Undo/redo, exact Reset Pose, cancelable drags, unsaved-changes prompts, and load validation that leaves the current document untouched. |
| Perceived stability | Fixed three-pane layout (152px tools / flexible artboard / 232px inspector); unavailable actions are disabled and dimmed, not removed. |
| Aesthetic integrity | Neutral chrome and restrained accent keep attention on the artwork; no gradients or textures compete with it. |
| Modelessness | Switching Select/Add Pin/Pan does not block inspector edits; advanced settings are collapsible rather than separate dialogs. |
| Progressive disclosure | Primary controls stay visible; advanced mesh and solver options are collapsed by default. |
| Accessibility | Shape + colour for pin state, visible keyboard focus, ARIA labels/pressed states, keyboard operation, and reduced-motion support. |

## Visual tokens

Tokens live in `apps/editor/src/styles/tokens.css`.

| Token | Value / role |
| --- | --- |
| `--font-system` | `Geneva, "Helvetica Neue", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif` |
| `--font-size-body` | 12px |
| `--font-size-small` | 11px |
| `--font-size-tiny` | 10px |
| `--chrome-100` … `--chrome-900` | Neutral chrome ramp from `#ffffff` through `#ededed`, `#c0c0c0`, `#767676`, to `#171717`. |
| `--accent` | `#2456b0` (restrained selection/focus accent) |
| `--accent-soft` | `#dbe5f7` |
| `--warning-ink` / `--warning-bg` | `#6b4b00` / `#fff8dc` |
| `--danger-ink` / `--danger-bg` | `#8a1f1f` / `#fff0f0` |
| `--border-width` / `--border` | 1px solid chrome |
| `--bevel-light` / `--bevel-dark` | `#ffffff` / `#707070` |
| `--bevel-face` / `--bevel-face-pressed` | `#e4e4e4` / `#cfcfcf` |
| Spacing | 4 / 8 / 12 / 16px steps |

**Restrained-ornamentation rule:** no textures, gradients, or decorative noise. Controls use
simple 1px borders, a small radius, and flat bevel/inset treatment. The accent colour is reserved
for selection, focus, and primary action emphasis. Pin state must remain legible without colour.
One flat dialog shadow is used for modal separation; it is not a general ornamental effect.

## Pin shapes, states, and selection

Pins are rendered in root viewBox coordinates, but their radii are divided by the current zoom
and their strokes use `non-scaling-stroke`, so they stay visually constant while zooming.

| State | Shape / treatment |
| --- | --- |
| **Movable** | Circular target ring with a centre dot. Draggable in Select/Move. |
| **Fixed** | Square anchor with a cross. Constrained to `rest`; dragging does not move it. |
| **Selected** | Dashed focus ring around the pin, plus a thicker state stroke. The inspector and pin list show the same selection. |
| **Hover/active/drag** | Pointer feedback and a dragging state; the pose updates live from the immutable rest mesh. |

Additional pin controls:

- the inspector exposes **Name**, **Fixed (locked at rest)**, **Strength** (`0–1`, shown as a
  percentage), position/rest readouts, and **Delete Pin**;
- the pin list exposes select, Rename, Lock/Unlock, and Delete per row;
- the tool palette exposes Lock/Unlock Pin and Delete Pin for the current selection;
- fixed vs movable is also stated in text, so colour is not the only cue.

Deleting a pin removes its constraint. Its inserted mesh vertex may remain as an unused Steiner
vertex; this is deterministic and does not alter the rest mesh retroactively.

## Feedback and direct manipulation

- **Tool feedback:** the selected tool is a pressed/`aria-pressed` segmented button. Tools can
  be switched at any time; the inspector remains usable.
- **Artwork feedback:** the mesh wireframe is optional; the source silhouette is never replaced
  by a raster preview. The preview is genuine deformed path data.
- **Status bar:** source name and SHA-256 prefix, rig file/mode/hash status, zoom, vertex and
  triangle counts, dilation, warning count, pin/selection counts, solver type, last solve/mesh
  build/preview durations, and clean/unsaved state.
- **Warnings:** a non-blocking list with stable codes and a per-warning Dismiss action.
  Unsupported SVG content, solver fallback/inversion, mesh issues, and load/export failures are
  reported there rather than silently swallowed.
- **Busy states:** synchronous mesh work shows a busy/disabled state and a status message; the
  UI yields one paint before generation.
- **Errors:** actionable banners with a Dismiss action; invalid loads/exports leave the current
  document unchanged.
- **No modal Apply:** moving a pin is the edit. The only modal prompts are unsaved-changes and
  source-hash-mismatch confirmations.

## Undo, reset, and history

- History is snapshot-based around the core session (mesh + pins + pose + solver + warnings).
- Every pin add/delete/rename/lock/strength/position edit, nudge, reset, mesh change, and solver
  change pushes one entry. A pointer drag pushes at drag start and commits at drag end, so a
  drag is one entry rather than one per move.
- `Escape` during a drag restores the exact drag-start pose and drops the pending entry.
  `Escape` otherwise clears the selection.
- Undo/redo restores mesh/pins/pose and re-solves/re-renders. A selected pin is kept only if it
  still exists. A new edit invalidates redo.
- **Reset Pose** returns every pin to its rest position and restores the original path data
  byte-for-byte. It is an undoable edit.
- The dirty flag is set by the first real edit. It is deliberately **not** cleared by undo/redo;
  it clears only on a successful import, save, or load. Import/load while dirty prompts
  **Save / Discard / Cancel**.
- Saving keeps history but marks clean; loading starts a fresh document-scoped history and
  clears selection/viewport. Undo/redo after a save re-marks dirty conservatively.

## Progressive disclosure

- The primary toolbar (Import, Save Rig, Load Rig, Export SVG, Undo, Redo, Reset Pose) and the
  tool palette are always visible.
- **Mesh:** show/hide overlay, dilation, and target edge length are primary. Simplify tolerance,
  raster resolution, minimum hole area, and generator version are inside **Advanced mesh
  settings** (collapsed by default).
- **Solver:** advanced type, max iterations, fallback policy, and inversion policy are inside
  **Advanced solver settings** (collapsed by default), with tolerance/weights as readouts.
- Unavailable actions are dimmed, not removed. Advanced controls are disabled while a rebuild
  or import is busy.
- Named poses are supported by the rig format but intentionally have no editor UI in v1; the
  inspector footer states this.

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Select / Move tool | `V` |
| Add Pin tool | `P` |
| Pan tool | `H` |
| Temporary pan | `Space` (hold) |
| Nudge selected pin | Arrow keys (`1` viewBox unit) |
| Nudge ×5 | `Shift` + Arrow keys |
| Delete selected pin | `Delete` / `Backspace` |
| Lock / unlock selected pin | `L` |
| Toggle mesh overlay | `M` |
| Undo | `Cmd/Ctrl+Z` |
| Redo | `Cmd/Ctrl+Shift+Z` |
| Reset pose | `Cmd/Ctrl+Shift+R` |
| Fit artwork | `0` or `Cmd/Ctrl+0` |
| Zoom in / out | `+`/`=` / `-`/`_` |
| Cancel drag / clear selection | `Escape` |

Shortcuts are also listed in the tool palette. Global shortcuts are suppressed while typing in
an input, textarea, select, or contenteditable element, and while a modal dialog is open.
Wheel/trackpad zoom is supported; the artboard viewport controls also provide Fit/100%
controls.

## Accessibility notes

- **Semantics:** the shell uses labeled landmarks (`role="toolbar"`, `nav aria-label="Tools"`,
  `aside aria-label="Inspector"`, `footer aria-label="Status"`, `role="dialog"`). The tool
  palette uses `aria-pressed`; pins use buttons with descriptive `aria-label`s and
  `aria-pressed`; the inspector exposes `aria-busy`, labeled inputs, and `aria-valuetext` for
  strength.
- **Focus:** `:focus-visible` uses a 2px accent outline with a 1px offset. Focus is never
  removed; keyboard focus is visible on buttons, inputs, and modal actions.
- **Keyboard operation:** tool selection, pin selection/deletion/locking, nudge, undo/redo,
  reset, and zoom/fit are reachable from the keyboard. Pan uses the `Space` modifier plus a
  pointer drag (or the `H` tool). `Escape` is handled by the drag capture phase first, then by
  the app-level deselect handler.
- **Colour independence:** fixed vs movable uses square-with-cross vs circular target, and the
  selected state adds a dashed focus ring and thicker stroke. Text labels repeat the state.
- **Motion:** a `prefers-reduced-motion: reduce` rule collapses animation and transition
  durations to near-zero.
- **Contrast and testing:** the palette is designed for sufficient contrast, but a formal WCAG
  audit and automated contrast measurement were **not** performed in this implementation. Treat
  that as unverified rather than certified.
- **Screen-reader testing:** ARIA attributes and labels are present in the code, but no
  screen-reader session was recorded. That is also unverified.

## Notable non-goals

- No literal Platinum/1995 control reproduction, unlicensed bundled fonts, textures, or
  skeuomorphic chrome.
- No animation timeline, playback controls, or mobile/touch-first layout in v1.
- No modal “Apply deformation” workflow; editing is direct and undoable.
