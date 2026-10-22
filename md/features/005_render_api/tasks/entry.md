# Tasks: big_rig — Render (view) layer

**Feature:** `005_render_api`
**Status:** Implementation complete. All tasks 01–11 are done; see the progress log and
[`reviews/performance.md`](../reviews/performance.md).
**Contract:** [../investigation.md](../investigation.md), [../plan.md](../plan.md)
**Date:** 2026-10-22

---

## Scope of this backlog

**In scope**

- `packages/view` (`@big-rig/view`): package skeleton, pure path/sanitize/pairing layer, imperative
  `mountRig`/`RigView`, tests.
- One additive core export so the "which paths are artwork" rule has a single owner (D2).
- Editor policy adoption only (D4 of the plan): shared sanitizer, shared artwork-path rule, shared
  preview tolerance. No artboard, mount, ordinal, React-render, selection, history, or viewport
  changes.
- Runtime example adoption: mount once through `mountRig`, repaint on pose changes, keep
  `window.bigRig` and the export button unchanged.
- Animation demo adoption: mount/paint through `mountRig`, keep its current full solve, replace the
  ad-hoc `0.04` tolerance with the shared constants.
- A new Playwright project for the animation demo (port 4782) covering the view contract, plus a new
  editor spec/fixture for definition-path skipping.
- Documentation, dead-helper removal, reproducible paint bench, feature review evidence.

**Out of scope, do not start:** animation authors (clips, keyframes, easing, playback APIs),
pin groups, camera/viewport, pointer hit-testing, undo/history, baked transforms, video/GIF export,
worker solving, frame caching, changes to mesh generation, solvers, reconstruction, rig schema,
export behaviour, editor artboard refactor, the unexplained 154 ms ARAP solve on `sketch.svg`, and
new npm dependencies.

---

## Decisions taken for this backlog

| # | Decision | Why / source |
|---|---|---|
| D1 | **The animation demo is in scope and keeps its current full solve.** | User, 2026-10-22. Corrects plan §5.4 wording ("must keep using `interactive`"): `apps/animation-demo/src/demo.ts:250` calls `session.solve()` with no options today, so switching modes would change frames. |
| D2 | **Share the artwork-path rule by exporting `isInsideNonRenderedContainer` from core** (additive, no logic change). | User, 2026-10-22, after the ownership trade-off was explained. Plan DoD "no change to core" is read as "no behaviour change to core". |
| D3 | **`paint(field)` restores rest when `field.isIdentity`.** `deformedPathData` still returns all `null`; `paint` special-cases identity by writing `originalPathData`. | Without this, painting an identity field would leave stale deformed `d` values on screen. Plan §3.3 rule 3 requires `showRest()` to write originals. |
| D4 | **Tolerance resolution:** `render({mode:'full'})` → `CURVE_TOLERANCE` (0.01); `render({mode:'interactive'})` → mount `tolerance` (default `PREVIEW_CURVE_TOLERANCE`, 0.05); `paint(field)` → mount `tolerance`; an explicit `tolerance` always wins. | Plan §3.3 rule 7 + §3.2 `mountRig.tolerance` note. Implemented in a pure helper so it can be unit-tested. |
| D5 | **Public constant names:** `CURVE_TOLERANCE` (= core `RECONSTRUCT_DEFAULT_CURVE_TOLERANCE`) and `PREVIEW_CURVE_TOLERANCE` (0.05). Never import core's deprecated `PREVIEW_CURVE_TOLERANCE` from `packages/core/src/svg/preview.ts`, which is 0.01. | Plan §3.2 names `CURVE_TOLERANCE`; §2 names the long core constant. The short name avoids the collision with the deprecated 0.01 constant. |
| D6 | **`purifySvgText` owns DOMPurify + `parsererror` only.** The editor keeps its own `<svg>` root validation and error text. | Plan §3.4 says the function replaces the sanitizer body; the editor's root check and `unsupported-content` messages must not change. |
| D7 | **The animation demo exposes `window.bigRigView`** as a demo-only automation surface, like `window.bigRig` in the runtime example. | Required so the new 4782 Playwright project can exercise `setPin`/`showRest`/`setTransform`/`warnings`, which the demo UI does not expose. |
| D8 | **The browser assertion "definition paths are untouched" lives in the editor e2e suite**, not the demo suite. | `ink-gesture.svg` has no definition paths, and the demo loads that fixture only. Unit tests + the new editor fixture cover the rule in a real DOM. This is a deliberate deviation from plan §5.2. |
| D9 | **Unit tests for definition paths use inline SVG strings.** | Additive fixtures are allowed, but inline strings keep the rule test self-contained; the editor gains the only new fixture file. |
| D10 | **`FrameTiming` contract:** `mode: 'full' \| 'interactive' \| 'paint'`; `paths` = number of `d` attributes actually written this frame; `solveMs` is 0 for `paint`. | Plan §3.2 `FrameTiming` + §3.3 rule 8 ("reports what actually ran"). |

`setPin`/`setPins` are specified as `session.setPinPosition`/`setPins` + `render(options)` so the
field always comes from an explicit solve; hosts that own the solve call `session.setPins()` +
`paint(field)` directly. This resolves the plan's "forward to the session and then `paint()`"
wording, which cannot work without a field.

---

## Tasks and dependencies

| # | Task | Depends on | Blocks | Batch |
|---|---|---|---|---|
| [01](01-view-package-skeleton.md) | `packages/view` skeleton, aliases, build order | — | 02, 03 | A |
| [02](02-artwork-path-policy.md) | Core rule export, tolerance helpers, `deformedPathData` | 01 | 03, 04, 07 | B |
| [03](03-sanitizer-and-pairing.md) | `purifySvgText`, `pairPathIndexes` | 01, 02 | 04, 07 | B |
| [04](04-mount-render-paint.md) | `mountRig`, mount/pair, `render`, `paint`, `showRest` | 02, 03 | 05, 06, 08 | C |
| [05](05-view-controls-lifecycle.md) | `setPin`/`setPins`, `setTransform`, `exportSVG`, `remount`, `dispose` | 04 | 06, 08, 09 | C |
| [06](06-runtime-example-adoption.md) | Runtime example renders through `mountRig` | 05 | 10, 11 | D |
| [07](07-editor-policy-adoption.md) | Editor uses `purifySvgText` + `deformedPathData` | 02, 03 | 10, 11 | E |
| [08](08-animation-demo-adoption.md) | Animation demo renders through `mountRig`, keeps full solve | 05 | 09, 10, 11 | F |
| [09](09-browser-contract-suite.md) | New `animation-demo` Playwright project and view contract specs | 05, 08 | 10, 11 | F |
| [10](10-docs-and-cleanup.md) | READMEs, technical approach, dead-helper removal, bench | 06, 07, 08, 09 | 11 | G |
| [11](11-final-integration-gate.md) | Final gate, perf snapshot, feature review | 10 | — | H |

---

## Batches and exit checks

Work one task at a time. Do not start a task until its dependencies are green and its progress entry
is in this file.

### Batch A — packaging (01)

- `npm install` (links the new workspace; `package-lock.json` changes are expected).
- `npm run build --workspace @big-rig/view`, `npm run typecheck`, `npm test`, `npm run build`.
- Full build order is core → view → editor → runtime → animation; no app bundle or test changes.

### Batch B — pure layer (02 → 03)

- `npm run typecheck`, `npm test` (focused view tests plus the full suite), `npm run build`.
- `deformedPathData` returns 8 entries on `ink-gesture`, 214 on `sketch`, all `null` for an identity
  field and for definition paths; `pairPathIndexes` duplicate/order tests pass.
- Core export tests are unchanged and still pass.

### Batch C — imperative layer (04 → 05)

- `npm run typecheck`, `npm test`, `npm run build`.
- Browser behaviour is not covered yet; do not add a temporary harness. First browser validation is
  task 06's existing runtime-example suite.

### Batch D — runtime example (06)

- `npm run test:e2e:runtime` (isolated config if a stale server holds 4781; see execution rule 8).
- Initial posed render still matches `fixtures/ink-gesture.posed.svg` within `1e-9` tokens, reset
  restores the source `d` exactly, export unchanged, `window.bigRig` API unchanged.

### Batch E — editor (07)

- `npm test` (editor unit tests) and `npm run test:e2e:editor`.
- Preview output for `ink-gesture` is byte-identical; `unsupported-content.svg` warns identically;
  the new definition-path spec passes (clipPath `d` unchanged, visible path deformed).

### Batch F — animation demo (08 → 09)

- `npm run typecheck`, `npm test`, `npm run build:animation`.
- `npx playwright test --project=animation-demo`, then `npm run test:e2e` (all three projects).
- A paused demo frame is byte-identical to the pre-migration frame at the same time; playback keeps
  using the full solve; a scrub does not replace `<path>` nodes.

### Batch G — docs and gate (10 → 11)

- `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run bench`, `npm run build`.
- No `dompurify` import or `PURIFY_CONFIG` in `apps/`; one `NON_RENDERED_CONTAINERS` owner; one
  `0.05` preview tolerance; `deformedPathData` is the only artwork-path selector.
- Perf snapshot written to `reviews/performance.md`; no fixture changes.

---

## Execution rules

1. **Read the task in full** plus the plan/investigation sections it cites before editing.
2. **One writer at a time.** Tasks are sequenced; do not run two implementation workers concurrently.
3. **Do not change core behaviour.** Task 02 is the only core edit: add `export` to an existing
   function. No mesh, solver, reconstruction, session, rig-schema, or export changes.
4. **Do not regenerate fixtures.** `fixtures/ink-gesture.svg`, `fixtures/ink-gesture.rig.json`, and
   `fixtures/ink-gesture.posed.svg` must stay byte-identical. The only new fixture is
   `apps/editor/test/fixtures/definition-paths.svg` (task 07).
5. **Do not expand scope.** No animation layer, editor artboard refactor, camera, or new npm
   dependencies. `dompurify` moves from three apps to `packages/view`; nothing else moves.
6. **Keep the public surface in `packages/view/src/index.ts`.** Internal modules are importable by
   tests but are not exported from the package barrel.
7. **No commits.** Leave the working tree dirty.
8. **e2e environment caveat.** Playwright reuses running dev servers (`reuseExistingServer: !CI`).
   Ports are editor `24780` (`BIG_RIG_EDITOR_PORT`), runtime `4781`, animation `4782`. If a sibling
   checkout or a stale server holds one, use an isolated config (absolute `testDir`, ports
   `4790+`, `reuseExistingServer: false`) and say which config you used in the handoff.
9. **Stop and report** on any stop condition instead of working around it.
10. **Handoff format** for every task: only **Summary**, **Relevant files**, **Changes**,
    **Validation**, **Risks / uncertainties** — with measured numbers where the task asks.

---

## Assumptions

- A1. DOMPurify is unsupported in Node (`isSupported === false`, `sanitize` is not a function), so
  `purifySvgText` success paths are covered in the browser (editor import and the demo mount), not in
  Vitest.
- A2. Mounted `<path d>` values round-trip the sanitized source attribute strings unchanged for the
  committed fixtures, so pairing on `d` reproduces `record.originalPathData`.
- A3. No committed fixture contains a `<path>` inside `defs`/`clipPath`/`mask`/`filter`/`pattern`/
  `marker`/`symbol`/`foreignObject`; the editor fixture in task 07 is additive.
- A4. `deformedPathData` cost is comparable to the demo's current per-path
  `computeDeformedPathData` loop (no extra allocation beyond the result array).
- A5. The editor's mesh silhouette is unaffected by the new fixture (the definition path lies inside
  the visible path's area).
- A6. `session.parsed.svgText` is the canonical, core-sanitized source and is safe to hand to
  `mountRig` (hosts do not pass decorated markup).

---

## Open decisions

| # | Decision | Default if unresolved |
|---|---|---|
| O1 | Should `remount()` repaint the last solved pose or return to rest? | Return to rest (source `d`); the caller repaints. Documented in task 05. |
| O2 | Should `setTransform` compose with a source-root `transform` attribute or replace it? | Preserve the source root's transform and append the generated one. |
| O3 | Should `mountRig` throw when records exist but no mounted path pairs? | Throw a readable error only when `parsed.paths.length > 0` and `pathCount === 0`; otherwise report `pathCount: 0`. |
| O4 | Is the editor's ordinal map replaced by `pairPathIndexes`? | No — plan D4 keeps `pathOrdinals`; revisit in the future editor-adoption feature. |

---

## Progress log

Workers append one short entry per completed task: task number, date, validation result, deviations.

- 01 (2026-10-22): done. `npm install`, view build, `npm run typecheck`, `npm test` (42 files / 370 tests, unchanged), `npm run build` (core → view → editor → runtime → animation) all pass. No deviations.
- 02 (2026-10-22): done. Core helper exported (only declaration change), view tolerance/paths layer added, 3 new test files. `npm test` 45 files / 390 tests; `npm run typecheck`, `npm run build` pass; `export.test.ts` untouched (17 tests). Fixture records: ink 8, sketch 214. No deviations.
- 03 (2026-10-22): done. `purifySvgText` + `pairPathIndexes` added with 2 test files (10 tests). `npm test` 47 files / 400 tests; `npm run typecheck`, `npm run build` pass. No app DOMPurify copies removed yet. No deviations.
- 04 (2026-10-22): done. `view.ts` with `mountRig`/`render`/`paint`/`showRest` added; no browser test yet by design. `npm test` 48 files / 405 tests; `npm run typecheck`, `npm run build` pass. Added a small Node-only validation test for the tolerance guard. Awaiting browser validation in task 06.
- 05 (2026-10-22): done. `setPin`/`setPins`/`setTransform`/`exportSVG`/`remount`/`dispose` added; `ViewTransform` exported. `npm test` 48 files / 405 tests; `npm run typecheck`, `npm run build` pass. No browser tests yet by design.
- 06 (2026-10-22): done. Runtime example mounts once through `mountRig`; `dompurify` removed from the app. Runtime Playwright 7 passed / 0 skipped (isolated config, port 4791, deleted afterward). `npm test` 48 files / 405 tests; typecheck/build pass. Observed `pathCount` 8. No deviations.
- 07 (2026-10-22): done. Editor uses `purifySvgText` + `deformedPathData` + shared preview tolerance; `dompurify` removed from the app; Artboard/mountArtwork unchanged. New unit test (+1) and definition-path fixture/spec. Editor e2e 89 passed / 2 pre-existing skips (isolated port 4790 config, removed afterward). `npm test` 48 files / 406 tests; typecheck/build pass. Definition path `d` unchanged before/after drag.
- 08 (2026-10-22): done. Animation demo mounts through `mountRig`, keeps full solve, uses shared 0.05/0.01 tolerances, exposes `window.bigRigView`; artwork.ts is overlay-only. Paused initial/end frames byte-identical to the pre-migration capture; pathCount 8. `npm test` 48 files / 406 tests; typecheck/build:animation pass; isolated-port smoke clean.
- 09 (2026-10-22): done. `animation-demo` Playwright project + 7 view-contract specs added. Combined isolated run: editor 89 passed / 2 pre-existing skips, runtime 7 passed, animation 7 passed (103 total). `npm run typecheck`, `npm run build` pass; demo Vitest file unchanged (7 tests). Transform `translate(5 -2) scale(1.2)`; pin-fixed warnings +2.
- 10 (2026-10-22): done. View README, root README, technical approach, both demo READMEs updated; dead-helper greps clean for the duplicated demo/sanitizer helpers (`mountArtwork` remains intentionally as the editor's own nested mount per D4/O4); pure `paths.bench.ts` added. Full isolated e2e 103 passed / 2 pre-existing skips; `npm test` 48 files / 406 tests; `npm run bench` 3 files / 13 tests; typecheck/build pass; link check 29/29; fixture diff empty.
- 11 (2026-10-22): done. Final gate passed: view build, `npm run typecheck`, `npm run build`, `npm test` 48 files / 406 tests, isolated all-project Playwright 103 passed / 2 pre-existing skips (editor 89/2, runtime 7/0, animation 7/0), `npm run bench` 3 files / 13 tests, owner greps clean, `git diff --stat fixtures/` empty, link check 82/82 over 20 changed Markdown files. Performance snapshot written to `reviews/performance.md`. Independent review found one medium lifecycle issue (failed remount could leave detached state); fixed narrowly by building/validating a replacement mount before touching the container, plus stale privacy/UI-copy fixes and a documented remount/overlay caveat. Deviations recorded: ink-gesture ARAP keeps the fixture's saved `influence: 'local'` (also measured `layer`: ~117 ms); plan §5.4's “playback must keep using `interactive`” is superseded by D1; investigation baselines reproduced within the same order of magnitude, not exactly. No fixture or core-behaviour changes.
- Post-feature (2026-10-22): user-requested change. Both demos now override the rig's stored mesh/solver with the editor's fresh-import defaults (outer cage 3.0, ARAP whole-layer, 64 iterations) after `loadRig`, keeping the stored pins and saved pose. Added app-scoped golden `apps/runtime-example/test/fixtures/ink-gesture.editor-defaults.posed.svg` (46,277 bytes); observed 363 vertices / 467 triangles and ARAP max 64. Canonical `fixtures/` untouched. Validation: `npm run typecheck`, `npm test` (48 files / 406 tests), `npm run build`; isolated runtime Playwright 7 passed / 0 skipped (port 4791); isolated animation view contract 7 passed (port 4793); animation Vitest 7 passed.

---

## First task

Start with [01-view-package-skeleton.md](01-view-package-skeleton.md) only. Do not begin task 02
until task 01's validation passes and its progress entry is added here.
