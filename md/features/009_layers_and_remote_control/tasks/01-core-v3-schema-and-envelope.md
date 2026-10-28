# 01 — Core v3 project schema, validation, and version policy

Batch A · Depends on: 00 · Blocks: 02–05.

**Status:** Not started.

## Goal

Replace the v2 single-artwork rig document schema with the `big-rig` v3 project schema
(artboard + ordered layers, embedded sources), add layer-level cross-reference validation, and
remove the v1/v2 migration path. After this task the schema, types, and error envelope are final;
loading, serialization, and export land in tasks 02–04.

---

## Read first

- [../plan.md](../plan.md) §3.1, §3.2, §3.7, §4.
- [../investigation.md](../investigation.md) §3.3, §3.12.
- [entry.md](entry.md) decisions D1–D5, D15.
- `packages/core/src/rig/schema.ts` (whole file; note `rigDocumentShapeSchema`, `checkReferences`,
  `parseRigDocument`, `validateRigMesh`, `formatRigIssues`).
- `packages/core/src/rig/migrate.ts` (being deleted), `rig/errors.ts`, `rig/index.ts`,
  `packages/core/src/index.ts`.
- `packages/core/src/svg/units.ts` (`ViewBox`), `rig/types.ts`.

---

## Confirmed context

- v2 is `{format:'big-rig', version:2, source, mesh, pins[], solver, groups?, poses?, meta}`
  (`schema.ts`), with cross-reference checks in `checkReferences` and the envelope/migration in
  `migrate.ts`.
- `RigSourceMismatchError` exists only for the paired-source confirmation flow and is raised only
  by `loadRig`.
- `rigDocumentShapeSchema` is not exported; `rigDocumentSchema` (superRefine) and
  `parseRigDocument` are.
- `supportsRigMesh`-style validation lives in `validateRigMesh` and is currently called only from
  `migrate.ts`; the new loader will own it (task 02).
- Tests that construct or load v2 documents are owned by task 05. `packages/core/test/rig/
  migrate.test.ts` must be deleted here because its imports disappear.

---

## Contract

### 1. Schema shape (`packages/core/src/rig/schema.ts`)

```ts
export const RIG_FORMAT = 'big-rig';
export const RIG_VERSION = 3;
export const SUPPORTED_RIG_VERSIONS: readonly number[] = Object.freeze([RIG_VERSION]);

export const rigPlacementSchema = z.object({
  x: finiteNumber,
  y: finiteNumber,
  scale: positiveFiniteNumber,
});

export const rigArtboardSchema = z.object({ viewBox: rigViewBoxSchema });

export const rigSourceSchema = z.object({
  fileName: z.string().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  viewBox: rigViewBoxSchema,
  embeddedSvg: z.string().min(1),      // v3: always embedded
});

export const rigLayerSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  visible: z.boolean(),
  placement: rigPlacementSchema,
  source: rigSourceSchema,
  mesh: rigMeshSchema,
  pins: z.array(rigPinSchema),
  solver: rigSolverSchema,
  groups: z.array(rigGroupSchema).optional(),
  poses: z.array(rigPoseSchema).optional(),
});

export const rigDocumentShapeSchema = z.object({
  format: z.literal(RIG_FORMAT),
  version: z.literal(RIG_VERSION),
  artboard: rigArtboardSchema,
  layers: z.array(rigLayerSchema).min(1),
  meta: rigMetaSchema,
});
```

Exported types: `RigDocument` (inferred from `rigDocumentShapeSchema`), `RigLayerDocument`,
`RigPlacement`, `RigArtboard`, plus the existing `RigSource`, `RigMesh`, `RigMeshGenerator`,
`RigPin`, `RigGroup`, `RigSolver`, `RigPose`, `RigMeta`.

`RigSource.embeddedSvg` becomes `string` (not `string | null`). Do **not** change
`SourceMetadata` in `rig/types.ts`; the in-memory field stays nullable.

### 2. Validation (`rigDocumentSchema.superRefine`)

Layer-level checks, with issue paths rooted at `['layers', index, ...]`:

- `id` unique across layers and non-empty after trimming (the schema only enforces length).
- `name` unique across layers after trimming; reject names that are empty after trimming.
- `placement.scale` is already `> 0`; no additional check.
- Each layer runs the existing `checkReferences` logic (mesh triangle indices, pin id/name
  uniqueness, pin `meshVertex` range, group id/name/membership, pose ids/positions) against that
  layer’s own mesh/pins, with paths prefixed by `['layers', index, ...]`.
- `checkReferences` must not be called with project-level fields.

Keep `parseRigDocument` as the validator, with messages naming the project:
`Invalid big-rig v3 project: <issues>`.

### 3. Version envelope

Delete `rig/migrate.ts` and remove its exports from `rig/index.ts` (`migrateRig`,
`RigMigrationStep`, `RIG_MIGRATION_STEPS`). Add a small envelope check in
`parseRigDocument`/`loadProject` terms:

- non-object input or missing `format` → `RigError('invalid-json' | 'unknown-format', …)` with an
  actionable message;
- `format !== 'big-rig'` → `RigError('unknown-format', 'Unsupported rig format "<x>"…')`;
- `version` non-integer or missing → `RigVersionError(version, 'A big-rig version must be an
  integer. This build reads big-rig v3; re-save the file with the current editor.', 3)`;
- `version !== 3` → `RigVersionError` with:
  `big_rig reads big-rig v3 only; this file is version <v>. Re-save it with the current editor.`;
- `SUPPORTED_RIG_VERSIONS` must equal `[3]` and `RIG_VERSION` must be `3`.

Place the envelope check in a function that both `parseRigDocument` (via `loadProject` in task 02)
and tests can call, for example `assertRigEnvelope(value: unknown): Record<string, unknown>`.
`parseRigDocument` itself may keep validating an already-normalized object; document which layer
owns the envelope.

### 4. Errors

- Remove `RigSourceMismatchError` from `rig/errors.ts` and its export.
- Keep `RigErrorCode` values; `'source-hash-mismatch'` stays for a future explicit error if needed.
- Keep `RigValidationError`, `RigVersionError`, `RigSerializationError`.
- Update `rig/types.ts`’s file comment (“v1 shape lives in schema.ts”) to v3.

### 5. Barrels

`rig/index.ts` exports `types`, `errors`, `hash`, `schema`, `names`, `serialize`, `load`.
`packages/core/src/index.ts` is unchanged. No `export *` additions outside these modules.

---

## Tests (this task)

Create `packages/core/test/rig/schema-v3.test.ts` with at least:

1. A minimal valid one-layer project and a valid two-layer project parse successfully.
2. `layers: []` is rejected with a path/message that names `layers`.
3. Duplicate layer `id`, duplicate layer `name`, and whitespace-only layer `name` are rejected with
   `layers.<i>.<field>` paths.
4. `placement.scale: 0` and `-1` are rejected; non-finite `x`/`y` are rejected.
5. Missing, empty, or `null` `embeddedSvg` is rejected.
6. A pin `meshVertex` out of range in the **second** layer reports a path under
   `layers.1.pins…`.
7. A group in layer 0 referencing a pin in layer 1 is rejected (paths are layer-scoped).
8. An empty layer `pins`/`groups`/`poses` is valid.
9. Version `1`, `2`, `4`, `1.5`, `'3'`, and a missing `version` each raise `RigVersionError` (or
   `RigError('invalid-json')` for the malformed cases) with a message mentioning v3.
10. `format: 'json-puppet'` raises `unknown-format`.
11. `SUPPORTED_RIG_VERSIONS` is `[3]` and `RIG_VERSION` is `3`.

Delete `packages/core/test/rig/migrate.test.ts`.

Other `packages/core/test/rig/*` files are expected to fail until task 05; do not edit them here
except for compile-level import removals that are strictly required by the deletions above (for
example an unused `migrateRig` import). Note each such edit in the handoff.

---

## Validation

```bash
npx tsc --project packages/core/tsconfig.json --noEmit 2>&1 | grep -v '^packages/core/test/'
npx vitest run packages/core/test/rig/schema-v3.test.ts
```

- The filtered typecheck output is empty: every error under `packages/core/src/` is fixed.
- The new schema test passes.
- `git status --short` shows only `packages/core/src/rig/*`, the new test, the deleted test, and
  this feature folder.

---

## Stop conditions

- `@xmldom`/Zod behaviour makes a required rule impossible to express with the specified issue
  paths. Report the exact failure; do not relax the rule.
- A caller requires `RigSource.embeddedSvg` to remain nullable after this task (task 02 will
  construct the nullable in-memory source). Report it.
- Removing `RigSourceMismatchError` breaks a non-test consumer not listed in `baseline.md`.

## Do not

- Implement `loadProject`, `serializeProject`, or `exportProjectSVG` here.
- Edit editor/view/example code or fixtures.
- Change mesh/solver option schemas, pin/group/pose field names, or `META` shape.
- Add defaults to the schema.

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[02](02-core-project-load.md).
