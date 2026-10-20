# 07 — Editor shell, import, artboard, mesh overlay

Batch A (M1) · Depends on: 01, 03, 06 · Blocks: 12.

## Goal

Deliver the first usable editor milestone: a classic-Mac-inspired three-pane shell that
imports an SVG by file picker or drag-and-drop, renders it safely, generates the shape-aware
mesh asynchronously, and displays/toggles the mesh overlay with useful stats and warnings.
Pins, deformation, export, and persistence are not part of this task.

## Read first

- [../plan.md](../plan.md) §3.1 (visual design), §7.1–7.2 (layout/visual system), §7.6
  (import), §9 (security).
- [../investigation.md](../investigation.md) §3 (artwork evidence), §4 (HIG implications).
- Tasks 03 (sanitize/parse), 06 (mesh generation).
- Existing editor shell from task 01.

## Contract

1. Editor layout:
   - top toolbar: Import, and disabled placeholders for Save/Load/Export/Undo/Redo/Reset;
   - left tool palette: Select/Move, Add Pin, Pan (only Pan/selection placeholders may be
     functional; pin behavior belongs to task 12);
   - center artboard with the imported artwork;
   - right inspector placeholder with mesh settings/visibility and warnings;
   - status bar with zoom, mesh vertex/triangle counts, and warning count.
2. Classic-Mac-inspired, restrained styling:
   - Platinum-like neutral grays, white artboard, 1px borders, simple bevel/inset buttons,
     square-ish corners, Geneva-first system font stack.
   - No gradients, textures, ornamental shadows, or arbitrary iconography.
   - Controls have accessible names/tooltips, visible focus, and keyboard operation; keep
     contrast sufficient against the Platinum chrome.
3. Import:
   - file picker and window-wide drag-and-drop for `.svg`;
   - run the core sanitizer first to obtain the canonical source string; use that string for
     parsing, mesh generation, and future source hashing;
   - additionally run DOMPurify on the canonical source before inserting anything into the
     DOM; DOMPurify is a second boundary and must not replace the canonical source;
   - never bypass sanitization; no external resource loading;
   - show loading while parsing/meshing, and a clear error state on failure;
   - handle a missing `viewBox`: derive a stable working viewBox from numeric width/height,
     or from path bounds if necessary, add a warning, and record the choice. Do not silently
     mutate the source string.
4. Artboard:
   - render the sanitized SVG in an `<svg>` that preserves the root viewBox and aspect ratio;
   - support fit-to-view and basic wheel zoom / drag pan; keep SVG viewBox coordinates as the
     source of truth;
   - display the mesh wireframe in a separate overlay group with thin non-scaling strokes;
   - toggle mesh visibility; optionally show the original silhouette outline if cheap, but do
     not make it required.
5. Stats/warnings:
   - show mesh vertex/triangle counts, dilation/density used, and warnings from parsing or
     meshing;
   - keep warnings non-blocking and dismissible/inspectable.
6. Export the editor state needed by later tasks through a small, typed state module rather
   than ad-hoc globals.

## Validation

Add Playwright tests under `apps/editor/test/`:

- import `fixtures/ink-gesture.svg` via the file input;
- the artwork is visible and the mesh overlay appears;
- the mesh toggle hides/shows the wireframe;
- status shows nonzero vertex/triangle counts;
- no console errors;
- an unsupported-content fixture shows a warning;
- a malformed/unsafe SVG fails gracefully without executing scripts or loading external URLs.

Manual check:

```bash
npm run dev:editor
```

Import the fixture, confirm the artwork renders correctly, the mesh follows the drawing, and
zoom/pan/fit work.

## Acceptance criteria

- The editor imports and renders the fixture faithfully.
- The generated mesh follows the artwork, not the bounding rectangle.
- Mesh visibility can be toggled.
- Parsing/meshing warnings are visible.
- Sanitization and security rules are applied before rendering.
- Pins, deformation, export, and persistence remain unimplemented.

## Out of scope / do not change

- Do not implement pin placement, dragging, solvers, deformation, export, save/load, or
  undo/redo (tasks 12, 13, 15–19).
- Do not add a raster preview of the artwork.
- Do not change the core mesh defaults to make the UI look better; report instead.
- Do not edit the fixture or planning artifacts.

## Stop conditions

- DOMPurify or the core sanitizer cannot preserve the fixture → stop and report the exact
  stripped content and why.
- The mesh cannot be rendered without blocking the main thread for an unacceptable time →
  report timings and a loading/worker plan; do not remove the loading state.
- Missing-viewBox behavior becomes ambiguous → stop and report; do not guess a coordinate
  system that later tasks would inherit silently.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include screenshots or a description of the rendered fixture,
mesh stats, import timings, and the missing-viewBox decision.
