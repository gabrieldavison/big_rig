# 05 — Integration gate, baselines, benches, and documentation

Batch C · Depends on: 01–04 · Blocks: —.

## Goal

Close the feature with evidence: full-suite validation, refreshed visual/perf baselines, recorded
numbers for the new defaults, and documentation that no longer describes MLS/ink as the defaults.

This is a validation and documentation task. It may adjust tests, benches, and docs; it must not
change production behaviour.

---

## Read first

- [../plan.md](../plan.md) §5 (validation), §6 (risks), §7 (definition of done), §8 (future work).
- [../investigation.md](../investigation.md) §3.5, §6, §7.
- `docs/technical-approach.md`, `docs/rig-format.md`, `docs/ui-guidelines.md`, `README.md`,
  `fixtures/README.md`.
- `packages/core/test/visual/m3-visual.test.ts`, `packages/core/test/visual/raster.ts`.
- `apps/editor/test/m3-visual-export.spec.ts`, `apps/editor/test/ui-evidence.spec.ts`.
- `packages/core/bench/m2.bench.ts`, `packages/core/bench/mesh.bench.ts`.
- Tasks 01–04 handoffs.

---

## Confirmed context

- `docs/technical-approach.md` currently states that the default solver is rigid MLS, documents the
  ink-conforming mesh and hole counts, and reports ARAP at ~133 ms missing the <33 ms target.
- `README.md` describes the warp as "the rest mesh follows the ink silhouette".
- `docs/rig-format.md` documents the five required generator options and the optional
  `maxComponents`.
- Visual tests encode fixture pixel differences and may assert exact counts.
- Benches encode the old default solver/mesh.
- The committed rig remains ink/MLS by design and must continue to prove old-rig compatibility.

---

## Contract

### 1. Refresh baselines and benches

- `packages/core/test/visual/m3-visual.test.ts`: re-baseline metrics that legitimately changed with
  the outer cage and ARAP default. Keep the no-op identity check and preview/export equality checks;
  do not weaken them.
- `apps/editor/test/m3-visual-export.spec.ts`: update any default-dependent expectation; keep the
  preview-vs-export comparison.
- `packages/core/bench/mesh.bench.ts`: measure both cage modes and record counts/time.
- `packages/core/bench/m2.bench.ts`: relabel MLS as selectable, measure commit ARAP and the new
  prepared prepare/step path.
- Optional: regenerate `apps/editor/test/ui-evidence.spec.ts` screenshots with
  `UI_WRITE_EVIDENCE=1`; ordinary runs must still skip.

### 2. Record numbers

Record in the handoff and in `docs/technical-approach.md`:

- outer cage fixture vertices / triangles / components / generation ms;
- ink cage counts (regression);
- `prepareArap` ms and one interactive step ms (core and browser status);
- commit solve ms and iteration count;
- fallback count on a multi-pin fixture pose;
- max vertex delta between the interactive result and the commit solve (settle);
- drag frame total.

### 3. Documentation

Update, with measured numbers and without overstating:

- `docs/technical-approach.md`:
  - pipeline diagram and mesh section: `cage: 'outer' | 'ink'`, defaults (dilation 0.5, outer
    target edge 3.0, ink 1.0), no hole subtraction in outer mode, one `MeshData` with components;
  - solver section: ARAP default, prepared session, one interactive step vs full commit, MLS
    selectable, unchanged fallback policy;
  - performance table: new mesh and solver numbers, including the known interactive caveat;
  - limitations: remove "global MLS behavior" as the default description; keep it as an MLS
    limitation; keep thin-geometry/faceting caveats;
  - future improvements: list P2–P5 as **unapproved possibilities**, distinct from decided work.
- `docs/rig-format.md`: optional `cage` generator option; old rigs default to `'ink'`; no schema
  version bump.
- `docs/ui-guidelines.md`: Cage control in Document → Mesh, its helper text, and busy/disabled
  behaviour.
- `README.md`: defaults, cage control, and any sentence that says the mesh follows the ink
  silhouette.
- `fixtures/README.md`: generator version/options if task 01 changed them.

### 4. Final gate

Run from the repository root:

```bash
npm run typecheck
npm test
npm run test:e2e
npm run bench
npm run build
```

Confirm:

- ink mode hash from task 01 still matches;
- the committed v1 rig loads, poses, and exports unchanged (pixel/byte evidence);
- cage toggle preserves pins and is undoable;
- default solver is ARAP, MLS selectable, no unexpected `solver-fallback-mls` on the review pose;
- docs links resolve (scripted relative-link check);
- no P2–P5 code or docs claims were introduced.

### 5. Entry update

Append one progress entry per completed task to [entry.md](entry.md), including validation results
and deviations. Mark this task complete only after the full gate passes.

---

## Validation

- All commands above pass.
- Visual tests are deterministic and only re-baselined where the new defaults legitimately change
  output.
- Documentation claims match measured values; environment-specific numbers are labelled as such.
- No production behaviour changed in this task (tests/benches/docs only), except test fixtures that
  the plan explicitly allows.

## Acceptance criteria

- Full suite, e2e, bench, build, and typecheck pass.
- Recorded numbers cover mesh, prepare, step, commit, fallback, and settle.
- Docs state the new defaults and why the MLS default was reversed; P2–P5 are clearly unapproved.
- Old-rig compatibility evidence is included.
- No unresolved high-severity issue.

## Out of scope / do not change

- Do not implement P2 (texture preview), P3 (pin radius), P4 (tolerance unification), or P5.
- Do not change production code to make a baseline pass; re-baseline only where the approved change
  legitimately moves output.
- Do not regenerate the committed fixture pose.
- Do not bump the rig version.

## Stop conditions

- The settle delta, ARAP inversion rate, or coarse-cage faceting is unacceptable for the review pose
  → report the measurements and the options; do not silently retune the cage density.
- The committed rig no longer round-trips → stop; this is a blocker.
- A doc claim cannot be supported by a measurement → mark it unverified instead of asserting it.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the full measurement table and the exact commands/results.
