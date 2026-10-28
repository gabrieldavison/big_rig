# 03 — `serializeProject`, remove `serializeRig`/`loadRig`

Batch A · Depends on: 01, 02 · Blocks: 05, 06, 07.

**Status:** Not started.

## Goal

Serialize a `RigProject` back to a deterministic `big-rig` v3 document with every layer’s source
embedded, and remove the single-document serialization API (`serializeRig`,
`RigSession.serializeRig`) along with the remaining `loadRig` surface. After this task the core
persistence API is project-only.

---

## Read first

- [../plan.md](../plan.md) §3.1–§3.2, §3.7, §4 (determinism).
- [../investigation.md](../investigation.md) §3.3, §3.12.
- [entry.md](entry.md) decisions D1–D5, D14 and amendment A-1.
- `packages/core/src/rig/serialize.ts` (whole file: `SerializeRigOptions`, `sessionIssues`,
  `serializePoses`, `serializeGroups`, `serializedMesh`, `serializeRig`).
- `packages/core/src/rig/load.ts` (post-task-02 state), `rig/project.ts`, `rig/schema.ts`.
- `packages/core/src/rig/hash.ts` (`canonicalRigSource`, `hashCanonicalSource`).
- `packages/core/src/session/session.ts` (`serializeRig` method at the `RigSession` interface and
  implementation).
- `packages/core/src/version.ts` (`CORE_VERSION`).

---

## Confirmed context

- `serializeRig` currently builds one v2 document, hashes the canonical source, embeds it only
  when `embedSource === true`, and self-validates with `parseRigDocument`.
- `sessionIssues` rejects duplicate pin names, empty names, out-of-range `meshVertex`, non-finite
  coordinates, invalid strengths, dangling group members, and duplicate ids — all now
  layer-scoped.
- `serializePoses` drops poses that reference deleted pins; positions are key-sorted.
- `RigSession.serializeRig()` is a thin wrapper and is no longer needed.
- `meta.createdAt` is the only nondeterministic field; tests pin it.

---

## Contract

### 1. `serializeProject`

```ts
export interface SerializeProjectOptions {
  /** ISO-8601 timestamp; defaults to now. */
  createdAt?: string;
  /** Recorded in `meta.appVersion`; defaults to `CORE_VERSION`. */
  appVersion?: string;
}

export async function serializeProject(
  project: RigProject,
  options?: SerializeProjectOptions,
): Promise<RigDocument>;
```

Rules:

- Emits exactly `{format, version, artboard, layers, meta}` in schema order.
- Every layer source is **always** embedded: `source.embeddedSvg` is the canonical sanitized
  source, and `source.sha256` is recomputed from it (never copied blindly from the session).
- `source.fileName` comes from `ProjectLayer.fileName`; `source.viewBox` comes from
  `ProjectLayer.viewBox` as a 4-tuple. Reject an empty file name or an invalid view box with
  `RigSerializationError('missing-source' | 'serialization-failed', …)` naming the layer.
- `placement`, `visible`, `id`, and `name` are written from `ProjectLayer`; array order is the
  project layer order.
- Mesh, pins, solver, groups, and poses are serialized with the existing per-session helpers,
  scoped per layer.
- `sessionIssues` runs per layer and prefixes every issue with
  `layer "<id>" (<name>)`: …`.
- `serializePoses` drops dangling pin references; `groups`/`poses` are omitted when empty,
  matching v2 behaviour.
- Self-validate the assembled document with `parseRigDocument`; on failure throw
  `RigSerializationError('serialization-failed', detail)`.
- Output is deterministic for a fixed `createdAt` (stable key order, stable arrays, sorted pose
  keys). Two consecutive calls with the same project and timestamp must be byte-identical.

### 2. Removals

- Delete `serializeRig` and `SerializeRigOptions` from `serialize.ts`; export
  `serializeProject`/`SerializeProjectOptions` instead.
- Remove `serializeRig` from the `RigSession` interface and implementation.
- Remove remaining `loadRig`/`LoadRigOptions` exports from `load.ts` if task 02 did not already
  remove them, and drop their exports from `rig/index.ts`.
- Remove stale comments referring to `SerializeRigOptions`/paired mode in `serialize.ts`,
  `load.ts`, `session.ts`, and `rig/types.ts`.

### 3. Shared helpers

- Keep `canonicalRigSource` + `hashCanonicalSource` usage identical to the current serializer.
- `serializedMesh(session.mesh)` now returns `RigLayerDocument['mesh']`.
- Any helper that needs the layer’s file name/viewBox must take them as parameters rather than
  reading `session.source` (the editor’s imported sessions may have null source metadata).

---

## Tests (this task)

Create `packages/core/test/rig/project-serialize.test.ts` with at least:

1. A two-layer project round-trips through `serializeProject` → `loadProject`:
   order, ids, names, visibility, placement, pins (positions/rest/fixed/strength/meshVertex),
   groups, poses, solver options, and exact mesh vertices/triangles are preserved.
2. The output always embeds both sources; `source.embeddedSvg` is non-empty and
   `hashCanonicalSource(embeddedSvg)` equals `source.sha256`.
3. Two calls with the same project and fixed `createdAt` are byte-identical.
4. Changing only `meta.createdAt` changes only that field.
5. An inconsistent session (duplicate pin names, out-of-range `meshVertex`, dangling group
   member) is rejected with the layer id and name in the message.
6. A project layer with an empty `fileName` or an invalid `viewBox` is rejected with a
   layer-specific message.
7. A pose referencing a deleted pin is dropped; a group referencing an existing pin is preserved.
8. Empty `groups`/`poses` arrays are omitted from the JSON shape.
9. `serializeProject` output parses with `parseRigDocument` and the schema accepts it.
10. `RigSession` no longer exposes `serializeRig` (compile-level assertion via a
    `@ts-expect-error`-style check is not required; verify by code search in validation instead).

Existing v2 rig tests are owned by task 05.

---

## Validation

```bash
npx tsc --project packages/core/tsconfig.json --noEmit 2>&1 | grep -v '^packages/core/test/'
npx vitest run packages/core/test/rig/project-serialize.test.ts packages/core/test/rig/project-load.test.ts
rg -n "serializeRig|SerializeRigOptions|loadRig" packages/core/src
```

- No type errors under `packages/core/src/`.
- The two project tests pass.
- The final search returns nothing.

---

## Stop conditions

- A required v3 field has no reliable source in `ProjectLayer`/`RigSession`. Report it; do not add
  a hidden default.
- Deterministic output requires sorting something the plan says to preserve in order (layer order,
  pin order, group membership). Stop and report before sorting.
- The self-validation rejects a document that task 02 can load (schema/loader disagreement).

## Do not

- Regenerate meshes, recompute pins, or re-solve poses during serialization.
- Add backwards-compatible v2 output or an `embedSource` option.
- Touch editor, view, example, or fixture files.
- Change `RIG_FORMAT`, the solver option schema, or `META` fields.

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[04](04-core-project-export.md).
