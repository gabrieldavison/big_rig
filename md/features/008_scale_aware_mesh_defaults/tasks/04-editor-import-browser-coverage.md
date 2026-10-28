# 04 — Editor import coverage and calibrated Document panel

Batch B · Depends on: 02 (run after 03) · Blocks: 05, 06.

## Goal

Prove in the browser that a fresh editor import of a large-viewBox document derives the
calibrated values, shows them in Document → Mesh, and keeps them concrete when Raster changes.
Also lock the documented import-only consequence that switching Cage still resets Target edge to
the mode floor. Existing editor specs must stay green, because the reference fixtures resolve to
the same floors (except sketch's `0.081`, which no editor spec uses).

---

## Read first

- [../plan.md](../plan.md) §3.5, §6.4, §9 amendments A, C.
- [../investigation.md](../investigation.md) §3.2, §3.5, §3.8.
- [02-generate-mesh-calibration-and-guard.md](02-generate-mesh-calibration-and-guard.md),
  [03-session-persistence-compatibility.md](03-session-persistence-compatibility.md).
- [entry.md](entry.md) decisions D5, D9 and assumption A7.
- `apps/editor/src/import/importSvg.ts` (`generateMesh(meshInput)`, working viewBox).
- `apps/editor/src/components/DocumentPanel.tsx`:
  `formatNumber`, `cagePatch`, the summary readouts (`mesh-dilation`, `mesh-density`,
  `mesh-cage`), and the advanced inputs (`inspector-mesh-simplify`,
  `inspector-mesh-raster`).
- `apps/editor/src/state/editorState.ts` (`updateMeshOptions` ~1741).
- `apps/editor/test/editorHelpers.ts`:
  `filePayload`, `importFile`, `expectImported`, `showInspectorTab`, `detailsNumber`,
  `expectWarningsBadgeAbsent`, `captureConsoleErrors`.
- `apps/editor/test/editor.spec.ts:40-52` and `:400-425` (readout and disclosure patterns).

---

## Confirmed context

- The editor import path always passes a `ParsedSvg` with `viewBox = decision.workingViewBox`, so
  the calibration bounds always come from a valid viewBox.
- `mesh-dilation` renders `formatNumber(options.dilation)` → `10.257 units` for the calibrated
  large document.
- `mesh-density` renders `options.targetEdgeLength.toFixed(1)` → `40.5 units` for `40.45`.
- `inspector-mesh-simplify` and `inspector-mesh-raster` live inside the `mesh-advanced`
  disclosure and are hidden until it is opened.
- `cagePatch` sends `{ cage, targetEdgeLength: cage === 'ink' ? 1.0 : 3.0 }` in one history entry;
  it does not touch dilation or simplify.
- `updateMeshOptions` routes through `RigSessionImpl.rebuildMesh`, which passes fully resolved
  options to `generateMesh`; therefore a Raster edit must **not** re-derive dilation/simplify.

---

## Contract

### 1. New spec `apps/editor/test/scale-defaults.spec.ts`

Use an inline synthetic document via `filePayload`; do not add a file under `fixtures/` and do
not import `fixtures/big_test.svg` (610 KB, 974 paths; it is the manual asset). Keep the document
small but large-viewBox:

```ts
const LARGE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2427 3501">' +
  '<path fill="#000" d="M300 300 H1200 V1600 H300 Z ' +
  'M1500 500 H2200 V1200 H1500 Z M500 2000 H1900 V3200 H500 Z"/></svg>';
```

Exact geometry is not contractual; only the viewBox and a valid multi-component mesh are. Record
the measured vertex count in a comment.

Test 1 — fresh import is calibrated:

- `page.goto('/')`, `captureConsoleErrors(page)`, import with
  `filePayload('large-viewbox.svg', 'image/svg+xml', LARGE_SVG)`, `expectImported(page)`.
- Open Document and the `mesh-advanced` disclosure.
- Assert `mesh-cage` = `Outer silhouette`; `mesh-dilation` = `10.257 units`;
  `mesh-density` = `40.5 units`; `inspector-mesh-simplify` value = `3.419`;
  `inspector-mesh-raster` value = `2048`.
- Assert `status-vertices` is greater than 0 and less than 12,000, and `status-triangles` is
  greater than vertices.
- Assert `expectWarningsBadgeAbsent(page)` and `detailsNumber(page, 'details-warnings')` = 0,
  so the routine calibration adds no warning. If the chosen geometry legitimately produces a
  non-calibration warning, change the geometry rather than weakening this assertion.
- Assert the browser console has no errors.

Test 2 — Raster change keeps the concrete values:

- Import the same document (a separate test may import again), open Document →
  `mesh-advanced`.
- Fill `inspector-mesh-raster` with `1024` and commit with Enter.
- Wait for the rebuild to finish by asserting
  `status-message` contains `Mesh rebuilt in` (the panel sets this only after the
  synchronous rebuild commits).
- Assert `mesh-dilation` is still `10.257 units` and `mesh-density` is still `40.5 units`; the
  simplify input is still `3.419`. The vertex count may change.
- This locks the approved "import only" recalculation policy.

Test 3 — Cage switch keeps the documented reset:

- Import the same document, open Document, then select `ink` in `inspector-mesh-cage`.
- Wait for `status-message` to contain `Mesh rebuilt in`.
- Assert `mesh-density` = `1.0 units`, `mesh-dilation` = `10.257 units`,
  `mesh-cage` = `Ink with holes`, and simplify `3.419`. This is the pre-existing cage reset and
  is explicitly out of scope for change; the test documents it.

Test 4 (optional if cheap) — restored session / saved rig shows stored values:

- Save the rig after import and reload it, then assert `mesh-dilation`/`mesh-density` still show
  the calibrated values and the vertex count matches the pre-save count. Skip if the save/load
  payload size makes the spec slow; the core round-trip is covered in task 03.

Do not assert mesh build time in this spec; the plan's timing target is measured by the bench
(task 05) and the final gate, not by a flaky browser threshold.

### 2. Existing specs

Run the editor suite. Reference-fixture option values must still match the floors; count
assertions may be updated if an intended calibrated change moves them (report old and new):

- `editor.spec.ts` fresh ink import: `0.5 units` dilation, `3.0 units` density.
- `status-details.spec.ts:53`: `0.5 u`.
- `mesh-cage.spec.ts`: outer/ink counts (currently `1377/2154`) and the cage-reset sequence.
- `example-fixtures.spec.ts`: stored rig ink/1.0 and pinned counts.

If a spec fails because a calibrated fixture count or sketch's `0.081` moved, update the
expectation deliberately and report it. If an option value or floor is wrong, stop and return to
the core task.

### 3. No production change expected

This task should add one spec. If an editor assertion cannot be met because calibration is not
reaching `importSvg`, stop and report the generator/session defect rather than patching the
panel or hard-coding values.

---

## Validation

```bash
npm run build
npx playwright test --project=editor apps/editor/test/scale-defaults.spec.ts
npm run test:e2e:editor
npm run typecheck
npm test
```

Environment notes:

- Playwright reuses an existing editor server on port `24780`
  (`BIG_RIG_EDITOR_PORT` overrides it). If a stale sibling server holds the port, use an
  isolated port and say so in the handoff.
- The editor dev server compiles the workspace source; run `npm run build` first if the spec
  reports a missing `@big-rig/core` entry.

Checks:

- The new spec passes (3–4 tests; report pass/skip counts).
- The full editor project passes; report the slowest spec.
- Root typecheck and unit tests pass.
- No fixture, core, or doc change.

---

## Acceptance criteria

- A fresh large-viewBox import shows `10.257 / 40.5 / 3.419` (dilation/density/simplify) in
  Document → Mesh.
- The mesh is within budget, has triangles, and produces no warning for the synthetic document.
- Changing Raster to 1024 keeps the import-time concrete dilation/simplify values.
- Switching Cage to ink resets Target edge to `1.0` and leaves dilation/simplify concrete.
- Existing editor specs are green; any fixture-count expectation updated by this feature is
  reported with the old and new measured values.
- One new spec file; no production change.

---

## Out of scope / do not change

- Do not add UI controls, provenance badges, reset-to-auto, or auto-mode state.
- Do not change `DocumentPanel`, `editorState`, `importSvg`, or any core code.
- Do not add `fixtures/big_test.svg` to Playwright.
- Do not assert timing thresholds in the browser.
- Do not update an expectation to hide a genuine value/floor error. Intended calibrated
  count/hash changes may be updated and must be reported.

---

## Stop conditions

- The calibrated values are absent from the panel after import → stop and report the import path
  values; return to task 02/03 rather than patching the UI.
- `expectImported` or the mesh overlay never becomes visible for the synthetic document →
  validate the SVG geometry first; do not disable the wait.
- Reference-fixture expectations fail because an option value or floor is wrong → stop.
  Intended calibrated count changes are handled by updating the expectation and reporting it.
- The editor project fails only because of the known sketch `0.081` change → report the exact
  spec and value; do not edit unrelated expectations.

---

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include: measured panel values, vertex count, new-spec pass count,
full editor pass/skip count, slowest spec, and the port used.
