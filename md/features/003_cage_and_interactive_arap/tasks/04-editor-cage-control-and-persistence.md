# 04 — Editor cage control, rig defaulting, and editor/e2e updates

Batch B · Depends on: 01, 02, 03 · Blocks: 05.

## Goal

Expose the new cage mode in the editor, persist it in rigs with safe old-rig defaulting, route the
editor's drag frames to the interactive solve from task 03, and update the browser tests whose
defaults moved from the ink cage / MLS to the outer cage / ARAP.

---

## Read first

- [../plan.md](../plan.md) §3.3 (editor contract), §3.4 (persistence), §3.5 (UI), §5.1–5.3.
- [../investigation.md](../investigation.md) §3.4 (persistence), §5 (decisions).
- `apps/editor/src/state/editorState.ts` (`renderPose`, `flushPreviewNow`, `updateMeshOptions`,
  `updateSolverOptions`, drag transaction).
- `apps/editor/src/components/DocumentPanel.tsx` (Mesh and Solver sections).
- `apps/editor/src/components/Inspector.tsx`, `apps/editor/src/App.tsx` (prop wiring).
- `apps/editor/src/import/importSvg.ts` (default mesh generation).
- `packages/core/src/rig/schema.ts` (`rigMeshGeneratorOptionsSchema`).
- `packages/core/src/rig/load.ts` (`resolvedGeneratorOptions`, `meshFromRig`).
- `packages/core/src/rig/serialize.ts` (options are copied from the mesh).
- `apps/editor/test/editor.spec.ts`, `inspector-history.spec.ts`, `status-details.spec.ts`,
  `responsive.spec.ts`, `rig-save-load.spec.ts`, `example-fixtures.spec.ts`.
- `packages/core/test/rig/{roundtrip,validation,example-fixtures}.test.ts`.

---

## Confirmed context

- `renderPose()` calls `rig.session.solve()`; it already receives `transaction !== null` to choose
  the drag-time curve tolerance.
- `endPinDrag()` ends the transaction and calls `flushPreviewNow()`, which runs `renderPose()` with
  `transaction === null`.
- `updateMeshOptions(patch)` calls `session.rebuildMesh(patch)` and re-solves; it is one undo entry.
- `DocumentPanel` renders numeric mesh controls (`inspector-mesh-dilation`,
  `inspector-mesh-density`) and the solver type `<select>` (`inspector-solver-type`, class
  `select-input`).
- `rigMeshGeneratorOptionsSchema` requires the five original options and makes `maxComponents`
  optional (the precedent for an additive optional field).
- `load.ts` `resolvedGeneratorOptions` maps the stored options into `Required<MeshOptions>` and
  currently fills only `maxComponents`.
- New imports call `generateMesh(meshInput)` with no options, so they inherit the core defaults.
- Current editor tests assume `mesh-density` `1.0 units` and default solver `MLS` for a fresh import;
  the committed rig stays MLS.

---

## Contract

### 1. Editor drag routing

In `renderPose`:

```ts
const field = rig.session.solve({ interactive: transaction !== null });
```

No other call site changes. Pointer-up, cancel, import, load, export, and reset continue to use the
full solve. Do not change the preview tolerance in this task (P4 is out of scope).

### 2. Cage control

In `DocumentPanel` Mesh section:

- Add a readout `Cage` (`data-testid="mesh-cage"`) showing `Outer silhouette` or `Ink with holes`.
- Add a control:

```tsx
<label className="field-row" htmlFor="inspector-mesh-cage">
  <span className="field-row__label">Cage</span>
  <select
    id="inspector-mesh-cage"
    className="select-input"
    value={options.cage ?? 'ink'}
    onChange={(event) => onMeshOptionChange({ cage: event.currentTarget.value as 'ink' | 'outer' })}
    data-testid="inspector-mesh-cage"
    disabled={disabled}
  >
    <option value="outer">Outer silhouette</option>
    <option value="ink">Ink with holes</option>
  </select>
</label>
```

- Add one short hint: changing the cage rebuilds the mesh and reinserts pins; if a pin cannot be
  reinserted, the rebuild aborts and the previous mesh/pins are kept.
- The existing density control remains; its value follows the resolved mode (`3.0` outer, `1.0` ink).

### 3. Verify rig defaulting (implemented in task 01)

Task 01 already added the optional `cage` schema field and the `load.ts` default to `'ink'`.
Do not duplicate that work. In this task:

- Verify loading `fixtures/ink-gesture.rig.json` yields `mesh.generator.options.cage === 'ink'`.
- Verify a newly saved rig records `cage: 'outer'` after a default import.
- Add or update the core rig test that covers a stored rig with no `cage` field (old-rig default)
  and a rig with `cage: 'outer'` (round-trip).
- Confirm `serializeRig` copies `session.mesh.generator.options` without special-casing `cage`.
- Do not bump `RIG_VERSION`; do not edit the schema or loader here unless task 01 missed the change
  (then stop and report it).

### 4. E2E and unit updates

Update only assertions that legitimately moved:

- `editor.spec.ts`: default density `3.0 units`; density-change restore value.
- `inspector-history.spec.ts`: default solver `ARAP` for a fresh import; keep an explicit MLS switch
  and switch-back test; update the mesh-density restore value.
- `status-details.spec.ts`, `responsive.spec.ts`: default solver `ARAP`.
- `rig-save-load.spec.ts`: a newly saved rig records `solver.type === 'arap'`.
- `example-fixtures.spec.ts` stays `MLS` (it loads the committed v1 rig).
- Add a cage test (new `apps/editor/test/mesh-cage.spec.ts` or extend `inspector-history.spec.ts`):
  - fresh import shows `Outer silhouette` and the outer vertex count;
  - switching to `Ink with holes` rebuilds, increases vertices/triangles, preserves every pin
    (count, IDs, positions), and adds exactly one undo entry;
  - undo restores the outer cage and counts;
  - switching back to outer restores the original counts.
- Add a core rig test: load the committed v1 rig, assert `mesh.generator.options.cage === 'ink'`;
  save it again and assert `cage` is persisted.

### 5. Import

New imports need no explicit options; the core defaults are outer/ARAP. Do not hard-code
`cage: 'outer'` in `importSvg.ts` unless a test proves the default is not applied.

---

## Validation

```bash
npm run typecheck
npm test
npm run test:e2e:editor
npm run build
```

Headless/manual check:

- Import the fixture: Details shows `Outer silhouette`, the new vertex count, and `ARAP`.
- Drag a pin: the status solver stays ARAP, no fallback warning appears, and the frame remains
  responsive.
- Switch the cage to ink: counts increase, pins stay at the same positions, one undo entry.
- Undo/redo the cage change.
- Load `fixtures/ink-gesture.rig.json`: Details shows `Ink with holes` and `MLS`; no rebuild is
  triggered by loading.
- Save the cage-changed document and reload it: the cage mode persists.

---

## Acceptance criteria

- The cage select is visible, keyboard-operable, and rebuilds through `updateMeshOptions`.
- Fresh imports use the outer cage and ARAP; the committed rig still loads as ink/MLS.
- Old rigs without `cage` resolve to `'ink'` on load and rebuild; new rigs persist `'outer'`
  (verified here; implemented in task 01).
- The editor's drag path uses `solve({ interactive: true })`; pointer-up uses the full solve.
- No `RIG_VERSION` bump, no docs changes, no P2–P5 work.

## Out of scope / do not change

- Do not change the mesh generator, rig schema, or loader (task 01).
- Do not change the solver internals (task 02) or the session cache/invalidation (task 03).
- Do not change the drag preview tolerance or reconstruction.
- Do not add a texture preview, pin radius, rotation, or worker.
- Do not change the committed fixture pose or mesh.
- Do not update docs (task 05).

## Stop conditions

- Switching cage cannot preserve pins and the abort path leaves the session in an inconsistent state
  → stop and report.
- Loading the v1 rig does not resolve to `'ink'` → stop; do not "fix" it by changing the fixture.
- The interactive path cannot be reached from `renderPose` without changing a public contract → stop
  and report.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the outer/ink fixture counts, the cage-toggle test result, and any e2e assertions that had to
be rewritten.
