# Project format (`big-rig` v3)

A `big-rig` document is a portable JSON project: one artboard, an ordered list of layers, each
with its own embedded source SVG, rest mesh, pins, groups, poses, and solver options, plus project
metadata. Version 3 is the current format. Version 1 and version 2 documents are rejected with an
actionable version error; there is no migration and no companion-file mode. This document reflects the
implemented Zod schema in `packages/core/src/rig/schema.ts`.

Related: [README](../README.md) · [Technical approach](technical-approach.md) ·
[Fixture guide](../fixtures/README.md).

## Version and coordinate space

- `format` is the literal string `"big-rig"`.
- `version` is the integer `3`. `SUPPORTED_RIG_VERSIONS` is `[3]`; the build reads v3 only.
- **Layer coordinates are layer-local source-SVG viewBox user units, `y` down.** Artboard
  placement is stored separately and is never baked into pins or mesh vertices. Screen pixels,
  zoom, pan, selection, hidden-UI state, and other editor state are never serialized.
- The schema carries **no defaults**. A valid layer document must state its solver options
  (`maxIterations`, `tolerance`, `weights`); `influenceRadius` and `influence` may be omitted and
  resolve to `"auto"` and `"layer"`. There is one solver (ARAP); loading never substitutes a
  different deformation model.
- The stored mesh is authoritative. Loading reuses it verbatim and never regenerates it.

## Field table

### Top level

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `format` | string | yes | Must be `"big-rig"`. |
| `version` | integer | yes | Must be `3`. |
| `artboard` | object | yes | `{ viewBox: [x, y, width, height] }`; the project coordinate space. |
| `layers` | array | yes | At least one layer; order is bottom→top and is the render/export order. |
| `meta` | object | yes | Creation/application metadata. |

### `layers[]`

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `id` | string | yes | Non-empty and unique across layers. Stable IDs such as `layer-1`. |
| `name` | string | yes | Trimmed, non-empty, unique across layers, case-sensitive. The remote address. |
| `visible` | boolean | yes | Hidden layers render with `display="none"`; hidden layers are excluded from export by default. |
| `placement` | object | yes | `{ x, y, scale }`; finite translation and a positive finite uniform scale. |
| `source` | object | yes | Embedded source identity; see below. |
| `mesh` | object | yes | Per-layer rest mesh; see below. |
| `pins` | array | yes | May be empty; see below. |
| `solver` | object | yes | Per-layer solver options; see below. |
| `groups` | array | no | Named pin groups; omitted when empty. |
| `poses` | array | no | Named poses; omitted when empty. |

### `source`

| Field | Type | Rules |
| --- | --- | --- |
| `fileName` | string | Non-empty; the imported source file name. |
| `sha256` | string | Exactly 64 lowercase hexadecimal characters; SHA-256 of the canonical sanitized source. |
| `viewBox` | `[x, y, width, height]` | Finite numbers; `width` and `height` must be positive. |
| `embeddedSvg` | string | Required, non-empty canonical sanitized SVG text. Every source is embedded. |

### `mesh`

| Field | Type | Rules |
| --- | --- | --- |
| `generator.name` | string | Non-empty; currently `"silhouette-cdt"`. |
| `generator.version` | integer | `>= 0`. |
| `generator.options.rasterResolution` | integer | Positive. |
| `generator.options.dilation` | number | Finite, `>= 0` (viewBox units). |
| `generator.options.simplifyTolerance` | number | Finite, `>= 0` (viewBox units). |
| `generator.options.targetEdgeLength` | number | Finite, `> 0` (viewBox units). |
| `generator.options.minHoleArea` | number | Finite, `>= 0` (viewBox²). Consulted only by the ink cage. |
| `generator.options.maxComponents` | integer | Optional, positive safety limit. |
| `generator.options.cage` | `"ink"` \| `"outer"` | Optional. New imports record `"outer"`; a document without the field resolves to `"ink"` on load. |
| `vertices` | array of `[x, y]` | Finite layer-local coordinates. |
| `triangles` | array of `[i, j, k]` | Non-negative integer vertex indices; distinct in-range vertices; valid orientation. |

Generator options are **provenance**, not a regeneration recipe. The stored mesh is what load
uses. Fresh sessions resolve omitted density fields from the document viewBox and raster
resolution and record the resolved numeric values; loading never re-runs calibration or the vertex
guard. The committed ink example deliberately records `cage: "ink"` and `targetEdgeLength: 1.0` as
its original provenance.

### `pins[]`

| Field | Type | Rules |
| --- | --- | --- |
| `id` | string | Non-empty and unique within the layer. Stable IDs such as `pin-1`; used by poses, mesh vertices, history, and editor selectors. |
| `name` | string | Unique within the layer; trimmed, non-empty, exact, case-sensitive. The programmatic address used by name-based APIs. |
| `rest` | `[x, y]` | Finite; immutable reference position. |
| `position` | `[x, y]` | Finite; current target position. |
| `fixed` | boolean | Fixed pins are constrained to `rest`. |
| `strength` | number | Finite, between `0` and `1` inclusive; `1` is a hard constraint. |
| `meshVertex` | integer | `>= 0` and less than the layer mesh's `vertices.length`. |

### `solver`

| Field | Type | Rules |
| --- | --- | --- |
| `options.maxIterations` | integer | Positive; typically `400`. ARAP local/global iteration cap. |
| `options.tolerance` | number | Finite, `> 0`; typically `1e-4`. Fraction of the rest-mesh bbox diagonal; the effective viewBox-unit bound is `tolerance × diagonal`. |
| `options.weights` | `"uniform"` | Only uniform weights are supported. |
| `options.influenceRadius` | `"auto"` \| number | Optional; default `"auto"`, resolving per mesh to `4 × generator.options.targetEdgeLength`. Used by local influence mode; whole-layer ARAP ignores it. |
| `options.influence` | `"local"` \| `"layer"` | Optional; default `"layer"`. `"layer"` solves the whole **artwork mesh of this layer** globally; `"local"` applies the ARAP radius/band region and freezes the rest of that layer's mesh. |

`big-rig` v3 stores exactly one deformation solver, ARAP. The solver block has no selection field;
unknown legacy keys are stripped by the non-strict object and do not change the ARAP options.

### `poses[]` (optional)

| Field | Type | Rules |
| --- | --- | --- |
| `id` | string | Non-empty and unique within the layer. |
| `name` | string | Human-readable label. |
| `positions` | object | Maps pin ID → `[x, y]`. Every key must reference a pin in the same layer. |

Named poses are supported by the format but have no editor UI. Serialization drops stale entries
for deleted pins; loading rejects unknown pose pin IDs and duplicate pose IDs.

### `groups[]` (optional)

| Field | Type | Rules |
| --- | --- | --- |
| `id` | string | Non-empty and unique within the layer. Stable IDs such as `group-1`. |
| `name` | string | Unique within the layer; trimmed, non-empty, exact, case-sensitive. |
| `pinIds` | array of string | Member pins by stable pin ID, in membership order. Each ID must reference a pin in the same layer and appear at most once in the group. |

Groups are many-to-many with pins: one pin may belong to several groups, and a group may be empty.
Pin and group names are separate namespaces. Renaming a pin does not change membership because
serialized groups store pin IDs. The committed ink fixture contains:

```json
"groups": [
  { "id": "group-1", "name": "Hands", "pinIds": ["pin-3", "pin-4"] },
  { "id": "group-2", "name": "Lower Body", "pinIds": ["pin-5", "pin-6"] }
]
```

### `meta`

| Field | Type | Rules |
| --- | --- | --- |
| `createdAt` | string | ISO-8601 date-time with an offset. This is the only nondeterministic field by default. |
| `appVersion` | string | Non-empty; the core/app version that wrote the project. |

## Placement and artboard mapping

The artboard has `A = [ax, ay, aw, ah]`. For a layer with source viewBox `V = [vx, vy, vw, vh]`,
the editor's contain-fit placement is:

```text
s = min(1, min(aw / vw, ah / vh))
x = ax + (aw - vw * s) / 2 - vx * s
y = ay + (ah - vh * s) / 2 - vy * s
local → artboard: X = x + s * lx
                  Y = y + s * ly
artboard → local: lx = (X - x) / s
                  ly = (Y - y) / s
```

The first layer uses `{ x: 0, y: 0, scale: 1 }` in its own working viewBox, so the artboard equals
that working viewBox. Placement is uniform (no rotation or shear). Editing scale does not
re-center an existing layer. Pins, mesh vertices, and artwork paths remain layer-local; only the
placement group applies the mapping.

## Example

This minimal illustrative document is valid v3 (one layer, one triangle, one fixed pin). It is not
the real fixture; the included ink example has 1,377 vertices / 2,154 triangles and six pins.

```json
{
  "format": "big-rig",
  "version": 3,
  "artboard": { "viewBox": [0, 0, 10, 10] },
  "layers": [
    {
      "id": "layer-1",
      "name": "body",
      "visible": true,
      "placement": { "x": 0, "y": 0, "scale": 1 },
      "source": {
        "fileName": "example.svg",
        "sha256": "0000000000000000000000000000000000000000000000000000000000000000",
        "viewBox": [0, 0, 10, 10],
        "embeddedSvg": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 10 10\">…</svg>"
      },
      "mesh": {
        "generator": {
          "name": "silhouette-cdt",
          "version": 2,
          "options": {
            "rasterResolution": 2048,
            "dilation": 0.5,
            "simplifyTolerance": 0.08,
            "targetEdgeLength": 3,
            "minHoleArea": 0.02,
            "maxComponents": 128,
            "cage": "outer"
          }
        },
        "vertices": [[0, 0], [10, 0], [0, 10]],
        "triangles": [[0, 1, 2]]
      },
      "pins": [
        {
          "id": "pin-1",
          "name": "Anchor",
          "rest": [0, 0],
          "position": [0, 0],
          "fixed": true,
          "strength": 1,
          "meshVertex": 0
        }
      ],
      "solver": {
        "options": {
          "maxIterations": 400,
          "tolerance": 0.0001,
          "weights": "uniform",
          "influenceRadius": "auto",
          "influence": "layer"
        }
      }
    }
  ],
  "meta": {
    "createdAt": "2026-10-28T00:00:00.000Z",
    "appVersion": "0.1.0"
  }
}
```

The all-zero `sha256` above is illustrative; a real project must record the actual hash of its
canonical source. The real example is
[`fixtures/ink-gesture.rig.json`](../fixtures/ink-gesture.rig.json) with its source embedded.

## Source hash and canonical source

- The **canonical source** is the core sanitizer's serialized output (`parsed.svgText`), not the
  raw input and not the browser DOMPurify output.
- `source.sha256` is the SHA-256 of that canonical UTF-8 text, computed through
  `hashCanonicalSource`/`sha256Hex` using `TextEncoder` and Web Crypto.
- `serializeProject` always embeds the canonical source and always recomputes `source.sha256` from
  it; the editor never copies a session hash blindly.
- Loading sanitizes the embedded source again before hashing. If the recomputed hash differs from
  the stored hash, the layer loads with a `rig-source-hash-mismatch` warning; the embedded source is
  still used.
- A recorded viewBox that disagrees with the parsed SVG adds `rig-viewbox-mismatch`.
- The editor shows a short hash prefix and the project/rig file name in the **Details** popover.

## Validation

### Loading pipeline

`loadProject({ rig })` accepts a parsed v3 project object or its JSON text:

1. Parse JSON text. Malformed JSON fails with `RigError('invalid-json')`.
2. Check the `format`/`version` envelope before schema validation. Unknown formats fail with
   `unknown-format`; non-integer or missing versions fail with `RigVersionError`; any version other
   than `3` fails with a `RigVersionError` telling the user to re-save with the current editor.
3. Normalize each raw layer's pin/group names before validation: names are trimmed, blanks become
   deterministic `Pin N`/`Group N` names, and duplicates get ` 2`, ` 3`, … suffixes in document
   order. Pin and group namespaces are normalized independently and per layer.
4. Validate the project against the Zod schema, including layer-scoped checks: unique non-empty
   layer IDs, trimmed unique non-empty layer names, positive finite placement scale, required
   embedded source, duplicate pin/group IDs and names, unknown or duplicate group members,
   out-of-range triangle or pin `meshVertex` indices, and stale pose pin references.
5. For each layer, validate the stored mesh with `validateRigMesh`: finite vertices, integer
   distinct in-range triangle indices, positive orientation, and no duplicate vertices/triangles.
   It never regenerates or repairs a mesh.
6. Reject non-finite/NaN coordinates (including JSON values such as `1e999`) and invalid solver
   options.
7. Parse each embedded source and compare its canonical hash with `source.sha256`, then compare
   the recorded viewBox with the parsed root viewBox. Add the per-layer warnings described above.
8. Reuse each stored mesh verbatim, restore pins/positions/solver/groups/poses, and return a
   `RigProject` with one independent `RigSession` per layer.

Stable error codes include `invalid-json`, `unknown-format`, `unsupported-version`,
`invalid-schema`, `invalid-mesh`, `invalid-pins`, `missing-source`,
`source-hash-mismatch`, and `serialization-failed`. Validation errors carry readable
`field.path: message` issues.

Invalid projects never replace the editor's live layers, active layer, dirty state, or project
name; the editor reports the failure in the status/error text and adds an operation warning.

### Serialization

`serializeProject(project, options?)` writes one v3 project. Options:

| Option | Meaning |
| --- | --- |
| `createdAt` | ISO timestamp; defaults to the current time. Pin it for byte-deterministic output. |
| `appVersion` | Recorded app version; defaults to the core package version. |

Every layer source is embedded as the canonical sanitized SVG; `source.sha256` is recomputed from
that string. Layer IDs/names, visibility, placement, file name, and working viewBox come from the
`ProjectLayer`. Mesh, pins, solver options, groups, and poses are written per layer in project
order. Groups and poses are omitted when empty. Stale pose entries for deleted pins are dropped.
The serializer validates names and references before writing and never emits a document the loader
rejects. Serialization is deterministic for identical state plus a fixed `createdAt`; a different
timestamp changes only `meta.createdAt`.

## Export

`exportProjectSVG(project, { includeHidden? })` produces one combined SVG:

- root `<svg xmlns="http://www.w3.org/2000/svg" viewBox="ax ay aw ah">`;
- per visible layer in project order, one
  `<g data-layer-id="…" data-layer-name="…" transform="translate(x y) scale(s)">`;
- inside each group, the layer's single-layer export as a nested
  `<svg x="vx" y="vy" width="vw" height="vh" viewBox="vx vy vw vh" overflow="visible">`,
  using the exported root viewBox (which may expand when a pose leaves the source bounds);
- hidden layers are omitted unless `includeHidden: true`;
- warnings from every exported layer are merged and deduplicated.

The editor preview and the export use the same placement-group plus nested-SVG mapping, so the
exported document is WYSIWYG. Export never regenerates meshes or solves a new pose behind the
caller's back.

## Public API example

```ts
import { exportProjectSVG, loadProject, serializeProject } from '@big-rig/core';

const project = await loadProject({ rig: projectText });
const layer = project.layers[0];

// Pin coordinates are layer-local viewBox user units, y down.
layer.session.setPinPosition('pin-3', 61.5, 7.5);
layer.session.setPins({ 'pin-4': [22, 6], 'pin-5': [28.5, 60] });
layer.session.resetPose();

layer.session.pinByName('Right Hand');
layer.session.pinsInGroup('Hands');
layer.session.translateGroup('Hands', dx, dy);

const document = await serializeProject(project, {
  createdAt: '2026-10-20T00:00:00.000Z',
});
const svg = exportProjectSVG(project).svg;
```

Names are exact addresses within one layer: `pinByName` and `getGroup` return `undefined` for an
unknown name, while `pinsInGroup`, `renameGroup`, and `deleteGroup` throw for an unknown group.
`translateGroup` is rest-relative (`rest + (dx, dy)`) and skips fixed pins, so repeated calls do
not accumulate. It moves ordinary pins through the same bulk path as `setPins`.

Other session methods include `addPin`, `addPinAtCurrent`, `updatePin`, `setPinFixed`,
`deletePin`, `setSolverOptions`, `rebuildMesh`, `snapshot`, and `restore`. `setPinPosition`
throws for an unknown ID; `setPins` warns (`pin-not-found`) and ignores unknown entries. Fixed
pins ignore movement and add a `pin-fixed` warning. See
[`apps/simple-animation/README.md`](../apps/simple-animation/README.md) for a minimal runtime
consumer.

## Versioning policy

- `version` is an integer. `3` is the current version; `SUPPORTED_RIG_VERSIONS` is `[3]`.
- v1 and v2 are **not migrated**. They fail with a `RigVersionError` instructing the user to
  re-save with the current editor.
- **Breaking changes require a version bump.** A reader must never silently apply an older
  interpretation to newer data. Newer, non-integer, or missing versions and unknown formats fail
  with actionable errors.
- Additive optional fields may stay within the current version only if existing readers still
  accept them. The non-strict solver/options objects may strip unknown legacy keys rather than
  misreading them; the current reader never writes such keys.
- Format/version envelope checks happen before schema validation so an incompatible file produces
  a clear version/format error rather than a field-level one.
- Persisted warning lists and derived mesh statistics are intentionally not serialized; they are
  diagnostics, not portable project state.
- `meta.createdAt` is the only intentionally nondeterministic field; tests/callers pin it when
  byte comparison matters.
