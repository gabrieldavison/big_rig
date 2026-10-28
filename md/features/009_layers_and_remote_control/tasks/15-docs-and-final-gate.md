# 15 — Living documentation and final integration gate

Batch F · Depends on: 00–14 · Blocks: —.

**Status:** Not started.

## Goal

Bring every living document in line with the v3 project, the layered editor, and the remote-control
bridge, then run the full gate, a manual verification pass, and an independent review. No
implementation work beyond fixes for review findings that belong to this feature.

---

## Read first

- [../plan.md](../plan.md) §6.5, §7, §8, §9.
- [../investigation.md](../investigation.md) (whole).
- [entry.md](entry.md) decisions and amendments.
- Current `README.md`, `docs/rig-format.md`, `docs/technical-approach.md`,
  `docs/ui-guidelines.md`, `fixtures/README.md`, `apps/simple-animation/README.md`,
  `packages/view/README.md`.
- `scripts/bridge.mjs`, `scripts/remote-demo.mjs`, `package.json`, `playwright.config.ts`,
  `vitest.config.ts`.
- The final code in `packages/core/src/rig/` and `apps/editor/src/`.

---

## Documentation contract

### 1. `docs/rig-format.md` — v3 project format

Rewrite the version-sensitive parts (keep the established structure and field-table style):

- Title/version: `big-rig` v3.
- Top level: `format`, `version: 3`, `artboard {viewBox}`, `layers[]`, `meta`.
- `layers[]`: `id`, `name` (unique), `visible`, `placement {x, y, scale}`, `source`, `mesh`,
  `pins`, `solver`, optional `groups`, optional `poses`.
- `source`: `fileName`, `sha256`, `viewBox`, `embeddedSvg` (required, canonical sanitized SVG).
  Remove paired-mode text and the source-mismatch confirmation flow; document that a hash mismatch
  is a load warning (`rig-source-hash-mismatch`).
- `placement` semantics and the artboard mapping (`artboard = local * scale + (x, y)`); layer order
  is bottom→top.
- Validation rules: unique layer ids/names, positive scale, embedded source, per-layer reference
  checks (pin `meshVertex`, group membership, pose references).
- Export: combined document structure (`<g data-layer-id data-layer-name transform>` + nested
  `<svg x/y/width/height/viewBox overflow="visible">`), hidden-layer exclusion by default,
  WYSIWYG guarantee.
- Versioning policy: version 3 only; v1/v2 are rejected with an actionable error; breaking changes
  bump the version; additive optional fields may stay within a version if older readers still
  validate.
- Public API examples: `loadProject`, `serializeProject`, `exportProjectSVG`, per-layer
  `RigSession` use.
- Remove the migration table/section and every “v1→v2” statement.

### 2. `docs/technical-approach.md`

- Add a project/layers section: one artboard, ordered independent sessions, per-layer mesh/solver,
  why placement lives outside the engine, and the fit formula.
- Export mapping: nested SVG per layer, expanded-viewBox handling, why preview and export share the
  nesting.
- Remote control: bridge transport (HTTP POST + SSE + ack, FIFO, timeout), executor semantics
  (delta vs rest-relative, fixed-pin skip, one solve per layer), interactive vs converging solve,
  no history/dirty.
- Clarify terminology: ARAP `influence: 'layer'` means the whole **artwork mesh** of one layer, not
  the scene layer list.
- Update any statement that the editor is single-document, that rigs are paired by default, or that
  the view layer handles multiple documents.

### 3. `docs/ui-guidelines.md`

- Three inspector tabs (`Pins | Layers | Document`) and the Layers row contract (visibility,
  selection, rename, placement x/y/scale, reorder, delete, add).
- Import adds a layer; first import defines the artboard; load/save are project-level.
- Header: project name, layer count, `Add layer…`, `Load Project…`, `Save Project`, `Export SVG`.
- Status bar: active layer, layer count, pin count, bridge indicator.
- Hidden-UI mode: what hides, the floating restore button, `H`, editing disabled, pan/zoom kept,
  not persisted.
- Keyboard map: add `H`; keep existing bindings and note that `H` is suppressed while typing or a
  dialog is open.
- Layer delete confirmation and failure/copy rules.
- Terminology: “layer” means a scene layer; ARAP “whole layer” is described as whole artwork mesh.

### 4. `README.md`

- “What it is”: multi-SVG layered pose editor plus a remote-drivable view; still not an animation
  tool with a timeline (the bridge is the animation interface).
- Quick start: import several SVGs as layers, select a layer, pin/pose it, save the project, export
  the combined SVG.
- Project format summary and a link to `docs/rig-format.md` (v3).
- Remote control section: start `npm run dev:bridge`, open the editor with `?bridge=…`, the command
  schema (`translate`, `setOffset`, `reset`, `selectLayer`), `wait`/`converge`, `/state`, error
  codes, and the demo command. Include one complete request/response example.
- Commands table: add `npm run dev:bridge`; mention `scripts/remote-demo.mjs`; keep ports 24780 /
  4783 and the bridge default 4789.
- Repository layout: add `scripts/bridge.mjs`, `scripts/remote-demo.mjs`, and the bridge tests.
- Known limitations: structural layer operations clear history; hidden mode hides errors; remote
  commands are motion-only; per-layer solves; no migration from v2 rigs.

### 5. Other docs

- `fixtures/README.md`: verify narrative matches the v3 files (task 05 updated the tables); remove
  paired/v2 language.
- `apps/simple-animation/README.md`: project loading, placement groups, animated groups, commands.
- `packages/view/README.md`: the view stays single-session; multi-layer hosts mount one view per
  layer inside a placement group and set the mounted root’s `x`/`y`/`width`/`height` to the layer
  viewBox (the editor and example are the reference).

### 6. Consistency checks

```bash
rg -n "paired|embedSource|Embed source|loadRig|serializeRig|migrateRig|big-rig v2|big-rig` v2|version.: 2" \
  README.md docs fixtures/README.md apps/simple-animation/README.md packages/view/README.md
rg -n "Save Rig|Load Rig" README.md docs
rg -n "state\.rig|state\.artwork" README.md docs
```

- Remaining matches are either intentionally historical (`md/features/001`–`008`, which must not be
  touched) or explained; no current-format claim is stale.

---

## Final integration gate

```bash
rm -rf packages/core/dist packages/view/dist
npm run build
npm run typecheck
npm test
npm run test:e2e:editor
npm run bench
node scripts/generate-example-fixtures.mjs
git diff --stat fixtures/
git status --short
```

Required results:

- Build, typecheck, unit tests, editor Playwright project, and benchmarks pass; record counts and
  the slowest spec.
- The fixture generator produces no diff on a second run (determinism) and does not hand-edit any
  fixture.
- No dependency changes (`package.json`/lock diff only for the `dev:bridge` script).
- `git status --short` contains only intended files; no commits are created.

Manual verification (record each as performed or not):

1. Import `fixtures/ink-gesture.svg`, then `fixtures/sketch.svg`; both layers render, the second is
   fitted/centered, and pins/mesh follow the active layer at non-identity placement.
2. Save the project, reload it, and confirm layer order/placement/pins/groups/pose and the combined
   export match.
3. Hide the UI, run `node scripts/remote-demo.mjs --frames 20`, restore with `H`.
4. Undo/redo after editing two layers restores the correct layer and reports it; a structural change
   clears history.
5. Export contains one `<g data-layer-id>` per visible layer and no hidden layer.

## Independent review

Ask for a review of the whole feature diff focused on:

- spec fidelity to plan/investigation (including A-1/A-2);
- coordinate-space errors (layer-local vs artboard) in rendering, remote moves, and export;
- layer history/selection/undo edge cases;
- bridge ordering/timeout/disconnect handling and ack correlation;
- security boundaries (localhost binding, body limits, CORS scope, no file/system access);
- test gaps and weakened assertions.

Fix findings that belong to this feature and re-run the gate. Report deferred findings explicitly;
do not silently accept medium/high findings.

---

## Acceptance criteria (definition of done)

- All plan §9 outcomes are demonstrably true in the running editor and the demo.
- Documentation describes v3, layers, and remote control only; no stale v2/paired claims outside
  historical feature folders.
- Every gate command above is green (or its failure is reported with a concrete reason and owner).
- Review has no unresolved high/medium findings.
- The progress log is complete and each task’s deviations are recorded.

---

## Stop conditions

- A gate fails for a reason owned by an earlier task. Report the failing command, output, and the
  owning task; do not fix it in the docs task.
- Fixture regeneration produces a diff. Stop and report the diff; the fixtures are generated state.
- Documentation would have to describe behaviour that is not implemented. Report the gap instead of
  documenting an aspiration.
- The manual verification cannot be performed in the environment. Record it clearly and do not
  claim visual verification.

## Do not

- Edit `md/features/001`–`008`.
- Add features, refactor beyond review fixes, or change the contract to match the docs.
- Create commits.
- Claim a green gate without running the command in this task.

---

## Handoff

Append the final progress line to [entry.md](entry.md#progress-log) and report
**Summary / Relevant files / Changes / Validation / Risks / uncertainties**, including measured
counts and any deviations.
