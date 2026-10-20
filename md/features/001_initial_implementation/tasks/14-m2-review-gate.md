# 14 — M2 evaluation and solver decision gate

Batch B (M2) · Depends on: 09–13 · Blocks: 15+.

## Goal

Measure and evaluate the Milestone 2 result on `ink-gesture.svg`: mesh generation, ARAP and
MLS behavior, interactive performance, reset fidelity, and inversion/fallback handling.
Produce a review artifact and an explicit recommendation about the default solver. Do not
start Milestone 3 work.

## Read first

- [../plan.md](../plan.md) §10 Milestone 2, §11.4 (benchmark), §12 (targets), §14.1 (default
  solver open point).
- [../investigation.md](../investigation.md) §3.3 (mesh prototype), §5.3 (solver trade-offs),
  §8 (risks).
- Tasks 09–13 results and any recorded deviations.

## Contract

1. Add benchmark coverage if not already present:
   - mesh generation at default settings;
   - ARAP solve and field evaluation;
   - MLS solve and field evaluation;
   - preview path regeneration;
   - a repeated pose/reset loop for drift.
   Use `vitest bench` (the task-01 `npm run bench` script) or an equivalent script already
   accepted by the repository.
2. Evaluate the fixture with a meaningful pose:
   - at least one fixed torso pin;
   - at least two movable limb pins;
   - a pose that exercises nearby disconnected thin marks.
   Record the exact pin coordinates and names used.
3. Compare ARAP and MLS:
   - visual continuity and local shape preservation;
   - behavior of thin/disconnected marks;
   - creases/folds/inverted triangles;
   - reset and no-drift behavior;
   - solve/preview timings.
   Use browser screenshots if available; otherwise describe the evidence precisely and mark
   visual verification as unverified.
4. Write `md/features/001_initial_implementation/reviews/m2-review.md` containing:
   - commands run and results;
   - mesh stats and timings;
   - ARAP vs MLS observations and screenshots/links;
   - inversion/fallback observations;
   - performance vs the plan targets;
   - residual risks;
   - a clear recommendation: keep ARAP default, switch to MLS, or keep evaluating.
5. Update the task status/progress in `entry.md` and record any deviations.

## Validation

Run at minimum:

```bash
npm run typecheck
npm test
npm run test:e2e
npm run bench
```

Plus the manual checklist from plan §11.5 relevant to M2:

- import the fixture, place pins, lock some, drag others;
- confirm continuous, recognizable deformation;
- reset and confirm exact restoration;
- repeat pose/reset several times and confirm no drift;
- confirm warnings are visible for any inversion/fallback.

## Acceptance criteria

- The M2 evidence is recorded with reproducible pin coordinates and measurements.
- The ARAP/MLS comparison is concrete, not a preference statement.
- Performance targets are measured and pass or have a documented mitigation.
- A default-solver recommendation is explicit and flagged for approval.
- No Milestone 3 implementation has begun.

## Out of scope / do not change

- Do not implement adaptive Bézier export, export structure, persistence, or the runtime.
- Do not change the default solver without explicit approval; recommend instead.
- Do not tune the mesh/solver behind the scenes to make the report look better; record any
  tuning as a proposal.
- Do not edit the fixture or planning artifacts beyond the review artifact and progress notes.

## Stop conditions

- The fixture cannot be posed convincingly with either solver → stop and report the failing
  pose and evidence; do not proceed to M3 as if M2 passed.
- Interactive updates consistently exceed the target with no reasonable mitigation → stop and
  report options (mesh density, preview tolerance, worker) before continuing.
- Visual verification is unavailable and the automated evidence is insufficient to decide →
  mark the gate unverified and request human review.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the review path, exact pin coordinates, measurements, and
the recommended default with its evidence.
