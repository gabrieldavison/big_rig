# 01 — Workspace scaffold and tooling

Batch A (M1) · Depends on: none · Blocks: every other task.

## Goal

Create a greenfield npm-workspaces monorepo that builds, type-checks, tests, and starts both
web apps with no domain logic. Establish the package boundaries and scripts that later tasks
rely on, and copy the reference artwork into `fixtures/`.

## Read first

- [../plan.md](../plan.md) §3.2 (technical constraints), §4.1 (workspace layout), §5.1 (API boundary).
- [../investigation.md](../investigation.md) §2 (repository state), §3.1 (artwork facts).
- Global policy: `/Users/gabriel/.pi/agent/AGENTS.md`.

## Contract

1. Root `package.json`:
   - private, `"type": "module"`, npm workspaces `["packages/*", "apps/*"]`.
   - `engines.node` at least `>=20`; record the actual Node/npm versions used.
   - scripts:
     - `dev:editor`: start the editor Vite app.
     - `dev:runtime`: start the runtime-example Vite app.
     - `build`: build core, then editor, then runtime.
     - `typecheck`: run every workspace's typecheck.
     - `test`: `vitest run`.
     - `test:e2e`: `playwright test`.
     - `bench`: `vitest bench` (placeholder is acceptable until task 14).
2. Create:
   - `packages/core` as `@big-rig/core`, TypeScript library, no React/DOM dependency.
   - `apps/editor` as `@big-rig/editor`, React + Vite.
   - `apps/runtime-example` as `@big-rig/runtime-example`, vanilla TypeScript + Vite.
3. Tooling:
   - `tsconfig.base.json` with strict TypeScript, ESM, `target`/`lib` suitable for modern
     browsers and Node tests.
   - Per-package `tsconfig.json`; core also gets a build config that emits `dist/` with
     declarations.
   - Root `vitest.config.ts` covering core tests.
   - Root `playwright.config.ts` with an editor dev-server webServer entry and one smoke test.
   - Vite aliases in both apps so `@big-rig/core` resolves to
     `packages/core/src/index.ts` during dev/test without requiring a core build.
   - `.gitignore` for `node_modules`, `dist`, `coverage`, Playwright output, and `.DS_Store`.
     Do **not** run `git init` or create commits.
4. Fixtures:
   - Copy `/Users/gabriel/Downloads/ink-gesture.svg` to `fixtures/ink-gesture.svg`.
   - Verify the copied file has 8 `<path>` elements and the expected root `viewBox`.
   - Do not edit the artwork.
5. Smoke stubs:
   - Core exports `CORE_VERSION` and a core smoke test.
   - Editor renders a minimal classic-Mac-neutral shell with the text `big_rig`.
   - Runtime example renders `big_rig runtime example`.
   - No import, meshing, pin, solver, or export logic yet.
6. Do not add dependencies that are not needed for this scaffold. In particular, do not add
   triangulation, schema, sanitization, or raster-comparison libraries yet.

## Validation

Run from the repository root:

```bash
npm install
npm run typecheck
npm test
npm run build
npx playwright install chromium   # one-time; if unavailable, report it
npm run test:e2e
```

Expected:

- install succeeds and writes a lockfile;
- typecheck and unit smoke tests pass;
- all three workspaces build;
- Playwright smoke test loads the editor and sees `big_rig`;
- `npm run dev:editor` and `npm run dev:runtime` start without errors (manual check).

## Acceptance criteria

- The workspace tree matches the approved package boundaries.
- `packages/core` has no React dependency and builds to ESM + declarations.
- The fixture is present, byte-identical to the source, and has 8 paths.
- The editor and runtime shells start and render their smoke text.
- Scripts named above exist and work.
- No domain implementation has been added.

## Out of scope / do not change

- Do not initialize git, commit, or create a remote.
- Do not implement SVG parsing, meshing, solvers, pins, import, export, save/load, or UI tools.
- Do not create the final `README.md` or `docs/` content; task 23 owns documentation.
- Do not modify `investigation.md` or `plan.md`.

## Stop conditions

- npm cannot install the toolchain, or a required version conflicts → stop and report.
- Playwright browsers cannot be installed → report the exact failure and continue only with
  non-browser checks; mark the browser smoke test unverified.
- The copied fixture does not match the source or does not have 8 paths → stop and report.
- Any temptation to add domain logic to make the smoke tests more interesting → stop; that
  belongs to a later task.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Record exact Node/npm/Vite/React versions and any deviations.
