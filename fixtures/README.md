# Example fixtures

This directory contains the deliverable example assets for the supplied ink
drawing. They are generated through the public core pipeline, not hand-authored:

| File | Purpose | Bytes |
| --- | --- | ---: |
| `ink-gesture.svg` | Source artwork (unchanged, SHA-256 `68e26c4aef0382cfa66215069b18f3907c8bce9509cc8f3c129a64ae85776954`) | 12,220 |
| `ink-gesture.rig.json` | Paired `big-rig` v2 rig (`source.embeddedSvg: null`) | 197,274 |
| `ink-gesture.posed.svg` | Vector export of the saved pose | 39,339 |

Root viewBox: `11.969478988647461 -0.8742710113525392 55.97249526977539 81.67250747680664`.
The rig records the same file name, SHA-256, and viewBox. Its mesh uses the legacy
ink cage (`cage: "ink"`, generator version 2, target edge length 1.0) and has
1,377 vertices / 2,154 triangles. The solver block is the current default: ARAP with
`influence: "layer"` (whole-layer reach), `influenceRadius: "auto"`, `maxIterations: 400`, and the
relative convergence tolerance `1e-4` (a fraction of the mesh bbox diagonal).
The fixture is deliberately not pinned to an older configuration.

Under those defaults the documented pose converges in 322 passes and folds: 5 triangles invert, and the solve
surfaces `arap-inverted-triangles`. That warning is the intended demonstration of
the current default solver, not a regression, and the posed export visibly shows the
fold. The earlier warning-free fixture was produced by the MLS solver, which is no
longer available. Older rigs written with MLS keep loading: the removed
`type`/`fallback`/`inversionPolicy` fields are ignored, the remaining options resolve
to the ARAP defaults, and the pose re-solves as ARAP. The saved pose and pin data are
unchanged from the pre-feature fixture.

## Pins and saved pose

Coordinates are root-SVG viewBox user units (`y` down). Pin order defines the stable
IDs.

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

The one-off generator is kept at `scripts/generate-example-fixtures.mjs`. It uses
only public core entry points: `createSession` (real sanitize → parse → mesh
pipeline with the legacy ink cage), `addPin`, `setPinPosition`, `solve`,
`serializeRig`, and `exportSVG`. The rig is written in paired mode with two-space JSON plus a final
newline (the editor's Save Rig format) and a fixed
`meta.createdAt` of `2026-10-20T00:00:00.000Z`; the posed SVG is the raw
`exportSVG()` output.

```bash
# from the repository root
npm run build
node scripts/generate-example-fixtures.mjs
```

Re-running the command is deterministic and rewrites both files byte-identically.
Do not hand-edit the rig JSON or the path data. `packages/core/test/rig/example-fixtures.test.ts`
regenerates both fixtures and compares them byte-for-byte, loads the committed rig
against the fixture, restores the exact pose, and checks the exported geometry
(8 paths / 112 subpaths, no raster or external references).

## Loading

In the editor, choose **Load Rig…** and select `ink-gesture.rig.json` together
with `ink-gesture.svg` (paired mode). The pinned mesh, pins, solver settings, and
saved pose are restored; the status bar should report `paired · hash match`,
6 pins, 1,377 vertices, 2,154 triangles, and 1 warning
(`arap-inverted-triangles`). Exporting from the loaded
document reproduces `ink-gesture.posed.svg` byte-for-byte.

In core/runtime code:

```ts
import { readFileSync } from 'node:fs';
import { loadRig } from '@big-rig/core';

const sourceSvg = readFileSync('fixtures/ink-gesture.svg', 'utf8');
const rigText = readFileSync('fixtures/ink-gesture.rig.json', 'utf8');

const session = await loadRig({
  svg: sourceSvg,
  rig: rigText,
  allowSourceMismatch: false,
});

session.exportSVG(); // identical to fixtures/ink-gesture.posed.svg
```

The paired files contain no external references, scripts, event handlers, or
raster fallback. `ink-gesture.posed.svg` consists solely of 8 vector `<path>`
elements with 112 subpaths; because the ARAP folded pose extends beyond the
source bounds, the export expands the source viewBox to fit it. The observed
posed viewBox is
`11.969478988647461 -0.8742710113525392 55.9724952697754 85.66717514785977`.

## Additional artwork

`sketch.svg` is a second hand-drawn test artwork (214 independent stroke paths,
`fill="none"`, no committed rig). It is useful for exercising dense multi-path
meshes, whole-layer deformation, and pin placement on thin strokes; it is not
part of the `ink-gesture` rig/pose deliverable and has no paired fixtures. Under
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

The committed `fixtures/simple/*.rig.json` files store complete meshes and their
resolved `generator.options`; they are **not** regenerated by calibration, which
only runs when a mesh is first generated from a document. Re-running the fixture
generator is deterministic, but there is **no byte-identity claim** across code
changes for the meshes: hashes and vertex/triangle counts are diagnostics. The
`sketch.svg` simplify change to `0.081` is an example of a deliberate movement.

