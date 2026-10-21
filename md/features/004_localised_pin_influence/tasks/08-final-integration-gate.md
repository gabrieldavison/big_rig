# 08 — Final integration gate

> **Revised 2026-10-21 (D8).** The confirmed-context phrase "adds locality (ARAP region + MLS
> compact support)" is superseded: MLS stays global and only ARAP is local. This gate was executed
> with ARAP-only locality; tasks 06/07 were not started.

Batch D · Depends on: 01–07 as executed · Blocks: —.

## Goal

Close the feature with evidence: full-suite validation across both apps, refreshed baselines and
benches, a single recorded measurement table, and documentation that matches the shipped behaviour
(including the phase 3 start/skip outcome). This is a validation and documentation task: no
production behaviour changes.

---

## Read first

- [../plan.md](../plan.md) §5, §6, §7, §8.
- [../investigation.md](../investigation.md) §3, §5, §6, §7.
- [entry.md](entry.md) (progress log, decisions D1–D7).
- Tasks 01–07 handoffs (whichever ran).
- `docs/technical-approach.md`, `docs/rig-format.md`, `docs/ui-guidelines.md`, `README.md`,
  `fixtures/README.md`.
- `packages/core/test/visual/*`, `apps/editor/test/m3-visual-export.spec.ts`,
  `apps/editor/test/ui-evidence.spec.ts`, `packages/core/bench/*.ts`.

---

## Confirmed context

- 004 changes default solver behaviour (`inversionPolicy`), adds locality (ARAP region + MLS compact
  support), and optionally path ownership. Feature 003's gates must still hold: ink-cage hash
  `3932f5f9…`, `solveArap` numeric behaviour (aside from the policy default), committed v1 rig
  round-trip, and the 33 ms interactive budget.
- The Details popover now shows the resolved influence radius; the committed fixture remains the
  old-rig compatibility proof.
- `npm run test:e2e` reuses existing servers by default; stale sibling-checkout servers may hold
  `:4780/:4781`. Use an isolated config, and record which one ran.

---

## Contract

### 1. Full gate

```bash
npm run typecheck
npm test
npm run test:e2e          # both projects, or an isolated config with the caveat stated
npm run bench
npm run build
```

### 2. Evidence

- Re-run the locality measurements from task 05: resolved radius, region counts (free/band/frozen),
  near/far-field displacement before/after, band-continuity bound, prepare/step/commit/drag-frame
  timings, fallback counts, and interactive-vs-commit max vertex delta.
- Re-confirm the reported symptom is fixed on the review pose: ARAP retained, no
  `solver-fallback-mls` on a finite path, neighbouring geometry stationary.
- If phase 3 ran, include cross-path freeze evidence and ownership cost; if skipped, state why
  (task 05 decision) and mark batch C as not required.
- Old-rig compatibility: the committed ink/MLS fixture loads, poses, and exports unchanged (or with
  its documented provenance refresh), and a rig without `influenceRadius` loads as `'auto'`.

### 3. Documentation consistency

- Every numeric claim in `docs/technical-approach.md`, `README.md`, `docs/rig-format.md`,
  `docs/ui-guidelines.md`, and `fixtures/README.md` matches a measurement in the handoff;
  environment-specific numbers labelled.
- No doc still claims: global MLS is the default behaviour, inversion always falls back to MLS, the
  influence model is unchanged, or that there is no radius/locality option.
- P2/P4/P5 and other unapproved work stay listed as unapproved where referenced; `strength` still
  cancelling in MLS is documented as a limitation.
- Scripted relative-link check over all changed Markdown files.

### 4. Entry update

- Append one progress entry per completed task to [entry.md](entry.md) that does not already have one,
  including validation results, measured numbers, and deviations. Mark this task complete only after
  the full gate passes.

---

## Validation

- All commands above pass.
- Visual tests are deterministic and only re-baselined where the approved behaviour moved.
- Docs claims are traceable to measurements; no unsupported assertions.
- No production behaviour changed in this task (tests/benches/docs only), except test fixtures the
  plan explicitly allows.

---

## Acceptance criteria

- Full suite, e2e (editor + runtime), bench, build, and typecheck pass.
- Recorded numbers cover radius/region, locality before/after, band bound, timings, fallbacks, and
  (if applicable) ownership.
- Docs state the new behaviour and its limits; the phase 3 outcome is explicit.
- No unresolved high-severity issue; no P2/P4/P5 or `strength` work introduced.

## Out of scope / do not change

- Do not change production code to make a baseline pass; re-baseline only where the approved change
  legitimately moves output.
- Do not retune the radius multiplier or band ratio here.
- Do not regenerate the committed fixture pose.
- Do not bump `RIG_VERSION` or `MESH_GENERATOR_VERSION`.
- Do not start phase 3 if it was skipped; do not skip it if task 05 recorded that it is required.

## Stop conditions

- The committed rig no longer round-trips → stop; this is a blocker.
- A documentation claim cannot be supported by a measurement → mark it unverified rather than
  asserting it, and report it.
- A high-severity regression appears (ink loss, non-deterministic commits, lost locality) → stop and
  report with the failing measurement.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the full measurement table, the exact commands and results, the phase 3 outcome, and any
remaining unverified claim.
