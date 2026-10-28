# 00 — Baseline capture and call-site audit

Batch 0 · Depends on: — · Blocks: 01, 02.

## Goal

Record the pre-change mesh numbers, fixture hashes (as diagnostics), and every `generateMesh`
call site that passes partial options, so later tasks can distinguish intended calibration
changes from accidental regressions. Fixture bytes are **not** frozen by this feature. This task
changes **no production code, tests, or fixtures**. Its only artifact is
[`baseline.md`](baseline.md).

---

## Read first

- [../plan.md](../plan.md) §2, §6.1, §6.5, and §9 amendments A–C.
- [../investigation.md](../investigation.md) §3.5–§3.7, §6.
- [entry.md](entry.md) decisions D1–D12 and assumptions A2–A5.
- `packages/core/src/mesh/generate.ts` (`DEFAULT_MESH_OPTIONS`, `resolveMeshOptions`,
  `generateMesh`).
- `packages/core/test/mesh/generate.test.ts` (the `INK_FIXTURE_HASH` constant and fixture
  `generateMesh` calls).

---

## Confirmed context (verified during task writing)

- `fixtures/big_test.svg` **is tracked** (610,850 bytes), contrary to Investigation §6 A5. Do not
  delete, move, or depend on it from automated tests.
- `fixtures/ink-gesture.svg` viewBox is `11.969… -0.874… 55.972… 81.673…`; `fixtures/sketch.svg`
  viewBox is `16.525… -1.546… 46.051… 82.967…`.
- At the current absolute defaults, `generateMesh(ink-gesture)` and
  `generateMesh(ink-gesture, { cage: 'ink' })` are recorded as pre-change diagnostics. They are
  not hash gates; the feature may move fixture output as long as the mesh stays valid.
- `fixtures/simple/*.rig.json` are saved rigs with stored meshes; they load without regeneration.
- Existing partial-option call sites that matter for task 02 (verify this list with the audit
  command; add any missed ones):
  - `packages/core/test/mesh/generate.test.ts` — `rasterResolution: 128, dilation: 0` for the
    sub-pixel sliver test; `rasterResolution: 256, dilation: 0.2, maxComponents: 1` for the
    component-limit test.
  - `packages/core/test/mesh/cage-warnings.test.ts` — explicit full option set; should be
    unaffected.
  - `packages/core/test/session/rebuild.test.ts`, `influence-region.test.ts` —
    `generateMesh(parsed, { targetEdgeLength: … })` on small synthetic documents whose other
    fields resolve to floors today.
  - `packages/view/test/paths.test.ts`, `packages/view/bench/paths.bench.ts` —
    `generateMesh(sketchParsed)`; this one **will** move from simplify `0.08` to `0.081`.
  - `packages/core/test/solvers/*`, `packages/core/test/session/*`, `packages/core/test/visual/*`
    — mostly `generateMesh(ink-gesture)` or explicit `DEFAULT_MESH_OPTIONS`.

---

## Steps

### 1. Build and capture fixture numbers

Run from the repository root:

```bash
npm run build --workspace @big-rig/core
node --input-type=module -e "
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { generateMesh, parseSvg } from './packages/core/dist/index.js';
const hash = (m) => createHash('sha256')
  .update(JSON.stringify(m.vertices) + JSON.stringify(m.triangles))
  .digest('hex');
for (const name of ['ink-gesture', 'sketch']) {
  const parsed = parseSvg(readFileSync('fixtures/' + name + '.svg', 'utf8'));
  for (const options of [{}, { cage: 'ink' }]) {
    const mesh = generateMesh(parsed, options);
    console.log([
      name,
      options.cage ?? 'outer',
      mesh.stats.vertexCount,
      mesh.stats.triangleCount,
      mesh.stats.components,
      mesh.warnings.map((warning) => warning.code).join(',') || '-',
      hash(mesh),
    ].join(' | '));
  }
}
"
```

Record every row in `baseline.md`, including the exact `generator.options` for each row. Note
whether the ink outer hash and ink-cage hash match the values the current tests encode
(`INK_FIXTURE_HASH` = `3932f5f9dd5bea2e5e8b9a72d6f352ecafa8dd154e2639f63851318a4fa67a24` for
the ink cage). A mismatch is a finding to report, not a blocker; the fixture suite itself must
still be green.

### 2. Capture the current test baseline

```bash
npx vitest run packages/core/test/mesh
npx vitest run packages/core/test
npm run typecheck --workspace @big-rig/core
```

Record pass/fail counts and the wall-clock time of the mesh suite.

### 3. Audit `generateMesh` / session call sites

```bash
rg -n "generateMesh\(|createSessionFromParsed\(|createSession\(" packages apps \
  --glob '!**/node_modules/**' --glob '!**/dist/**'
```

For each call, record in `baseline.md`:

| Column | Meaning |
| --- | --- |
| `file:line` | Call site. |
| Document | Which SVG/fixture or synthetic viewBox it uses. |
| Options | Which fields are explicit and which are omitted. |
| Expected after calibration | `unchanged` (floors dominate), `pinned` (test needs an explicit option to keep its intent), or `moves` (output legitimately changes). |

Pay particular attention to synthetic documents whose longest side is large enough for the auto
formula to exceed the absolute floors: once any of `dilation`, `simplifyTolerance`, or
`targetEdgeLength` is auto-resolved, the value is `max(floor, scale-derived)`. A document with a
longest side below ~82 units keeps simplify at the floor; below ~171 units it keeps dilation at
the floor; below 180 units it keeps the outer target edge at 3.0.

### 4. Record `fixtures/simple` and editor expectations

Note in `baseline.md`:

- `fixtures/simple/first.rig.json` and `tree.rig.json` store meshes; loading must not change.
- Editor Playwright assertions that depend on fixture mesh counts or option text:
  `apps/editor/test/editor.spec.ts:50-51`, `status-details.spec.ts:53`,
  `mesh-cage.spec.ts` (counts 1377/2154 etc.), `example-fixtures.spec.ts:129-138`.
- `apps/editor/test/editor.spec.ts:48` says "fresh import uses the core defaults" for the ink
  fixture; its values stay `0.5 / 3.0`, so the assertion stays valid.

---

## Validation

Re-run the read-only checks after writing `baseline.md`:

```bash
npx vitest run packages/core/test/mesh
npm run typecheck --workspace @big-rig/core
git status --short
```

- The mesh suite and core typecheck pass.
- `git status --short` lists only `md/features/008_scale_aware_mesh_defaults/`; no source, test,
  fixture, or living-doc file is modified.

---

## Acceptance criteria

- `baseline.md` exists and contains: the four fixture rows with hashes, the test baseline, the
  call-site table, and the editor expectation list.
- No file outside `md/features/008_scale_aware_mesh_defaults/tasks/` changed.
- The `baseline.md` rows include hashes/counts and note any mismatch with current test
  constants. Byte identity is diagnostic only.
- The audit names at least the two `packages/core/test/mesh/generate.test.ts` partial-option
  calls and the `packages/view` sketch call.

---

## Out of scope / do not change

- Do not edit production code, tests, fixtures, benchmarks, or living docs.
- Do not regenerate `fixtures/`.
- Do not fix any discrepancy found; only record it.

---

## Stop conditions

- `npm run build --workspace @big-rig/core` or the measurement script fails for reasons unrelated
  to this feature → stop and report the failure.
- The current fixture test suite fails on an existing expectation → stop and report the failing
  assertion and measured values; do not update it in this task.
- A call site cannot be classified from the code alone → record it as an open question instead
  of guessing.

---

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the four fixture rows and the list of calls that task 02 must
re-check.
