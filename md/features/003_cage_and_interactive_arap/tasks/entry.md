# Tasks: big_rig — Coarse Cage and Interactive ARAP

**Feature:** `003_cage_and_interactive_arap`  
**Status:** Task breakdown for P1/P0 only. P2–P5 remain unapproved.  
**Contract:** [../investigation.md](../investigation.md), [../plan.md](../plan.md)  
**Date:** 2026-10-21

---

## Scope of this backlog

**In scope:** P1 (coarse, hole-spanning cage) and P0 (prepared interactive ARAP, default ARAP).

**Out of scope, do not start:** P2 (texture-warp preview), P3 (pin influence radius), P4 (preview/commit
tolerance), P5 (trace cleanup), and every item under "deliberately not copied" in plan §8. See
[../plan.md](../plan.md) §8.

---

## Tasks and dependencies

| # | Task | Depends on | Blocks | Batch |
|---|---|---|---|---|
| [01](01-outer-cage-mesh.md) | Outer cage mesh option, coarse default | — | 04, 05 | A |
| [02](02-prepared-arap-solver.md) | Prepared ARAP solver, ARAP default | — | 03, 04, 05 | A |
| [03](03-session-interactive-solve.md) | Session cache, interactive/commit routing, invalidation | 02 | 04, 05 | B |
| [04](04-editor-cage-control-and-persistence.md) | Cage control, rig defaulting, editor/e2e updates | 01, 02, 03 | 05 | B |
| [05](05-integration-validation-and-docs.md) | Integration gate, baselines, benches, docs | 01–04 | — | C |

---

## Batches and exit checks

Work one task at a time; do not start a task until its dependencies are green.

### Batch A — core engine (01 → 02)

Exit checks:

- `npm run typecheck`
- `npm test`
- `cage: 'ink'` mesh output matches the pre-change hash recorded in task 01.
- Outer fixture invariants pass (one component, ink covered, hole points covered, deterministic).
- `solveArap` output for the existing fixture options is unchanged (task 02 hash check).
- The additive rig `cage` field and the `'ink'` loader default are in place (task 01).
- No editor, docs, or fixture-pose changes.

### Batch B — session and editor (03 → 04)

Exit checks:

- `npm run typecheck`, `npm test`, `npm run test:e2e:editor`
- Interactive drag uses prepared ARAP; commit solves from rest; repeated commit solves are byte-identical.
- Cage control rebuilds the mesh, preserves pins, and is undoable.
- Old v1 rig loads and rebuilds as `cage: 'ink'`; new rigs persist `cage: 'outer'`.

### Batch C — integration gate (05)

Exit checks:

- `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run bench`, `npm run build`
- Recorded numbers: outer cage vertex/triangle counts, mesh time, prepare/step time, drag frame time,
  fallback count, interactive-vs-commit settle delta.
- Documentation updated.

---

## Execution rules

1. **Read the task in full** and the referred plan/investigation sections before editing.
2. **One writer at a time.** Tasks are sequenced; do not run two implementation workers concurrently.
3. **Keep `cage: 'ink'` byte-identical.** It is the regression gate. Do not refactor the ink path for style.
4. **Do not regenerate committed fixtures** except where a task explicitly says so (task 01).
   The committed rig is the old-rig compatibility proof.
5. **Do not expand scope.** No P2–P5, no ear clipping, no per-contour meshes, no pin snapping changes,
   no texture preview, no reconstruction changes.
6. **No commits.** Leave the working tree dirty.
7. **Stop and report** if a stop condition in the task is hit. Do not silently change a public default.
8. **Handoff format** for every task: only **Summary**, **Relevant files**, **Changes**, **Validation**,
   **Risks / uncertainties**. Include measured numbers where the task asks for them.

---

## Open decisions (not settled by the plan)

These are implementation-time choices. Choose the documented default unless evidence says otherwise,
and record the choice in the handoff.

| # | Decision | Default if unresolved |
|---|---|---|
| D1 | Outer cage density `3.0` units | Keep `3.0`; task 05 records whether visual review suggests changing it. |
| D2 | Interactive CG tolerance and step count | `cgTolerance 1e-3`, one step per frame. |
| D3 | Does a rename-only `updatePin` keep the prepared session? | Invalidate conservatively (rename is rare). |
| D4 | Acceptable settle delta between the interactive step and the commit solve | Measure in task 05; report, do not hide. |
| D5 | Whether to cache the rest field grid in this feature | Yes, as a small additive option (task 03). |

---

## Assumptions

- Empty-hole CDT (`poly2tri` with `holes: []`) is an adequate cage and is preferable to Photopea's
  ear clipping. Not measured against Photopea.
- A hole-spanning outer cage cannot lose ink coverage relative to the ink cage. This must be
  **tested**, not assumed (task 01).
- The coarse cage reduces vertex/triangle counts enough to make one-iteration ARAP interactive.
  Measured in task 02/05.
- No existing rig contains a pin that depended on a hole boundary (holes were never legal pin
  locations).

---

## Progress log

Workers append one short entry per completed task: task number, date, validation result, deviations.

- 01 — 2026-10-21 — PASS: typecheck, mesh+rig tests (88), full suite (302), bench. Outer fixture: 357 vertices / 455 triangles / 1 component; ink hash unchanged (`3932f5f9…`). No deviations.
- 02 — 2026-10-21 — PASS: prepared `prepareArap`/`stepArap`, unchanged `solveArap` hash, default ARAP, MLS selectable; typecheck, solvers/session tests, full suite (38 files / 322 tests), bench. No deviations.
- 03 — 2026-10-21 — PASS: interactive/commit routing, split invalidation, cached rest grid, commit determinism; typecheck, session tests, full suite. ARAP-only settle (fallback disabled): 0.4512 → 0.3751 units after 12 steps. Deviation: the settle test disables fallback to measure solver convergence; the default-policy M2 pose falls back once (recorded under 05).
- 04 — 2026-10-21 — PASS: Cage select, pin-preserving rebuild/undo, new-rig `outer`/ARAP persistence, old rig ink/MLS; typecheck, full suite, editor e2e (83 passed / 2 skipped), runtime e2e (7 passed), build. No deviations.
- 05 — 2026-10-21 — PASS: typecheck; full suite 38 files / 322 tests; isolated editor e2e 83 passed / 2 skipped; isolated runtime e2e 7 passed; bench 7 tests; build; scripted link check 73/73. Ink hash unchanged; committed v1 rig regenerates/loads/poses/exports byte-for-byte. Baseline metrics refreshed in docs. Deviation: the aggressive three-pin M2 pose still emits one `solver-fallback-mls` (3 inverted ARAP triangles) under the default policy, so that fallback is recorded rather than claimed absent; no cage-density or solver defaults were retuned.
- review follow-up — 2026-10-21 — PASS (docs-only): review findings fixed — interactive routing now only for pin-pose drag transactions (strength-slider edits keep the converged full solve), cage switching re-applies the new mode's default target edge (outer 3.0 / ink 1.0, discarding a custom density), commit no longer prepares twice, `stepArap` validates the prepared pin-set fingerprint, an interactive solve with no posed pin falls back to the full rest solve (post-reset stays exact identity), and `solveArap` empty-mesh ordering is restored. Docs updated: measured field grids (outer 18 × 26, cell 3.028 units; ink 38 × 57, cell 1.396 units; environment-specific), the real prepared-session lifecycle (cached system created on the first interactive frame after invalidation; commit solves prepare inside `solveArap`), interactive fallback (8 of 10 frames on fractions 0.1–1.0 of the three-pin M2 pose; standard drag pose 0), and the cage density re-default in README/UI guidelines. Validation: typecheck; full suite 38 files / 327 tests; isolated editor e2e 84 passed / 2 skipped; isolated runtime e2e 7 passed; bench 7 tests; build; scripted link check 63/63 on the changed Markdown files.

---

## First task

Start with [01-outer-cage-mesh.md](01-outer-cage-mesh.md) only. Do not begin task 02 until task 01's
validation passes and its progress entry is added here.
