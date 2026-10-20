# M4 review — rig persistence and reliable history

Date: 2026-10-20  
Task: [20 — M4 persistence review gate](../tasks/20-m4-review-gate.md)  
Feature: initial implementation (`ink-gesture.svg` fixture)  
Evidence assets: [`assets/`](assets/) (`m4-*`)

## Gate outcome

| Item | Result |
| --- | --- |
| Posed rig save → reload reproduces the pose (core) | **Pass** — mesh, pins, positions, solver options, field positions, and exported SVG are identical; field max diff `0` |
| Paired mode | **Pass** — 3-pin ARAP rig 195,839 bytes, 3-pin MLS rig 195,844 bytes; reload from rig JSON + fixture SVG |
| Embedded mode | **Pass** — same states with `source.embeddedSvg` (208,107 / 208,112 bytes); reload with no separate SVG; canonical source 12,220 bytes |
| Browser save → reload (plan §11.5) | **Pass** — 2 pins (1 fixed), ARAP 7 iterations / fallback none / inversion warn; path-data max delta `0`; artboard pixel diff `0 / 466,384` paired and `0 / 466,384` embedded |
| Non-default solver settings survive | **Pass** — loaded `arap / maxIterations 7 / tolerance 1e-6 / uniform / fallback none / inversionPolicy warn`; status/inspector show the same values |
| Source hash | **Pass** — fixture, canonical sanitizer output, paired serialization, and embedded source all hash to `68e26c4a…76954` |
| Source mismatch | **Pass** — default/confirmed load warns with `rig-source-mismatch`; `allowSourceMismatch: false` throws `source-hash-mismatch`; the editor shows both hashes and applies nothing until confirmation |
| Invalid JSON / schema / references / mesh | **Pass** — 17 failure cases rejected with actionable codes; the live document stays byte/pixel identical and dirty is unchanged |
| Serialization determinism | **Pass** — identical state + fixed `createdAt` is byte-identical; a different `createdAt` changes only `meta.createdAt` |
| Load + re-save equivalence | **Pass** — re-save with the same `createdAt` is byte-identical; with a new timestamp it differs only in `meta.createdAt` |
| Undo/redo and dirty across load | **Pass** — load resets history and clears dirty; post-load edits are undoable/redoable back to the loaded pose; undo/redo after a save re-marks dirty |
| Gate decision | **Pass** — all M4 acceptance criteria are met; residual portability caveats are listed below and none blocks batch E |

No failure was waived, no pose drift or pin loss was accepted, and no schema/format, fixture, or
production default was changed.

## Reproduction commands and results

Run from the repository root on Node 24.18.0 / npm 11.16.0 / TypeScript 7.0.2 / Vitest 5.0.5 /
Playwright 1.64.1:

```bash
npm run typecheck          # pass (all workspaces)
npm test                   # 32 files / 280 tests pass
npm run test:e2e           # 31 Playwright tests pass (incl. 6 task-19 rig save/load specs)
npm run build              # pass (editor chunk-size warning unchanged)
node /tmp/m4-persistence.mjs          # core round-trip/invalid-input harness → 31 checks
M4_WRITE_ASSETS=1 node test-results/m4-playwright.mjs   # headless browser manual save/load check
```

The two harness scripts were disposable review tooling, not committed tests: the core script ran
from `/tmp` and the browser script from the ignored `test-results/` directory, which Playwright
clears at the start of a run. The durable evidence is the archived measurements in
[`assets/m4-core-results.json`](assets/m4-core-results.json) and
[`assets/m4-browser-results.json`](assets/m4-browser-results.json), plus the screenshots and the
method described in this document.

Core harness shape: generate the real fixture mesh (1,371 vertices / 2,142 triangles), add three
pins (fixed `Torso` at `(38.359, 36.482)`; movable `Right Hand` rest `(62.333, 4.333)` →
`(57.333, 7.833)`; movable `Left Leg` rest `(30.391, 55.758)` → `(27.891, 60.758)`), solve, and
serialize in paired and embedded modes with `createdAt 2026-10-20T00:00:00.000Z`. Two scenarios
cover both solver paths: **ARAP custom** (`arap`, 7 iterations, `1e-4`, fallback `none`,
inversion `warn`) and **MLS default** (`mls`, resolved defaults). Each saved rig is reloaded from
its JSON text (plus the fixture for paired mode) and compared field-by-field.

## Round-trip evidence

| Comparison | ARAP paired | ARAP embedded | MLS paired | MLS embedded |
| --- | --- | --- | --- | --- |
| Vertices / triangles | 1,374 / 2,148 | 1,374 / 2,148 | 1,374 / 2,148 | 1,374 / 2,148 |
| Mesh vertices/triangles equal | Yes | Yes | Yes | Yes |
| Bounds and generator options equal | Yes | Yes | Yes | Yes |
| Pins (id, name, rest, position, fixed, strength, meshVertex) equal | Yes | Yes | Yes | Yes |
| Solver type/options equal | Yes | Yes | Yes | Yes |
| Solved field max diff (all vertices) | `0` | `0` | `0` | `0` |
| Sampled field max diff (40-point grid) | `0` | `0` | `0` | `0` |
| Exported SVG byte-identical to pre-save | Yes | Yes | Yes | Yes |
| Load warnings | `arap-inverted-triangles` from re-solving | same | none | same |

- Paired vs embedded loaded exports are byte-identical, and each equals the pre-save export
  (29,005 bytes ARAP; 23,859 bytes MLS).
- Loading does not mutate the source session: snapshot and exported SVG are unchanged after the
  paired/embedded round-trips.
- Measured on the built core: serialize 16.3 ms, load 13.9 ms for a 2-pin fixture rig
  (62,994-byte compact JSON, 1,373 vertices / 2,146 triangles).
- Hash facts: fixture SHA-256 `68e26c4aef0382cfa66215069b18f3907c8bce9509cc8f3c129a64ae85776954`;
  canonical sanitizer output equals the fixture bytes; `source.sha256` and the embedded string
  hash match it.

### Determinism

| Check | ARAP custom | MLS default |
| --- | --- | --- |
| Serialize twice (same state, fixed `createdAt`) byte-identical | Yes | Yes |
| Different `createdAt` → only `meta.createdAt` differs | Yes | Yes |
| Load + re-save with the same `createdAt` byte-identical | Yes | Yes |
| Load + re-save with a new `createdAt` → meta-only difference | Yes | Yes |
| Re-saved document equals the original document | Yes | Yes |

`createdAt` defaults to the current time, so default saves are intentionally not byte-comparable;
callers/tests must pin it, as the harness and task-18 tests do.

## Browser manual check (plan §11.5)

Headless Chromium, 1440×960, editor dev server on `:4780`. The run imported the fixture, added two
pins on the largest mesh triangles, locked the second, dragged the first, selected ARAP with 7
iterations / fallback `none` / inversion `warn`, and saved both modes.

| Step | Observed |
| --- | --- |
| Import | `ink-gesture.svg`, hash `68e26c4a…`, 1,371 vertices / 2,142 triangles, MLS, clean |
| Pins + pose | 2 pins (1 fixed); mesh 1,373 vertices / 2,146 triangles; dirty `true`; 2 solver warnings |
| Save paired | `ink-gesture.rig.json`, 195,573 bytes, `embeddedSvg: null`, 2 pins, ARAP 7/1e-6/`none`/`warn`, dirty `false`; no undo entry added |
| Edit after save | dirty `true` |
| Undo after save | dirty `true`; pose returns to the saved pose |
| Load paired (discard prompt) | paired · hash match; 2 pins; 1,373 / 2,146 restored; ARAP 7/`none`/`warn`; selection cleared; dirty `false`; undo/redo disabled; path max delta `0`; artboard pixel diff `0 / 466,384` |
| Edit after load → undo → redo | dirty `true`; undo returns exactly to the loaded pose; redo returns exactly to the edited pose; rig file status retained |
| Save embedded | 207,841 bytes, embedded source 12,220 bytes, same SHA-256, dirty `false` |
| Load embedded (no SVG file) | embedded · hash match; 2 pins; path max delta `0`; artboard pixel diff `0 / 466,384`; dirty `false` |
| Invalid JSON load | banner `Load failed: The rig text is not valid JSON …`; path delta `0`; dirty unchanged; artboard pixel diff `0 / 466,384` after dismissing the banner |
| Out-of-range triangle index | banner `Load failed: … Triangle 0 references vertex 1380, but the mesh has only 1373 vertices.`; path delta `0`; dirty unchanged |
| Mismatch dialog | expected `68e26c4a…` vs actual `9ce9af647c46…`; document unchanged while open |
| Mismatch cancel | document and dirty unchanged, no mismatch warning |
| Mismatch confirm | loaded with `rig-source-mismatch` + `rig-viewbox-mismatch`, `data-hash-status="mismatch"`, 2 rig pins retained, source name `other.svg` |
| Console | no console errors or page errors |

Screenshot conditions: the artboard **page** element is captured (not the whole window), warnings
are dismissed, and a measurement-only stylesheet keeps the status bar from re-wrapping so the
fitted page size is stable across loads. That stylesheet touches no document, rig, or artwork
state. Without it, long status text changes the artboard height and the fitted zoom by ~2%, which
makes pixel comparison meaningless; the diffs above are measured only after the fix.

Evidence files:

- Pose and loads: [`assets/m4-manual-posed.png`](assets/m4-manual-posed.png),
  [`assets/m4-manual-loaded-paired.png`](assets/m4-manual-loaded-paired.png),
  [`assets/m4-manual-loaded-embedded.png`](assets/m4-manual-loaded-embedded.png).
- Zero-difference proofs: [`assets/m4-manual-paired-diff.png`](assets/m4-manual-paired-diff.png),
  [`assets/m4-manual-embedded-diff.png`](assets/m4-manual-embedded-diff.png),
  [`assets/m4-manual-invalid-diff.png`](assets/m4-manual-invalid-diff.png).
- Invalid-load state: [`assets/m4-manual-error-banner.png`](assets/m4-manual-error-banner.png),
  [`assets/m4-manual-before-invalid.png`](assets/m4-manual-before-invalid.png),
  [`assets/m4-manual-after-invalid.png`](assets/m4-manual-after-invalid.png).
- Raw measurements: [`assets/m4-browser-results.json`](assets/m4-browser-results.json),
  [`assets/m4-core-results.json`](assets/m4-core-results.json).

## Invalid-input behaviour

Every invalid document is rejected before a session is created; the editor keeps the current
artwork, pins, pose, warnings, and dirty flag. Codes and representative messages:

| Case | Code | Message (abridged) |
| --- | --- | --- |
| Truncated/non-JSON text | `invalid-json` | `The rig text is not valid JSON (…)` |
| Missing `format` / wrong `format` | `unknown-format` | `Unsupported rig format … expected "big-rig"` |
| Version 2 / non-integer version | `unsupported-version` | `Rig version 2 is newer than this build supports (max 1)` |
| Missing `source` | `invalid-schema` | `source: Invalid input: expected object` |
| Triangle index beyond vertex count | `invalid-schema` | `mesh.triangles.0.0: Triangle 0 references vertex 1381, but the mesh has only 1374 vertices` |
| Pin `meshVertex` beyond vertex count | `invalid-schema` | `pins.0.meshVertex: Pin "pin-1" references meshVertex 1374 …` |
| Duplicate pin ID | `invalid-schema` | `pins.1.id: Duplicate pin ID "pin-1"` |
| `1e999` / `null` coordinate | `invalid-schema` | `pins.0.position.0: Invalid input: expected number, received Infinity/null` |
| Repeated triangle index (degenerate mesh) | `invalid-mesh` | `repeated-index: Triangle 0 uses the same vertex more than once` |
| Pose referencing a missing pin | `invalid-schema` | `poses.0.positions.pin-404: Pose "p" references pin "pin-404"` |
| `maxIterations: 0` | `invalid-schema` | `solver.options.maxIterations: Too small: expected number to be >=1` |
| Paired mode with no embedded source and no SVG | `missing-source` | `This rig has no embedded SVG … save it with embedSource: true` |
| Hash mismatch, strict | `source-hash-mismatch` | hash comparison plus re-pairing guidance |
| Hash mismatch, default/confirmed | warning | `rig-source-mismatch` (plus `rig-viewbox-mismatch` for a different viewBox) |
| Tampered embedded source | warning by default | `rig-source-mismatch`; strict mode throws |
| All of the above, live session | unchanged | snapshot and exported SVG identical before/after failures |

No code path regenerates or repairs a stored mesh, and no invalid document reaches the document
state. The mismatch confirmation is a two-phase preflight: `allowSourceMismatch: false` first,
then the user-confirmed load, so nothing is applied while the dialog is open.

## History and dirty-state behaviour

| Action | Observed |
| --- | --- |
| Import | clean; no undo entries |
| Pin add / drag / solver change | dirty `true`; one undo entry per action (drag coalesced) |
| Save | dirty `false`; downloads immediately; pushes and clears no history |
| Undo/redo after save | dirty `true` (conservative), pose follows history exactly |
| Load (dirty document) | Save / Discard / Cancel prompt; Cancel keeps the current pose and dirty state |
| Load success | replaces session, restores mesh/pins/pose/solver, clears selection and warnings, resets undo/redo, dirty `false` |
| Load failure | artwork, pins, pose, warnings, and dirty unchanged; error banner + `rig-load-failed` warning |
| Mismatch cancel | document, dirty, and hash status unchanged |
| Edit after load | dirty `true`; undo returns exactly to the loaded pose; redo returns exactly to the edit |
| Pre-load history | unreachable after load (document-scoped history); verified disabled buttons and post-load edit/undo/redo |

The loaded rig file name and hash status stay visible in the status bar after undo/redo. New edits
after load branch only from the loaded document.

## Residual portability risks

- **Warnings are diagnostics, not rig state.** Solver warnings (including
  `solver-fallback-mls`) are not serialized, so the warning list after a load starts from
  load-time warnings plus the post-load solve. The browser run showed 2 warnings before save and 1
  after load while pose/mesh/settings were identical. This is by design (task 18) but means warning
  history is not portable.
- **Stored hashes depend on the sanitizer's canonical text.** A future sanitizer change that
  rewrites canonical output makes existing rigs report `rig-source-mismatch`. The editor warns and
  requires confirmation for paired files; embedded-only rigs load with the warning only.
- **Derived-viewBox rigs can diverge on a later remesh.** Loading restores the stored mesh and the
  recorded viewBox, but a subsequent `rebuildMesh` inside a loaded session uses the parsed SVG, not
  the rig viewBox (task-19 risk). Mesh/pins/pose round-trip today; regeneration after load is not
  proven for derived-viewBox artwork.
- **Stored meshes are trusted after validation.** The loader checks schema references,
  orientation, duplicate/repeated vertices and triangles, but does not prove mesh quality
  (slivers, self-touching components) beyond what generation produces. A hand-edited but
  schema-valid mesh can still solve poorly.
- **`createdAt` is the only nondeterministic field.** Default saves use the current time; tests
  must pin it for byte comparisons.
- **Editor-only state is intentionally not persisted:** viewport/camera, selection, mesh
  visibility, and dismissal state reset on load. That is correct for portability but means loading
  is not a full UI-state snapshot.
- **No runtime consumer yet.** The rig format is exercised by core + editor only; task 22 must
  confirm the same rig loads and poses in the vanilla runtime example (and task 21 supplies the
  example fixture).
- **Named poses are schema-only.** `poses` serialize/load and are covered by core tests, but there
  is no editor UI to author or apply them (A6).
- **Human visual review remains out of scope for this gate.** The pose evidence is deterministic
  path data plus headless Chromium screenshots; no physical human inspection was performed, same
  as the M3 gate.

## Files and contracts

No production code, rig schema, mesh/solver defaults, fixture, plan, investigation, or other
task files were changed by this review. Added only this review, `reviews/assets/m4-*` evidence,
and the task-20 progress note in `entry.md`.
