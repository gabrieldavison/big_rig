# 24 — Final acceptance and performance pass

Batch E (M5) · Depends on: 01–23 · Blocks: none.

## Goal

Verify the whole product against the approved acceptance criteria and performance targets on
the real `ink-gesture.svg` and the saved rig. Produce the final acceptance artifact. This is a
validation task, not a feature-development task.

## Read first

- [../plan.md](../plan.md) §1 (outcomes), §10 Milestone 5, §11 (validation), §12 (targets),
  §15 (definition of done).
- [../investigation.md](../investigation.md) §3 (artwork), §9 (contract).
- M2/M3/M4 reviews, `fixtures/README.md`, and all docs.

## Contract

1. Run the complete automated suite from a clean install:
   ```bash
   npm install
   npm run typecheck
   npm test
   npm run test:e2e
   npm run build
   npm run bench
   ```
2. Run the manual acceptance checklist from plan §11.5 on the fixture:
   - import and render fidelity;
   - shape-following mesh;
   - arbitrary pins;
   - fixed vs movable behavior;
   - continuous recognizable deformation;
   - controllability vs global distortion;
   - exact reset;
   - export opens in browser/vector editor;
   - save/load reproduces the pose;
   - runtime example reproduces it through the public API;
   - warnings/limitations are visible.
3. Verify all 11 acceptance criteria from the user's specification and the additional
   engineering criteria:
   - no-op fidelity;
   - no accumulated drift;
   - holes/fill rules;
   - disconnected subpaths;
   - preview/export consistency;
   - graceful invalid/unsupported input;
   - security;
   - performance.
4. Verify performance against the plan targets and record actual numbers:
   - mesh generation;
   - interactive solve + preview;
   - export;
   - mesh/solver scale.
5. Write `md/features/001_initial_implementation/acceptance.md` with:
   - a criteria table (pass / pass-with-caveat / fail / unverified);
   - commands and results;
   - measurements and environment;
   - known limitations and residual risks;
   - links to the reviews/docs/fixtures;
   - a final verdict.
6. Update the task status/progress in `entry.md`.

## Validation

All commands above; plus the manual checklist and any browser/vector-editor checks available.

## Acceptance criteria

- Every acceptance criterion is marked with evidence, not assumption.
- Automated checks pass, or failures are documented with a precise reproduction.
- Performance is measured against the targets.
- Manual/visual checks are either completed or explicitly marked unverified with a reason.
- The final verdict is honest and traceable to evidence.

## Out of scope / do not change

- Do not implement new features or refactor unrelated code.
- Do not weaken tests or acceptance criteria to get a pass.
- Do not claim manual/visual verification that was not performed.
- Do not edit planning artifacts except the acceptance report and progress notes.

## Stop conditions

- Any acceptance criterion fails → stop and report; route back to the owning task rather than
  patching around it here.
- A failure requires a contract change → stop and request approval.
- The environment cannot perform a required visual/browser check → mark it unverified and
  report; do not silently pass it.
- Performance misses the target with no documented mitigation → stop and report options.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the acceptance report path, criteria table, measurements,
and final verdict.
