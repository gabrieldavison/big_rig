# 00 — Remove stale runtime-example / animation-demo references

Batch 0 · Depends on: — · Blocks: 05, 09, 10, 11.

## Goal

Clean up the repository after the legacy `apps/runtime-example` and
`apps/animation-demo` demos were deleted. This is a prerequisite for the feature-007
full build/e2e gates, not part of the named-groups behavior.

After this task:

- `npm run build` builds only the workspaces that exist;
- `npm run test:e2e` / `npm run test:e2e:editor` start only the editor project/server;
- `package-lock.json` no longer contains deleted workspace entries;
- living docs no longer link to or describe the deleted apps.

Do not change core, view, editor, simple-animation, fixture, or group behavior.

---

## Read first

- `package.json` (scripts and workspaces).
- `package-lock.json` workspace entries for `apps/animation-demo` and
  `apps/runtime-example`.
- `playwright.config.ts` (projects and web servers).
- `README.md` (`Commands`, `Quick start`, `Repository layout`, `Documentation`,
  `Known limitations`).
- `docs/rig-format.md` (`### Runtime example`).
- `docs/ui-guidelines.md` (`Preservation and non-goals`).
- `docs/technical-approach.md` (related-documents line).
- `packages/view/README.md` (Playwright project sentence).
- The actual working tree: only `apps/editor` and `apps/simple-animation` exist.

---

## Confirmed context

- The latest commit deletes the old legacy demos; `apps/` contains only `editor` and
  `simple-animation`.
- Root `package.json` still has `dev:runtime`, `dev:animation`, `build:animation`,
  `test:e2e:runtime`, and a `build` script that invokes
  `@big-rig/runtime-example` and `@big-rig/animation-demo`.
- `npm run typecheck` passes today; `npm run build` fails with
  `No workspaces found: --workspace=@big-rig/runtime-example`.
- `playwright.config.ts` declares `runtime-example` and `animation-demo` projects and
  three web servers. Even `npm run test:e2e:editor` tries to start the stale servers.
- `package-lock.json` still contains `apps/animation-demo` and
  `apps/runtime-example` workspace/link entries.
- README/docs contain links and descriptions for the deleted apps.
- `apps/simple-animation` is the remaining example and has `dev`, `build`, `typecheck`
  scripts; it is included in root `typecheck`/build.
- Playwright has no simple-animation project; that remains true.

---

## Contract

### 1. Root scripts (`package.json`)

Remove:

- `dev:runtime`
- `dev:animation`
- `build:animation`
- `test:e2e:runtime`

Update `build` to:

```json
"build": "npm run build --workspace @big-rig/core && npm run build --workspace @big-rig/view && npm run build --workspace @big-rig/editor && npm run build --workspace @big-rig/simple-animation"
```

Keep `dev:editor`, `dev:simple-animation`, `build`, `typecheck`, `test`,
`test:e2e`, `test:e2e:editor`, and `bench`.

Do not add/remove dependencies or change versions.

### 2. Lockfile (`package-lock.json`)

After the `package.json` edit, update the lockfile without changing dependency
versions:

```bash
npm install --package-lock-only
```

Verify it no longer contains `apps/runtime-example`, `apps/animation-demo`,
`@big-rig/runtime-example`, or `@big-rig/animation-demo`. If npm rewrites unrelated
lockfile metadata, inspect the diff and keep only the workspace-removal changes; do not
upgrade packages.

### 3. Playwright config (`playwright.config.ts`)

- Remove `RUNTIME_URL` and `ANIMATION_URL`.
- Remove the `runtime-example` and `animation-demo` projects.
- Keep only the `editor` project (testDir `./apps/editor`, test matches unchanged,
  base URL `http://localhost:${EDITOR_PORT}`, Chrome device).
- Remove the runtime and animation web servers; keep the editor web server.
- Keep `reuseExistingServer: !process.env['CI']` and the isolated editor port
  behavior.
- `npm run test:e2e` and `npm run test:e2e:editor` now have the same project scope;
  that is expected.

### 4. README (`README.md`)

- `Commands` table: remove `dev:runtime`, `dev:animation`, and `test:e2e:runtime`.
  Update `build` to core → view → editor → simple-animation. Update `test:e2e` to say
  it runs the editor Playwright project and starts the editor server on 24780. Add
  `npm run dev:simple-animation` at <http://localhost:4783>.
- Ports note: keep editor `24780` and simple-animation `4783`; remove 4781/4782 and
  references to runtime/animation servers.
- `Quick start`: replace the runtime-example and animation-demo paragraphs with a
  concise simple-animation paragraph that reflects its **current** behavior (it loads
  the paired fixture, mounts once, and animates pins from rest with
  `view.setPins(..., { mode: 'interactive' })`; feature 007 task 11 updates this to
  groups). Link `apps/simple-animation/README.md`.
- `Repository layout`: remove the two deleted app lines; add
  `apps/simple-animation/`.
- Package boundaries: remove the runtime-example and animation-demo bullets; add a
  short simple-animation bullet (minimal vanilla TypeScript/Vite consumer).
- `Documentation`: remove the two deleted links; add a simple-animation link.
- `Known limitations`: replace the animation-demo sentence with an accurate statement
  that `apps/simple-animation` demonstrates app-level animation while core has no
  timeline/playback API. Update the bundle-size line to mention editor and
  simple-animation, not runtime/animation-demo.
- Do not rewrite unrelated README sections. If a touched sentence says "v1 rig", leave
  that pre-existing issue to task 10 unless the sentence is already being rewritten for
  this cleanup.

### 5. Other living docs

- `docs/rig-format.md`: remove the stale `### Runtime example` section and its
  `window.bigRig` snippet/link. If a pointer is useful, replace it with a one-line
  link to `apps/simple-animation/README.md`; task 10 will add the group API examples.
- `docs/ui-guidelines.md`: remove `apps/runtime-example` from the preservation note.
  Keep the core/fixtures statements accurate.
- `docs/technical-approach.md`: replace the related-documents `Runtime example` line
  that points at `../apps/runtime-example/README.md` with a `Simple animation` line
  that points at `../apps/simple-animation/README.md`.
- `packages/view/README.md`: change the Playwright sentence to say the editor project
  exercises the DOM contract; `simple-animation` is validated by typecheck/build and
  optional manual checks.
- Search the whole repository for remaining current references:

  ```bash
  rg -n "runtime-example|animation-demo" --glob '!md/features/**' --glob '!package-lock.json'
  ```

  Only intentional historical notes, if any, may remain. The deleted apps must not be
  described as runnable commands or linked as existing docs.

### 6. Do not change behavior

- No source changes under `packages/`, `apps/editor/`, or `apps/simple-animation/`.
- No fixture/generator changes.
- No dependency version changes.
- No group/name behavior in this task.

---

## Validation

```bash
npm install --package-lock-only
npm run typecheck
npm run build
npm test
npx playwright test --project=editor --list
```

Checks:

1. `npm run build` succeeds and its output order is core → view → editor →
   simple-animation. The deleted workspaces are not invoked.
2. `npm run typecheck` passes.
3. `npm test` has the same unit-test result as before this task (no source changes).
4. `npx playwright test --project=editor --list` lists only the editor project/tests.
   If you run the actual editor suite, ensure it starts only the editor server; do not
   require 4781/4782.
5. `rg -n "runtime-example|animation-demo" package.json package-lock.json
   playwright.config.ts README.md docs packages/view/README.md` returns no matches
   outside labelled historical notes.
6. `git diff package.json package-lock.json` shows only script/workspace removal and
   lockfile link cleanup, not dependency upgrades.
7. `git status --porcelain` shows only the files listed in this task.

---

## Acceptance criteria

- Root build/typecheck/test scripts no longer reference deleted workspaces.
- Playwright has only the editor project/server.
- Lockfile no longer lists the deleted apps.
- README and living docs no longer link to or describe the deleted apps as runnable.
- No source, fixture, dependency-version, or group behavior changes.
- Full `npm run build` and editor-only e2e are runnable for the remaining feature tasks.

---

## Out of scope / do not change

- Do not delete or modify `apps/simple-animation` behavior.
- Do not add a simple-animation Playwright project.
- Do not rewrite historical `md/features/001-006` records.
- Do not update package versions or run a general `npm update`.
- Do not remove the editor/runtime/animation wording from historical feature docs.
- Do not touch core/view/editor source or tests.

---

## Stop conditions

- `npm install --package-lock-only` proposes dependency version changes → stop and
  report; do not accept them.
- A deleted app's source is still present/untracked in a way that should be removed
  instead of referenced → stop and report before deleting anything.
- README/docs contain references that are not clearly stale or historical → report
  them rather than removing content blindly.
- Removing the Playwright projects exposes a non-editor test suite that still needs to
  run → stop and report the project.

---

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the `npm run build` workspace order, the
`playwright --list` project list, and confirmation that no dependency versions changed.
