# Baseline — big_rig v2 single-document state (task 00)

Captured 2026-10-28 on the unmodified working tree (only this feature folder is untracked).
This file records the pre-change gates and the complete v2/paired/single-document inventory so
later tasks can attribute intended breakage to feature 009 rather than regressions.

---

## Gates

| Gate | Command | Result |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | **Pass**, exit 0. Root + core + view + editor + simple-animation, no diagnostics. |
| Unit/integration | `npm test` | **Pass**: 56 test files, 532 tests, 5.47 s (tests 69%, import 26%, transform 5%). 56 isolated workers. |
| Build | `npm run build` | **Pass**, exit 0. Core `tsc`, view `tsc`, editor Vite (233 modules; `index-Bq6PvCQf.js` 698.19 kB / 215.29 kB gzip), simple-animation Vite (193 modules; `index-DqkxLOCB.js` 2,421.99 kB / 483.66 kB gzip). Only the pre-existing >500 kB chunk-size warnings. |
| Playwright editor | `npm run test:e2e:editor` | **Pass**: 101 passed, 2 skipped (103 total), 36.2 s. Skips are `ui-evidence.spec.ts:40` / `:85`, gated by `UI_WRITE_EVIDENCE=1` (`apps/editor/test/ui-evidence.spec.ts:18-24`); not failures. |
| Working tree | `git status --short` | `?? md/features/009_layers_and_remote_control/` only. `dist/` and `test-results/` are git-ignored (`.gitignore:5,11`). |

Test file split: 49 core (`packages/core/test/**/*.test.ts`), 5 view (`packages/view/test`),
2 editor Vitest files (`apps/editor/test/editorState.test.ts`, `viewport.test.ts`).
Editor Playwright: 21 `*.spec.ts` files under `apps/editor/test` + `apps/editor/e2e`.

No pre-existing gate failure. The only skips are the two evidence-writing specs above.

---

## Fixtures

All three committed rigs are `big-rig` **v2**, paired (`source.embeddedSvg: null`), and have
zero saved poses. Hashes are of the committed JSON bytes.

| Fixture | Bytes | SHA-256 | `source.fileName` | `source.sha256` | `source.viewBox` |
| --- | ---: | --- | --- | --- | --- |
| `fixtures/ink-gesture.rig.json` | 197,274 | `adc6bd0f9d3f49422461f46c3c24ece0058c314185c5510ea7691afb757f5464` | `ink-gesture.svg` | `68e26c4aef0382cfa66215069b18f3907c8bce9509cc8f3c129a64ae85776954` | `[11.969478988647461, -0.8742710113525392, 55.97249526977539, 81.67250747680664]` |
| `fixtures/simple/first.rig.json` | 1,087,468 | `e771ca04fb5b9399f629bf6a254bf383b3c1b9f5764cc6e4011a395cb70021a0` | `first.svg` | `c1dc637b3581281908b31fc227eef53da57fddf7c9de0e7ae955ee939cc5b893` | `[0, 0, 2544, 2743]` |
| `fixtures/simple/tree.rig.json` | 231,660 | `c0a94cd00949b81792577a1bbb2384835934088746f24ab1880b55e1686071dd` | `Layer-1-copy-5.svg` | `de4c0c80a0a7f19431716d46ae1c5d5f1faca80d1a70a6f145707b7099db45c9` | `[0, 0, 2374, 2698]` |

Related non-rig assets: `fixtures/ink-gesture.svg` 12,220 B, `fixtures/ink-gesture.posed.svg`
39,339 B, `fixtures/sketch.svg` 28,529 B, `fixtures/big_test.svg` 610,850 B,
`fixtures/simple/first.svg` 507,472 B, `fixtures/simple/tree.svg` 219,528 B.

### Mesh, generator, solver

| Fixture | Vertices | Triangles | Generator | Options |
| --- | ---: | ---: | --- | --- |
| `ink-gesture.rig.json` | 1,377 | 2,154 | `silhouette-cdt` v2 | `rasterResolution 2048`, `dilation 0.5`, `simplifyTolerance 0.08`, `targetEdgeLength 1`, `minHoleArea 0.02`, `maxComponents 128`, `cage "ink"` |
| `simple/first.rig.json` | 7,319 | 12,376 | `silhouette-cdt` v2 | `rasterResolution 2048`, `dilation 15`, `simplifyTolerance 2`, `targetEdgeLength 20`, `minHoleArea 0.02`, `maxComponents 128`, `cage "outer"` |
| `simple/tree.rig.json` | 1,678 | 2,453 | `silhouette-cdt` v2 | `rasterResolution 2048`, `dilation 10`, `simplifyTolerance 2`, `targetEdgeLength 40`, `minHoleArea 0.02`, `maxComponents 128`, `cage "outer"` |

Solvers: `ink-gesture` — `maxIterations 400`, `tolerance 1e-4`, `weights "uniform"`,
`influenceRadius "auto"`, `influence "layer"`. `simple/first` — same except
`maxIterations 100`. `simple/tree` — same as ink (`maxIterations 400`).

### Pins and groups

| Fixture | Pins (order = stable `pin-N` ids) | Groups |
| --- | --- | --- |
| `ink-gesture.rig.json` | 6: `Torso`, `Chest`, `Right Hand`, `Left Hand`, `Left Leg`, `Right Foot` | 2: `Hands`, `Lower Body` |
| `simple/first.rig.json` | 18: `Pin 1` … `Pin 18` | 3: `right_wall`, `left_wall`, `horizon_line` |
| `simple/tree.rig.json` | 8: `Pin 1` … `Pin 8` | 2: `ground`, `treetop` |

`meta`: ink `createdAt 2026-10-20T00:00:00.000Z`; first `2026-10-28T07:03:10.668Z`;
tree `2026-10-28T08:02:03.622Z`; all `appVersion 0.1.0`.

Generator facts (`scripts/generate-example-fixtures.mjs`): writes only
`ink-gesture.rig.json` + `ink-gesture.posed.svg`; pinned `CREATED_AT`; asserts
`source.embeddedSvg === null` (`:125`); exports with `session.exportSVG()`. The
`simple/*` fixtures have no generation code in `scripts/` at baseline.

---

## Consumer inventory (v2 rig API)

Non-`dist` sites. `file:line` lists every import/declaration/call match.

### `loadRig`

| Site | Class | Lines |
| --- | --- | --- |
| `packages/core/src/rig/load.ts` | core (declaration) | 201 |
| `apps/editor/src/import/rigIO.ts` | editor | 6, 13, 148 |
| `apps/editor/src/state/editorState.ts` | editor (`EditorStore.loadRig` method) | 180, 1119 |
| `apps/editor/src/App.tsx` | editor | 382 |
| `apps/simple-animation/src/main.ts` | example | 5, 21, 24 |
| `packages/view/README.md` | view docs | 15 |
| `apps/simple-animation/README.md` | example docs | 4 |
| `packages/view/bench/paths.bench.ts` | bench | 10, 50 |
| `packages/view/test/paths.test.ts` | test (view) | 12, 112 |
| `packages/core/test/rig/example-fixtures.test.ts` | test | 19, 140, 231 |
| `packages/core/test/rig/groups.test.ts` | test | 9, 184, 186, 201, 207, 224, 269 |
| `packages/core/test/rig/hash.test.ts` | test | 8, 74, 84, 100, 111, 124, 139, 143 |
| `packages/core/test/rig/legacy-solver.test.ts` | test | 5, 52 |
| `packages/core/test/rig/names.test.ts` | test | 8, 140, 161, 177 |
| `packages/core/test/rig/roundtrip.test.ts` | test | 5, 54, 88, 105, 124, 131, 143, 151, 162, 173, 185, 197, 233, 267 |
| `packages/core/test/rig/validation.test.ts` | test | 4, 236, 239, 249 |
| `packages/core/test/session/influence-region.test.ts` | test | 8, 329 |
| `packages/core/test/session/scale-defaults.test.ts` | test | 24, 174, 205, 287, 306, 323 |
| `apps/editor/test/editorState.test.ts` | test (editor) | 8, 26, 333, 352, 447 |

### `serializeRig` (function and `RigSession.serializeRig`)

| Site | Class | Lines |
| --- | --- | --- |
| `packages/core/src/rig/serialize.ts` | core (declaration, options) | 35, 179 (mentions 195) |
| `packages/core/src/session/session.ts` | core (interface + method) | 17 (comment), 44, 46, 322, 1102 |
| `packages/core/src/rig/schema.ts` | core (comment) | 7 |
| `apps/editor/src/import/rigIO.ts` | editor (comment) | 6 |
| `apps/editor/src/state/editorState.ts` | editor (`session.serializeRig`) | 1075 |
| `scripts/generate-example-fixtures.mjs` | script | 9, 125 |
| `packages/core/test/rig/example-fixtures.test.ts` | test | 22, 148 |
| `packages/core/test/rig/groups.test.ts` | test | 13, 42, 57, 165, 175, 184, 197, 232, 276 |
| `packages/core/test/rig/hash.test.ts` | test | 11, 66, 80, 91, 109, 122, 135 |
| `packages/core/test/rig/legacy-solver.test.ts` | test | 6, 31, 62 |
| `packages/core/test/rig/migrate.test.ts` | test | 10, 19 |
| `packages/core/test/rig/names.test.ts` | test | 12, 30, 134, 157 |
| `packages/core/test/rig/roundtrip.test.ts` | test | 7, 46, 81, 103, 113, 128, 139, 149, 169, 191, 216, 217, 232, 257, 261, 279, 283 |
| `packages/core/test/rig/validation.test.ts` | test | 9, 17 |
| `packages/core/test/session/influence-region.test.ts` | test | 318, 324 |
| `packages/core/test/session/pins.test.ts` | test | 532 |
| `packages/core/test/session/scale-defaults.test.ts` | test | 26, 163 |
| `apps/editor/test/editorState.test.ts` | test (editor) | 11, 325, 343 |

### `RigSourceMismatchError`

| Site | Class | Lines |
| --- | --- | --- |
| `packages/core/src/rig/errors.ts` | core (declaration) | 66, 73 |
| `packages/core/src/rig/load.ts` | core | 14 (doc), 29, 242 (throw) |
| `apps/editor/src/state/editorState.ts` | editor | 7, 1129 |
| `packages/core/test/rig/hash.test.ts` | test | 9, 140 |

### `migrateRig`

| Site | Class | Lines |
| --- | --- | --- |
| `packages/core/src/rig/migrate.ts` | core (declaration) | 11 (doc), 143 |
| `packages/core/src/rig/load.ts` | core | 31, 203 |
| `packages/core/src/rig/schema.ts` | core (comment) | 315 |
| `apps/editor/src/import/rigIO.ts` | editor (comment) | 6 |
| `packages/core/test/rig/groups.test.ts` | test | 10, 241, 245 |
| `packages/core/test/rig/migrate.test.ts` | test | 4, 54, 71, 72, 82, 91, 98, 99, 111, 112, 118, 119, 123, 130, 131, 137 |
| `packages/core/test/rig/names.test.ts` | test | 9, 114, 118 |
| `packages/core/test/rig/validation.test.ts` | test | 5, 28, 29, 42, 43, 55, 62, 74, 81, 85, 99, 100, 113, 124, 145-147, 150, 168-170, 173, 181, 198, 206, 210, 219, 222, 223, 229 |

### `RIG_VERSION` / `SUPPORTED_RIG_VERSIONS`

| Site | Class | Lines |
| --- | --- | --- |
| `packages/core/src/rig/schema.ts` | core (declarations `2`, `[1, 2]`) | 26, 28, 147 |
| `packages/core/src/rig/migrate.ts` | core | 11, 23, 24, 159, 160, 164, 167, 168, 175, 176, 183, 188, 189 |
| `packages/core/src/rig/serialize.ts` | core | 26, 230 |
| `packages/core/test/rig/migrate.test.ts` | test | 7, 11, 25, 26 |

### `LoadRigOptions` / `SerializeRigOptions`

| Symbol | Site | Class | Lines |
| --- | --- | --- | --- |
| `LoadRigOptions` | `packages/core/src/rig/load.ts` | core | 40 (declaration), 201 |
| `SerializeRigOptions` | `packages/core/src/rig/serialize.ts` | core | 35 (declaration), 181 |
| `SerializeRigOptions` | `packages/core/src/session/session.ts` | core | 46, 322, 1102 |

### `RigDocument` / `RigSource`

| Symbol | Site | Class | Lines |
| --- | --- | --- | --- |
| `RigDocument` | `packages/core/src/rig/schema.ts` | core | 158, 311, 317 |
| `RigDocument` | `packages/core/src/rig/load.ts` | core | 33, 138, 150, 158, 175 |
| `RigDocument` | `packages/core/src/rig/serialize.ts` | core | 29, 158, 182, 228 |
| `RigDocument` | `packages/core/src/rig/migrate.ts` | core | 27, 138, 143 |
| `RigDocument` | `packages/core/src/session/session.ts` | core | 45, 322, 1102 |
| `RigDocument` | `packages/core/test/rig/groups.test.ts` | test | 15, 41, 45, 241 |
| `RigDocument` | `packages/core/test/rig/hash.test.ts` | test | 13, 35, 96 |
| `RigDocument` | `packages/core/test/rig/migrate.test.ts` | test | 12, 16 |
| `RigDocument` | `packages/core/test/rig/names.test.ts` | test | 13, 27 |
| `RigDocument` | `packages/core/test/rig/validation.test.ts` | test | 10, 14, 244 |
| `RigSource` | `packages/core/src/rig/schema.ts` | core | 159 |

### Editor single-document state

`apps/editor/src/state/editorState.ts` is 1,919 lines; `state.rig` appears on 48 lines.

| Symbol | Sites |
| --- | --- |
| `state.rig` | `editorState.ts`: 498, 528, 644, 656, 746, 752, 758, 762, 795, 1024, 1054, 1064, 1085, 1095, 1112, 1137, 1176, 1182, 1189, 1195, 1210, 1222, 1230, 1256, 1263, 1328, 1364, 1380, 1409, 1432, 1438, 1444, 1480, 1519, 1551, 1583, 1626, 1638, 1677, 1700, 1712, 1742, 1761, 1798, 1863, 1872, 1900, 1911 · `App.tsx`: 71, 73, 74, 282, 308, 317, 599, 623, 659, 879 · `DetailsPopover.tsx`: 31, 39 · `StatusBar.tsx`: 23, 24 |
| `state.artwork` | `editorState.ts`: 1055, 1864, 1884 · `App.tsx`: 280, 300, 595, 598, 599, 601, 618, 626, 658 · `DetailsPopover.tsx`: 30 · `StatusBar.tsx`: 75 |
| `state.phase` | `App.tsx`: 301, 326, 327, 598, 599, 619 · `StatusBar.tsx`: 25 |
| `state.embedSource` | `editorState.ts`: 1049, 1070 · `App.tsx`: 600 |
| `state.pendingLoad` | `editorState.ts`: 177, 1169 · `App.tsx`: 821, 850, 854, 858, 862, 866 |
| `state.rigFile` | `DetailsPopover.tsx`: 39 |
| `importWarnings` | `editorState.ts`: 426, 454, 813, 898, 923, 998 |
| `applyPreparedLoad` | `editorState.ts`: 808, 1126, 1160 |
| `embedSource` | `editorState.ts`: 130 (state field), 294 (initial), 1049, 1050, 1070, 1076, 1091, 1098 · `App.tsx`: 600 · `AppHeader.tsx`: 12, 28, 118 · `SaveOptionsPopover.tsx`: 9, 24, 55, 62 |
| `pendingLoad` | `editorState.ts`: 134 (state field), 177, 296 (initial), 436, 786, 794, 872, 895, 913, 920, 962, 988, 995, 1012, 1023, 1130, 1138, 1155, 1157, 1169, 1170, 1175 · `App.tsx`: 821, 850, 854, 858, 862, 866 |

### Editor files named by the task

| File | Baseline role / line anchors |
| --- | --- |
| `apps/editor/src/import/rigIO.ts` | Paired-load input types `RigSourceFile` (:22), `RigLoadInput` (:28), `PreparedRigLoad` (:34), `rigFileNameFor` (:129), `loadRig` call (:148). |
| `apps/editor/src/import/mountArtwork.ts` | `mountArtwork` (:13) forces working viewBox x/y/width/height (:33-38), `overflow` (:40-43), sets `data-testid="artwork-root"` (:45); `clearArtwork` (:52). |
| `apps/editor/src/components/Artboard.tsx` | `screenToRoot` (:351), marquee/pin pointer mapping (:418, :454, :528, :539, :707), `artboard-svg` (:857), `artwork-layer` (:863), `mesh-overlay` (:868), `mesh-wireframe` (:871). |
| `apps/editor/src/components/ArtboardPane.tsx` | `ArtboardPane` (:25), wraps the single artboard/overlay surface. |
| `apps/editor/src/components/Inspector.tsx` | `InspectorTabId = 'pins' \| 'document'` (:14), two-panel `Inspector` (:67), `TabBar` ids (`pins-tab`/`document-tab`, :140-146). |
| `apps/editor/src/components/AppHeader.tsx` | `embedSource` prop (:12, :28, :118), header controls (:47-127), save-options caret (:109). |
| `apps/editor/src/components/StatusBar.tsx` | Single-document pin count/`hasRig` (:23-25), status/zoom/warnings/details (:40-106). |
| `apps/editor/src/components/SaveOptionsPopover.tsx` | `embedSource` prop (:9, :24), checkbox (:55), `Embedded source`/`Paired source` copy (:62). |
| `apps/editor/src/App.tsx` (909 lines) | `App` (:67), single `state` wiring, `loadRig` (:382), `embedSource` (:600), mismatch dialog (`pendingLoad` :821-866), `file-input` (:754), `rig-file-input` (:764). |
| `apps/editor/src/state/editorState.ts` (1,919 lines) | `ImportPhase` (:42), `RigEditorState` (:53), `ImportedArtwork` (:87), `EditorState` (:113; `embedSource` :130, `pendingLoad` :134), `RigFileInfo` (:138), `PendingRigLoad` (:145), `EditorStore` (:153; `loadRig` :180), save (:1054-1112), load/confirm/cancel (:1119-1177). |

---

## Test/spec inventory

### Core — rig suite (`packages/core/test/rig/*`, 9 files)

| File | Baseline fixture/helper | v2 dependency |
| --- | --- | --- |
| `example-fixtures.test.ts` | `fixtures/ink-gesture.{svg,rig.json,posed.svg}`, `visual/previewSvg`, `visual/raster` | Regenerates v2 rig, compares bytes, raster-parity of posed export; `loadRig`/`serializeRig`. |
| `groups.test.ts` | `rig/helpers` (`SQUARE_SVG`, `syntheticSession`, `FIXED_TIME`), ink fixture around :269 | `loadRig`/`serializeRig`/`migrateRig` duplicate-name normalization. |
| `hash.test.ts` | `rig/helpers` (`SQUARE_SVG`, `HOSTILE_SVG`, `FIXED_TIME`) | Embedded/pair hash, `RigSourceMismatchError`, `allowSourceMismatch`. |
| `legacy-solver.test.ts` | `rig/helpers` (`SQUARE_SVG`, `syntheticSession`) | Legacy solver-field tolerance through `loadRig`/`serializeRig`. |
| `migrate.test.ts` | `rig/helpers` (`syntheticSession`, `FIXED_TIME`) | **Delete** (v1→v2, asserts `RIG_VERSION 2`, `[1, 2]`). |
| `names.test.ts` | `rig/helpers`, `fixtures/ink-gesture.{svg,rig.json}` (:168-172) | Duplicate/blank pin/group names via `migrateRig`/`loadRig`. |
| `roundtrip.test.ts` | `rig/helpers` (`SQUARE_SVG`, `syntheticSession`, `FIXED_TIME`) | Full v2 roundtrip incl. legacy/embedded/paired. |
| `solver-options.test.ts` | `rig/helpers` | v2 solver option schema/defaults (no fixture file). |
| `validation.test.ts` | `rig/helpers` (`SQUARE_SVG`, `syntheticSession`, `FIXED_TIME`) | `migrateRig` validation, reference checks, embedded-only load. |

`packages/core/test/rig/helpers.ts` provides `SQUARE_SVG`, `HOSTILE_SVG`, `FIXED_TIME`, and
`syntheticSession()` built with `createSessionFromParsed(parseSvg(SQUARE_SVG), …)`.

### Core — other tests touching v2 persistence or fixtures

| File | Fixture/helper | Relation |
| --- | --- | --- |
| `session/pins.test.ts` | `fixtures/ink-gesture.svg` (:28); `serializeRig` :532 | Session snapshot/source metadata + v2 serialization. |
| `session/influence-region.test.ts` | synthetic square; `loadRig`/`serializeRig` :318-329 | v2 roundtrip of solver mode. |
| `session/scale-defaults.test.ts` | `fixtures/{ink-gesture,simple/first,simple/tree}.{svg,rig.json}` (:287-325); `loadRig`/`serializeRig` | Loads all three paired fixtures. |
| `session/field.test.ts` | `fixtures/ink-gesture.svg` (:30) | SVG-only, no rig format. |
| `session/interactive.test.ts` | `fixtures/ink-gesture.svg` (:35) | SVG-only. |
| `session/rebuild.test.ts` | none | Builds session/mesh directly (v2 types only). |
| `session/names.test.ts` | none | `RigSession` name normalization. |
| `svg/reconstruct.test.ts` | `fixtures/ink-gesture.svg` (:191) | SVG-only. |
| `svg/export.test.ts`, `svg/fixture.test.ts` | ink/sketch SVG fixtures | Single-document export basis. |
| `visual/m3-visual.test.ts` | `fixtures/ink-gesture.svg` (:43) | Raster evidence, single document. |
| `mesh/{contours,generate,options,scale-defaults}.test.ts` | SVG fixtures / direct meshes | Not rig-format-dependent. |
| `geometry/fixture.test.ts`, `raster/fixture.test.ts` | SVG fixtures | Not rig-format-dependent. |
| `solvers/{arap,arap-region,influence}.test.ts` | ink SVG / generated meshes | Not rig-format-dependent. |

### View

| File | Fixture/helper | Relation |
| --- | --- | --- |
| `packages/view/test/paths.test.ts` | `fixtures/ink-gesture.{svg,rig.json}`; `loadRig` :12, :112 | Paired load. |
| `packages/view/test/{pairing,sanitize,tolerance,view}.test.ts` | synthetic parsed SVG/sessions | No rig file. |
| `packages/view/bench/paths.bench.ts` | ink paired fixture; `loadRig` :10, :50 | Paired load at module scope. |

### Editor — Vitest

| File | Fixture/helper | Relation |
| --- | --- | --- |
| `apps/editor/test/editorState.test.ts` | `fixtures/ink-gesture.{svg,rig.json}` (:333, :352), `loadRig`/`serializeRig` (:8-11), DOMPurify stub (:26) | Single-document store, paired load, `store.loadRig` (:447), save/cage assertions (:325-343). |
| `apps/editor/test/viewport.test.ts` | none | Viewport math only. |

### Editor — Playwright (`apps/editor/test/*.spec.ts`, `apps/editor/e2e/*.spec.ts`)

| Spec | Fixture/helper | Relation |
| --- | --- | --- |
| `editor.smoke.spec.ts` (e2e) | `openDetails` | Shell smoke. |
| `definition-paths.spec.ts` | `importFile` etc. | Single artwork/mount. |
| `delete-toast.spec.ts` | `INK_GESTURE`, `importFile` | Single document. |
| `dialog.spec.ts` | `INK_GESTURE`, `INK_GESTURE_RIG`, `load-rig` | Paired load dialog. |
| `editor.spec.ts` | `INK_GESTURE`, `empty-load-rig`, `file-input`, `rig-file-input` | Empty state + paired input. |
| `example-fixtures.spec.ts` | `INK_GESTURE`, `INK_GESTURE_RIG`, `INK_GESTURE_POSED`, `loadRigFiles` | Paired fixture + posed export. |
| `export.spec.ts` | `editorHelpers` export helpers | Single-document export. |
| `groups.spec.ts` | `INK_GESTURE`, `INK_GESTURE_RIG`, `loadRigFiles` | Paired load + groups. |
| `inspector-history.spec.ts` | `INK_GESTURE`, `file-input`, `Save Rig` (:396) | Single-document history. |
| `inspector-tabs.spec.ts` | `editorHelpers` | Pins/Document tabs. |
| `interactive-drag.spec.ts` | `editorHelpers` | Single-artwork drag. |
| `keyboard.spec.ts` | `INK_GESTURE`, `INK_GESTURE_RIG`, `loadRigFiles` | Paired load + shortcuts. |
| `m3-visual-export.spec.ts` | `editorHelpers` (exported SVG parse) | Single-document visual export. |
| `mesh-cage.spec.ts` | `INK_GESTURE`, `INK_GESTURE_RIG`, `loadRigFiles` | Paired load + cage. |
| `pins.spec.ts` | `editorHelpers` (import fixture, pins) | Single layer. |
| `responsive.spec.ts` | `header`, `file-input` (:89, :116, :231) | Shell layout. |
| `rig-save-load.spec.ts` | `INK_GESTURE`, `INK_GESTURE_RIG`, `loadRigFiles`, save-options helpers | Paired/embedded save, mismatch confirmation, dirty prompt. |
| `scale-defaults.spec.ts` | `file-input` inline SVG (:33) | Single import. |
| `status-details.spec.ts` | `editorHelpers` | Single-document status. |
| `ui-evidence.spec.ts` | `editorHelpers` | Screenshot evidence (skipped by default). |
| `warnings-badge.spec.ts` | `editorHelpers` | Single-document warnings. |

`apps/editor/test/editorHelpers.ts` provides fixture paths (`INK_GESTURE`, `INK_GESTURE_RIG`,
`INK_GESTURE_POSED` :20-33), `importFile` (:74), `expectImported` (:79), `saveRig` (:423),
`loadRigFiles` (:439), and save-options helpers (`openSaveOptions` :352, `setEmbedSource` :373).

---

## DOM/test-id inventory

159 `data-testid` occurrences in `apps/editor/src`. Task-00 expected ids, verified at baseline:

| Area | Test id | Baseline status |
| --- | --- | --- |
| Header | `app-title` | `AppHeader.tsx:47` |
| Header | `header-document-name` | `AppHeader.tsx:53` |
| Header | `header-dirty` | `AppHeader.tsx:60` |
| Header | `import-svg` | **Absent**; actual id is `import-button` (`AppHeader.tsx:74`) |
| Header | `load-rig` | `AppHeader.tsx:84` |
| Header | `save-rig` | `AppHeader.tsx:95` |
| Header | `export-svg` | `AppHeader.tsx:127` |
| Tabs | `pins-tab` / `pins-panel` | Tab is derived by `TabBar` `getIds` (`Inspector.tsx:140-146`); panel is `PinsPanel.tsx:82` |
| Tabs | `document-tab` / `document-panel` | Tab derived as above; panel is `DocumentPanel.tsx:187` |
| Artboard | `artboard-svg` | `Artboard.tsx:857` |
| Artboard | `artwork-root` | **Not static**; set by `mountArtwork` (`mountArtwork.ts:45`) |
| Artboard | `artwork-layer` | `Artboard.tsx:863` |
| Artboard | `mesh-overlay` | `Artboard.tsx:868` |
| Artboard | `mesh-wireframe` | `Artboard.tsx:871` |
| Artboard | `pin-layer` | `PinLayer.tsx:56` |
| Artboard | `pin-<id>` | Rendered dynamically by `PinLayer` (see `PinLayer.tsx`) |
| Status | `status-message` | `StatusBar.tsx:40` |
| Status | `status-zoom` | `StatusBar.tsx:74` |
| Status | `status-pins` | `StatusBar.tsx:79` |
| Status | `status-warnings` | `StatusBar.tsx:65` |
| Status | `details-button` | `StatusBar.tsx:106` |
| Toolbar | `undo-button` | `CanvasToolbar.tsx:53` |
| Toolbar | `redo-button` | `CanvasToolbar.tsx:65` |
| Toolbar | `reset-pose` | `CanvasToolbar.tsx:77` |
| Toolbar | `mesh-visibility` | `CanvasToolbar.tsx:91` |
| Toolbar | `fit-view` | `CanvasToolbar.tsx:103` |
| Toolbar | `zoom-100` | `CanvasToolbar.tsx:114` |
| Toolbar | `help-button` | `CanvasToolbar.tsx:131` |
| Inputs | `file-input` | `App.tsx:754` |
| Inputs | `rig-file-input` | `App.tsx:764` |

Additional baseline ids that the new shell must keep or deliberately replace:
`artboard-surface` (`Artboard.tsx:837`), `empty-load-rig` (`Artboard.tsx:825`, empty state), `error-banner`
(`AppHeader.tsx:136`), `save-options-button` (`AppHeader.tsx:109`), `selection-marquee`
(`Artboard.tsx`), `mismatch-message` / `mismatch-rig-name` / `mismatch-source-name` /
`mismatch-expected` / `mismatch-actual` (`App.tsx:850-866`, to be deleted with paired loading).

---

## Notes for later tasks

- **Everything committed is v2 and paired.** All rigs have `source.embeddedSvg: null`; there are
  no v3 fixtures yet. The `example-fixtures` byte-comparison test will necessarily be replaced,
  not merely updated (D14).
- **Fixture generation covers only `ink-gesture`.** `scripts/generate-example-fixtures.mjs`
  regenerates the ink rig + posed SVG and asserts paired mode; the `simple/*` fixtures have no
  generator at baseline, so task 05 must add one (A8).
- **Paired-load flow is concentrated** in `apps/editor/src/import/rigIO.ts`,
  `editorState.ts` (`pendingLoad`, `applyPreparedLoad`, `confirmLoad`/`cancelLoad`, `embedSource`),
  and the `App.tsx` mismatch dialog. The v3 load path can delete all three together.
- **Single-document reads are broad**: 48 `state.rig` lines in `editorState.ts`, plus `App`,
  `StatusBar`, and `DetailsPopover`. `RigEditorState`/`ImportedArtwork` themselves are reusable
  per layer (A-1/A9); only their container and accessors change.
- **Rendering is 1:1 today**: `mountArtwork` forces the nested root x/y/width/height to the
  working viewBox and maps 1:1 onto the artboard; `screenToRoot` therefore uses the root CTM.
  Placement will need a layer-group CTM for hit testing.
- **Test ids are mostly stable**, but note the baseline names `import-button` (not `import-svg`)
  and the `TabBar`-derived `pins-tab`/`document-tab`; `artwork-root` is assigned at mount time.
- **The generator's ink fixture is deliberately posed** and reports `arap-inverted-triangles`
  (5 inverted triangles); that expected warning must survive conversion to v3.
- **Breaking window:** after task 01, root gates are expected red until task 11. Task 04/05 must
  not chase editor/test failures; task 07–10 must fix only `apps/editor/src`.
