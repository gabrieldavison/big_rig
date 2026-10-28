# 00 — Baseline capture and consumer/call-site audit

Batch 0 · Depends on: — · Blocks: 01–15.

**Status:** Not started.

## Goal

Record the pre-change state of the repository and a complete, file-and-symbol level inventory of
every place that assumes one document, paired rig loading, or the v2 rig API. This task changes
**no** source, test, fixture, or documentation file. Its output is
[`baseline.md`](baseline.md), which later tasks use to distinguish intended breaking changes from
regressions.

---

## Read first

- [../plan.md](../plan.md) §1–§3, §5.
- [../investigation.md](../investigation.md) §3.1–§3.12.
- [entry.md](entry.md) decisions D1–D20 and the “Planned breaking window” table.
- `package.json`, `vitest.config.ts`, `playwright.config.ts`, `README.md` §Commands.

---

## Confirmed context

- `npm test` runs Vitest in a Node environment over `packages/*/test/**/*.test.ts` and
  `apps/*/test/**/*.test.{ts,tsx}` (excluding `e2e/`).
- `npm run test:e2e` runs the Playwright `editor` project and boots `npm run dev:editor` on port
  `24780` (or `BIG_RIG_EDITOR_PORT`).
- `npm run typecheck` runs the root config plus every workspace.
- The v2 rig surface is exported through `packages/core/src/rig/index.ts` and re-exported by
  `packages/core/src/index.ts`.
- The editor’s single-document state is `apps/editor/src/state/editorState.ts`.

---

## Steps

1. Run the baseline commands (below) and record the exact output summaries in `baseline.md`:
   - test file count / test count / duration;
   - Playwright editor project pass/skip count if a run is available (otherwise record
     “not run in baseline”);
   - typecheck and build results;
   - `git status --short` (must show the feature folder as the only implementation-free change).
2. Record fixture facts for each committed rig file:
   - path, byte size, SHA-256 (`shasum -a 256`);
   - rig `version`, `source.fileName`, `source.sha256`, `source.embeddedSvg` null or length;
   - mesh vertex/triangle counts, generator options, pin names, group names.
3. Produce the consumer inventory. For each symbol below, list every non-`dist` file and line
   where it is imported, declared, or called, and classify the site as **core**, **view**,
   **editor**, **example**, **test**, **bench**, or **script**:
   - `loadRig`, `serializeRig`, `RigSession.serializeRig`, `RigDocument`, `RigSource`,
     `RigSourceMismatchError`, `migrateRig`, `RIG_VERSION`, `SUPPORTED_RIG_VERSIONS`,
     `LoadRigOptions`, `SerializeRigOptions`;
   - editor state: `state.rig`, `state.artwork`, `state.phase`, `state.embedSource`,
     `state.pendingLoad`, `state.rigFile`, `importWarnings`, `applyPreparedLoad`;
   - editor files: `import/rigIO.ts`, `import/mountArtwork.ts`, `components/Artboard.tsx`,
     `components/ArtboardPane.tsx`, `components/Inspector.tsx`, `components/AppHeader.tsx`,
     `components/StatusBar.tsx`, `components/SaveOptionsPopover.tsx`, `App.tsx`.
4. Record the exact test/spec inventory that depends on v2 fixtures or paired loading, grouped by
   package, naming the file and the fixture/helper it uses:
   - `packages/core/test/rig/*`;
   - `packages/core/test/{session,svg,solvers,visual,mesh}` files that build `RigDocument`/v2 data;
   - `apps/editor/test/*.spec.ts` and `apps/editor/e2e/*.spec.ts` that use
     `INK_GESTURE_RIG`, `loadRigFiles`, `rig-file-input`, or `Save Rig`;
   - `apps/editor/test/editorState.test.ts`.
5. Record the editor DOM/test-id surface that tasks 09–11 must preserve or rename: header
   (`app-title`, `header-document-name`, `header-dirty`, `import-svg`, `load-rig`, `save-rig`,
   `export-svg`), tabs (`pins-tab`/`pins-panel`, `document-tab`/`document-panel`), artboard
   (`artboard-svg`, `artwork-root`, `artwork-layer`, `mesh-overlay`, `mesh-wireframe`,
   `pin-layer`, `pin-<id>`), status (`status-message`, `status-zoom`, `status-pins`,
   `status-warnings`, `details-button`), toolbar (`undo-button`, `redo-button`, `reset-pose`,
   `mesh-visibility`, `fit-view`, `zoom-100`, `help-button`), inputs (`file-input`,
   `rig-file-input`). Confirm each id exists in `apps/editor/src` at baseline.
6. Write `baseline.md` with sections: Gates, Fixtures, Consumer inventory, Test/spec inventory,
   DOM/test-id inventory, Notes for later tasks. Use tables; include counts and file:line
   references.

### Commands

```bash
npm run typecheck
npm test
npm run build
git status --short
for f in fixtures/*.rig.json fixtures/simple/*.rig.json; do printf "%s\n" "$f"; shasum -a 256 "$f"; wc -c "$f"; done
rg -n "loadRig|serializeRig|RigSourceMismatchError|migrateRig|RIG_VERSION|SUPPORTED_RIG_VERSIONS" \
  --glob '!**/dist/**' packages apps scripts
rg -n "state\.rig|state\.artwork|state\.phase|state\.embedSource|state\.pendingLoad|embedSource" \
  apps/editor/src
rg -n "data-testid" apps/editor/src | wc -l
```

Do not run `npm run test:e2e` if the environment lacks Chromium; record that instead.

---

## Acceptance criteria

- `baseline.md` exists and contains measurable gate results, the three rig fixture facts, the
  consumer inventory, and the test/spec inventory.
- Every inventory row cites a real file (and line where useful).
- `git status --short` shows no modification outside
  `md/features/009_layers_and_remote_control/`.
- Any pre-existing failure (for example a skipped Playwright test) is named, not hidden.

---

## Stop conditions

- A baseline gate fails in a way unrelated to this feature and cannot be attributed (for example a
  missing toolchain). Record it and stop; do not fix it here.
- A consumer inventory entry contradicts the plan’s assumptions (for example a caller that needs
  paired loading semantics). Report it before task 01.

## Do not

- Edit any file outside `md/features/009_layers_and_remote_control/tasks/`.
- Install dependencies, run the fixture generator, or start dev servers.
- Make commits.

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[01](01-core-v3-schema-and-envelope.md).
