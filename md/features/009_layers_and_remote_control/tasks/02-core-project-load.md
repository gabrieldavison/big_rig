# 02 — `createRigProject` and `loadProject` with per-layer sessions

Batch A · Depends on: 01 · Blocks: 03, 05, 07.

**Status:** Not started.

## Goal

Add the core project container and loader: a `big-rig` v3 document becomes an in-memory
`RigProject` with one independent `RigSession` per layer, using each layer's **stored** mesh and
emitting per-layer load warnings. After this task, loading no longer concerns itself with paired
SVGs, migrations, or a single artwork.

---

## Read first

- [../plan.md](../plan.md) §3.1–§3.3, §4.
- [../investigation.md](../investigation.md) §3.2–§3.4, §3.9.
- [entry.md](entry.md) decisions D1–D5 and the amendment A-1 (`ProjectLayer` carries `fileName`
  and `viewBox`).
- `packages/core/src/rig/load.ts` (whole file: `LoadRigOptions`, `meshFromRig`, `pinsFromRig`,
  `groupsFromRig`, `posesFromRig`, `countMeshComponents`, `viewBoxMismatch`, `loadRig`).
- `packages/core/src/rig/names.ts` (`normalizeRigNames`).
- `packages/core/src/rig/errors.ts`, `packages/core/src/rig/index.ts`.
- `packages/core/src/session/session.ts` (`createSessionFromParsed`, `SessionInitOptions`,
  `SourceMetadata`).
- `packages/core/src/svg/document.ts` (`parseSvg`, `ParsedSvg`).

---

## Confirmed context

- `loadRig` currently normalizes names, migrates, parses the embedded or paired SVG, hashes it,
  warns on mismatch/viewBox, and calls `createSessionFromParsed` with the stored mesh.
- `meshFromRig` builds `MeshData` from the stored vertices/triangles plus derived bounds and a
  connectivity component count; `validateRigMesh` exists but is called only from the deleted
  migration step.
- `normalizeRigNames` operates on an untyped `{pins, groups}` shape and is idempotent.
- `createSessionFromParsed` accepts `{source, mesh, meshSource, pins, solver, poses, groups,
  warnings}` and never regenerates a supplied mesh.
- `session.source` is `SourceMetadata` with a nullable `embeddedSvg` and a tuple `viewBox`; the
  session’s `parsed` is the sanitized source.

---

## Contract

### 1. New module `packages/core/src/rig/project.ts`

```ts
export interface ProjectLayer {
  readonly id: string;
  readonly name: string;
  readonly visible: boolean;
  readonly placement: RigPlacement;
  /** Layer file name used when serializing (the imported SVG name). */
  readonly fileName: string;
  /** Working coordinate space for this layer (the editor's resolved viewBox). */
  readonly viewBox: ViewBox;
  readonly session: RigSession;
}

export interface RigProject {
  readonly artboard: ViewBox;
  readonly layers: readonly ProjectLayer[];
  layerById(id: string): ProjectLayer | undefined;
  layerByName(name: string): ProjectLayer | undefined;
}

export interface CreateRigProjectInput {
  artboard: ViewBox;
  layers: readonly ProjectLayer[];
}

export function createRigProject(input: CreateRigProjectInput): RigProject;
```

`createRigProject`:

- Validates `artboard` (finite `x`/`y`, positive finite `width`/`height`); converts the `ViewBox`
  object into the project container.
- Requires at least one layer; unique non-empty `id`; unique `name` after trimming; non-empty
  `name`; finite placement `x`/`y`; `placement.scale > 0`; non-empty `fileName`; valid `viewBox`.
- Throws `RigValidationError('invalid-schema', …)` with readable issues on failure.
- Returns an object whose lookups are case-sensitive and O(1)-ish (Map-backed); `layers` preserves
  input order and is a fresh array. The returned project is not mutated by core.

`loadProject` (in `load.ts`):

```ts
export interface LoadProjectOptions {
  /** Parsed v3 document, JSON text, or a plain object. */
  rig: unknown;
}

export async function loadProject(options: LoadProjectOptions): Promise<RigProject>;
```

Steps, in order:

1. Normalize JSON text to an object (`RigError('invalid-json', …)` with the parse reason).
2. Envelope/version check (task 01) before schema validation.
3. Parse/validate the v3 document.
4. For each layer, in order:
   a. `normalizeRigLayerNames(layer)`; collect `changes` into a `rig-names-disambiguated`
      warning for that layer if any.
   b. `validateRigMesh(layer.mesh)`; a failure is a `RigValidationError('invalid-mesh', …)` whose
      message names the layer id and name.
   c. `parseSvg(layer.source.embeddedSvg)`; wrap failures with the layer id/name.
   d. Recompute `hashCanonicalSource(parsed.svgText)`; if it differs from `layer.source.sha256`,
      append a `rig-source-hash-mismatch` warning to that layer.
   e. Compare `layer.source.viewBox` with `parsed.viewBox`; on mismatch append the existing
      `rig-viewbox-mismatch` warning (reuse `viewBoxMismatch`, adapted to a layer).
   f. Build the session with `createSessionFromParsed(parsed, { source: { fileName, sha256,
      viewBox: [x,y,w,h], embeddedSvg }, mesh: meshFromRig(layer.mesh), pins, solver, poses,
      groups, warnings })`.
5. Return `createRigProject({artboard, layers})` using `layer.source.viewBox` for each
   `ProjectLayer.viewBox` and `layer.source.fileName` for `fileName`.

Warning constants:

- Keep `RIG_VIEWBOX_MISMATCH_WARNING_CODE = 'rig-viewbox-mismatch'`.
- Replace `RIG_SOURCE_MISMATCH_WARNING_CODE` with
  `RIG_SOURCE_HASH_MISMATCH_WARNING_CODE = 'rig-source-hash-mismatch'` and message:
  `The embedded SVG for layer "<name>" does not match the recorded SHA-256; pin positions may not fit this artwork.`
- Name-warning message: `Renamed duplicate or empty pin/group names in layer "<name>": …`.

`loadProject` never regenerates a mesh, never reads a paired SVG, never accepts
`allowSourceMismatch`, and never returns warnings outside a layer’s session.

### 2. `names.ts` helper

Add:

```ts
export interface NormalizeRigLayerNamesResult {
  readonly layer: unknown;
  readonly changes: readonly RigNameChange[];
}

export function normalizeRigLayerNames(layer: unknown): NormalizeRigLayerNamesResult;
```

It delegates to the existing normalization logic for `pins` and `groups` and returns a layer
object with the same other fields. Do not change `normalizeRigNames` behaviour.

### 3. Removals and barrels

- Delete `loadRig`, `LoadRigOptions`, and the single-document load helpers from `load.ts`; keep the
  per-layer conversion helpers (`meshFromRig`, `pinsFromRig`, `groupsFromRig`, `posesFromRig`,
  `countMeshComponents`, `viewBoxMismatch`) as module-private or exported internal helpers.
- Remove the `RigSourceMismatchError` import/use.
- Export `project.ts` from `rig/index.ts`.
- `loadProject` must be async (hashing) and must not mutate its input object or the parsed
  document used by other layers.

---

## Tests (this task)

Create `packages/core/test/rig/project-load.test.ts` with at least:

1. A two-layer v3 document loads with two sessions; layer order, names, ids, visibility, and
   placement are preserved.
2. Each layer’s pins, groups, poses, solver options, mesh vertices, and mesh triangles equal the
   stored values; the two sessions are independent (editing one layer’s pin does not change the
   other’s snapshot).
3. A layer with a hand-authored 4-vertex mesh loads exactly that mesh (no regeneration, no
   `mesh-auto-coarsened` warning).
4. A tampered `source.sha256` loads with code `rig-source-hash-mismatch` on that layer only.
5. A layer whose `source.viewBox` differs from the embedded SVG’s viewBox loads with
   `rig-viewbox-mismatch`.
6. Duplicate/blank pin names in one layer are normalized and produce
   `rig-names-disambiguated` naming the layer; the other layer is untouched.
7. A second-layer pin with `meshVertex` out of range yields `invalid-mesh` naming that layer.
8. A layer whose embedded SVG is malformed yields an error naming that layer.
9. `version: 2` and `version: 4` raise `RigVersionError`; `layers: []` is rejected by the schema.
10. `createRigProject` rejects empty layers, duplicate ids, duplicate/blank names, `scale <= 0`,
    non-finite placement, empty `fileName`, and an invalid viewBox, with actionable messages.
11. `layerById`/`layerByName` return the right layer and `undefined` for unknown values; names are
    case-sensitive.
12. Loading does not mutate the input object (deep-equal before/after, ignoring nothing).

Existing `packages/core/test/rig/*` files remain owned by task 05; do not rewrite them here.

---

## Validation

```bash
npx tsc --project packages/core/tsconfig.json --noEmit 2>&1 | grep -v '^packages/core/test/'
npx vitest run packages/core/test/rig/project-load.test.ts
npx vitest run packages/core/test/rig/schema-v3.test.ts
```

- No type errors under `packages/core/src/`.
- Both named tests pass.
- `rg -n "loadRig|RigSourceMismatchError|migrateRig" packages/core/src` returns nothing.

---

## Stop conditions

- The stored mesh cannot be reused without regenerating any derived data the sessions need
  (for example the solver requires stats not derivable here). Report the exact missing field.
- A layer’s working viewBox cannot be determined from the document without guessing.
- Name normalization cannot be applied per layer without changing `normalizeRigNames` semantics.

## Do not

- Implement serialization or export.
- Read or reuse file-system state other than the supplied document.
- Add defaults for missing v3 fields, compatibility reading for v2, or paired-source options.
- Change mesh generation, the solver, or `ParsedSvg`.

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[03](03-core-project-serialize.md).
