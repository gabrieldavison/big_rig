# Tasks: big_rig — Remove MLS and the ARAP → MLS fallback

**Feature:** `006_remove_mls`
**Status:** Implementation complete (2026-10-22). All tasks 01–11 done; see the Progress log below.
**Contract:** [../investigation.md](../investigation.md), [../plan.md](../plan.md)
**Date:** 2026-10-22
**Breaking change:** approved by the user; no rig-format migration and no version bump.

---

## Scope of this backlog

**In scope**

- Delete the MLS solver, the solver registry, and the ARAP → MLS fallback policy from core.
- Reduce `SolverOptions` to `{ maxIterations, tolerance, weights, influenceRadius, influence }` and
  remove `type`, `fallback`, and `inversionPolicy` from the rig schema, serializer, loader, and
  snapshots.
- Throw a typed `SolveError` (`non-finite-solve`) instead of returning NaN geometry.
- Remove the deformation field's `outside` / `mlsPins` option surface (nearest mapping stays).
- Editor, runtime example, and animation demo readouts/controls for a single ARAP solver.
- Regenerate the committed example fixture under ARAP defaults, accepting the folded pose.
- Update tests, bench, and the living docs.

**Out of scope, do not start:** changing ARAP convergence/inversion behaviour, replacing MLS with
another solver, rig-format version bumps/migrations, historical `md/features/001-005` records,
`packages/view`, animation clips, mesh generation, or new dependencies.

---

## Decisions taken for this backlog

| # | Decision | Source |
|---|---|---|
| D1 | **Remove MLS completely**; `type` disappears from the rig/option shape (not kept as `'arap'`). | User, 2026-10-22 |
| D2 | **Non-finite ARAP throws** a typed `SolveError` (`code: 'non-finite-solve'`) instead of returning positions with a warning. | User, 2026-10-22 |
| D3 | **Remove the field's `outside`/`mlsPins` surface**; nearest-point mapping is implicit. | User, 2026-10-22 |
| D4 | **Regenerate the example fixture with plain ARAP defaults**, keep the ink cage, accept the fold and its `arap-inverted-triangles` warning. | User, 2026-10-22 |
| D5 | **No migration, no version bump.** Legacy documents (including `"type": "mls"`) keep loading because Zod strips unknown keys. | User (breaking changes acceptable) + verified schema behaviour |
| D6 | **Static `ARAP` labels** in Status/Details after `solver.type` disappears; the `—` no-rig states are preserved. | Plan §3.7/§3.9; implementation choice, not explicitly user-confirmed — see Assumptions A1 |
| D7 | **`SolveError` and the finite guard live in `solvers/errors.ts`**, with `arap.ts` importing the guard so it stays unit-testable. | Plan §3.3 |
| D8 | **Runtime metadata keeps `maxIterations` and `tolerance` only**; no new fields. | Plan §3.8 |
| D9 | **The posed export viewBox expands to fit the folded ARAP pose**, and the fixture raster test rasterizes the preview against the export root viewport (threshold unchanged). | Measured in task 05: the fold extends below the source viewport (posed height 83.13 vs 81.67); both sides still come from the same field. |
| D10 | **`assertFiniteSolveResult` throws `RangeError` for odd-length position arrays** before the finite scan, so `vertexCount` is always integral. | Task 01's even-length requirement, made explicit during the task-11 review; malformed input fails loudly. |

---

## Tasks and dependencies

| # | Task | Depends on | Blocks | Batch |
|---|---|---|---|---|
| [01](01-solver-error-and-arap-guard.md) | `SolveError` + ARAP non-finite guard | — | 02, 03 | A |
| [02](02-remove-mls-and-registry.md) | Delete MLS, registry, fallback policy | 01 | 03, 04 | A |
| [03](03-session-and-field.md) | One ARAP session path; remove field outside-MLS | 02 | 04, 06 | A |
| [04](04-rig-options-and-format.md) | Reduced options; schema/serialization/clone | 03 | 05, 06 | A |
| [05](05-fixture-regeneration.md) | Regenerate example rig + posed SVG | 04 | 09, 10 | A |
| [06](06-core-test-and-bench-sweep.md) | Core test/bench cleanup; core gate | 05 | 07, 08, 09, 10 | A |
| [07](07-editor-solver-ui.md) | Editor controls, state, status | 06 | 08, 09 | B |
| [08](08-runtime-and-demo.md) | Runtime/demo static ARAP readouts | 07 | 09 | B |
| [09](09-playwright-spec-updates.md) | Playwright specs for UI, metadata, fixture | 08 | 10, 11 | C |
| [10](10-docs-update.md) | Living docs rewrite | 09 | 11 | D |
| [11](11-final-integration-gate.md) | Final gate, clean build, record | 10 | — | E |

Tasks 01–05 are strictly ordered: the core module graph is intentionally broken between 02 and 04,
and the bench keeps stale option keys until 06.

---

## Batches and exit checks

Work one task at a time. Do not start a task until its dependencies are green and the progress entry
is in this file.

### Batch A — core (01 → 02 → 03 → 04 → 05 → 06)

- Intermediate states do not typecheck (`session.ts`/`field.ts` import deleted registry/MLS symbols
  until 03; the bench keeps removed option keys until 06). This is expected: do not add temporary
  shims, aliases, or `// @ts-expect-error` to keep a transient tree green.
- Exit gate (task 06):

```bash
npm run typecheck --workspace @big-rig/core
npx vitest run packages/core/test
npm run bench
```

- Also confirm: the example fixture regenerates byte-identically twice, and
  `git diff --stat fixtures/` lists exactly the two generated artifacts (+ `fixtures/README.md`).

### Batch B — apps (07 → 08)

```bash
npm run typecheck
npm test
npm run build
```

- Do not run Playwright yet; the specs still reference removed controls (`inspector-solver-type`,
  `inspector-solver-fallback`) and the runtime metadata field.

### Batch C — browser (09)

```bash
npm run build
npm run test:e2e
npm run test:e2e:editor    # per-project while iterating
npm run test:e2e:runtime
```

- All three projects green. The editor fixture spec must assert the folded ARAP warning; the
  runtime spec must assert `{ maxIterations: 64, tolerance: 1e-6 }`.

### Batch D — docs (10)

```bash
rg -ni "mls|fallback|inversionpolicy" README.md docs/ fixtures/README.md
```

- No matches outside explicitly historical context; all relative links resolve.

### Batch E — final gate (11)

```bash
rm -rf packages/core/dist
npm run build && npm run typecheck && npm test && npm run test:e2e && npm run bench
```

- Plus the residue greps, legacy-load check, fixture idempotence, and diff review from the task.

---

## Execution rules

1. **Read the task in full** plus the plan/investigation sections it cites before editing.
2. **One writer at a time.** Tasks are sequenced; do not run two implementation workers concurrently.
3. **No compatibility shims.** Do not keep deprecated names, aliases, or conditional fallbacks for
   the removed solver/options. D5 covers legacy *rig files*, not legacy symbols in code.
4. **Do not change ARAP behaviour.** No tolerance, iteration, inversion, or influence changes; the
   folded example pose is the accepted result (D4).
5. **Do not touch `md/features/001-005`** or their assets. Historical records stay as written.
6. **Do not hand-edit generated artifacts.** `fixtures/ink-gesture.rig.json` and
   `fixtures/ink-gesture.posed.svg` come from `scripts/generate-example-fixtures.mjs`.
7. **No commits.** Leave the working tree dirty.
8. **e2e environment caveat.** Playwright reuses running dev servers (`reuseExistingServer: !CI`).
   Ports are editor `24780` (`BIG_RIG_EDITOR_PORT`), runtime `4781`, animation `4782`. If a sibling
   checkout or stale server holds one, use an isolated config and say which one in the handoff.
9. **Stop and report** on any stop condition instead of working around it. Report
   **Summary / Relevant files / Changes / Validation / Risks / uncertainties** only, with measured
   numbers where the task asks.
10. **Append one progress line** to the log below when a task completes.

---

## Assumptions

| # | Assumption | Status |
|---|---|---|
| A1 | Static `ARAP` labels in Status/Details are acceptable now that the solver is not selectable. | Plan-level decision (D6). If the user prefers removing the Type row/badge entirely, change it in task 07 before running task 09. |
| A2 | The regenerated example pose warns with exactly `['arap-inverted-triangles']` (4 inverted triangles, ~760 ms). | Measured in `investigation.md` §3.4. Task 05 asserts the **observed** list; if another code appears, record it and update plan §3.9. |
| A3 | Zod strips unknown keys, so legacy rigs need no migration. | Verified: `rigSolverSchema` is a plain `z.object`. Task 04 tests it. |
| A4 | No external consumer depends on the removed public exports (`@big-rig/core` is private). | Repository check only. Task 06/10 re-grep. |
| A5 | The ~760 ms example commit solve is acceptable for tests/e2e (~4 ms before). | Measured; no solve budget is enforced by the repo. Task 09 reports the slowest spec. |
| A6 | The runtime golden `apps/runtime-example/test/fixtures/ink-gesture.editor-defaults.posed.svg` is generated from the fixture pins with editor defaults, so canonical-fixture regeneration must not change it. | Post-feature note in `md/features/005_render_api/tasks/entry.md:197`. Task 09 must verify; a change means the pins changed → stop. |

**No unresolved contract questions.** If implementation contradicts a decision, stop and report
rather than re-deciding in code.

---

## Progress log

Workers append one short entry per completed task: task number, date, validation result, deviations.

- 01 — `SolveError` + ARAP finite guard: done (2026-10-22). Core typecheck exit 0; solver tests 6 files/62 passed; full unit suite 49 files/412 passed; finite poses hash-identical to HEAD. Deviation: barrel grep still shows `positionsAreFinite` in `mls.ts`/registry (removed in 02).
- 02 — MLS/registry/fallback deleted: done (2026-10-22). `solvers/` is the pure barrel (types/sparse/arap/influence/errors); `mls.ts` + `mls.test.ts` + `registry.test.ts` deleted; expected graph break in `session/field.ts`, `session/session.ts`, `bench/m2.bench.ts`. Deviation: `influence.ts` had no MLS clause to edit; `arap.ts:84` still has a stale registry/fallback comment (sweep in 06).
- 03 — Session/field single ARAP path: done (2026-10-22). Two-branch `solve()`, outside-MLS surface removed, `LoadRigOptions.field` removed; session tests 5 files/57 passed; core typecheck blocked only by bench `createSolver` (06). Deviations: `test/svg/reconstruct.test.ts` fake field dropped `outside` (compile consequence); remaining option literals in `field.test.ts`/`interactive.test.ts` handed to 04.
- 04 — Reduced solver options/format: done (2026-10-22). Five-field `SolverOptions` everywhere; schema/serializer/loader/clone reduced; new `solver-options.test.ts` (7) + `legacy-solver.test.ts` (1) pass, including legacy `type/fallback/inversionPolicy` load with ARAP defaults and clean re-serialization. Remaining typecheck errors only in bench and task-06-owned test literals; three example-fixture failures expected until 05.
- 05 — Example fixture regenerated under ARAP defaults: done (2026-10-22). Warnings exactly `['arap-inverted-triangles']`, 4 inverted triangles, ~747 ms solve; posed SVG 39,661 B, rig 197,016 B; two generator runs byte-identical; `example-fixtures.test.ts` 6/6 passed. Deviation reported: posed export viewBox grows to fit the fold and the raster test rasterizes the preview against the export root viewport (threshold unchanged).
- 06 — Core sweep + Batch A gate: done (2026-10-22). Core typecheck exit 0; 40 files/345 tests passed (~3.0 s); bench 3 files/12 benchmarks passed (5.3 s; 7 in `m2.bench.ts`), all ARAP/preview/reset. Residue grep: only unrelated prose (`finiteOr` fallback, XMLSerializer, mesh-refinement-fallback, units fallback) plus the required legacy-key tests; no solver residue. Comment-only rewording in core source to reach that state.
- 07 — Editor single-solver UI: done (2026-10-22). Removed Type/Fallback/Inversion controls (ids `inspector-solver-type`, `inspector-solver-fallback`, `inspector-solver-inversion`), static `ARAP` in Status/Details/property list with `—` empty states, warning allowlist pruned, status text `Solver ARAP · N iteration(s).` Editor typecheck/build pass, editorState tests 7/7, `npm test` 49 files/400 pass. Full typecheck still red only in runtime/demo (08).
- 08 — Runtime/demo static ARAP: done (2026-10-22). `RuntimeSolverMetadata` is `{ maxIterations, tolerance }` (frozen); badges show `ARAP · max N iterations` / `ARAP · N pins`. `npm test` 49/400 pass; `npm run build` exit 0; full typecheck only fails on `apps/runtime-example/test/runtime.spec.ts` (task 09 owns it).
- 09 — Browser specs: done (2026-10-22). All specs updated; `npm run typecheck` and `npm run build` exit 0; e2e 102 passed / 2 pre-existing skips in 31.2 s (editor 88+2, runtime 7, animation 7); example asserts one `arap-inverted-triangles` warning; golden runtime fixture unchanged; slowest spec `delete-toast` 9.4 s.
- 10 — Living docs rewritten: done (2026-10-22). `README.md`, `docs/rig-format.md`, `docs/technical-approach.md`, `docs/ui-guidelines.md` now describe one ARAP solver, the five-field options, `SolveError`, nearest-only outside mapping, and the folded example. Legacy-key stripping documented in `rig-format.md`; historical/legacy mentions remain only in labelled notes. All 58 relative links checked resolve.
- 11 — Final integration gate: done (2026-10-22). Clean `packages/core/dist` rebuild contains only arap/errors/influence/index/sparse/types; `npm run build` exit 0; `npm run typecheck` exit 0; `npm test` 49 files / 401 tests; `npm run test:e2e` 102 passed / 2 skipped in 31.9 s; `npm run bench` 3 files / 12 benchmarks in 5.3 s. Legacy-load, `SolveError`, solver-options, field/pins tests pass; fixture regeneration byte-identical (md5 `04faba67…` / `0267eea9…`); no changes under `md/features/001-005`; no dependency changes; no commits. Independent review found only low-severity stale comments/docs and the missing odd-length guard; all fixed (D9/D10), then all gates re-run green.

---

## First task

Start with [01 — Typed `SolveError` and the ARAP non-finite guard](01-solver-error-and-arap-guard.md).
It is self-contained, changes only `solvers/`, and must leave finite solves byte-identical.
