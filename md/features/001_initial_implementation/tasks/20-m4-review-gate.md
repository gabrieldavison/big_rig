# 20 — M4 persistence review gate

Batch D (M4) · Depends on: 18, 19 · Blocks: 21+.

## Goal

Verify Milestone 4: rig save/load round-trips, reproduces the exact pose, validates bad input,
and integrates cleanly with undo/redo and dirty-state handling. Produce the M4 review artifact.

## Read first

- [../plan.md](../plan.md) §10 Milestone 4, §11.2 (workflow tests), §11.5 (manual checklist).
- [../investigation.md](../investigation.md) §7–8.
- Tasks 18 (schema/persistence), 19 (editor save/load), 13 (history), 17 (export gate).

## Contract

1. Run the persistence checks:
   - create a posed rig on `ink-gesture.svg`;
   - save paired and embedded rigs;
   - reload each and compare mesh, pins, positions, solver settings, and rendered geometry;
   - confirm source mismatch, invalid JSON, invalid indices, and hash mismatch behavior;
   - confirm undo/redo and dirty-state behavior across load.
2. Verify determinism:
   - serialization is stable for identical state;
   - loading and re-saving produces an equivalent rig (allow timestamps/meta differences only).
3. Write `md/features/001_initial_implementation/reviews/m4-review.md` with:
   - commands/results;
   - round-trip evidence and any differences;
   - invalid-input behavior;
   - history/dirty-state behavior;
   - residual portability risks;
   - gate decision: pass, pass-with-caveats, or block.
4. Update the task status/progress in `entry.md`.

## Validation

Run at minimum:

```bash
npm run typecheck
npm test
npm run test:e2e
```

Plus the save/load manual check from plan §11.5.

## Acceptance criteria

- A saved rig reloads and reproduces the same pose.
- Paired and embedded modes both work.
- Invalid/mismatched rigs fail safely.
- Undo/redo and dirty-state behavior are consistent.
- The review records evidence and a gate decision.

## Out of scope / do not change

- Do not implement the runtime example or docs.
- Do not change the rig schema/format to make a test pass; report the issue.
- Do not accept silent pose drift or silent pin loss.
- Do not edit the fixture or planning artifacts beyond the review artifact and progress notes.

## Stop conditions

- Save/load does not reproduce the pose exactly → stop and report the diff.
- Invalid input can corrupt the current document → stop; this is a data-loss risk.
- Undo/redo after load is inconsistent → stop.
- Persistence depends on editor-only state → report and fix in task 18/19, not by weakening
  the portability contract.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the review path, round-trip evidence, and gate decision.
