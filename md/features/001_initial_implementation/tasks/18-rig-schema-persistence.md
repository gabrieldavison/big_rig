# 18 — Rig schema, validation, serialization, migration

Batch D (M4) · Depends on: 08, 09, 16, 17 · Blocks: 19, 20, 21.

## Goal

Make the rig portable: a versioned `big-rig` JSON document with runtime validation, source
hashing, optional embedded source, serialization from a session, loading back into a session,
and a migration hook. Coordinates remain source viewBox units.

## Read first

- [../plan.md](../plan.md) §6 (rig format), §3.2 (coordinate constraints), §9 (security),
  §14.6 (named-pose open point).
- [../investigation.md](../investigation.md) §7 (assumptions), §8 (portability/drift risk).
- Tasks 08 (types/pins/mesh), 09 (solver options), 16 (export object).

## Contract

Create `packages/core/src/rig/schema.ts`, `serialize.ts`, `load.ts`, and `migrate.ts`.

1. Schema:
   - Use Zod (or an equivalent runtime validator) and infer TypeScript types from it.
   - `format: "big-rig"`, `version: 1`.
   - `source`: `{ fileName, sha256, viewBox, embeddedSvg: string | null }`.
   - `mesh`: `{ generator: { name, version, options }, vertices, triangles }`.
   - `pins`: `[{ id, name, rest: [x,y], position: [x,y], fixed, strength, meshVertex }]`.
   - `solver`: `{ type: "arap" | "mls", options: { maxIterations, tolerance, weights,
     fallback, inversionPolicy } }`.
   - `poses`: optional `[{ id, name, positions: Record<pinId, [x,y]> }]`.
   - `meta`: `{ createdAt, appVersion }`.
   - Reject non-finite coordinates, unknown formats, unsupported versions, out-of-range
     indices, duplicate pin IDs, and pin `meshVertex` values that do not exist.
2. Hashing:
   - Define the **canonical source** as the sanitized SVG string produced by the core
     sanitizer (task 03). The editor must use that same string for geometry/parsing, and the
     runtime must sanitize a provided SVG the same way before hashing.
   - Compute SHA-256 of the canonical source UTF-8 text using Web Crypto
     (`crypto.subtle.digest`) behind a small async helper. Works in browsers and Node.
   - Embedded source stores the canonical string; the hash is computed from it. Do not hash
     a DOMPurify-modified string or the original pre-sanitization text.
3. Serialization:
   - `serializeRig(session, options?: { embedSource?: boolean }): Promise<RigDocument>`.
   - Paired files by default (`embeddedSvg: null`); `embedSource` stores the sanitized source
     text.
   - Serialize mesh/pins/options deterministically.
4. Loading:
   - `loadRig({ svg?, rig, allowSourceMismatch? }): Promise<RigSession>`.
   - If `embeddedSvg` exists and `svg` is absent, use it.
   - Validate the schema, hash, mesh indices, and pin vertices.
   - Hash mismatch is a warning by default and an error unless `allowSourceMismatch`; never
     silently apply a rig to visibly different artwork.
   - Restore mesh, pins, positions, solver options, and optional poses.
5. Migration:
   - `migrateRig(raw): RigDocument` with explicit version steps; v1 is the current target.
   - Unknown/newer versions fail with a clear error.
6. Export the public API from the core index.

## Validation

Add tests under `packages/core/test/rig/`:

- serialize/load round-trip preserves mesh, pins, positions, solver options, and poses;
- embedded source loads without a separate SVG;
- paired source loads with an SVG;
- hash mismatch warns or errors according to the option;
- invalid schema, duplicate IDs, non-finite coordinates, out-of-range triangles, and missing
  pin vertices are rejected with readable errors;
- migration hook handles the current version and rejects unsupported versions;
- deterministic serialization for identical state;
- loading a rig restores a solved pose exactly.

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/rig
```

## Acceptance criteria

- A versioned rig can be saved and loaded without the editor.
- Source identity is checked via hash.
- Invalid input fails safely and clearly.
- The schema is the single source of truth for the serialized shape.
- No editor save/load UI or runtime example is introduced.

## Out of scope / do not change

- Do not implement editor save/load UI (task 19).
- Do not implement the runtime example (task 22).
- Do not change pin/solver/export semantics to fit serialization; report instead.
- Do not expose named-pose UI unless task 19 explicitly resolves it.
- Do not edit the fixture or planning artifacts.

## Stop conditions

- The stored mesh cannot be validated/reused safely → stop and report; do not regenerate the
  mesh silently during load.
- Hash/source mismatch semantics are ambiguous → report and choose the documented
  `allowSourceMismatch` behavior; do not silently ignore.
- Zod (or the chosen validator) imposes a bundle/runtime constraint that conflicts with the
  core contract → report before changing the validator.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the exact schema surface, hash target, migration behavior,
and any validation relaxations.
