# 10 — Living docs: describe the single-solver engine and the folded example

Batch D · Depends on: 09 · Blocks: 11.

## Goal

Rewrite (not just trim) the living documentation so it describes the shipped engine: one ARAP
solver, no fallback policy, no `outside: 'mls'`, a thrown non-finite error, a reduced rig solver
block, and an example pose that folds and warns.

Historical `md/features/001-005` records stay untouched.

---

## Read first

- [../plan.md](../plan.md) §4.8 (doc inventory), §6 risk "Docs drift".
- [../investigation.md](../investigation.md) §3.4, §3.5.
- `docs/rig-format.md:14-40,78-95,150-175,240-340`.
- `docs/technical-approach.md:20-40,160-190,270-330,360-380,470-520,520-565,580-605`.
- `docs/ui-guidelines.md:60-75,270-315`.
- `README.md:15-30,75-90,160-200,300-345`.
- `fixtures/README.md` (already rewritten in task 05 — use it as the source of truth for the fold).

## Confirmed context

- The rig solver block after task 04 is `solver: { options: { maxIterations, tolerance, weights,
  influenceRadius?, influence? } }`; no `type`, `fallback`, or `inversionPolicy`.
- Legacy documents keep loading because Zod strips unknown keys; there is no migration step and no
  version bump (`RIG_VERSION` stays 1).
- `SolveError` (`code: 'non-finite-solve'`) is thrown by the ARAP solve paths and propagates out of
  `RigSession.solve()`; the editor shows it as a status message.
- The deformation field has no outside option; points outside the mesh take the nearest-point
  mapping, and posed clicks outside the mesh are still rejected (`pin-outside-posed-mesh`).
- The example pose folds (4 inverted triangles) and surfaces `arap-inverted-triangles`; the solve is
  ~760 ms on the ink cage.
- Historical MLS performance numbers (4 ms / ~30× faster than ARAP) are no longer a product claim
  and must not remain as a recommendation.

## Contract

### `docs/rig-format.md`

- Format table and solver table: remove `type`, `options.fallback`, `options.inversionPolicy`
  rows; keep `maxIterations`, `tolerance`, `weights`, `influenceRadius`, `influence` and state their
  defaults.
- Replace the "which solver is stored" prose with: one ARAP solver; the committed example stores the
  default options.
- Update the example document block (no `type`/`fallback`/`inversionPolicy`).
- Add a short "Reading older files" paragraph: documents may contain `solver.type`,
  `solver.options.fallback`, and `solver.options.inversionPolicy`; they are accepted and ignored
  (unknown keys are stripped), `type: "mls"` included, and the rig then solves as ARAP. No version
  bump, no migration.
- Update the load/serialize/public-API sections that mention `solveWithFallback`,
  `SolverType`, or the MLS exports; the public API list must match the task-02/03 barrels exactly.
- Leave the versioning section's general policy text intact apart from the note above.

### `docs/technical-approach.md`

| Section | Rewrite as |
| --- | --- |
| pipeline overview (`:29`) | one solver, no fallback stage |
| "Solvers" / default (`:163-187`) | ARAP only; the reduced option shape; whole-layer vs local influence unchanged |
| fallback policy (`:280-292`) | delete; replace with "Non-finite output is a `SolveError` (`non-finite-solve`); finite inversion and non-convergence stay warnings" |
| `### MLS (selectable, global)` (`:298-325`) | delete the subsection; keep any measurement that is still true for ARAP, drop MLS claims |
| outside mapping (`:369-373`) | nearest-point only; remove the `mls` discontinuity measurement and its trade-off |
| performance tables (`:478-515`) | remove the MLS rows; keep ARAP/preview/reset numbers with their environment note |
| compromises (`:526-560`) | remove MLS/fallback items; keep the inversion/non-convergence limitation and state that the example pose demonstrates it; keep outside-mesh nearest limitation without the MLS comparison |
| future work (`:585-601`) | remove MLS-related items; do not add new speculative work |
| M2/M3/M4 links | keep, but ensure the prose no longer claims the example is MLS-generated |

### `docs/ui-guidelines.md`

- Solver inspector rows: Influence and Max iterations only; remove the Type/Fallback/Inversion
  descriptions.
- Status/Details copy: `ARAP`, whole-layer/local influence text; remove `MLS global`.
- Keep the "solver status hidden at narrow widths" rule unchanged.

### `README.md`

- Feature list: replace "ARAP by default; MLS remains selectable" with the single-solver statement
  and keep the cage/influence description.
- Fixture description: the example pose folds under ARAP and surfaces `arap-inverted-triangles`.
- Limitations: remove MLS globality/compact-support items; keep ARAP inversion, thin bridges,
  outside-mesh nearest behaviour.
- Bench notes: no MLS benchmark; do not claim MLS timings.
- Keep commands, package layout, and the "what it is and is not" structure.

### `fixtures/README.md`

No change expected (task 05 owns it); verify it is consistent and report if not.

## Rules

- Rewrite claims to match code; do not leave an empty heading, a dangling "see MLS above", or a
  reference to a removed symbol.
- Keep repo-relative links valid; if a section is deleted, remove links to it.
- Do not invent new performance numbers. Quote a measurement only if it was measured in this feature
  (the example fold, the ~760 ms example solve) or already exists and is still true.
- Mark historical measurements as historical where they remain (for example the M2 review link).

## Validation

```bash
rg -ni "mls|fallback|inversionpolicy|solveWithFallback|SolverType|OutsideFallback" README.md docs/ fixtures/README.md
npx markdown-link-check --help >/dev/null 2>&1 || true   # optional; at minimum verify links by hand
rg -n "arap-non-finite|solver-fallback-mls|outside: 'mls'|MLS global" README.md docs/ fixtures/README.md
```

Expected: the first grep returns no matches outside clearly marked historical context (target: zero);
the second returns nothing. Verify every relative link in the edited files resolves on disk.

## Acceptance criteria

- Living docs describe exactly one ARAP solver, the reduced options, the thrown non-finite error, and
  nearest-only outside mapping.
- Legacy-key tolerance is documented in `docs/rig-format.md`.
- The example fixture's fold and warning are documented in `README.md` and
  `docs/technical-approach.md`.
- No doc claims MLS selection, an MLS fallback, or MLS performance as current behaviour.
- All edited relative links resolve.

## Out of scope / do not change

- Do not touch `md/features/001-005` (historical records) or their review assets.
- Do not modify code, tests, fixtures, or app source.
- Do not add new sections beyond what replaces removed content.

## Stop conditions

- A doc statement cannot be made true without a code change → stop and report; do not write a claim
  the code does not implement.
- Removing a section breaks a link from another living doc that is not in scope → report the
  cross-reference; it must be fixed here, not left dangling.
- The documented default values disagree with `DEFAULT_SOLVER_OPTIONS`/`rig-format` → stop and
  report the mismatch (code or docs, do not guess).

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
List every deleted subsection and every surviving historical reference, plus the grep output for
`mls|fallback|inversionPolicy`.
