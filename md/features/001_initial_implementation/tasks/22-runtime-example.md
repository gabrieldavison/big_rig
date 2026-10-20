# 22 — Portable runtime example

Batch E (M5) · Depends on: 16, 18, 20, 21 · Blocks: 23.

## Goal

Prove the rig and deformation engine are reusable outside the editor: a minimal vanilla
TypeScript + Vite page that loads the fixture SVG and a saved rig, changes pin positions
through the documented public API, resets, and exports the deformed SVG. It must use the same
core package, not a second deformation system.

## Read first

- [../plan.md](../plan.md) §8 (runtime example), §5.1 (public API), §6 (rig format).
- [../investigation.md](../investigation.md) §9 (approved contract).
- Tasks 16 (export), 18 (loadRig), 20 (persistence gate), 21 (saved example rig).

## Contract

1. Create the runtime app in `apps/runtime-example`:
   - vanilla TypeScript + Vite, no React;
   - load `fixtures/ink-gesture.svg` and `fixtures/ink-gesture.rig.json` from the repository
     fixtures (Vite raw imports or a documented copy step; do not duplicate the source of
     truth);
   - render the SVG in the browser;
   - show source/rig identity and warnings.
2. Controls:
   - generate controls for a few movable pins (e.g., wrists/limbs);
   - sliders and/or numeric inputs update pin positions live through the core;
   - Reset restores all pins to rest;
   - Export downloads the deformed SVG;
   - show a clear error if the rig cannot be loaded or the source hash mismatches.
3. Public programmatic API:
   - expose a documented `window.bigRig` object (or an equivalent named module) with
     `setPin(id, x, y)`, `setPins(record)`, `reset()`, `exportSVG()`, and read-only pin/mesh
     metadata;
   - type the API and document it in code comments and the app’s short README.
4. Reuse:
   - import `@big-rig/core`;
   - no duplicated solver, mesh, or export code;
   - no editor-only state.
5. Styling is intentionally minimal; it does not need the full classic-Mac editor chrome, but
   it should be clear and usable.
6. Test harness:
   - extend the root Playwright configuration with a runtime-example webServer entry if task
     01 configured only the editor;
   - keep the editor and runtime tests independently runnable.

## Validation

Add Playwright tests under `apps/runtime-example/test/`:

- page loads the fixture SVG and rig without console errors;
- moving a pin control changes the rendered path geometry;
- `window.bigRig.setPin(...)` changes the pose programmatically;
- reset restores the original artwork;
- export produces a downloadable/valid SVG;
- missing/mismatched rig shows a clear error, not a blank page.

Run:

```bash
npm run typecheck
npm run build
npm run test:e2e
```

Manual check: serve the runtime app, change pins, reset, and export.

## Acceptance criteria

- The runtime app loads the saved rig and renders the artwork.
- Pin changes work through controls and the documented JS API.
- Reset and export work.
- The app uses the shared core and contains no editor dependencies.
- The rig is demonstrably portable outside the editor.

## Out of scope / do not change

- Do not modify editor behavior or UI.
- Do not add animation, timelines, or playback.
- Do not duplicate fixtures into the app unless a build-copy step is documented and tested.
- Do not fork the core or add a second deformation implementation.
- Do not edit the fixture or planning artifacts.

## Stop conditions

- The saved rig cannot be loaded outside the editor → stop; portability is the point of this
  task.
- Vite cannot serve/import the fixtures without duplication → report the constraint and a
  minimal build-copy solution; do not silently fork the files.
- A core API gap requires editor-only state → stop and report; fix the core/rig contract
  instead of bypassing it.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the public API surface, fixture-loading approach, and
programmatic demo evidence.
