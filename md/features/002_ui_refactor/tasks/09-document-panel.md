# 09 — Document tab: artwork, mesh, solver, warnings

Batch C (Inspector) · Depends on: 07, 08 · Blocks: 11, 13, 14.

## Goal

Finish the Document tab: move the mesh overlay toggle to the canvas toolbar, keep concise
artwork/mesh/solver/warnings sections, remove raw import timings and the long inspector footer,
and make the warnings list a focus target for the status badge.

## Read first

- [entry.md](entry.md) — global contracts and decisions D8/D12.
- [plan.md](../plan.md) §3.3 (Document tab), §3.4 (status/Details), §5.6 (warnings), §3.9
  (tabs/accessibility).
- `apps/editor/src/components/Inspector.tsx` (Document sections), `components/CanvasToolbar.tsx`
  (task 04), `App.tsx`, `state/editorState.ts` (`updateMeshOptions`, `updateSolverOptions`,
  `dismissWarning`).
- `apps/editor/test/editor.spec.ts`, `inspector-history.spec.ts`, `rig-save-load.spec.ts`,
  `example-fixtures.spec.ts` for mesh/solver/warning coverage.

## Confirmed context

- The current inspector Document sections are: Artwork (file, paths, viewBox, space, import
  timings), Mesh (show/hide checkbox, stats, dilation/density, advanced), Solver (advanced
  disclosure), Warnings (list + dismiss), and a long footer.
- `meshVisible` is UI state; `toggleMesh`/`setMeshVisible` do not dirty the document.
- Mesh options rebuild synchronously after one paint; solver changes re-solve. Both are undoable.
- Warnings are merged/coalesced and dismissible by ID; the list has a stable `warning-list` test
  ID.

## Contract

1. **Canvas toolbar mesh toggle:**
   - Add a Mesh button to `CanvasToolbar` with `data-testid="mesh-visibility"`,
     `aria-pressed={meshVisible}`, accessible name “Mesh overlay”, and the `M` shortcut hint.
   - Remove the “Show mesh overlay” checkbox from the Document panel.
   - The button must not dirty the document or change the rig; it only toggles the wireframe.
2. **Artwork section:**
   - File name (`artwork-file-name`), path count (`artwork-path-count`), formatted working
     viewBox (`artwork-viewbox`), source-space decision (`viewbox-decision`) and its note
     (`viewbox-decision-note`).
   - Remove raw hashes and import timings from this section. Specifically remove the
     `import-timing` element and update the test that asserted it (decision D8).
   - Keep the source-space explanation concise.
3. **Mesh section:**
   - Vertices (`inspector-vertices`), triangles (`inspector-triangles`), dilation
     (`mesh-dilation`), density (`mesh-density`), last rebuild (`inspector-mesh-build-time`).
   - Dilation (`inspector-mesh-dilation`) and density (`inspector-mesh-density`) inputs remain.
   - Advanced disclosure `mesh-advanced` keeps simplify (`inspector-mesh-simplify`), raster
     (`inspector-mesh-raster`), min hole, and generator.
   - Remove the overlay checkbox only; all other controls keep their behavior and IDs.
4. **Solver section:**
   - Keep type (`inspector-solver-type`), max iterations (`inspector-solver-iterations`),
     fallback (`inspector-solver-fallback`), inversion (`inspector-solver-inversion`), and the
     tolerance/weights/current readouts inside the collapsed `solver-advanced` disclosure.
   - Keep advanced settings collapsed by default and disabled while busy.
5. **Warnings section:**
   - Heading with count; list `warning-list` with severity, code, message, and per-warning
     Dismiss (keep accessible labels).
   - Add `tabIndex={-1}` and a visible focus style to the warnings list/container so task 13 can
     move focus there. Do not auto-focus it yet.
   - Empty state stays “No warnings.”
6. **Remove the long inspector footer** about history/save/load/named poses. Essential
   explanations belong in the relevant section, the shortcut-help dialog (task 10), or Details.
7. **Layout:** the Document tab scrolls independently inside the inspector; sections use compact
   headings/rules. Keep 24px control targets.
8. **No store/API changes** beyond what already exists. Do not move warnings into Details; the
   Document tab owns the list.

## Tests to update / add

- `apps/editor/test/editor.spec.ts`:
  - Mesh visibility: switch from the “Show mesh overlay” checkbox to the `mesh-visibility`
    button (or accessible name “Mesh overlay”); assert `aria-pressed` and the wireframe; `M`
    still works.
  - Remove the `import-timing` assertion; keep file/viewBox/paths assertions.
  - Warning tests: switch to the Document tab before reading `warning-list`/dismiss buttons.
- `apps/editor/test/inspector-history.spec.ts`: mesh density and solver tests switch to the
  Document tab; keep their undo/redo and warning assertions.
- `apps/editor/test/rig-save-load.spec.ts`: warning-list reads (mismatch/invalid rig) switch to
  the Document tab.
- `apps/editor/test/example-fixtures.spec.ts`: if it reads `warning-list`, switch tabs; status
  counts stay.
- Add a test for the mesh button: pressed state, wireframe hidden/shown, no dirty flag change,
  and the canvas toolbar remains usable.
- Add a test that advanced mesh/solver disclosures are collapsed by default and open on demand.

## Validation

```bash
npm run typecheck
npm test
npm run test:e2e:editor
npm run build
```

Manual check: Mesh lives only in the canvas toolbar; Document tab contains concise sections with
no footer/timings; advanced settings start collapsed; warnings are dismissible; mesh rebuild and
solver changes still work and remain undoable; no console errors.

## Acceptance criteria

- Mesh toggle is on the canvas toolbar only and does not dirty the document.
- Document tab has Artwork, Mesh, Solver, Warnings with the approved content; no raw hashes,
  import timings, or long footer.
- Advanced disclosures remain collapsed by default and functional.
- Warnings list is a ready focus target.
- Existing mesh/solver/warning tests pass with tab-aware access.

## Out of scope / do not change

- Do not implement the warnings badge navigation/focus (task 13).
- Do not change mesh/solver defaults, rebuild semantics, or solver options.
- Do not move diagnostics back into the status bar.
- Do not add new mesh/solver features or validation.

## Stop conditions

- Moving the mesh toggle breaks the `M` shortcut, dirty state, or wireframe rendering → stop.
- A warning/dismiss flow cannot be exercised from the Document tab without changing behavior →
  report before altering the flow.
- Removing timings would remove information the plan requires elsewhere → check Details first;
  task 05 does not include import timings, so report a contradiction if one appears.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. List the final Document section contents and the mesh toggle location.
