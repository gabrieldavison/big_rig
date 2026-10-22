# Example fixtures

This directory contains the deliverable example assets for the supplied ink
drawing. They are generated through the public core pipeline, not hand-authored:

| File | Purpose | Bytes |
| --- | --- | ---: |
| `ink-gesture.svg` | Source artwork (unchanged, SHA-256 `68e26c4aef0382cfa66215069b18f3907c8bce9509cc8f3c129a64ae85776954`) | 12,220 |
| `ink-gesture.rig.json` | Paired `big-rig` v1 rig (`source.embeddedSvg: null`) | 197,093 |
| `ink-gesture.posed.svg` | Vector export of the saved pose | 31,873 |

Root viewBox: `11.969478988647461 -0.8742710113525392 55.97249526977539 81.67250747680664`.
The rig records the same file name, SHA-256, and viewBox. Its mesh uses the legacy
ink cage (`cage: "ink"`, generator version 2, target edge length 1.0) and has
1,377 vertices / 2,154 triangles; its solver is MLS. The committed rig intentionally
keeps the legacy ink cage and MLS solver as the old-rig compatibility proof; fresh imports use
the outer cage (3.0-unit target edge) and ARAP, whose default influence is whole layer. ARAP's
opt-in local radius mode adds the resolved region plus smooth falloff band; MLS remains a smooth
global fallback/selection, so its global reach is a documented limitation. A compact-support MLS
variant was evaluated and rejected (D8) because normalisation cancels the kernel; it folded thin
strokes even for ~2-unit drags. Its provenance was refreshed to the current
`inversionPolicy: "warn"` default and the additive `influenceRadius: "auto"` option, with
`influence: "local"` pinned explicitly: MLS ignores influence, so this records the pre-whole-layer
old-rig provenance and keeps the committed files deterministic after the default became layer.
The saved pose and posed SVG are unchanged from the pre-feature fixture.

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
succeed, and solving the saved pose produces no core warnings (no inverted
triangles).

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
6 pins, 1,377 vertices, 2,154 triangles, and 0 warnings. Exporting from the loaded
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
elements with 112 subpaths and the source viewBox.

## Additional artwork

`sketch.svg` is a second hand-drawn test artwork (214 independent stroke paths,
`fill="none"`, no committed rig). It is useful for exercising dense multi-path
meshes, whole-layer deformation, and pin placement on thin strokes; it is not
part of the `ink-gesture` rig/pose deliverable and has no paired fixtures.
