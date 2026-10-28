# 06 — Final integration gate

Batch D · Depends on: 00–05 · Blocks: —.

## Goal

Run the complete validation gate, verify the tracked large fixture end to end, confirm fixtures
are untouched, complete the manual visual spot check, and obtain an independent review. Fix only
narrow integration defects found here; do not expand scope.

---

## Read first

- [../plan.md](../plan.md) §6, §7, §9.
- [../investigation.md](../investigation.md) §3, §6.
- [entry.md](entry.md) (all decisions, assumptions, batches, execution rules).
- All task files 00–05 and the progress log.
- `package.json` scripts, `playwright.config.ts`.

---

## Validation — gate steps

### 1. Clean build and unit gates

```bash
rm -rf packages/core/dist packages/view/dist
npm run build
npm run typecheck
npm test
```

- All four commands pass.
- Report the unit test count.

### 2. Editor browser gate

```bash
npm run test:e2e:editor
```

- Report pass/skip counts and the slowest spec.
- The new `scale-defaults.spec.ts` passes; existing reference-fixture assertions pass.
- If the port `24780` is held by a stale server, use an isolated `BIG_RIG_EDITOR_PORT` and state
  it.

### 3. Bench gate

```bash
npm run bench
```

- Report the calibrated large-document sample and the ink samples.
- The large sample should be well under one second on the development machine; if it is not,
  report the measured value and do not tune constants here.

### 4. Fixture integrity

```bash
git status --short fixtures/
node scripts/generate-example-fixtures.mjs
git status --short fixtures/
git diff --stat fixtures/
```

- The first status is clean.
- Run the generator once and inspect any diff. Fixture bytes are **not** an acceptance gate, but
  a regenerated fixture must be intentional: report which files moved and why, and update any
  dependent test expectation in the same change.
- Never hand-edit a fixture. If the generator rewrites `ink-gesture.rig.json` or
  `ink-gesture.posed.svg` because the ink floors or serialization changed, report it and confirm
  the new output is valid before keeping it.

### 5. Tracked large-document verification

This is the manual-asset check that automated tests intentionally do not run. Build first, then
run a read-only measurement against `packages/core/dist`:

```bash
npm run build --workspace @big-rig/core
node --input-type=module -e "
import { readFileSync } from 'node:fs';
import { createSession } from './packages/core/dist/index.js';
const svg = readFileSync('fixtures/big_test.svg', 'utf8');
const started = performance.now();
const session = await createSession({ svg, source: { fileName: 'big_test.svg' } });
const meshMs = performance.now() - started;
const mesh = session.mesh;
const centroid = ([a, b, c]) => {
  const va = mesh.vertices[a], vb = mesh.vertices[b], vc = mesh.vertices[c];
  return { x: (va.x + vb.x + vc.x) / 3, y: (va.y + vb.y + vc.y) / 3 };
};
const first = centroid(mesh.triangles[0]);
const second = centroid(mesh.triangles[Math.floor(mesh.triangles.length / 2)]);
session.addPin({ ...first, name: 'Anchor', fixed: true });
const moved = session.addPin({ ...second, name: 'Handle' });
session.setPinPosition(moved.id, second.x + 40, second.y + 40);
const solveStarted = performance.now();
let solveError = null;
let field = null;
try {
  field = session.solve();
} catch (error) {
  solveError = error instanceof Error ? [error.name, error.message] : [String(error)];
}
const solveMs = performance.now() - solveStarted;
console.log(JSON.stringify({
  options: mesh.generator.options,
  vertices: mesh.stats.vertexCount,
  triangles: mesh.stats.triangleCount,
  components: mesh.stats.components,
  meshWarnings: mesh.warnings.map((warning) => warning.code),
  sessionWarnings: session.warnings.map((warning) => warning.code),
  meshMs: Math.round(meshMs),
  solveMs: Math.round(solveMs),
  identity: field?.isIdentity ?? null,
  solveError,
}, null, 2));
"
```

Required observations:

- `generator.options` are `dilation 10.257`, `simplifyTolerance 3.419`,
  `targetEdgeLength 40.45`, `rasterResolution 2048`, `cage outer`.
- `vertices` is roughly 3,000 (a few thousand is acceptable; well under 12,000).
- `meshWarnings` contains no `mesh-component-limit` and no `mesh-refinement-capped`.
- `solveError` is `null`; in particular there is no `linear-system-too-large`.
- Record `meshMs`, `solveMs`, vertices/triangles/components, and any session warnings in the
  handoff.

If the chosen triangle centroids are not insertable (pin insertion error), pick other triangles
from different corners of the mesh; do not weaken the check to "mesh only". The objective is that
a representative pin pair prepares and solves.

### 6. Manual visual spot check

Use a short-lived Playwright spec (or an equivalent browser automation) that imports
`fixtures/big_test.svg`, enables the mesh overlay, and writes a screenshot under `test-results/`
(gitignored). Then inspect the screenshot with the `read` tool.

- Confirm the cage follows the ink, covers the drawing without obvious clipping, and does not
  visibly over-merge separate marks at the calibrated Dilation.
- Delete the temporary spec afterwards; `git status --short` must not list it.
- If a screenshot cannot be produced, report the visual check as **not performed** with the
  reason; do not claim it passed.

### 7. Independent review

Request an independent correctness/regression review of the complete diff (reviewer role).
Provide the changed files and the task/plan references, not a narrative of intent.

- Resolve every high/medium finding and re-run the affected gates.
- Record low-severity findings and whether they were fixed or accepted.
- Do not commit.

### 8. Scope audit

```bash
git status --short
git diff --stat
rg -n "MESH_GENERATOR_VERSION|version: 2|mesh-auto-coarsened|resolveMeshOptionsForDocument" \
  packages/core/src packages/core/test apps/editor/src apps/editor/test
git status --short md/features/001_initial_implementation md/features/002_ui_refactor \
  md/features/003_cage_and_interactive_arap md/features/004_localised_pin_influence \
  md/features/005_render_api md/features/006_remove_mls md/features/007_named_points_and_groups
```

Confirm:

- No dependency changes (`package.json`/`package-lock.json` untouched).
- No rig schema, migration, or generator version change.
- No historical feature docs changed.
- No commits.
- Changed files are limited to: `packages/core/src/mesh/options.ts`,
  `packages/core/src/mesh/generate.ts`, their tests, the synthetic test-document helper,
  `packages/core/test/session/scale-defaults.test.ts`, the editor spec, the bench file,
  `README.md`, `docs/technical-approach.md`, `docs/rig-format.md`, `fixtures/README.md`, any
  intentionally regenerated `fixtures/` asset, and
  `md/features/008_scale_aware_mesh_defaults/`.

---

## Acceptance criteria

- `npm run build`, `npm run typecheck`, `npm test`, `npm run test:e2e:editor`, and `npm run bench`
  are green.
- Any fixture regeneration diff is reviewed and reported, with dependent expectations updated;
  no fixture is hand-edited.
- `fixtures/big_test.svg` produces calibrated options, a few-thousand-vertex mesh with no
  component/refinement caps, and an ARAP solve with no `linear-system-too-large`; measured
  numbers are recorded.
- The calibrated cage passes the visual spot check, or the check is explicitly reported as not
  performed.
- Independent review has no unresolved high/medium findings.
- No dependency, schema, version, historical-doc, or commit changes.

---

## Out of scope / do not change

- Do not tune formula constants, the vertex budget, or retry factors at the gate.
- Do not add drag LOD, caching, pre-triangulation estimates, UI controls, or schema fields.
- Do not hand-edit fixtures. Regeneration is allowed only when intentional; report every moved
  fixture and update its dependent expectations rather than leaving stale bytes/assertions.
- Do not weaken or delete failing assertions to reach green.
- Do not commit.

---

## Stop conditions

- Any gate command fails for a feature-related reason → stop and report the failing command and
  the first actionable error. Only narrowly scoped integration fixes are allowed; return
  generator/session defects to the owning task.
- `fixtures/` changes after the generator run and the change is unexplained or leaves a stale
  dependent assertion → stop and report; do not accept fixture bytes without validating them.
- The large-document solve raises `linear-system-too-large` → stop and report the measured
  vertices/band; do not raise the budget or loosen the formula silently.
- The reviewer finds an unresolved high/medium issue → stop and report it.
- The working tree contains unrelated edits or a commit → report before proceeding.

---

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include all gate results, the `big_test.svg` measurement JSON, the
visual-check outcome, the reviewer findings and their resolution, and the final `git status`
summary.
