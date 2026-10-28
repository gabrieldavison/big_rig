# Tasks: big_rig — Scale-aware mesh defaults on load

**Feature:** `008_scale_aware_mesh_defaults`
**Status:** Backlog written 2026-10-28. **Implementation not started.** Start with task 00 only
after a separate implementation instruction.
**Contract:** [../investigation.md](../investigation.md), [../plan.md](../plan.md)
**Amendments:** [plan §9](../plan.md#9-amendments-during-task-breakdown-2026-10-28-approved) —
sketch resolves to `0.081`, calibration bounds fallback, and the tracked `big_test.svg`.
**Baseline:** [baseline.md](baseline.md) (created by task 00).
**Versioning:** no rig schema change, no migration, no `MESH_GENERATOR_VERSION` bump.

---

## Scope of this backlog

**In scope**

- A pure, document-aware mesh-option resolver in `@big-rig/core`: explicit fields win; omitted
  Dilation, Simplify, and Target edge derive from the viewBox scale and raster pixel size, with
  the absolute floors preserved.
- A conservative post-generation vertex guard for auto-resolved calls: 12,000-vertex budget, up
  to three coarsening retries, one deterministic `mesh-auto-coarsened` warning.
- Core-wide behaviour for fresh `generateMesh`, `createSession`, and `createSessionFromParsed`
  calls that generate a mesh; prebuilt meshes, loaded rigs, and `rebuildMesh` bypass calibration
  and the guard.
- Core unit/integration/session/persistence tests, a browser spec for a fresh large-viewBox
  import, a benchmark sample, and living-doc updates.

**Out of scope, do not start**

Pin-drag LOD, path caching, pre-triangulation estimation, solver/mesh-algorithm changes,
`SPARSE_CHOLESKY_MAX_BAND_VALUES`, rig schema or version changes, an “Auto” provenance flag or
reset control, recalculation on Raster/Cage change, new UI, changing the existing cage-switch
Target-edge reset, and historical `md/features/001`–`007` edits.

---

## Decisions taken for this backlog

| # | Decision | Source |
|---|---|---|
| D1 | **Core-wide, import-only calibration.** Fresh generation calls derive omitted density fields; stored meshes, loaded rigs, prebuilt meshes, and `rebuildMesh` use concrete values and never recalibrate. | Plan §3.1–§3.4; Investigation §3.7–§3.8 |
| D2 | **Formula.** `pixel = longest / rasterResolution`, `shortSide = min(w, h)`; `d = max(0.5, 6 px)`, `s = max(0.08, 2 px)`, `e = max(modeFloor, shortSide / 60)`; mode floors `outer 3.0` / `ink 1.0`; auto values rounded to three decimals. | Plan §3.1; Investigation §3.5–§3.6 |
| D3 | **Explicit caller values always win**, are never rounded, and are never coarsened by the guard. | Plan §3.1, §3.3, §4 |
| D4 | **Guard:** 12,000 vertices, initial generation plus at most three regenerations; coarsen only auto fields (target ×1.5, dilation ×1.25, simplify ×1.25); exactly one `mesh-auto-coarsened` warning with final values and budget outcome. | Plan §3.3; Investigation §5.3 |
| D5 | **No persistence change.** `generator.options` already stores all resolved numbers; the stored mesh is authoritative; `MESH_GENERATOR_VERSION` stays `2`. | Plan §3.4; `docs/rig-format.md` |
| D6 | **Sketch resolves to simplify `0.081`,** not `0.08`. Fixture output is not frozen: meshes must stay valid and deterministic, but hashes/counts may move and expectations are updated deliberately. | Plan §9 amendment A; user decisions 2026-10-28 |
| D7 | **Calibration bounds:** valid viewBox → finite positive root width/height → absolute floors. Path-extent bounds are not estimated. | Plan §9 amendment B; user decision 2026-10-28 |
| D8 | **Automated tests use inline synthetic large-viewBox documents.** `fixtures/big_test.svg` is tracked but remains the manual verification asset; no 610 KB Playwright/core test dependency. | Plan §9 amendment C; Investigation A5 corrected |
| D9 | **Options live in `packages/core/src/mesh/options.ts`;** `generate.ts` re-exports the existing public names plus the new resolver. Guard helpers stay module-internal (tests import them directly, not via the barrel). | Plan §4; code import graph |
| D10 | **No auto flag and no UI.** Routine calibration emits no warning; only guard coarsening warns. The existing cage switch still resets Target edge to the mode floor and is documented as out of scope. | Plan §3.3–§3.5; Investigation §3.8 |
| D11 | **The guard is a gross safety net,** not a solver feasibility proof; `linear-system-too-large` remains the final guard. | Plan §4, §7; Investigation A3 |
| D12 | **Fixture hashes/counts are diagnostics, not acceptance gates.** No byte-identity gate for ink, sketch, or the committed rigs. Determinism (same input → same output) is still required. | User decision 2026-10-28; plan §9A |

---

## Tasks and dependencies

| # | Task | Depends on | Blocks | Batch |
|---|---|---|---|---|
| [00](00-baseline-and-callsite-audit.md) | Baseline capture and call-site audit | — | 01, 02 | 0 |
| [01](01-options-module-and-resolver.md) | Options module and document-aware resolver | 00 | 02 | A |
| [02](02-generate-mesh-calibration-and-guard.md) | Wire `generateMesh`, add vertex guard | 01 | 03–06 | A |
| [03](03-session-persistence-compatibility.md) | Session, persistence, and compatibility verification | 02 | 05, 06 | B |
| [04](04-editor-import-browser-coverage.md) | Editor import coverage and calibrated panel | 02 (run after 03) | 05, 06 | B |
| [05](05-benchmarks-and-living-docs.md) | Benchmarks and living documentation | 02, 03, 04 | 06 | C |
| [06](06-final-integration-gate.md) | Final integration gate and review | 00–05 | — | D |

Tasks 01 → 02 are strictly ordered. Task 03 and task 04 both depend on 02; run 03 first so the
session/persistence contract is proven before browser coverage. Task 05 needs the final measured
numbers. Task 06 is the only task that runs the fixture generator and the tracked large fixture.

---

## Batches and exit checks

Work one task at a time. Do not start a task until its dependencies are green and its progress
line is appended here.

### Batch 0 — baseline (00)

```bash
npm run build --workspace @big-rig/core
npx vitest run packages/core/test/mesh
npm run typecheck --workspace @big-rig/core
```

- `baseline.md` records the ink/sketch outer and ink rows with counts and hashes as diagnostics.
- The call-site audit names every partial-option call and classifies it as unchanged, pinned, or
  moving.
- No production/test/fixture/doc change.

### Batch A — core behaviour (01 → 02)

```bash
npm run typecheck --workspace @big-rig/core
npx vitest run packages/core/test/mesh
npx vitest run packages/core/test
npm test
```

- Task 01 is behaviour-neutral: the mesh suite is green and fixture counts should not move
  because `generateMesh` is still unwired; any movement is investigated, not frozen by a hash.
- After task 02: all fixture meshes are valid; sketch resolves to `0.081`; the large synthetic
  document is under 12,000 vertices, has no component/refinement caps, and prepares ARAP; guard
  tests cover budget-met, exhaustion, explicit-field preservation, and determinism.
- If fixture counts change, update the affected expectations with measured values and report them.

### Batch B — sessions, persistence, editor (03 → 04)

```bash
npm run typecheck
npx vitest run packages/core/test/session packages/core/test/rig
npm run build
npx playwright test --project=editor apps/editor/test/scale-defaults.spec.ts
npm run test:e2e:editor
```

- Fresh sessions calibrate; prebuilt meshes bypass generation; saved rigs keep stored meshes and
  options; `rebuildMesh` merges concrete options and runs no guard.
- The new editor spec shows `10.257 / 40.5 / 3.419`, keeps those values after a Raster edit, and
  documents the Cage reset to `1.0`.
- The full editor project is green. Report pass/skip counts and the slowest spec.

### Batch C — bench and docs (05)

```bash
npm run bench
npm run typecheck
npm test
rg -n "auto-coarsened|scale-aware|0.081|10.257|40.45|big_test" README.md docs fixtures/README.md
```

- The large-viewBox bench sample runs; its ms value is recorded in the handoff and the technical
  approach.
- Docs describe the formula, floors, guard, import-only policy, sketch `0.081`, and the tracked
  manual `big_test.svg`; no stale absolute-only claim remains.
- Docs/bench only; no code, test, or fixture change.

### Batch D — final gate (06)

```bash
rm -rf packages/core/dist packages/view/dist
npm run build
npm run typecheck
npm test
npm run test:e2e:editor
npm run bench
git status --short fixtures/
node scripts/generate-example-fixtures.mjs
git diff --stat fixtures/
```

- All gates green.
- Any fixture regeneration diff is reviewed and reported; fixture bytes are not an acceptance
  gate, but no fixture is hand-edited and no dependent expectation is left stale.
- The tracked `big_test.svg` measurement shows calibrated options, a few-thousand-vertex mesh with
  no caps, and a solve with no `linear-system-too-large`.
- Visual spot check completed or explicitly reported as not performed.
- Independent review has no unresolved high/medium findings.
- No dependency, schema, version, historical-doc, or commit changes.

---

## Execution rules

1. **Read the task in full**, plus the plan/investigation sections it cites and plan §9. Do not
   re-derive the contract from the current code when they disagree; stop and report instead.
2. **One writer at a time.** Tasks are sequenced; do not run concurrent implementation workers or
   let two agents edit the same files.
3. **Preserve the public API.** Moving options into `options.ts` must keep existing imports
   working through `generate.ts` re-exports. Do not add `export *` from `options.ts` to the mesh
   barrel.
4. **Do not change the approved constants:** `6 px`, `2 px`, `shortSide / 60`, floors `0.5 /
   0.08 / 3.0 / 1.0`, budget `12,000`, retries `3`, factors `1.5 / 1.25 / 1.25`, or 3-decimal
   auto rounding. If implementation evidence contradicts one, stop and report.
5. **Explicit values are sacred.** No guard step, session merge, or editor path may rewrite an
   explicit field, and explicit calls must never emit `mesh-auto-coarsened`.
6. **No fixture regeneration before task 06.** Do not run
   `scripts/generate-example-fixtures.mjs` in tasks 01–05. Never hand-edit a fixture.
7. **Do not touch historical feature docs** (`md/features/001`–`007`). This feature's own plan
   amendment §9 is the only historical-contract edit.
8. **Do not hand-wave tests.** Record measured counts/timings; tune synthetic probe documents
   (not assertions) until the guard thresholds are crossed deterministically.
9. **No compatibility shims or dual defaults.** There is one resolver and one public absolute
   `resolveMeshOptions`.
10. **Stop and report** on any stop condition in the task; do not work around it. Report only
    **Summary / Relevant files / Changes / Validation / Risks / uncertainties**, with measured
    numbers where asked.
11. **No commits.** Leave the working tree dirty unless the user explicitly asks.
12. **Append one progress line** to the log below when a task completes.

---

## Assumptions

| # | Assumption | Status / where to resolve |
|---|---|---|
| A1 | `6 px` dilation, `2 px` simplify, and `shortSide / 60` are good general defaults for large traced artwork. | Validated on `big_test.svg` and the reference fixtures, not a broad corpus. If the visual check shows over-merging, report it; do not retune in this feature. |
| A2 | The 12,000-vertex guard is a conservative gross check. Meshes below it can still fail to factor in extreme aspect ratios; above it can succeed. | Plan §7; document as such. The solver error remains authoritative. |
| A3 | `fixtures/big_test.svg` **is tracked** (610,850 bytes), correcting Investigation §6 A5. It remains manual-only. | Verified with `git ls-files fixtures`; plan §9 amendment C. |
| A4 | Sketch's mesh changes slightly because simplify is `0.081`; fixture bytes are not frozen. If a count/hash expectation moves, it is updated deliberately. | Plan §9 amendment A; user decision. Task 02 records new counts; task 04 updates only intended expectations. |
| A5 | Moving option symbols into `options.ts` is API-preserving via explicit re-exports from `generate.ts`. | Task 01 verifies every existing importer and public name. |
| A6 | Some existing partial-option tests may need an explicit value to preserve their intent after calibration. Pinning is allowed; loosening assertions is not. | Task 00 audit; task 02 applies only where required and comments each pin. |
| A7 | Inline synthetic documents replace fixture files for automated tests; the editor spec uses `filePayload`. | Plan §9 amendment C; no `fixtures/` addition. |
| A8 | `rebuildMesh` and loaded rigs pass fully populated options, so neither calibration nor the guard runs there. | Verified in `session.ts:842` and `load.ts`; task 03 locks it with tests. |

**No unresolved contract questions** after the 2026-10-28 decisions on the sketch floor and the
bounds fallback. Remaining implementation details (synthetic probe geometry, exact test names) are
bounded by the tasks. If implementation contradicts a decision, stop and report rather than
re-deciding in code.

---

## Progress log

One line per completed task: number — date — validation summary — deviations.

- 00 — 2026-10-28 — build ok; mesh suite 4 files/43 tests (1.82 s), core suite 45 files/437 tests, core typecheck ok; `baseline.md` written; ink-cage hash matches `INK_FIXTURE_HASH` — no deviations.
- 01 — 2026-10-28 — options.ts owns the option contract + resolver + guard arithmetic; mesh 5 files/56 tests, core 46/450, root 53/509, typecheck all green; fixture rows byte-identical to baseline — no deviations (generateMesh intentionally still absolute, wiring is task 02).
- 02 — 2026-10-28 — generateMesh calibrated + 12k guard wired; large probe 3112/6184/4 comps, calibrated `10.257/3.419/40.45`, ARAP prepares (3070); budget-met probe 15344→6714 (1 retry), exhaustion 100004-capped→12442 (3 retries); ink unchanged 357/455 + 1371/2142, sketch 524/644→522/642 and 1597/2467→1595/2465 at simplify 0.081; no existing call site needed pinning; mesh 7 files/70 tests, core 48/464, root 55/523; deviation: exhaustion probe first generation hits the 100k Steiner cap (~1.8 s test, ~2.5 s file) and the empty-regeneration branch stays untested.
- 03 — 2026-10-28 — new `packages/core/test/session/scale-defaults.test.ts` (9 tests), no production change needed; fresh sessions calibrate, prebuilt meshes bypass, round-trip keeps stored mesh/options (version 2, no new fields), `rebuildMesh` merges concrete options and never guards; session+rig 17/196, core 49/473, root 56/532, typecheck + full build green; `git status --short fixtures/` empty — no deviations.
- 04 — 2026-10-28 — new `apps/editor/test/scale-defaults.spec.ts` (3 tests, optional saved-rig test skipped), no production or existing-spec change; inline 2427×3501 doc → 2030 verts/4030 tris/3 comps and panel `10.257 / 40.5 / 3.419 / 2048`, raster edit keeps values, cage switch resets density to `1.0`; new spec 3/3, full editor 101 passed/2 skipped (slowest `scale-defaults.spec.ts:88`, 5.3 s), typecheck + unit suite green; deviation: ran on isolated `BIG_RIG_EDITOR_PORT=24811` because 24780 held a stale pre-task-02 dev server.
- 05 — 2026-10-28 — bench sample `generateMesh(large viewBox, calibrated defaults)` added (mean 88–91 ms, 3 samples; ink 98/106 ms); README, technical-approach, rig-format and fixtures README document the formula, floors, guard, import-only policy, sketch `0.081` and the tracked manual `big_test.svg`; `npm run bench`/typecheck/`npm test` (56 files/532 tests) green; docs+bench only — no deviations.
- 06 — 2026-10-28 — final gate green: clean `npm run build`, `npm run typecheck`, `npm test` (56 files/532 tests), editor project 101 passed/2 pre-existing skips (slowest `scale-defaults.spec.ts:88`, 5.3 s; isolated `BIG_RIG_EDITOR_PORT=24812`, stale 24780 not reused), bench large sample 92.4 ms mean (90.0–97.1; ink 99.0/106.4); fixture generator run produced **no asset diff** (only `fixtures/README.md` docs); `fixtures/big_test.svg` → options `10.257/3.419/40.45`, **2957 vertices / 5268 triangles / 16 components**, no mesh warnings, mesh 402 ms, solve 184 ms, `solveError null` (only `arap-inverted-triangles` after the arbitrary +40/+40 pose move); screenshot spot check of the calibrated cage passed, temp spec deleted; independent review: 1 medium (guard warning could report a discarded coarsening attempt's options in the empty-regeneration branch) fixed by committing the attempt only when kept and building the warning from `mesh.generator.options`; low findings fixed (fixtures README probe attribution, width/height calibration test, stale `options.ts` comments, `3113/6186` pin-vertex note, rig-format influence example) — deviations: visual check is screenshot-only; no commits.

---

## First task

Start with [00 — Baseline capture and call-site audit](00-baseline-and-callsite-audit.md). It
changes no code: it records the pre-change fixture counts/hashes and audits every
`generateMesh`/session call site so task 02 can distinguish intended calibration changes from
regressions. Do not start [01](01-options-module-and-resolver.md) until `baseline.md` exists and
the pre-change numbers are recorded; a mismatch with an existing test constant is reported, not
treated as a blocker.
