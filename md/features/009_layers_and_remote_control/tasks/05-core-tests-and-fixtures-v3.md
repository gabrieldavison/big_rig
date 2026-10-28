# 05 — v3 core tests, fixture generator, and regenerated fixtures

Batch B · Depends on: 01–04 · Blocks: 06, 07, 11.

**Status:** Not started.

## Goal

Restore a fully green `@big-rig/core` suite on v3: rewrite the rig tests, extend the fixture
generator to emit v3 projects (including the `simple/` fixtures), regenerate every committed rig
and the posed export, and update the fixture README’s factual tables. This closes the core side of
the breaking window.

---

## Read first

- [../plan.md](../plan.md) §3.1, §3.5, §6.1, §7.
- [../investigation.md](../investigation.md) §3.12.
- [entry.md](entry.md) decisions D1–D6, D14, D19.
- `packages/core/test/rig/` (all files after tasks 01–04).
- `scripts/generate-example-fixtures.mjs`.
- `fixtures/README.md`, `fixtures/ink-gesture.rig.json` (v2 input, read-only reference),
  `fixtures/simple/first.rig.json`, `fixtures/simple/tree.rig.json`.
- `packages/core/test/rig/example-fixtures.test.ts`.
- `packages/core/bench/mesh.bench.ts` (uses `parseSvg`/`generateMesh`, no rig load — confirm).

---

## Confirmed context

- `scripts/generate-example-fixtures.mjs` imports from `packages/core/dist/index.js`, so
  `npm run build --workspace @big-rig/core` must run first.
- It currently writes `fixtures/ink-gesture.rig.json` (paired v2) and
  `fixtures/ink-gesture.posed.svg` (single-document export), with pinned `CREATED_AT` and inline
  pin constants.
- `fixtures/simple/first.rig.json` and `tree.rig.json` were committed as v2 by
  `d3ad9da` and have no generator; they contain pins, groups, and mesh options that the example
  depends on.
- `example-fixtures.test.ts` regenerates and byte-compares; it imports `loadRig`/`serializeRig`
  today.
- The core suite is the only suite expected green at the end of this task; the editor remains red
  until task 11.

---

## Steps

### 1. Rewrite the rig tests

Update `packages/core/test/rig/*` for project documents. At minimum:

- `helpers.ts`: add `sampleLayerDocument()`, `sampleProjectDocument(layers?)`, and
  `syntheticProject()` built from `createRigProject`/`createSessionFromParsed`; keep existing
  session helpers.
- `validation.test.ts`: layer id/name uniqueness, placement, embedded source, per-layer reference
  errors (tasks 01/02 behaviours), project-level schema rejections.
- `roundtrip.test.ts`: `serializeProject` → `loadProject` for one and two layers; all state
  preserved; deterministic bytes with fixed `createdAt`.
- `hash.test.ts`: embedded canonical source hashing, mismatch warning code, canonicalization
  idempotence per layer.
- `names.test.ts`: `normalizeRigNames` unchanged, plus `normalizeRigLayerNames` per-layer behaviour.
- `groups.test.ts`: group validation/serialization/round-trip per layer; cross-layer pin references
  rejected; `translateGroup` still works on a loaded layer.
- `solver-options.test.ts` and `legacy-solver.test.ts`: solver options within a layer; legacy
  unknown solver keys are still stripped; no migration path.
- Delete any test that asserts migration/v1-v2 behaviour (task 01 deleted `migrate.test.ts`; remove
  remaining stale assertions).
- `example-fixtures.test.ts`: regenerate and byte-compare the three fixtures plus the posed export;
  load them through `loadProject`; assert the documented pin/group names and the pose.

Run `npx vitest run packages/core` until green. Do not weaken assertions to hide a real
serialization/load discrepancy; report it instead.

### 2. Extend the fixture generator

`scripts/generate-example-fixtures.mjs` must produce:

| Output | Content |
| --- | --- |
| `fixtures/ink-gesture.rig.json` | v3 project, one layer named `ink-gesture`, artboard = the working viewBox, source embedded, ink cage, six pins, two groups, the documented pose |
| `fixtures/ink-gesture.posed.svg` | `exportProjectSVG(project)` of the saved rig |
| `fixtures/simple/first.rig.json` | v3 project, one layer named `first`, artboard = its working viewBox, embedded source, the existing 18 pins, groups `right_wall`/`left_wall`/`horizon_line`, and the existing mesh options |
| `fixtures/simple/tree.rig.json` | v3 project, one layer named `tree`, artboard = its working viewBox, embedded source, its existing eight pins, groups `ground`/`treetop`, existing mesh options |

Requirements:

- Use only public core APIs (`createSession`, `createProject`-level serialization, `addPin`,
  `setPinPosition`, `setGroup`/group APIs, `solve`, `exportProjectSVG`).
- Preserve the exact pin names, rest positions, fixed flags, strengths, membership, and generator
  options of the current `fixtures/simple/*.rig.json` files. Before overwriting them, copy those
  values into constants in the script (the v2 files must not be read at runtime).
- Preserve the ink fixture’s pin order and saved positions from the current generator.
- Pin `meta.createdAt` and make repeated runs byte-identical; do not hand-edit any fixture.
- Update the script’s header comment: v3 project output, embedded sources, combined posed export,
  and the `fixtures/simple` outputs.

### 3. Regenerate and verify

```bash
npm run build --workspace @big-rig/core
node scripts/generate-example-fixtures.mjs
git status --short fixtures/
node scripts/generate-example-fixtures.mjs
git diff --exit-code fixtures/
```

- The first run rewrites the three rigs and the posed SVG.
- The second run produces no diff (determinism).
- `npx vitest run packages/core` is green, including the byte-comparison test.

### 4. Update `fixtures/README.md` facts

Update only factual content: v3 project shape, embedded sources, artboard, byte sizes, mesh counts,
pin/group tables, generation commands, and the posed-export description. Do not rewrite narrative
sections owned by task 15 beyond what is factually wrong.

---

## Acceptance criteria

- `npx vitest run packages/core` passes with no skipped tests that used to run.
- All three fixtures are v3, embedded, and deterministic.
- The posed export contains the artboard root and one layer group.
- `fixtures/README.md` matches the generated files (sizes and counts measured, not guessed).
- No editor/view/example source changed.
- `git status --short` shows only `packages/core/test`, `scripts/`, `fixtures/`, and the feature
  folder.

---

## Stop conditions

- A pinned/saved pose cannot reproduce through v3 serialization (for example `exportSvg` expansion
  changes the posed export). Report the geometry difference with before/after viewBoxes; do not
  pin new values silently.
- The `simple/` pin data cannot be preserved with the public API. Report which field is missing.
- Any core test can only pass by weakening an invariant (for example accepting a dangling group
  reference). Stop and report.

## Do not

- Change core `src` beyond what a proven test needs; tasks 01–04 own the production API.
- Hand-edit fixture JSON or SVG.
- Suppress tests, raise timeouts, or mark tests skipped to get green.
- Update `README.md` or `docs/` (task 15).
- Run the editor Playwright suite.

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[06](06-view-and-examples-migration.md).
