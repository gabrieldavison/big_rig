# 11 — Editor unit and Playwright test migration

Batch D · Depends on: 05, 07, 08, 09, 10 · Blocks: 15.

**Status:** Not started.

## Goal

Bring the editor test suites back to green on v3 projects and the layered shell, and add coverage
for layers, active-layer interaction, combined export, hidden UI, and project save/load. This task
closes the planned breaking window: root typecheck, `npm test`, and the editor Playwright project
must all pass.

---

## Read first

- [../plan.md](../plan.md) §3.4–§3.7, §6.2–§6.3.
- [entry.md](entry.md) decisions D5–D10, D13–D15, D17.
- `apps/editor/test/editorHelpers.ts` (most specs share it), `apps/editor/test/*.spec.ts`,
  `apps/editor/test/editorState.test.ts`, `apps/editor/test/viewport.test.ts`,
  `apps/editor/test/projectHelpers.ts` (task 07).
- `apps/editor/e2e/editor.smoke.spec.ts`.
- `playwright.config.ts`, `vitest.config.ts`.
- `packages/core/test/rig/helpers.ts` and the regenerated `fixtures/*.rig.json`
  (tasks 02–05).
- The final component/test-id surface from tasks 08–10.

---

## Confirmed context

- Playwright specs match `apps/editor/{test,e2e}/**/*.spec.ts`; Vitest matches
  `apps/*/test/**/*.test.{ts,tsx}` and excludes `e2e/`.
- `editorHelpers.ts` centralises fixtures, import, mesh-centre probing, pin add/drag, save, and
  file payloads.
- `editorState.test.ts` imports removed core APIs (`loadRig`, `serializeRig`) and uses
  `store.completeImport`, `state.rig`, and paired rig loading; it must be rewritten, not patched
  around.
- `rig-save-load.spec.ts`, `example-fixtures.spec.ts`, `export.spec.ts`,
  `m3-visual-export.spec.ts`, and `ui-evidence.spec.ts` assert v2/paired/single-document
  behaviour and the old header (`Save Rig`, `Embed source`).
- `inspector-tabs.spec.ts`, `keyboard.spec.ts`, `responsive.spec.ts`, and `groups.spec.ts` depend
  on the two-tab shell and old labels.
- `scale-defaults.spec.ts` was added by feature 008 and is mostly unaffected except for the header
  label and layer host selectors.

---

## Contract

### 1. Helpers (`apps/editor/test/editorHelpers.ts`)

- Fixtures: `INK_GESTURE`, `INK_GESTURE_RIG` (now v3), `INK_GESTURE_POSED` (combined export),
  `SKETCH`; keep `fixturePath`, `filePayload`, `captureConsoleErrors`.
- Import: `importFile(page, path)` still uses `file-input`; `expectImported(page)` waits for the
  active layer’s artwork root and mesh using the new per-layer test ids
  (`artwork-root-<id>`, `layer-group-<id>`, `mesh-overlay`).
- Project files: replace `loadRigFiles`/`loadRig` helpers with `loadProjectFile(page, path)`
  (`rig-file-input`) and `loadProjectPayload(page, payload)`.
- Save: replace `saveRig` with `saveProject(page)` returning `{fileName, text, json}`; keep the
  download-promise mechanism.
- Layers: `activeLayerId(page)`, `layerRow(page, id)`, `selectLayer(page, id)`,
  `renameLayer(page, id, name)`, `addLayerFile(page, path)`, `setLayerVisible(page, id, visible)`,
  `deleteLayer(page, id, {confirm})`.
- Pin helpers (`meshCenters`, `addPinAt`, `dragPin`) must target the active layer’s group and
  return layer-local coordinates where the spec needs them.
- Hidden UI: `toggleHiddenUi(page)` and `expectHiddenUi(page)` / `expectVisibleUi(page)`.

### 2. Store/unit tests

- Rewrite `apps/editor/test/editorState.test.ts` against the task 07 API: `beginLayerImport`/
  `completeLayerImport`, `activeRig(store)`, `projectFromState`, `loadProject({fileName, text})`.
  Preserve its existing coverage of drag routing, solver failure surfacing, cage provenance,
  group commands, nudge/selection, and warnings.
- Keep `viewport.test.ts`; add artboard-specific fitting cases only if task 08 changed helper
  behaviour.
- Keep `projectHelpers.ts` and `placement.test.ts`/`editorProject.test.ts` from task 07.

### 3. Playwright specs

Update or replace, preserving intent and not weakening waits/assertions:

| Spec | Required change |
|---|---|
| `editor.smoke.spec.ts` (e2e) | v3 project labels, layer host, Save Project |
| `editor.spec.ts` | header/tabs/status labels; active layer |
| `definition-paths.spec.ts` | per-layer path patching still works |
| `delete-toast.spec.ts` | toast `layerId` semantics; undo stays within the layer |
| `dialog.spec.ts` | new layer-delete dialog focus/behaviour |
| `groups.spec.ts` | v3 project load, group panel unchanged |
| `inspector-history.spec.ts` | history across layers |
| `inspector-tabs.spec.ts` | three tabs, keyboard operation, panels mounted/hidden |
| `interactive-drag.spec.ts` | placement-aware pin dragging |
| `keyboard.spec.ts` | `H` hidden-UI toggle; existing shortcuts unchanged |
| `mesh-cage.spec.ts` | v3 project load; cage change per active layer |
| `pins.spec.ts` | per-layer pin add/select/rename/delete |
| `responsive.spec.ts` | header wrapping with new labels/counts; no overflow |
| `rig-save-load.spec.ts` | replace with `project-save-load.spec.ts`: save v3, reload, layer order/placement/pose, embedded sources, no mismatch flow |
| `example-fixtures.spec.ts` | v3 ink fixture, groups, posed export |
| `export.spec.ts` | combined export download and parse; hidden layers excluded |
| `m3-visual-export.spec.ts` | preview vs combined export parity for a single layer (keep the evidence mechanism/read-only default) |
| `ui-evidence.spec.ts` | regenerate/update evidence paths and labels |
| `scale-defaults.spec.ts` | header label and layer selectors only |
| `status-details.spec.ts` | active-layer metrics, project name, layer count |
| `warnings-badge.spec.ts` | merged warnings across layers |

New specs:

1. `layers.spec.ts` — add two layers; rows top-first; select changes active pin layer; visibility;
   reorder changes paint order; placement fields move artwork + pins; delete confirmation; remove
   last layer returns to the empty state.
2. `hidden-ui.spec.ts` — `H` and the button hide chrome/pins/mesh; artwork remains; pan/zoom still
   work; restore via button and `H`; `H` ignored while a dialog is open; state not persisted across
   reload (fresh session shows the UI).
3. `combined-export.spec.ts` (or extend `export.spec.ts`) — two visible layers produce one root
   `viewBox` equal to the artboard and two `<g data-layer-id>` wrappers with the expected
   transforms; hidden layer omitted; file name derives from the project.
4. `active-layer-isolation.spec.ts` — drag a pin on layer 1, switch to layer 2, confirm layer 1’s
   path `d` stays posed while layer 2 is untouched; undo returns to layer 1 and restores it.

If a spec’s original intent is obsolete (paired loading, mismatch confirmation, `Embed source`),
replace it with the v3 equivalent and say so in the handoff; do not delete coverage without a
replacement.

### 4. Gate

Root gates must be green at the end:

```bash
npm run typecheck
npm test
npm run test:e2e:editor
```

- Report counts (test files/tests; Playwright passed/skipped) and the slowest spec.
- If a pre-existing skip remains, name it.

---

## Acceptance criteria

- `apps/editor/test/editorHelpers.ts` has no references to paired rig loading, `Save Rig`, or
  `Embed source`.
- No spec asserts a v2 document shape or a single-document state field.
- New coverage exists for layers, active-layer isolation, combined export, and hidden UI.
- Root typecheck, unit suite, and the editor Playwright project are green.
- `rg -n "state\.rig|state\.artwork|state\.phase|loadRig|serializeRig|embedSource|pendingLoad" apps/editor/test apps/editor/e2e` returns nothing (helpers may use `activeRig`).

---

## Stop conditions

- A spec can only pass by weakening an assertion (for example removing a wait for the solved
  preview). Report it and stop.
- A required test id does not exist because tasks 08–10 diverged from their contract. Report the
  missing id and the offending spec; do not add a second hidden test id.
- Visual parity fails between preview and combined export. Report the diff and stop; this is a
  contract-level defect.
- Playwright cannot run in the environment. Record the reason, run the unit gates, and stop before
  claiming the window closed.

## Do not

- Change `apps/editor/src` behaviour to satisfy a test except where the test exposes a real bug;
  report and fix minimal defects only.
- Delete tests without replacements for obsolete contracts.
- Add new dependencies or retry/timeout inflation to hide flakiness.
- Touch `packages/core` tests or fixtures (tasks 01–05).
- Add the bridge Playwright project (task 14).

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[12](12-bridge-server.md).
