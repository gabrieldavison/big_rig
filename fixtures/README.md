# Example fixtures

This directory contains the deliverable example assets for the supplied ink
drawing and the `simple/first` and `simple/tree` examples. They are generated
through the public core pipeline, not hand-authored:

| File | Purpose | Bytes |
| --- | --- | ---: |
| `ink-gesture.svg` | Source artwork (unchanged, SHA-256 `68e26c4aef0382cfa66215069b18f3907c8bce9509cc8f3c129a64ae85776954`) | 12,220 |
| `ink-gesture.rig.json` | `big-rig` v3 project, one embedded `ink-gesture` layer | 275,582 |
| `ink-gesture.posed.svg` | Combined `exportProjectSVG` of the saved pose | 39,597 |
| `simple/first.svg` | Source artwork for the `first` example | 507,472 |
| `simple/first.rig.json` | `big-rig` v3 project, one embedded `first` layer | 1,972,004 |
| `simple/tree.svg` | Source artwork for the `tree` example | 219,528 |
| `simple/tree.rig.json` | `big-rig` v3 project, one embedded `tree` layer | 532,823 |

Each project's `artboard.viewBox` equals its single layer's working viewBox: ink
`11.969478988647461 -0.8742710113525392 55.97249526977539 81.67250747680664`,
first `0 0 2544 2743`, tree `0 0 2374 2698`. Every layer embeds the canonical
sanitized SVG (`source.embeddedSvg`) and records the same file name, SHA-256, and
viewBox. The ink layer's mesh uses the legacy ink cage (`cage: "ink"`,
generator version 2, target edge length 1.0) and has
1,377 vertices / 2,154 triangles. The solver block is the current default: ARAP with
`influence: "layer"` (whole-layer reach), `influenceRadius: "auto"`, `maxIterations: 400`, and the
relative convergence tolerance `1e-4` (a fraction of the mesh bbox diagonal).

The ink fixture is deliberately posed. Under those defaults the documented pose
folds: 5 triangles invert, and solving surfaces `arap-inverted-triangles`. That is
the intended demonstration of the current default solver, not a regression, and
the posed export visibly shows the fold. The saved pose and pin data are
unchanged from the pre-feature fixture.

## Pins and saved pose

Coordinates are layer-local source-SVG viewBox user units (`y` down). Pin order
defines the stable IDs.

| ID | Name | Fixed | Rest | Saved position | Mesh vertex |
| --- | --- | --- | --- | --- | ---: |
| `pin-1` | Torso | yes | `(38.359, 36.482)` | `(38.359, 36.482)` | 1371 |
| `pin-2` | Chest | yes | `(34.5, 31.5)` | `(34.5, 31.5)` | 1372 |
| `pin-3` | Right Hand | no | `(62.333, 4.333)` | `(57.333, 7.833)` | 1373 |
| `pin-4` | Left Hand | no | `(16.5, 5)` | `(26, 3)` | 1374 |
| `pin-5` | Left Leg | no | `(30.391, 55.758)` | `(27.891, 60.758)` | 1375 |
| `pin-6` | Right Foot | no | `(35.5, 68.5)` | `(38, 66)` | 1376 |

`Torso` and `Chest` are fixed body anchors; the four limb pins are movable. The
rest positions are triangle interiors (not mesh vertices or edges), so insertion
does not create the sliver triangles noted in the M2 review. All six insertions
succeed. Solving the saved pose under the default ARAP solver folds it and reports
`arap-inverted-triangles` (5 inverted triangles), as described above.

The rig also stores two named pin groups as runtime metadata. Groups reference pin
IDs and do not affect the mesh, solver input, or exported geometry:

| ID | Name | Member pin IDs | Member names |
| --- | --- | --- | --- |
| `group-1` | Hands | `pin-3`, `pin-4` | Right Hand, Left Hand |
| `group-2` | Lower Body | `pin-5`, `pin-6` | Left Leg, Right Foot |

Group order and membership order are preserved by the serializer. The two built-in
body anchors (`Torso` and `Chest`) are not members, so rest-relative
`translateGroup` calls skip fixed pins and move only the limbs.

## How the files were produced

The generator is kept at `scripts/generate-example-fixtures.mjs`. It emits all
three v3 projects and the combined ink posed export using only public core entry
points: `createSession` (real sanitize → parse → mesh pipeline), `addPin`,
`setPinPosition`, `createGroup`, `createRigProject`, `serializeProject`, and
`exportProjectSVG`. The ink layer uses the legacy ink cage and is solved before
export; `simple/first` and `simple/tree` are generated from their recorded mesh
options and keep their saved pin positions.

The `simple/` pin names, rest/position values, fixed flags, strengths, group
membership, solver options, and mesh generator options are an authoring-time copy
of the former committed fixture values. The script never reads an older rig at
runtime.

Every project is written as two-space JSON plus a final newline with a fixed
`meta.createdAt` of `2026-10-20T00:00:00.000Z`. Each `source.embeddedSvg` carries
the canonical sanitized SVG; the posed SVG is the `exportProjectSVG` output.

```bash
# from the repository root
npm run build --workspace @big-rig/core
node scripts/generate-example-fixtures.mjs
```

Re-running the command is deterministic and rewrites the three rigs and the posed
SVG byte-identically. Do not hand-edit the rig JSON, the embedded source, or the
path data. `packages/core/test/rig/example-fixtures.test.ts` regenerates all three
fixtures and the posed export and compares them byte-for-byte, loads them with
`loadProject`, restores the exact ink pose, and checks the combined exported
geometry (8 paths / 112 subpaths, no raster or external references).

## Loading

In the editor, choose **Load Project…** and select `ink-gesture.rig.json`. The
embedded source, pinned mesh, pins, groups, solver settings, and saved pin
positions are restored; the status bar should report 6 pins,
1,377 vertices, 2,154 triangles. Exporting the loaded project reproduces
`ink-gesture.posed.svg` byte-for-byte.

In core/runtime code:

```ts
import { readFileSync } from 'node:fs';
import { exportProjectSVG, loadProject } from '@big-rig/core';

const rigText = readFileSync('fixtures/ink-gesture.rig.json', 'utf8');
const project = await loadProject({ rig: rigText });

project.layers[0].session.pins.length; // 6
exportProjectSVG(project).svg; // identical to fixtures/ink-gesture.posed.svg
```

The embedded sources contain no external references, scripts, event handlers, or
raster fallback. `ink-gesture.posed.svg` has the artboard root and one layer
group, `<g data-layer-id="layer-1" data-layer-name="ink-gesture"
transform="translate(0 0) scale(1)">`, wrapping a nested `<svg>` with
`overflow="visible"`. Inside it are 8 vector `<path>` elements with 112 subpaths;
because the ARAP folded pose extends beyond the source bounds, the nested viewBox
expands to fit it. The observed nested viewBox is
`11.969478988647461 -0.8742710113525392 55.9724952697754 85.66717514785977`.

## Simple fixtures

`simple/first.rig.json` and `simple/tree.rig.json` are v3 projects with one
embedded layer each. Both use generator `silhouette-cdt` version 2 with
`rasterResolution: 2048`, `minHoleArea: 0.02`, `maxComponents: 128`, and
`cage: "outer"`:

| Fixture | Artboard viewBox | Dilation | Simplify | Target edge | Vertices / triangles | Solver max iterations |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `first` | `0 0 2544 2743` | 15 | 2 | 20 | 7,319 / 12,376 | 100 |
| `tree` | `0 0 2374 2698` | 10 | 2 | 40 | 1,678 / 2,453 | 400 |

All pins are movable (`fixed: false`) with strength 1. First's pin names are
`Pin 1` … `Pin 18`; tree's are `Pin 1` … `Pin 8`. Their rest positions and mesh
vertices are:

| Fixture | Pin | Rest | Mesh vertex |
| --- | --- | --- | ---: |
| `first` | `pin-1` | `(73.07295227050781, 449.59771728515625)` | 7301 |
| `first` | `pin-2` | `(59.44877624511719, 2452.35107421875)` | 7302 |
| `first` | `pin-3` | `(2225.692138671875, 322.4387512207031)` | 7303 |
| `first` | `pin-4` | `(2130.322998046875, 1121.7235107421875)` | 7304 |
| `first` | `pin-5` | `(499.963623046875, 1176.22021484375)` | 7305 |
| `first` | `pin-6` | `(341.01495361328125, 1907.3841552734375)` | 7306 |
| `first` | `pin-7` | `(2520.882568359375, 1584.9454345703125)` | 7307 |
| `first` | `pin-8` | `(2520.882568359375, 535.8841552734375)` | 7308 |
| `first` | `pin-9` | `(1049.471923828125, 1353.33447265625)` | 7309 |
| `first` | `pin-10` | `(1776.094482421875, 1357.8758544921875)` | 7310 |
| `first` | `pin-11` | `(2145.2157913352185, 1439.066047769718)` | 7311 |
| `first` | `pin-12` | `(1368.5215446913917, 1583.0108656940747)` | 7312 |
| `first` | `pin-13` | `(1352.5153766299923, 1377.2627348924095)` | 7313 |
| `first` | `pin-14` | `(1507.572939234713, 1419.383619145034)` | 7314 |
| `first` | `pin-15` | `(1660.1607006933773, 1796.2640338464414)` | 7315 |
| `first` | `pin-16` | `(1319.5563290538619, 1796.2640309116673)` | 7316 |
| `first` | `pin-17` | `(36.741764068603516, 1416.9139404296875)` | 7317 |
| `first` | `pin-18` | `(667.9951171875, 1180.7615966796875)` | 7318 |
| `tree` | `pin-1` | `(3.27480411529541, 2251.311279296875)` | 1670 |
| `tree` | `pin-2` | `(454.4304504394531, 2135.172119140625)` | 1671 |
| `tree` | `pin-3` | `(1048.5264892578125, 2027.9669189453125)` | 1672 |
| `tree` | `pin-4` | `(1365.675537109375, 2264.7119140625)` | 1673 |
| `tree` | `pin-5` | `(2330.523193359375, 2394.251708984375)` | 1674 |
| `tree` | `pin-6` | `(409.7044307845962, 1429.449527588014)` | 1675 |
| `tree` | `pin-7` | `(1128.8663327384716, 1362.3821914210607)` | 1676 |
| `tree` | `pin-8` | `(784.8525966696216, 361.83662899763885)` | 1677 |

First's saved positions all equal rest. Tree's saved positions differ for
`pin-5` … `pin-8`: `(2312.655517578125, 2394.251708984375)`,
`(409.7615661621094, 1429.4039306640625)`,
`(1128.930419921875, 1362.400634765625)`, and
`(789.447021484375, 364.05133056640625)` respectively.

| Fixture | ID | Group | Member pin IDs |
| --- | --- | --- | --- |
| `first` | `group-1` | `right_wall` | `pin-3`, `pin-4`, `pin-7`, `pin-8`, `pin-11` |
| `first` | `group-2` | `left_wall` | `pin-1`, `pin-2`, `pin-17` |
| `first` | `group-3` | `horizon_line` | `pin-18`, `pin-9`, `pin-10`, `pin-13`, `pin-14` |
| `tree` | `group-1` | `ground` | `pin-1`, `pin-2`, `pin-3`, `pin-4`, `pin-5` |
| `tree` | `group-2` | `treetop` | `pin-8` |

## Additional artwork

`sketch.svg` is a second hand-drawn test artwork (214 independent stroke paths,
`fill="none"`, no committed rig). It is useful for exercising dense multi-path
meshes, whole-layer deformation, and pin placement on thin strokes; it is not
part of the `ink-gesture` rig/pose deliverable and has no committed rig. Under
the scale-aware defaults its viewBox resolves to simplify **0.081**
(`2 × 82.967… / 2048 = 0.08102…`, i.e. just above the 0.08 floor), while
`ink-gesture.svg` keeps the **0.08** floor.

## Large-viewBox manual asset

`big_test.svg` is a tracked **manual** large-viewBox verification asset for the
scale-aware mesh defaults: `viewBox="0 0 2427 3501"`, about 610 KB, 974 paths.
It is **not part of CI** — no automated test or Playwright spec loads it, because
a 610 KB artwork with 974 paths would be slow and unnecessary. Automated scale
tests use inline synthetic documents of the same viewBox (see
`packages/core/test/mesh/meshTestDocuments.ts`); the benchmark uses the same
synthetic geometry.

At the default 2048 px raster the asset resolves to dilation **10.257**,
simplify **3.419**, and target edge **40.45** viewBox units. A fresh editor
import of a document at this scale shows those values in Document → Mesh —
`10.257 units` dilation, `40.5 units` density, `3.419` simplify at a `2048`
raster. The measured editor probe (a three-rectangle inline document, not the
synthetic core probe) meshed **2,030 vertices / 4,030 triangles / 3 components**.
The core/bench synthetic probe (four rectangles, same viewBox) measures
**3,112 vertices / 6,184 triangles / 4 components**, no warnings, and a
prepared ARAP system. Neither probe is the 974-path asset itself; run the asset
manually to verify it end to end.

## Calibrated defaults and stored rigs

The committed v3 rigs store complete meshes and their resolved
`generator.options`. The fixture generator recreates each mesh from those recorded
options; it does not rerun the auto-calibration that applies only when a mesh is
first generated from a document. Re-running the generator is byte-deterministic,
but there is **no byte-identity claim** across deliberate code changes to mesh
generation or export: hashes and vertex/triangle counts are diagnostics. The
`sketch.svg` simplify change to `0.081` is an example of a deliberate movement.

