# 05 — Phase 2 diagnostics, benches, baselines, docs, batch gate

> **Partially superseded 2026-10-21 (D8).** The compact-MLS references in §4 Documentation and the
> "MLS far field = 0" expectation in Validation are superseded: MLS stays global. The rest of the
> task (ARAP locality, diagnostics, benches, docs, phase 3 decision) was executed as written.

Batch B · Depends on: 03, 04 · Blocks: 06, 08.

## Goal

Close phase 2 with evidence: expose the resolved influence radius as a read-only diagnostic (no new
control), refresh benches and visual baselines, update documentation to the new locality behaviour,
and run the full batch gate including the decision point for phase 3.

---

## Read first

- [../plan.md](../plan.md) §3.2, §5 (validation), §6, §7.
- [../investigation.md](../investigation.md) §3, §5, §6, §7.
- `apps/editor/src/components/DetailsPopover.tsx`, `apps/editor/src/App.tsx` / inspector prop wiring,
  `apps/editor/src/state/editorState.ts` (diagnostics plumbing), `docs/ui-guidelines.md`.
- `packages/core/src/session/session.ts` (`influenceRadius`, added in task 03).
- `packages/core/bench/m2.bench.ts`, `packages/core/bench/mesh.bench.ts`.
- `packages/core/test/visual/m3-visual.test.ts`, `apps/editor/test/m3-visual-export.spec.ts`.
- `docs/technical-approach.md`, `docs/rig-format.md`, `README.md`, `fixtures/README.md`.

---

## Confirmed context

- The Details popover already renders solver readouts (`details-solver-type`, weights, tolerance,
  current type) and is the established place for read-only diagnostics.
- `RigSession.influenceRadius` exists after task 03; MLS/session field wiring and the ARAP region are
  in place after tasks 03–04.
- Feature 003 docs numbers (mesh counts, prepare/step/commit timings, settle delta, fallback counts,
  field-grid dimensions) were recorded on Apple M1 Pro / macOS Darwin 27.0.0 / Node 24.18.0 /
  Playwright 1.64.1 and are labelled as environment-specific. New numbers must follow the same style.
- `npm run test:e2e` reuses existing servers by default; stale servers from the sibling checkout may
  hold `:4780/:4781` — use an isolated config and say so.
- The committed fixture is ink/MLS; nothing here requires regenerating it, but if serialized options
  now carry `influenceRadius`, note whether the file was refreshed and why (provenance-only).

---

## Contract

### 1. Read-only diagnostic (no control)

- Add `details-solver-influence` to the Details popover showing the resolved radius in viewBox units
  (e.g. `12 units (auto)` when the option is `'auto'`, or `7.5 units` when explicit).
- No input, no slider, no new mesh/solver control. Keyboard focus behaviour must not change.
- Update `docs/ui-guidelines.md` with the readout; no new section beyond the solver diagnostics.
- Add/extend an e2e assertion in `apps/editor/test/status-details.spec.ts` (or the relevant spec) for
  the readout.

### 2. Benches

- `packages/core/bench/m2.bench.ts`: measure prepare and one warm-started step **with** the region
  restriction, plus a full commit; keep MLS labelled selectable; add a locality probe only if it is
  cheap and deterministic (for example far-field max displacement as a correctness guard, not a
  timing).
- `packages/core/bench/mesh.bench.ts` is unchanged (no mesh change in phase 2).
- Record prepare/step/commit/drag-frame numbers with the environment label.

### 3. Visual baselines

- Re-baseline `packages/core/test/visual/m3-visual.test.ts` and
  `apps/editor/test/m3-visual-export.spec.ts` only where locality legitimately changes the pose.
- Keep the no-op identity check, preview/export equality, and the ink-coverage checks intact; do not
  weaken thresholds to make them pass.
- Produce a before/after visual record for the review pose: the far side stays put, no crease at the
  region edge, no ink loss.

### 4. Documentation

- `docs/technical-approach.md`: region/band definition, auto radius and constants, MLS compact
  kernel, posed-pin region union, prepared-key implications, updated locality table (near/far field
  before/after), updated performance numbers, and limitations (band crease risk, radius bluntness on
  coarse cages, `strength` still cancels for MLS).
- `docs/rig-format.md`: optional `solver.options.influenceRadius` (`'auto'` or units), old-rig
  default `'auto'`, no rig version bump.
- `README.md`: one behaviour note — pin drags are local, and a folded ARAP result is warned (task 01)
  rather than replaced by MLS.
- `fixtures/README.md`: only if the committed rig is regenerated for provenance.

### 5. Phase 3 decision point

Record, in the handoff and in the progress entry, whether phase 2 still moves neighbouring artwork
pieces that the user judges independent. If yes → task 06/07 proceed. If no → skip 06/07, mark batch C
as not required, and go to task 08. Do not start phase 3 without that explicit statement.

---

## Validation

```bash
npm run typecheck
npm test
npx playwright test --config <isolated editor config>   # or npm run test:e2e:editor after stopping stale servers
npm run bench
npm run build
```

Plus:

- Locality evidence: far-field (>40u) mean displacement `0` for ARAP and MLS; bitwise-zero test still
  green; band-continuity bound recorded.
- Prepared-cache behaviour unchanged: position-only drags do not re-prepare (existing tests).
- Ink hash gate (`3932f5f9…`) and ARAP hash gate still pass.
- Link check over changed Markdown files.
- The committed rig loads, poses, and exports unchanged (unless deliberately regenerated for
  provenance).

---

## Acceptance criteria

- The resolved radius is visible as a read-only diagnostic; no new control exists.
- Benches and visual baselines reflect the new locality; no check was weakened.
- Docs state the region/band/compact-MLS behaviour with measured numbers and honest limitations.
- The full gate passes, and the phase 3 start/skip decision is recorded with evidence.

## Out of scope / do not change

- No solver algorithm changes (03/04 are final for phase 2).
- No mesh/cage changes, no schema version bump, no new UI controls.
- No P2/P4/P5 work, no `strength` redefinition.
- Do not regenerate the committed fixture except for provenance, and never change its pose.

## Stop conditions

- A baseline can only pass by weakening an identity/equality check → stop and report.
- The visual review shows an unacceptable crease or lost locality that the contract cannot absorb →
  report the measurements and options (radius/band) without retuning them silently.
- The phase 3 decision is ambiguous → stop and ask; do not start 06.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the full measurement table (radius, region counts, near/far-field before/after, band bound,
prepare/step/commit/frame ms, fallback counts), the e2e/bench/build results, the phase 3 decision, and
every baseline or doc number changed.
