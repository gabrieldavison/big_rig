# 11 — Final integration gate and performance snapshot

Batch H · Depends on: 10 · Blocks: —.

## Goal

Close the feature with evidence: run every gate in plan §7, record the measured snapshot in
`md/features/005_render_api/reviews/performance.md`, and append the final progress entry to
[entry.md](entry.md).

This task does not add features. Only narrowly scoped integration fixes discovered by the gate are
allowed; anything larger goes back to its task.

---

## Read first

- [../plan.md](../plan.md) §1 (outcomes), §3.3 (policy rules), §5 (validation), §6 (risks), §7 (DoD).
- [../investigation.md](../investigation.md) §3.5 (measured baselines), §7 (open points).
- [entry.md](entry.md) decisions D1–D10, assumptions A1–A6, and every task's progress entry.
- All task files 01–10, especially their validation sections.
- `md/features/001_initial_implementation/reviews/` and `md/features/004_localised_pin_influence/reviews/`
  for review-file style (read-only).

---

## Confirmed context

- Plan §5.4 asks for a snapshot table: `solve` (full/interactive), `paint`, `exportSVG` for
  `ink-gesture` (MLS and ARAP) and `sketch.svg` (ARAP), using investigation §3.5 as the baseline.
- Investigation §3.5 baselines: ink MLS full 2.0–8.1 ms, interactive 1.7 ms, patch 2.4–7.3 ms,
  export 7.5–13.1 ms; ink ARAP full 10.1–27.2 ms, interactive 0.5–1.0 ms; sketch mesh 140 ms, full
  ARAP 154 ms, interactive 0.4–2.3 ms, patch 12.1 ms, export 31.6 ms.
- Do not assert absolute timings in tests; the bench from task 10 and the review table are evidence.
- The interactive path must not regress: the demo still full-solves (D1), so "interactive playback"
  refers to `RigSession.solve({interactive:true})` cost and the demo's per-frame paint cost.
- `npm run bench` runs `vitest bench` and picks up `packages/view/bench/paths.bench.ts`.
- The animation demo's HUD exposes solve/patch/frame timings; a browser measurement can read
  `animation-solve`/`animation-patch` while playing.
- No test may depend on machine speed; record the machine, OS, Node, and Chromium versions.

---

## Gate checklist (plan §7)

Run and record the command, the observed result, and any deviation:

1. **Build and typecheck**
   - `npm run build --workspace @big-rig/view`
   - `npm run typecheck`
   - `npm run build`
2. **Tests**
   - `npm test` — record files/tests.
   - `npm run test:e2e` — record editor/runtime/animation pass/skip counts.
   - `npm run bench` — record the view bench numbers.
3. **Runtime example**
   - The existing runtime spec passes unmodified; initial pose matches the committed posed SVG;
     reset restores source `d`; export unchanged.
4. **Animation demo**
   - `npx playwright test --project=animation-demo` passes; a paused frame is unchanged from the
     pre-migration frame at the same time; full solve is still used; scrub does not replace nodes.
5. **Editor**
   - Editor e2e passes; `ink-gesture` preview is byte-identical; `unsupported-content.svg` warnings are
     unchanged; the definition-path spec passes.
6. **One owner each**
   - sanitizer configuration: only `packages/view/src/sanitize.ts`;
   - artwork-path rule: only core's `isInsideNonRenderedContainer` + `deformedPathData`/
     `isArtworkRecord`;
   - preview tolerance: only `packages/view/src/tolerance.ts` (0.05);
   - record→DOM pairing: only `packages/view/src/pairing.ts`.
   - Grep evidence: no `dompurify` in `apps/`, no `PURIFY_CONFIG`, no `DRAG_PREVIEW_CURVE_TOLERANCE`,
     no second `NON_RENDERED_CONTAINERS`, no `0.04`.
7. **No unintended changes**
   - `git diff --stat fixtures/` empty.
   - No change to mesh generation, solvers, reconstruction, rig schema, or export output.
   - No new npm dependencies beyond the `dompurify` move.
   - No commits; working tree stays dirty.
8. **Docs**
   - Relative-link check over all changed Markdown files; report `checked/total`.
   - `packages/view/README.md` states the contract, invariants, and the interactive warm-start rule.

---

## Performance snapshot

Write `md/features/005_render_api/reviews/performance.md` (create `reviews/` if missing) with:

1. **Environment** — date, machine/CPU, OS, Node, Chromium/Playwright version, solver/fixture notes.
2. **Method** — public core/view API only; warm single runs (order-of-magnitude, not a benchmark
   suite); state exactly what each row measures. For the browser mount/remount number, use a
   temporary Playwright measurement of `view.remount()` on the demo (do not commit instrumentation).
3. **Table** with rows and columns:

   | Operation | ink-gesture MLS | ink-gesture ARAP | sketch ARAP |
   | --- | --- | --- | --- |
   | mount / remount (one-time, browser) | | | |
   | `solve()` full | | | |
   | `solve({interactive:true})` one step | | | |
   | `paint()` @0.01 (8 / 214 paths) | | | |
   | `paint()` @0.05 | | | |
   | `exportSVG()` | | | |

   - For `ink-gesture` ARAP call `session.setSolverOptions({ type: 'arap' })` (public API) and keep
     the saved pose (non-identity); ARAP's default `influence` is `'layer'`.
   - For `sketch` reuse the investigation method: `parseSvg` + `generateMesh` (+ pins if needed for
     a non-identity field) and a deterministic field; record mesh/setup time separately from the
     measured rows.
   - If a cell cannot be measured with the public API, write `not measured` and why; do not invent a
     number.
4. **Observations** — one-time mount; `paint()` performs no solve; a second `render()` at the same
   pose does not re-mount or re-sanitize; identity paint is a no-op or rest restore; no regression
   beyond order-of-magnitude on the demo's per-frame paint.
5. **Open point** — the unexplained 154 ms full ARAP solve on `sketch.svg` remains out of scope.

Do not edit docs to match numbers; if a number contradicts a doc claim, report it and fix only the
claim.

---

## Acceptance criteria

- Every gate in plan §7 has a recorded result.
- `reviews/performance.md` contains the table, method, environment, and observations.
- The final entry in [entry.md](entry.md) progress log lists task 11 with pass/fail, test/e2e/bench
  counts, fixture-diff status, and any deviations.
- No unresolved high-severity issue; lower-severity risks are listed with their task/decision.
- No commits.

## Out of scope / do not change

- Do not implement missing behaviour in this task; reopen the owning task.
- Do not tune tolerances, defaults, or radii to make numbers look better.
- Do not rewrite historical feature docs (`md/features/00[1-4]`), the plan, or the investigation.
- Do not add CI config, scripts, or dependencies.
- Do not change fixtures.

## Stop conditions

- A gate fails because of a real defect → stop, report the failing command/assertion, and identify the
  owning task. Fix only if the fix is a narrow integration issue; otherwise do not proceed.
- A documentation claim cannot be supported by the measured evidence → report it; do not fabricate.
- The bench or browser measurement is not reproducible twice → report both runs; do not pick the
  favourable one.
- `git diff` shows fixture or core-behaviour changes → stop and report before writing the review.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the full gate table (command → result), the performance table, and the review-file path.
