# 09 — Playwright spec updates for the single-solver editor and regenerated fixture

Batch C · Depends on: 08 · Blocks: 10, 11.

## Goal

Bring every browser spec in line with the editor UI, the runtime metadata, and the regenerated
(folded) example fixture. No production code changes.

---

## Read first

- [../plan.md](../plan.md) §4.7 (Playwright rows), §5.2 (behavioural checks).
- [../investigation.md](../investigation.md) §3.4 (the fold and its warning).
- `apps/editor/test/example-fixtures.spec.ts:110-160`.
- `apps/editor/test/inspector-history.spec.ts:379-466`.
- `apps/editor/test/editor.spec.ts:402-430`.
- `apps/editor/test/status-details.spec.ts:79-104`.
- `apps/editor/test/interactive-drag.spec.ts:20-130`.
- `apps/editor/test/rig-save-load.spec.ts:95-120`.
- `apps/runtime-example/test/runtime.spec.ts:1-30,95-110,255-290` (metadata assertions and the app-scoped
  golden `test/fixtures/ink-gesture.editor-defaults.posed.svg`).
- `apps/editor/test/mesh-cage.spec.ts:165-180`.
- `apps/editor/test/editorHelpers.ts:295-320` (`expectWarningsBadgeAbsent`).

## Confirmed context

- Task 07 removed `inspector-solver-type`, `inspector-solver-fallback`, and
  `inspector-solver-inversion`; `inspector-solver-current` still exists and reads `ARAP`.
- Task 08 changed `window.bigRig.solver` to `{ maxIterations, tolerance }`; the visible text
  `ARAP · max 64 iterations` is unchanged (`runtime.spec.ts:102` stays).
- Task 05 regenerated the committed fixture with plain ARAP defaults; loading it now produces one
  `arap-inverted-triangles` warning, so specs that loaded the example and asserted "no warnings"
  must assert the warning instead.
- The editor coalesces solver warnings per code, so the example load yields exactly one warning row
  for `arap-inverted-triangles`; confirm the rendered count before asserting a number.
- `expectWarningsBadgeAbsent(page)` is a helper that asserts the badge is hidden; it remains valid
  for non-fixture flows that do not fold.

## Contract

| Spec | Change |
| --- | --- |
| `example-fixtures.spec.ts` | `status-solver-type` → `ARAP`; replace the "no warnings" assertions (`:123-124`) with: the warnings badge is visible, `details-warnings` is `1` (confirm), and the warning list contains `arap-inverted-triangles`. Keep the source hash, pin, mesh-provenance (`ink` cage, 1.0 units, build time `—`), path-data equality, and byte-identical export assertions |
| `inspector-history.spec.ts` | Delete the whole `changing solver type re-solves the current pose` test (`:379-466`). Its non-solver assertions (pin creation, lock, drag, undo/redo of pins) are already covered by other tests in the file — verify that before deleting and report any behaviour that loses coverage |
| `editor.spec.ts` | In `advanced mesh and solver disclosures…`: replace the hidden/visible assertions on `inspector-solver-type` with `inspector-solver-influence`; delete the fallback/inversion visibility assertions (`:426-427`); keep the iterations assertion |
| `status-details.spec.ts` | Rewrite `Details influence readout is ARAP-only and marks MLS as global` as `Details influence readout is ARAP-only`: whole-layer default text, switch to `local`, assert `12 units (auto)`; delete the MLS select and `MLS global` assertions. Keep the `—` empty-state assertions (`:155,171`) |
| `interactive-drag.spec.ts` | Remove the three `solver-fallback-mls` negative assertions (`:67,84,127`) and the fallback wording in the comment at `:121`; keep the ARAP status assertions, `expectWarningsBadgeAbsent` where it applies, and the inversion-warning assertion after a folding drag |
| `rig-save-load.spec.ts` | `expect(document.solver.type).toBe('arap')` (`:112`) becomes an assertion on the persisted options (for example `maxIterations`/`influence` equal the session values), and assert the serialized solver has no `type`/`fallback`/`inversionPolicy` keys |
| `runtime.spec.ts` | Remove `solverType` from the metadata object and its assertion (`:270,285`); assert `api.solver` deep-equals `{ maxIterations: 64, tolerance: 1e-6 }` and stays frozen. Also confirm the golden app fixture `apps/runtime-example/test/fixtures/ink-gesture.editor-defaults.posed.svg` still matches (it is generated from fixture pins + editor defaults, so a canonical-fixture regeneration must not change it; if it does, stop — the pins changed) |
| `mesh-cage.spec.ts` | Comment only: no "fall back to MLS" wording (`:171`) |
| `responsive.spec.ts` | No change expected (status item still renders `ARAP`); run it to confirm |

Rules:

- Do not weaken assertions: replace removed-state assertions with the new-state equivalent, do not
  delete a test to make it pass (the one exception is the solver-type toggle test, which has no
  equivalent).
- Do not add waits/timeouts; the fixture commit solve is ~760 ms, so if a spec already waits for the
  status message or the dirty flag, keep that pattern.
- Do not edit `apps/*/src` from this task.

## Validation

```bash
npm run build
npm run test:e2e
```

Also run the individual projects while iterating:

```bash
npm run test:e2e:editor
npm run test:e2e:runtime
```

Expected: all three Playwright projects green. Record total spec counts and any test that became
meaningfully slower because of the ARAP fixture solve.

## Acceptance criteria

- No spec references `inspector-solver-type`, `inspector-solver-fallback`,
  `inspector-solver-inversion`, `solver-fallback-mls`, `MLS`, or `api.solver.type`.
- The example-fixture spec asserts the folded ARAP warning and still proves preview/export equality.
- The runtime spec asserts the reduced frozen solver metadata.
- No production file is modified by this task.

## Out of scope / do not change

- Do not change the editor layout, status copy, or runtime UI to make a spec pass; report instead.
- Do not update `docs/`, `README.md`, or `fixtures/README.md` (task 10).
- Do not add new Playwright projects, fixtures, or helpers.

## Stop conditions

- A failing spec reveals a production behaviour bug (not just a stale assertion) → stop and report;
  fix belongs to task 07/08 or a new task.
- The example-fixture spec cannot pass because the editor does not surface the load-time solve
  warning → stop and report the editor behaviour; do not delete the warning assertion.
- `npm run test:e2e` fails on a timing budget (not an assertion) for the fixture → report the
  measured time; do not raise global timeouts silently.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include per-project spec counts, the example warning assertion used, and the slowest spec time.
