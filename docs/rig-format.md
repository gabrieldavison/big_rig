# Rig format (`big-rig` v2)

A `big-rig` rig is a portable JSON document describing the source identity, rest mesh, pins,
optional named pin groups, solver settings, optional named poses, and metadata needed to
reproduce a pose. Version 2 is
the current format; v1 documents are migrated on load. This document reflects the implemented Zod schema in
`packages/core/src/rig/schema.ts`, not the earlier plan sketch.

Related: [README](../README.md) · [Technical approach](technical-approach.md) ·
[Fixture guide](../fixtures/README.md) · [M4 persistence review](../md/features/001_initial_implementation/reviews/m4-review.md).

## Version and coordinate space

- `format` is the literal string `"big-rig"`.
- `version` is an integer and starts at `1`; the current format is `2`.
- **All coordinates are source-SVG viewBox user units, `y` down.** Screen pixels, zoom, pan,
  selection, and other editor state are never serialized.
- The schema carries **no defaults**. A valid document must state its solver options
  (`maxIterations`, `tolerance`, `weights`); `influenceRadius` and `influence` may be omitted and
  resolve to `"auto"` and `"layer"`. There is one solver (ARAP); loading never substitutes a
  different deformation model.
- The stored mesh is authoritative. Loading reuses it verbatim and never regenerates it.

## Field table

### Top level

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `format` | string | yes | Must be `"big-rig"`. |
| `version` | integer | yes | Must be `2` for this build. v1 documents are migrated before validation. |
| `source` | object | yes | Source identity; see below. |
| `mesh` | object | yes | Rest mesh; see below. |
| `pins` | array | yes | May be empty; see below. |
| `solver` | object | yes | Solver options; see below. |
| `groups` | array | no | Named pin groups; omitted when empty; see below. |
| `poses` | array | no | Named poses; see below. |
| `meta` | object | yes | Creation/application metadata. |

### `source`

| Field | Type | Rules |
| --- | --- | --- |
| `fileName` | string | Non-empty; the imported source file name. |
| `sha256` | string | Exactly 64 lowercase hexadecimal characters; SHA-256 of the canonical sanitized source. |
| `viewBox` | `[x, y, width, height]` | Finite numbers; `width` and `height` must be positive. |
| `embeddedSvg` | string \| null | `null` for paired files; when present, the canonical sanitized SVG text. |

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
| `generator.options.maxComponents` | integer | Optional, positive. Added after the original plan as a safety limit. |
| `generator.options.cage` | `"ink"` \| `"outer"` | Optional. New rigs record `"outer"`; a rig without the field resolves to `"ink"` on load so old rigs rebuild with their original cage. |
| `vertices` | array of `[x, y]` | Finite coordinates. |
| `triangles` | array of `[i, j, k]` | Non-negative integer vertex indices; each triangle must use distinct in-range vertices and pass mesh validation. |

The generator options are **provenance**, not a regeneration recipe. The mesh itself is what a
load uses. Fresh sessions resolve omitted density fields (`dilation`, `simplifyTolerance`,
`targetEdgeLength`) from the document's viewBox scale and raster resolution, and
`generator.options` records those resolved numeric values; nothing auto-derived is serialized as a
flag. Loading reuses the stored mesh and never re-runs calibration or the vertex guard.
`MESH_GENERATOR_VERSION` is `2` and the schema is unchanged; `cage` remains additive and optional in the v2 rig format. The committed example rig deliberately stores `cage: "ink"` and
`targetEdgeLength: 1.0` as the old-rig compatibility proof.

### `pins[]`

| Field | Type | Rules |
| --- | --- | --- |
| `id` | string | Non-empty and unique within the rig. Stable IDs such as `pin-1`; the reference used by poses, mesh vertices, history, and editor selectors. |
| `name` | string | Unique within the rig; trimmed, non-empty, exact and case-sensitive. The programmatic address used by name-based APIs. |
| `rest` | `[x, y]` | Finite; immutable reference position. |
| `position` | `[x, y]` | Finite; current target position. |
| `fixed` | boolean | Fixed pins are constrained to `rest`. |
| `strength` | number | Finite, between `0` and `1` inclusive; `1` is a hard constraint. |
| `meshVertex` | integer | `>= 0` and less than `mesh.vertices.length`. |

### `solver`

| Field | Type | Rules |
| --- | --- | --- |
| `options.maxIterations` | integer | Positive; default `400`. It is the ARAP local/global iteration cap, and the committed example stores `400`. |
| `options.tolerance` | number | Finite, `> 0`; default `1e-4`. In v2 this is a fraction of the rest-mesh bbox diagonal; the effective viewBox-unit bound is `tolerance × diagonal`. v1 stored the absolute viewBox-unit value and is migrated to the equivalent relative value. |
| `options.weights` | `"uniform"` | Only uniform weights are supported; default `"uniform"`. |
| `options.influenceRadius` | `"auto"` \| number | Optional; default `"auto"`, which resolves per mesh to `4 × generator.options.targetEdgeLength` (12 units with the 3.0-unit outer target-edge floor, 4 with the 1.0-unit ink floor, and scale-derived for calibrated large documents). An explicit value is a finite, positive length in viewBox units. It applies to the ARAP local mode only; whole-layer ARAP ignores it (the resolved value is diagnostics). |
| `options.influence` | `"local"` \| `"layer"` | Optional; default `"layer"`. `"layer"` solves the whole layer mesh globally with no region freeze (Photopea-style) and is what the committed example stores. `"local"` is the opt-in mode that applies the ARAP radius/band region and freezes the rest of the mesh. |

`big-rig` v2 stores exactly one deformation solver, ARAP, so there is no solver-selection field:
the rig records the ARAP options only. Loading keeps stored option values as-is — an old rig
without `influenceRadius` loads as `"auto"`, an old rig without `influence` loads as the
whole-layer default `"layer"` — and the v1→v2 migration only reinterprets `tolerance`.

**Reading older files.** Documents written before this build may still carry `solver.type`,
`solver.options.fallback`, and `solver.options.inversionPolicy` (including `type: "mls"`). They
load normally: the Zod schema is non-strict, so those unknown keys are accepted and stripped and
the rig then solves as ARAP with the stored options resolved against the ARAP defaults. Unknown
keys are stripped without a warning; the only explicit versioned migration is v1→v2, which
divides the stored absolute tolerance by the stored mesh bbox diagonal. A rig written that way re-solves to a
different pose than MLS produced, because MLS no longer exists.

### `poses[]` (optional)

| Field | Type | Rules |
| --- | --- | --- |
| `id` | string | Non-empty and unique within the rig. |
| `name` | string | Human-readable label. |
| `positions` | object | Maps pin ID → `[x, y]`. Every key must reference an existing pin. |

Named poses are supported by the format but have **no editor UI**. Serialization drops
stale entries for deleted pins; loading rejects unknown pose pin IDs and duplicate pose IDs.

### `groups[]` (optional)

| Field | Type | Rules |
| --- | --- | --- |
| `id` | string | Non-empty and unique within the rig. Stable IDs such as `group-1`; serialized for reference. |
| `name` | string | Unique within the rig; trimmed, non-empty, exact and case-sensitive. The programmatic address used by group APIs. |
| `pinIds` | array of string | Member pins by stable pin ID, in membership order. Each ID must reference an existing pin and appear at most once in the group. |

Groups are many-to-many with pins: one pin may belong to several groups, and a group may be
empty. Pin and group names are separate namespaces, so a pin and a group may share a name.
Renaming a pin does not change membership because serialized groups store pin IDs. The
committed fixture contains:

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
| `appVersion` | string | Non-empty; the core/app version that wrote the rig. |

## Example

This minimal illustrative document is valid v2 (a single triangle and one fixed pin). It is
not the real fixture; the included example has 1,377 vertices / 2,154 triangles and six pins.

```json
{
  "format": "big-rig",
  "version": 2,
  "source": {
    "fileName": "example.svg",
    "sha256": "0000000000000000000000000000000000000000000000000000000000000000",
    "viewBox": [0, 0, 10, 10],
    "embeddedSvg": null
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
    "vertices": [
      [0, 0],
      [10, 0],
      [0, 10]
    ],
    "triangles": [
      [0, 1, 2]
    ]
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
  },
  "poses": [
    {
      "id": "pose-1",
      "name": "Rest",
      "positions": {
        "pin-1": [0, 0]
      }
    }
  ],
  "meta": {
    "createdAt": "2026-10-20T00:00:00.000Z",
    "appVersion": "0.1.0"
  }
}
```

The all-zero `sha256` above is illustrative; a real rig must record the actual hash of its
canonical source (a zero hash would warn or fail a strict load).

The real example is
[`fixtures/ink-gesture.rig.json`](../fixtures/ink-gesture.rig.json), paired with
[`fixtures/ink-gesture.svg`](../fixtures/ink-gesture.svg). Its source SHA-256 is
`68e26c4aef0382cfa66215069b18f3907c8bce9509cc8f3c129a64ae85776954`.

## Source hash and canonical source

- The **canonical source** is the core sanitizer's serialized output (`parsed.svgText`), not the
  raw input and not the browser DOMPurify output.
- `source.sha256` is the SHA-256 of that canonical UTF-8 text, computed through
  `hashCanonicalSource`/`sha256Hex` using `TextEncoder` and Web Crypto (the same path in Node
  and browsers).
- `serializeRig` always recomputes the hash. With `embedSource: true` it stores the same
  canonical string in `source.embeddedSvg`.
- `loadRig` sanitizes any supplied SVG before hashing, so arbitrary formatting differences that
  the sanitizer normalizes do not create a false mismatch — but a sanitizer change that rewrites
  canonical output will make older rigs report a mismatch.
- The editor imports by computing the hash from the canonical source and shows a short prefix in
  the **Details** popover.

## Paired vs embedded source

| Mode | `source.embeddedSvg` | How to load |
| --- | --- | --- |
| **Paired** (default) | `null` | Supply the rig JSON plus the source SVG to `loadRig({ svg, rig })`, or select both files in the editor. |
| **Embedded** | Canonical sanitized SVG | Supply only the rig JSON (`loadRig({ rig })`); the embedded source is used. |

If neither a paired `svg` nor `embeddedSvg` is present, loading fails with code
`missing-source` and a message explaining how to re-pair or re-save.

The editor's **Save Rig** writes `<source-base>.rig.json` pretty-printed with two spaces and a
final newline. **Embed source** controls the mode; paired is the default. Saving does not add an
undo entry. Loading restores mesh, pins, positions, solver settings, groups, and poses, resets
editor history/selection/viewport, and marks the document clean.

## Validation and migration

### Loading pipeline

`loadRig({ svg?, rig, allowSourceMismatch? })`:

1. Accepts a parsed object or JSON text and normalizes pin/group names before schema
   validation: names are trimmed, blanks become deterministic `Pin N`/`Group N` names, and
   duplicates get ` 2`, ` 3`, … suffixes in document order. Pin and group namespaces are
   normalized independently.
2. Checks the `format`/`version` envelope. Unknown formats, non-integer versions, versions
   below 1, and newer-than-supported versions fail with explicit `RigError` /
   `RigVersionError` codes.
3. Applies registered ascending migration steps (v1→v2 reinterprets the solver tolerance), then validates the document
   against the Zod schema, including cross-field reference checks: duplicate pin IDs and
   duplicate pin names, duplicate group IDs and duplicate group names, unknown or duplicate
   group members, out-of-range triangle or pin `meshVertex` indices, and stale pose pin
   references.
4. Validates the stored mesh with `validateRigMesh`: finite vertices, integer distinct in-range
   triangle indices, positive orientation, and no duplicate vertices/triangles. It never
   regenerates or repairs a mesh.
5. Rejects non-finite/NaN coordinates (including JSON values such as `1e999`) and invalid
   solver options.
6. Sanitizes the paired or embedded source, hashes it, and compares it with
   `source.sha256`. A mismatch:
   - with `allowSourceMismatch` omitted or `true`: loads with `rig-source-mismatch` warning;
   - with `allowSourceMismatch: false`: throws `RigSourceMismatchError`
     (`source-hash-mismatch`).
   A viewBox disagreement adds `rig-viewbox-mismatch`.
7. Reuses the stored mesh verbatim, restores pins/positions/solver/groups/poses, re-derives
   mesh diagnostics (bounds and triangle-connectivity component count), and returns a session.
   If normalization changed any name, the session carries one `rig-names-disambiguated` warning.
   A v2 rig without `groups` loads with an empty group list; there is no version bump or
   migration entry for the additive field.

Stable error codes include `invalid-json`, `unknown-format`, `unsupported-version`,
`invalid-schema`, `invalid-mesh`, `invalid-pins`, `missing-source`,
`source-hash-mismatch`, and `serialization-failed`. Validation errors carry readable
`field.path: message` issues.

Invalid documents never replace the editor's live artwork/pins/pose: the editor leaves the
current document, dirty state, and warnings unchanged and shows an error banner. A paired hash
mismatch is preflighted with `allowSourceMismatch: false`; the editor shows both hashes and
applies nothing until the user confirms.

### Serialization

`serializeRig(session, options?)` validates the session state before writing, so it never emits
a document the loader would reject. Options:

| Option | Meaning |
| --- | --- |
| `embedSource` | `false` (default) for paired files; `true` stores the canonical sanitized SVG. |
| `fileName` | Overrides the recorded source file name (required if the session has none). |
| `viewBox` | Overrides the recorded viewBox (needed for a derived working space). |
| `createdAt` | ISO timestamp; defaults to the current time. Pin it for byte-deterministic output. |
| `appVersion` | Recorded app version; defaults to the core package version. |

Groups are written only when the session has at least one, in session order with each
group's `pinIds` in membership order. The serializer validates names and references before
writing and never emits a document the loader rejects.

Serialization is deterministic for identical state plus a fixed `createdAt`; a different
timestamp changes only `meta.createdAt`.

## Public API example

### Core

```ts
import { loadRig } from '@big-rig/core';

const session = await loadRig({
  svg: sourceSvg,          // omit for an embedded-only rig
  rig: rigText,            // JSON text or a parsed RigDocument
  allowSourceMismatch: false,
});

// Pin coordinates are viewBox user units, y down.
session.setPinPosition('pin-3', 61.5, 7.5);
session.setPins({ 'pin-4': [22, 6], 'pin-5': [28.5, 60] });
session.resetPose();       // every pin back to rest; identity export is byte-exact

session.pinByName('Right Hand');
session.pinsInGroup('Hands');
session.translateGroup('Hands', dx, dy);
session.createGroup('Hands', ['Right Hand', 'Left Hand']);

session.solve();           // cache/return the deformation field
const svg = session.exportSVG(); // genuine vector SVG; identity pose returns the source

const rig = await session.serializeRig({
  embedSource: false,
  fileName: 'ink-gesture.svg',
  createdAt: '2026-10-20T00:00:00.000Z',
});
```

Names are exact addresses: `pinByName` and `getGroup` return `undefined` for an unknown name,
while `pinsInGroup`, `renameGroup`, and `deleteGroup` throw for an unknown group.
`translateGroup` is rest-relative (`rest + (dx, dy)`) and skips fixed pins, so repeated calls
do not accumulate. It moves ordinary pins through the same bulk path as `setPins`.

Other session methods include `addPin`, `addPinAtCurrent`, `updatePin`, `setPinFixed`,
`deletePin`, `setSolverOptions`, `rebuildMesh`, `snapshot`, and `restore`. `setPinPosition`
throws for an unknown ID; `setPins` warns (`pin-not-found`) and ignores unknown entries. Fixed
pins ignore movement and add a `pin-fixed` warning.

### Runtime example

See [`apps/simple-animation/README.md`](../apps/simple-animation/README.md) for a minimal
runtime consumer of the core session and exporter.

## Versioning policy

- `version` is an integer. `2` is the current version; `SUPPORTED_RIG_VERSIONS` is `[1, 2]`
  because v1 documents are migrated on load.
- **Breaking changes require a version bump and a migration step.** Add exactly one ascending
  `RIG_MIGRATION_STEPS` entry per bump (`from → from + 1`) that upgrades only the fields it
  owns; `migrateRig` chains steps until the current version.
- A reader must **never** silently apply an older interpretation to newer data. Newer,
  non-integer, or missing versions and unknown formats fail with actionable errors that tell the
  user to upgrade the reader or re-save.
- **One accepted exception, documented above:** the removal of `solver.type`,
  `solver.options.fallback`, and `solver.options.inversionPolicy` needed no bump because readers
  strip those keys instead of misreading them; the current reader cannot write them.
- Additive optional fields may stay within the current version only if existing readers still accept them
  (for example `generator.options.maxComponents`, `generator.options.cage`,
  `solver.options.influence`, and top-level `groups`, all added after the original plan). Anything
  an older reader would reject needs a version bump. `groups` is additive in v2 and needs no
  migration; an older reader that ignores it still validates the rest of the document, while a
  rig without `groups` loads with an empty group list. Missing `cage` defaults to `"ink"` when a
  rig mesh is rebuilt and missing `influence` resolves to `"layer"`; the stored mesh itself is
  always authoritative.
- Format/version envelope checks happen before schema validation so an incompatible file
  produces a clear version/format error rather than a field-level one.
- Persisted warning lists and derived mesh statistics are intentionally not serialized; they are
  diagnostics, not portable rig state.
- `meta.createdAt` is the only intentionally nondeterministic field; tests/callers pin it when
  byte comparison matters.
