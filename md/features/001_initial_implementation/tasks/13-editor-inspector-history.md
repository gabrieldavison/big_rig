# 13 — Inspector, history, mesh/solver controls

Batch B (M2) · Depends on: 12 · Blocks: 14, 17, 19.

## Goal

Complete the M2 editing surface: pin list and selected-pin properties, mesh visibility/density
controls, solver settings, warnings, status, undo/redo, and reset. All rig edits must be
undoable, and mesh regeneration must never silently lose pins.

## Read first

- [../plan.md](../plan.md) §7.1–7.6 (layout, interactions, state/history, import/export),
  §5.3 (mesh options), §5.5–5.6 (solver options), §14.2/14.4/14.6–14.7 (open points).
- [../investigation.md](../investigation.md) §4 (HIG feedback/forgiveness/stability).
- Tasks 12 (pin tools/preview), 08 (session snapshots), 06 (mesh options), 09–10 (solvers).

## Contract

1. Inspector:
   - Pin list: select, rename, lock/unlock, delete, show fixed/movable state.
   - Selected pin: name, fixed toggle, strength slider/value (0–1), current position readout.
   - Mesh section: show/hide wireframe; dilation; target edge length; optionally simplify
     tolerance/raster resolution under progressive disclosure.
   - Solver section (advanced/progressive disclosure): ARAP/MLS selection, max iterations,
     fallback policy.
   - Warnings section: parse, mesh, solver, and fallback warnings with stable codes.
2. Mesh regeneration contract:
   - Changing dilation/density re-runs `generateMesh` from the parsed source.
   - Preserve pin IDs, names, rest positions, fixed flags, and strength.
   - Reinsert every pin at its rest position into the new mesh. If any insertion fails, abort
     the change, restore the previous mesh and pins, and show an actionable warning.
   - Preserve current positions and re-solve. If the solve fails, keep the mesh but warn.
   - The entire change is one undoable history entry.
3. History:
   - Snapshot-based history around `RigSession.snapshot()`/`restore()`.
   - Cover pin add/delete/rename/lock/strength/position, reset, mesh changes, and solver
     setting changes.
   - One pointer drag = one history entry: push at drag start, commit at drag end; do not
     create an entry per pointermove.
   - Undo/redo buttons and Cmd/Ctrl+Z / Cmd/Ctrl+Shift+Z.
   - Restoring a snapshot must restore mesh, pins, and pose, re-solve/re-render, and keep the
     selected pin valid.
4. Status/history state:
   - Show zoom, mesh vertex/triangle counts, solver duration, selected pin, warning count.
   - Keep keyboard navigation, visible focus, ARIA labels, and reduced-motion support for
     the inspector, pin list, and dialogs.
   - Track a dirty/unsaved flag across all rig edits; save/load buttons remain disabled
     placeholders until task 19.
   - Fit/100% zoom controls and documented shortcuts.
5. Do not implement final export, save/load, or the runtime example.

## Validation

Add Playwright tests under `apps/editor/test/`:

- rename, lock, change strength, and delete pins through the inspector;
- undo/redo each operation, including add/drag/delete/reset;
- a drag produces exactly one undo entry;
- changing mesh density preserves pins or aborts safely with a warning;
- changing solver type re-solves the pose;
- status updates mesh/solver/warning counts;
- dirty flag becomes true after an edit and is cleared only by a future save/load action;
- no console errors.

Manual check: use progressive disclosure; confirm controls are not hidden, disabled actions
are dimmed, and the layout does not jump.

## Acceptance criteria

- Inspector controls work and reflect the session state.
- All rig edits are undoable/redoable, with drag coalescing.
- Mesh regeneration either preserves all pins or aborts without data loss.
- Solver changes are applied and visible.
- Save/export/runtime remain unimplemented and clearly marked.

## Out of scope / do not change

- Do not implement final SVG export/reconstruction (tasks 15–16).
- Do not implement save/load or persistence UI (task 19).
- Do not implement named-pose UI unless the task explicitly resolves that open point; the rig
  schema still supports poses in task 18.
- Do not change core pin/solver semantics without reporting.
- Do not edit the fixture or planning artifacts.

## Stop conditions

- Mesh regeneration cannot preserve pins safely → stop and report; do not silently drop pins.
- Undo/redo cannot restore a consistent mesh/pin/pose state → stop; this is a data-loss risk.
- A setting change makes the editor unusable or exceeds the performance target → report the
  measurement and a mitigation; do not hide the control.
- Named-pose UI is required to satisfy the task → stop and ask, because it is an open decision.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include history semantics, mesh-regeneration behavior, and any
resolved/unresolved open points from plan §14.
