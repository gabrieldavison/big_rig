# 12 — Editor pin tools and live deformation preview

Batch B (M2) · Depends on: 07, 11 · Blocks: 13.

## Goal

Make the editor deform the artwork live: render pins, add/select/drag/delete movable pins,
keep fixed pins anchored, solve the current pose, and update the visible path geometry through
a fast preview. Reset must restore the original artwork exactly.

The preview is allowed to use dense flattened polylines at this stage. Task 15 replaces it
with the shared adaptive Bézier reconstruction used for export.

## Read first

- [../plan.md](../plan.md) §7.3 (interactions), §7.4 (shortcuts), §5.4 (pin semantics),
  §5.7 (field), §11.1–11.2 (tests).
- [../investigation.md](../investigation.md) §4 (HIG direct manipulation/feedback).
- Tasks 07 (editor/artboard), 08 (pins/session), 11 (field).

## Contract

1. Core preview helper:
   - Add `packages/core/src/svg/preview.ts` with
     `computePreviewPathData(record, field, options?): string`.
   - For each subpath: flatten in the path's local space, map local→root via the record CTM,
     apply the field, inverse-map root→local, and emit a closed/open polyline `M/L/Z` string.
   - Respect fill rules and subpath boundaries.
   - Identity field → return the original `d` unchanged.
   - Clearly label this as a preview helper in code and docs; it is not the export path.
2. Editor session state:
   - Hold the `RigSession`, parsed document/path records, current field, selected pin ID,
     solver/warning state, and solve duration.
   - Expose a typed API to tools/components; no ad-hoc globals.
3. Pin rendering:
   - Pins render in the artboard coordinate space.
   - Movable pins: circle/target ring. Fixed pins: square/anchor with a distinct shape.
   - Selected pin gets an additional focus ring.
   - Pin size stays visually constant across zoom (use non-scaling strokes or viewBox-scaled
     radii derived from zoom).
   - Hover/drag cursor feedback.
4. Tools/interactions:
   - Select/Move: click selects; drag a movable pin; fixed pins do not move.
   - Add Pin: click on the artwork; insert at rest if unposed, inverse-map if posed; reject
     clicks outside the mesh with a clear warning.
   - Pan: drag background, or space/middle-button temporary pan.
   - Zoom: wheel/trackpad around the cursor; fit-to-view.
   - Delete/Backspace removes the selected pin.
   - Arrow keys nudge the selected movable pin (Shift for a larger step).
   - Escape cancels a drag or clears selection.
   - Reset button/pose action returns all pins to rest and restores the original `d` exactly.
5. Live update:
   - On pin move, call the session solve, create the field, update path `d` via the preview
     helper, and request the next frame with `requestAnimationFrame`.
   - Coalesce rapid pointer moves; do not queue unbounded solves.
   - Show solve time in the status bar.
   - On reset/identity, remove preview changes and show the original artwork.
6. Do not implement the inspector, history, save/load, or final export yet.

## Validation

Add Playwright tests under `apps/editor/test/` with stable `data-testid` hooks:

- import the fixture, switch to Add Pin, click the artwork, and see a pin;
- drag a movable pin and observe a path `d` change;
- lock a pin, try to drag it, and observe no movement;
- delete a pin;
- reset and observe the original path data restored;
- add a pin while posed and confirm it does not jump the artwork;
- no console errors;
- status reports a finite solve duration.

Manual check: place a torso pin fixed and drag a wrist pin; the drawing should bend locally
and remain recognizable.

## Acceptance criteria

- Pins add/select/drag/delete/lock and fixed pins stay anchored.
- The artwork deforms continuously during drag.
- Reset restores the source exactly.
- Posed pin insertion works through inverse mapping.
- The preview is clearly marked as preview-only and does not claim export fidelity.
- Inspector/history/save/export remain unimplemented.

## Out of scope / do not change

- Do not implement adaptive Bézier export/reconstruction (task 15) or final export structure
  (task 16).
- Do not implement history/inspector/settings (task 13).
- Do not implement save/load or runtime example.
- Do not change the solver or mesh contracts to make drag feel better; report instead.
- Do not edit the fixture or planning artifacts.

## Stop conditions

- Live updates exceed the interactive target by a large margin → report measured timings and
  a mitigation (coarser preview tolerance, rAF throttling, worker); do not silently degrade
  the final export contract.
- Pin dragging produces discontinuities or wrong-space motion → stop and report the coordinate
  conversion used.
- Reset is not byte/visual-exact → stop; this is a hard requirement.
- A posed pin insertion jumps the artwork → report the inverse-mapping error; do not accept it.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include measured solve/preview timings, coordinate conversion
notes, and any preview fidelity caveats.
