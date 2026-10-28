# Tasks: big_rig — Multi-layer editing and remote control

**Feature:** `009_layers_and_remote_control`
**Status:** Backlog written 2026-10-28. **Implementation not started.** Start with task 00 only
after a separate implementation instruction.
**Contract:** [../investigation.md](../investigation.md), [../plan.md](../plan.md)
**Baseline:** [baseline.md](baseline.md) (created by task 00).
**Amendments:** [§A below](#a-amendments-during-task-breakdown-2026-10-28) — `ProjectLayer`
carries `fileName` and `viewBox`, and the editor project model and project I/O are one task.
**Versioning:** `big-rig` v3, breaking. v1/v2 loading and migration are removed; fixtures are
regenerated and rig/editor tests rewritten (approved 2026-10-28).

---

## Scope of this backlog

**In scope**

- `big-rig` v3 project document: artboard + ordered `layers[]` (id, name, visible, placement,
  embedded source, mesh, pins, groups, poses, solver).
- Core project API (`createRigProject`, `loadProject`, `serializeProject`,
  `exportProjectSVG`) and removal of `loadRig`/`serializeRig`/`migrateRig`.
- Editor project/layer state, active-layer scoping of every pin/group/mesh/solver action,
  layer-tagged history, layer lifecycle, placement math, per-layer mounting and preview painting,
  combined export, hidden-UI mode.
- Layers inspector tab, header/status-bar updates, delete confirmation, empty state.
- `scripts/bridge.mjs` HTTP+SSE bridge, editor remote executor/client, `scripts/remote-demo.mjs`,
  bridge protocol tests and one Playwright end-to-end test.
- v3 fixture regeneration, `apps/simple-animation` and `packages/view/bench` migration,
  documentation updates.

**Out of scope, do not start**

Shared or cross-layer meshes, layer masks/blend modes, project-level (structural) undo,
remote pin/group creation or deletion, remote UI toggling, artboard editing UI, per-layer mesh
presets, authenticated/encrypted bridge, timeline/keyframe playback, persisting hidden-UI or
view state, multi-artboard scenes, and edits to `md/features/001`–`008`.

---

## Decisions taken for this backlog

| # | Decision | Source |
|---|---|---|
| D1 | **v3 shape** as plan §3.1: `{format, version: 3, artboard: {viewBox}, layers[], meta}`; `layers` order is bottom→top; `embeddedSvg` is required. | Plan §3.1 |
| D2 | **No migration.** `RIG_VERSION = 3`, `SUPPORTED_RIG_VERSIONS = [3]`; delete `rig/migrate.ts` and its exports/tests; v1/v2/other versions raise `RigVersionError` telling the user to re-save. | Plan §1, §3.1; approved |
| D3 | **Core API names:** `Placement`, `RigLayerDocument`, `RigDocument` (project), `ProjectLayer`, `RigProject`, `createRigProject`, `loadProject`, `serializeProject`, `exportProjectSVG`. `RigSession` stays per layer. | Plan §3.2 |
| D4 | **`ProjectLayer`** carries `id`, `name`, `visible`, `placement`, `fileName`, `viewBox`, `session` (see amendment A-1); `RigProject` carries `artboard` and lookup helpers. `createRigProject` validates and normalizes; the editor holds its own `LayerEditorState[]` and builds a `RigProject` only for save/export. | Plan §3.2, §3.4; A-1 |
| D5 | **Load warnings live on each layer's `session.warnings`** with codes `rig-names-disambiguated` (existing), `rig-source-hash-mismatch` (new), `rig-viewbox-mismatch` (existing). Duplicate layer ids/names are schema errors; duplicate pin/group names inside a layer keep the existing load-time normalization. | Plan §3.1; Investigation §3.2 |
| D6 | **Export nesting:** one `<g data-layer-id data-layer-name transform="translate(x y) scale(s)">` per visible layer wrapping a nested `<svg x="vx" y="vy" width="vw" height="vh" viewBox="vx vy vw vh" overflow="visible">` built from that layer's single-layer export. `includeHidden` defaults to `false`. | Plan §3.2 |
| D7 | **Editor layer ids** are `layer-1`, `layer-2`, … using `max(existing)+1` (never reused). Default names come from the SVG file base, trimmed and deduplicated with ` (2)`, ` (3)`. | Plan §3.4–§3.5 |
| D8 | **Active-layer-only interaction:** only the active layer's pins are drawn/editable; all visible layers render artwork; the active layer's mesh overlay is drawn inside its placement group. | Plan §3.5 |
| D9 | **Placement:** contain-fit `s = min(1, min(aw/vw, ah/vh))`, centered; first layer placement `{0,0,1}`; editing `scale` does not re-center; placement is saved. | Plan §3.3 |
| D10 | **History:** entries carry `layerId`; undo/redo activates the entry's layer; structural layer actions (import/remove/reorder/rename/visible/placement) clear undo/redo. | Plan §3.4; approved |
| D11 | **Remote motion:** no history, no dirty; one `setPins` per layer per batch, one solve and paint before ack; interactive warm-started solve by default, `converge: true` requests full convergence; layer-local units; fixed pins skipped. | Plan §3.6; approved |
| D12 | **Bridge:** `scripts/bridge.mjs`, `node:http` only, default `127.0.0.1:4789`, SSE down + POST up, FIFO with at most one in-flight batch. Editor URL: `?bridge=` → `VITE_BIG_RIG_BRIDGE` → default; `?bridge=off` disables. | Plan §3.6; approved |
| D13 | **Hidden UI is local only:** `H` and a toolbar button hide chrome/pins/mesh; a floating restore button and `H` restore; pin editing and marquee are disabled while hidden; pan/zoom remain. | Plan §3.5; approved |
| D14 | **Breaking test churn is expected:** v2 rig tests are rewritten, `migrate.test.ts` is deleted, fixtures are regenerated, and Playwright specs are updated for the new shell. No fixture bytes are an acceptance gate; determinism is. | Approved 2026-10-28 |
| D15 | **Planned breaking window 01→11.** Root `npm run typecheck`/`npm test` are expected red between tasks 01 and 11. Each task validates only its scoped commands; do not fix files outside the task's named scope. Task 11 closes the window. | Derived from D2/D3; see “Breaking window” |
| D16 | **No new dependencies.** Bridge uses Node built-ins only; the editor uses browser `EventSource`/`fetch`. | Plan §4 |
| D17 | **`projectFileName`** is a stored `EditorState` field (`string \| null`), set on import (first layer's base name + `.rig.json`), save, and load. Export file name is `<projectFileName base>-posed.svg`, falling back to the first layer's file base, then `artwork`. | Plan §3.7 |
| D18 | **Snapshots and history stay per layer.** `LayerEditorState` holds one `ImportedArtwork` and one `RigEditorState`, exactly as the current single-document state does. | Plan §3.4 |
| D19 | **Fixtures README facts** (bytes, pins, groups, generation commands) are updated in task 05; narrative/living docs in task 15. | Plan §7 |
| D20 | **Bridge protocol tests** live in `scripts/test/bridge.test.mjs` and are added to `vitest.config.ts` include patterns; the bridge must be importable (`createBridgeServer`) and runnable (`node scripts/bridge.mjs`). | Plan §6.4 |
| D21 | **Remote solve mode** is a new explicit parameter on the store's internal `renderPose`; existing callers keep their current behaviour. Remote batches request interactive mode unless `converge` is set. | Plan §3.6 |

---

## A. Amendments during task breakdown (2026-10-28)

**A-1 — `ProjectLayer` carries `fileName` and `viewBox`.** Plan §3.2 sketched
`ProjectLayer { id, name, visible, placement, session }`. The editor’s imported sessions have
`session.source.fileName === null` (the name lives in `ImportedArtwork`) and may have a resolved
working viewBox that differs from the SVG’s root viewBox. Serialization and export therefore need
the layer’s file name and working viewBox explicitly:

```ts
export interface ProjectLayer {
  readonly id: string;
  readonly name: string;
  readonly visible: boolean;
  readonly placement: Placement;
  readonly fileName: string;
  readonly viewBox: ViewBox;
  readonly session: RigSession;
}
```

`loadProject` fills both from `source.fileName`/`source.viewBox`; the editor fills them from
`ImportedArtwork.fileName`/`workingViewBox`. No other contract change.

**A-2 — Editor project model and project I/O are merged into task 07.** Splitting them would
leave a temporary single-layer save/load path in the store, which the plan forbids. Task 07
therefore lands the layer model, placement math, layer actions, layer-tagged history, and the
project load/save/export paths together; rendering and UI follow in tasks 08–10.

**A-3 — `POST /state` is an editor→bridge push.** Plan §3.6 lists `GET /state` (read) and
`POST /ack` (per-batch). Local edits between batches would leave `GET /state` stale, so the bridge
also accepts `POST /state` from the editor (the same snapshot shape), and `GET /state` returns the
last pushed snapshot with `connected`/`seq` added. No command semantics change.

---

## Tasks and dependencies

| # | Task | Depends on | Blocks | Batch |
|---|---|---|---|---|
| [00](00-baseline-and-consumer-audit.md) | Baseline capture and consumer/call-site audit | — | 01–15 | 0 |
| [01](01-core-v3-schema-and-envelope.md) | Core v3 project schema, validation, version policy | 00 | 02–05 | A |
| [02](02-core-project-load.md) | `createRigProject` and `loadProject` with per-layer sessions | 01 | 03, 05, 07 | A |
| [03](03-core-project-serialize.md) | `serializeProject`, remove `serializeRig`/`loadRig` | 01, 02 | 05, 06, 07 | A |
| [04](04-core-project-export.md) | `exportProjectSVG` with placement nesting | 01 | 05, 06, 07 | A |
| [05](05-core-tests-and-fixtures-v3.md) | v3 rig tests, fixture generator, regenerated fixtures | 01–04 | 06, 07, 11 | B |
| [06](06-view-and-examples-migration.md) | `simple-animation` and `view` bench on projects | 03, 05 | 15 | B |
| [07](07-editor-project-model-and-io.md) | Layer state, placement, layer actions, history, project I/O | 03, 04, 05 | 08–10, 13 | C |
| [08](08-editor-layer-rendering.md) | Per-layer mount, preview, CTM, fit, active overlay | 07 | 09, 10, 11, 13 | D |
| [09](09-editor-layers-ui.md) | Layers tab, header/status, empty state, delete dialog | 07, 08 | 10, 11 | D |
| [10](10-editor-hidden-ui.md) | Hidden-UI mode, shortcut, restore button | 09 | 11 | D |
| [11](11-editor-test-migration.md) | Rewrite/repair editor unit and Playwright suites | 05, 07, 08, 09, 10 | 15 | D |
| [12](12-bridge-server.md) | `scripts/bridge.mjs` + protocol tests | 00 | 13, 14 | E |
| [13](13-editor-remote-executor.md) | Remote command executor, bridge client, status | 07, 08, 12 | 14 | E |
| [14](14-remote-demo-and-e2e.md) | `scripts/remote-demo.mjs` + bridge Playwright test | 12, 13 | 15 | E |
| [15](15-docs-and-final-gate.md) | Living docs and final integration gate | all | — | F |

Strict order inside batch A: 01 → 02 → 03 → 04. Batch B: 05 then 06. Batch C: 07.
Batch D: 08 → 09 → 10 → 11. Batch E: 12 → 13 → 14.

---

## Planned breaking window (read this before starting)

This feature deliberately removes v2 rig APIs and rewrites the committed rig fixtures. Between
task 01 and task 11 the whole-repository gates are expected to be red:

| After task | Expected red | Validate with |
|---|---|---|
| 01 | `packages/core/test/rig/*` except the new schema test; editor typecheck (`RigSourceMismatchError`, removed migrate exports); root tests | `npx tsc --project packages/core/tsconfig.json --noEmit` (filtered) and the named test |
| 02–03 | Anything importing `loadRig`/`serializeRig`: `apps/editor`, `apps/simple-animation`, `packages/view/bench`, core fixture tests | core-only test paths named by the task |
| 04–05 | Editor and Playwright suites still expect the v2 shell/fixtures | `npx vitest run packages/core` after 05 |
| 06 | Editor only | view/simple-animation commands named by the task |
| 07–10 | Editor `test/` and `e2e/` files still reference removed APIs or old labels | scoped `apps/editor` commands in each task; any error under `apps/editor/src/` is in scope |
| 11 | — | root `npm run typecheck`, `npm test`, `npm run test:e2e:editor` |

Rules for the window:

1. Do **not** run root `npm run typecheck`, `npm test`, `npm run build`, or `npm run test:e2e`
   between tasks 01 and 10.
2. Do **not** patch a failing file that belongs to a later task just to make a scoped gate pass.
   Report it instead.
3. Tasks 02–04 may run `npx vitest run packages/core/test/...` on specific files only.
4. Tasks 07–10 may run `npx tsc --project apps/editor/tsconfig.json --noEmit` and ignore errors
   whose file paths are under `apps/editor/test/` or `apps/editor/e2e/`; errors under
   `apps/editor/src/` must be fixed.
5. Task 11 is the first task allowed to require the root gates green. Task 15 is the final gate.

---

## Batches and exit checks

Work one task at a time. Do not start a task until its dependencies are green and its progress
line is appended to the log below.

### Batch 0 — baseline (00)

```bash
npm run typecheck
npm test
npm run build
git status --short
```

- `baseline.md` records unit test file/test counts, the editor Playwright count if available,
  fixture byte sizes and hashes, and the full consumer inventory of `loadRig`, `serializeRig`,
  `RigDocument`, `RigSourceMismatchError`, `migrateRig`, `state.rig`, `state.artwork`,
  `state.phase`, and `embedSource`.
- No source, test, fixture, or doc change.

### Batch A — core v3 API (01 → 04)

```bash
npx tsc --project packages/core/tsconfig.json --noEmit
npx vitest run packages/core/test/rig/schema-v3.test.ts
npx vitest run packages/core/test/rig/project-load.test.ts packages/core/test/rig/project-serialize.test.ts packages/core/test/rig/project-export.test.ts
```

- v3 documents validate; layer id/name/placement/embedded-source rules reject bad input with
  actionable messages; v1/v2/v4 raise `RigVersionError`.
- `loadProject` builds one session per layer with the stored mesh, per-layer warnings, and a
  working project container.
- `serializeProject` round-trips a two-layer project with embedded sources and deterministic key
  order; `exportProjectSVG` produces the nested structure with visible-layer filtering.
- Non-core packages are expected red per the breaking-window table.

### Batch B — fixtures and consumers (05 → 06)

```bash
npm run build --workspace @big-rig/core
node scripts/generate-example-fixtures.mjs
git status --short fixtures/
npx vitest run packages/core
npx tsc --project packages/view/tsconfig.json --noEmit
npx vitest run packages/view
npm run build --workspace @big-rig/simple-animation
```

- All three rig fixtures (`ink-gesture`, `simple/first`, `simple/tree`) are v3 with embedded
  sources; the posed export is the combined project export; re-running the generator is
  deterministic.
- Core suite is green. The view package typechecks and its tests pass; the bench loads the
  project.
- `simple-animation` builds and mounts one placement group per visible layer.
- The editor is still red; do not fix it here.

### Batch C — editor project model and I/O (07)

```bash
npx tsc --project apps/editor/tsconfig.json --noEmit
npx vitest run apps/editor/test/editorProject.test.ts apps/editor/test/placement.test.ts
```

- Layer state, placement math, layer actions, layer-tagged history, per-layer warnings, and the
  project save/load/export paths are implemented; `embedSource`, `pendingLoad`,
  `confirmLoad`/`cancelLoad`, and paired loading are gone.
- Store tests cover the new model; remaining failures under `test/`/`e2e/` are expected until 11.

### Batch D — rendering, UI, tests (08 → 11)

```bash
npx tsc --project apps/editor/tsconfig.json --noEmit
npx vitest run apps/editor/test
npm run typecheck
npm test
npm run test:e2e:editor
```

- Two-layer artwork renders correctly; only the active layer's pins/mesh are interactive.
- Layers tab, header/status changes, hidden-UI mode, and the combined export work.
- All editor unit and Playwright suites pass on v3 fixtures; the root gates are green again.

### Batch E — remote control (12 → 14)

```bash
npx vitest run scripts/test/bridge.test.mjs
node scripts/remote-demo.mjs --frames 10          # editor dev server may be started by the task
npm run test:e2e:editor
```

- Bridge protocol tests pass with a fake editor client (success, `wait:false`, timeout,
  disconnection, invalid batch, `/state`).
- The demo drives a real editor: frames are applied, positions match, latency is printed.
- The Playwright bridge test drives the editor through the real bridge and confirms undo/dirty are
  untouched.

### Batch F — docs and final gate (15)

```bash
rm -rf packages/core/dist packages/view/dist
npm run build
npm run typecheck
npm test
npm run test:e2e:editor
node scripts/generate-example-fixtures.mjs
git diff --stat fixtures/
rg -n "big-rig.*v2|version.*2|loadRig|serializeRig|embedSource|paired" README.md docs fixtures/README.md apps/simple-animation/README.md packages/view/README.md
```

- Every gate green; fixture regeneration produces no diff; no stale v2/paired/`loadRig` claims.
- Manual verification from plan §6.5 completed or explicitly reported as not performed.
- Independent review has no unresolved high/medium findings.

---

## Execution rules

1. **Read the task in full**, plus the plan/investigation sections it cites and the decisions above.
   If code reality contradicts the approved contract, stop and report; do not re-decide in code.
2. **One writer at a time.** Do not run concurrent implementation workers, and do not let two
   agents edit the same files.
3. **Respect the breaking window.** Do not chase failures owned by a later task, and do not run
   root gates early (see the table).
4. **No new dependencies.** `node:http` + SSE + browser `EventSource` only.
5. **No commits.** Leave the working tree dirty unless the user explicitly asks.
6. **Do not touch historical feature docs** (`md/features/001`–`008`). This feature's plan and
   investigation are the contract.
7. **Do not hand-edit fixtures.** Regenerate them through the script; if a committed expectation
   moves, update it deliberately and report the measured values.
8. **Preserve engine boundaries.** No React/editor state in `packages/core`; no mesh/solver logic
   in `packages/view`; placement is applied in the editor DOM and in `exportProjectSVG` only.
9. **Keep coordinates layer-local.** Never store artboard-space pin or mesh coordinates.
10. **Do not silently widen scope.** Remote commands stay motion-only; hidden UI stays local;
    structural undo stays out.
11. **Stop and report** on any stop condition. Report only **Summary / Relevant files / Changes /
    Validation / Risks / uncertainties**, with measured numbers where asked.
12. **Append one progress line** to the log when a task completes.

---

## Assumptions

| # | Assumption | Status / where to resolve |
|---|---|---|
| A1 | `@xmldom/xmldom`’s `DOMImplementation` can create a serializable SVG document in Node. | Verified by the existing dependency; task 04 proves it. |
| A2 | The export/visual renderer (`@resvg/resvg-js`) renders nested `<svg>` inside `<g transform>` identically to Chromium. | Task 04/11 visual parity test; if it differs, stop and report before changing the nesting contract. |
| A3 | Chromium’s `EventSource` reconnects automatically and delivers `event:`-typed messages. | Tasks 13/14. |
| A4 | Two or three layers with a few thousand mesh vertices remain responsive for pin editing and remote frames. | Manual check in task 15; if not, report rather than adding LOD. |
| A5 | Node’s global `fetch` can stream SSE bodies in tests without a dependency. | Task 12’s protocol test. |
| A6 | Pin/group names need to be unique only within a layer; the same name in two layers is valid and addressed by layer. | D5/D11; encoded in schema and executor tests. |
| A7 | Structural layer operations clearing history is acceptable UX for this feature. | Approved 2026-10-28; documented in task 15. |
| A8 | The committed `fixtures/simple/*.rig.json` pin/group data can be reproduced by the generator from constants copied from the current files. | Task 05; verify pin names/rest positions/groups match before/after conversion. |
| A9 | The editor can rebuild `ImportedArtwork` from a loaded `ProjectLayer` (canonical source, parsed paths, ordinals, working viewBox, mesh) without lost information. | Task 07; if a field is missing, stop and report. |

**No unresolved contract questions.** Remaining choices inside a task (test names, helper file
names, dialog copy) are bounded by that task. If an implementation detail would change the
approved contract, stop and report.

---

## Progress log

One line per completed task: number — date — validation summary — deviations.

- 00 — 2026-10-28 — baseline captured: typecheck/build green; `npm test` 56 files/532 tests (5.47 s); editor Playwright 101 passed/2 pre-existing skips (36.2 s); three v2 paired fixtures recorded (hashes/bytes/mesh/pins/groups); full `loadRig`/`serializeRig`/`migrateRig`/`RigDocument`/editor-state/DOM/test inventory in `baseline.md`; `git status` only the feature folder — no deviations.
- 01 — 2026-10-28 — v3 schema/envelope landed; `migrate.ts` + `migrate.test.ts` deleted, `RigSourceMismatchError` removed; 16/16 new `schema-v3` tests pass and filtered core typecheck is clean; interim `loadRig`/`serializeRig` bridges (first layer / one-layer project) added only to keep `packages/core/src` compiling — deviation: they will be deleted in 02/03; no root gates run.
- 02 — 2026-10-28 — `RigProject`/`ProjectLayer`/`createRigProject` + `loadProject` landed; per-layer sessions, stored mesh, hash/viewBox/name warnings; filtered typecheck clean, project-load + schema-v3 = 2 files/32 tests green, no `loadRig`/`migrateRig`/`RigSourceMismatchError` left in `src`; deviation: raw pin/group names are normalized before schema validation (D5; schema still rejects duplicates), and layer names are trimmed in `createRigProject`.
- 03 — 2026-10-28 — `serializeProject` (always embedded, per-layer issues, deterministic, self-validating) landed; `serializeRig`/`SerializeRigOptions` removed from core and `RigSession`; filtered typecheck clean, project-serialize + project-load = 2 files/25 tests green, no `serializeRig`/`loadRig` left in `src` — no deviations.
- 04 — 2026-10-28 — `exportProjectSVG` landed with placement groups, nested exported viewBox, hidden filtering, merged warnings; filtered typecheck clean, project-export = 1 file/11 tests green — no deviations.
- 05 — 2026-10-28 — generator now emits all three v3 projects + combined posed export (deterministic; pinned `2026-10-20`); fixtures regenerated (ink 275,582 B, posed 39,597 B, first 1,972,004 B, tree 532,823 B) with pin/group/mesh/solver state byte-identical to the v2 inputs; all core rig/session tests rewritten — `npx vitest run packages/core` 52 files/524 tests green, fixture README facts updated — deviation: tree `source.fileName` is now `tree.svg` (was `Layer-1-copy-5.svg`).
- 06 — 2026-10-28 — view bench + view tests load projects; simple-animation mounts both v3 projects layer-by-layer (tree in its own nested artboard because artboards differ), scoped stage CSS and updated README API names; view typecheck + 5 files/32 tests green, simple-animation build green, no `loadRig` left — manual browser check not performed.
- 07 — 2026-10-28 — editor project model landed (layers, active selectors, placement/layer helpers, layer-tagged history, structural actions, project save/load/export, JSON-only project input, Save Project header, App wiring); filtered editor typecheck clean, placement + editorProject = 2 files/23 tests green, removed APIs absent from `src`; deviations: core now also exports `Placement` alias, `downloadRig.ts` → `downloadProject.ts`, and `apps/editor/test/editorState.test.ts` remains for task 11.
- 08 — 2026-10-28 — per-layer rendering landed (`LayerCanvas`, one placement group per layer, active-only mesh/pins, per-layer mount roots, layer-group CTM mapping, project-artboard fitting, mount-error scoping); filtered editor typecheck clean; `screenToRoot` remains only as the documented fallback; manual browser check not performed.
- 09 — 2026-10-28 — Layers tab/panel + project shell landed (top-first rows, select/rename/visibility/reorder/delete+confirm/add, placement fields, third tab, header layer count + project copy, status active layer/layer count); filtered typecheck clean; kept `import-button` instead of task text’s `import-svg` — manual check not performed.
- 10 — 2026-10-28 — hidden-UI mode landed (`H`, toolbar hide-ui, floating ui-restore, uiHidden state/CSS, pins/mesh/add/drag/marquee inert while hidden, pan/zoom/0 intact); filtered typecheck clean — manual check not performed.
- 11 — 2026-10-28 — editor tests migrated to v3/layered shell; new layer/hidden-UI/combined-export/active-isolation specs; one real fix (inactive layers `pointer-events:none`) plus status-name truncation; root `npm run typecheck` clean, `npm test` 61 files/606 tests green, `npm run test:e2e:editor` 105 passed/2 pre-existing evidence skips (36.7 s, slowest invalid-project load 991 ms) — breaking window closed.
- 12 — 2026-10-28 — `scripts/bridge.mjs` HTTP/SSE bridge landed (routes, validation, FIFO one-in-flight, ack/timeout/disconnect, CLI, CORS) with 12/12 protocol tests; `node --check` clean, `--help` 0, invalid port 2; added `dev:bridge` + vitest script include — no deviations.
- 13 — 2026-10-28 — remote executor/client landed (`applyRemoteBatch`, `remoteState`, bridge status/client, explicit solve modes, status indicator); editor typecheck clean, remoteCommands + bridgeClient + editorState = 3 files/35 tests green; deviation: default auto-probe broke legacy e2e console checks until task 14 added `?bridge=off` navigation.
- 14 — 2026-10-28 — `scripts/remote-demo.mjs` + bridge Playwright project/spec landed; all legacy specs now open `?bridge=off`; `npm run test:e2e:editor` 106 passed/2 evidence skips (34.7 s, slowest 997 ms); positive demo 10 frames exit 0 (mean 22.6 ms, p50 18.2 ms, max 44.0 ms, editor Clean); negative demo exits 1 with hint — no deviations.
- 15 — 2026-10-28 — v3/layers/remote living docs updated; final gate green after review fixes: clean build, typecheck, `npm test` 64 files/635 tests, editor e2e 106 passed/2 evidence skips (37.6 s), bench 3 files/12 tests, fixtures deterministic (second generator run byte-identical); independent review found 1 HIGH (nested export dropped root presentation attrs) + 4 MEDIUM (concurrent import orphaned loading layer, hidden active layer editable, busy ack not 409, ack before paint) — all fixed with tests, plus 4 LOW fixes; manual verification not performed interactively (covered by e2e for layers/save-load/export/hidden UI/active isolation/bridge; demo run by task 14); residual accepted risks: CORS `*` on localhost/no auth, one-editor assumption.

---

## First task

Start with [00 — Baseline capture and consumer/call-site audit](00-baseline-and-consumer-audit.md).
It changes no code: it records the pre-change gates and the complete inventory of v2/paired/single-
document call sites, so the breaking window can be attributed precisely. Do not start
[01](01-core-v3-schema-and-envelope.md) until `baseline.md` exists.
