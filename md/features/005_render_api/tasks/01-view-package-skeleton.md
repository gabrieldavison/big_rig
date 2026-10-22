# 01 — `packages/view` package skeleton, aliases and build order

Batch A · Depends on: — · Blocks: 02, 03.

## Goal

Create the `@big-rig/view` workspace package with no behaviour, and wire it into every consumer the
same way `@big-rig/core` is wired: Vite source aliases, TypeScript `paths`, a Vitest alias, and one
root build step after core. After this task the package builds and typechecks from the repository
root, and nothing in the apps has changed.

---

## Read first

- [../plan.md](../plan.md) §2 "Package skeleton", §3.1, §4 (workstream 1), §5.5.
- [../investigation.md](../investigation.md) §3.6 (packaging facts), §4.1.
- [entry.md](entry.md) decisions D2/D5, execution rules.
- `packages/core/package.json`, `packages/core/tsconfig.json`, `packages/core/tsconfig.build.json`.
- `package.json` (root: workspaces, `build`), `tsconfig.base.json`, `tsconfig.json`, `vitest.config.ts`.
- `apps/editor/vite.config.ts:29`, `apps/runtime-example/vite.config.ts:20-25`,
  `apps/animation-demo/vite.config.ts:20-25`.
- `apps/editor/tsconfig.json`, `apps/runtime-example/tsconfig.json`,
  `apps/animation-demo/tsconfig.json` (the `@big-rig/core` `paths` entry).
- `.gitignore` (`dist/` is ignored).

---

## Confirmed context

- Root workspaces are `["packages/*", "apps/*"]`, so a new `packages/view` is picked up by
  `npm install` with no root config change.
- Root `build` enumerates workspaces explicitly:
  `npm run build --workspace @big-rig/core && … editor && … runtime-example && … animation-demo`.
- `vitest.config.ts` already includes `packages/*/test/**/*.test.ts` and aliases `@big-rig/core` to
  `./packages/core/src/index.ts`; only a `@big-rig/view` alias is missing.
- Each app aliases `@big-rig/core` to its source file in both Vite and `tsconfig.json`; there are no
  project references.
- `packages/core/tsconfig.json` keeps `lib: ["ES2022"]` and `types: []`; the base config already
  includes `DOM`/`DOM.Iterable`, which the view package needs.
- Vite dev ports: editor `24780` (env `BIG_RIG_EDITOR_PORT`), runtime `4781`, animation `4782`.
- The current `apps/animation-demo` directory is untracked in the working tree; treat it as part of
  the repository for this feature.

---

## Contract

### 1. `packages/view/package.json`

Mirror core's shape (different description/dependency list):

```json
{
  "name": "@big-rig/view",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "Browser render layer for big_rig: mount, paint, and export a rigged SVG.",
  "license": "UNLICENSED",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": { ".": { "types": "./dist/index.d.ts", "import": "./dist/index.js" } },
  "files": ["dist"],
  "sideEffects": false,
  "scripts": {
    "build": "tsc --project tsconfig.build.json",
    "typecheck": "tsc --project tsconfig.json --noEmit"
  },
  "dependencies": {
    "@big-rig/core": "*",
    "dompurify": "^3.4.17"
  }
}
```

No devDependencies. Do not publish.

### 2. `packages/view/tsconfig.json` and `packages/view/tsconfig.build.json`

- `tsconfig.json` extends `../../tsconfig.base.json`, sets `types: []` (match core's discipline; the
  DOM lib comes from the base), and includes `["src", "test", "bench"]`.
- `tsconfig.build.json` extends `./tsconfig.json` with `noEmit: false`, `declaration: true`,
  `declarationMap: true`, `sourceMap: true`, `rootDir: "src"`, `outDir: "dist"`, `include: ["src"]`.
- Do **not** remove the DOM lib; the view is the only package allowed to use it.

### 3. `packages/view/src/index.ts`

For this task only, an empty module so the build has an input:

```ts
// Public surface for @big-rig/view. Filled in by tasks 02–05.
export {};
```

Internal module layout from task 02 onwards: `src/sanitize.ts`, `src/paths.ts`, `src/pairing.ts`,
`src/tolerance.ts`, `src/view.ts`. Internal modules are importable by tests but never re-exported as
namespaces.

### 4. Root build order

Insert one step after core and before the editor:

```
npm run build --workspace @big-rig/core &&
npm run build --workspace @big-rig/view &&
npm run build --workspace @big-rig/editor && …
```

Do not change any other root script. `dev:*` scripts are unchanged in this task.

### 5. Consumer wiring (no source changes)

Add exactly one alias/path entry per file:

- `apps/editor/vite.config.ts`, `apps/runtime-example/vite.config.ts`,
  `apps/animation-demo/vite.config.ts`:
  `'@big-rig/view': fileURLToPath(new URL('../../packages/view/src/index.ts', import.meta.url))`.
- `apps/editor/tsconfig.json`, `apps/runtime-example/tsconfig.json`,
  `apps/animation-demo/tsconfig.json`:
  `"@big-rig/view": ["../../packages/view/src/index.ts"]` in the existing `paths` block.
- `vitest.config.ts`: `'@big-rig/view': viewEntry` next to `coreEntry`.

Do not add the alias anywhere else and do not reorder existing keys.

### 6. No behaviour change

No app source, no `package.json` dependency changes in the apps (the `dompurify` move happens in
tasks 06–08), no `playwright.config.ts` change, no fixture change.

---

## Validation

```bash
npm install
npm run build --workspace @big-rig/view
npm run typecheck
npm test
npm run build
```

Checks:

1. `packages/view/dist/index.js` and `packages/view/dist/index.d.ts` exist and are gitignored.
2. `npm ls @big-rig/view` shows the workspace link; `node_modules/@big-rig` contains `view`.
3. `npm run typecheck` passes for the root config and every workspace, including the new package.
4. `npm test` reports the same test count as before this task.
5. Root `npm run build` output order is core → view → editor → runtime → animation; no app bundle
   content changes are expected (the alias is unused).
6. `git status --porcelain` shows only: new `packages/view/` files, `package.json`/`package-lock.json`,
   the three Vite configs, the three app tsconfigs, `vitest.config.ts`.

---

## Acceptance criteria

- `@big-rig/view` is a workspace package that builds and typechecks on its own and from the root.
- Every one of the three apps can resolve `@big-rig/view` in Vite and in `tsc`.
- Vitest can resolve `@big-rig/view` from package and app tests.
- Root build order includes the new package after core.
- No application behaviour, dependency, test, or fixture changed.

## Out of scope / do not change

- Do not write any view logic, tests, or types beyond the empty barrel.
- Do not move `dompurify` between packages yet.
- Do not add Playwright projects, scripts, or env vars.
- Do not add path aliases that the apps do not need, and do not touch `packages/core`.

## Stop conditions

- The build order cannot be changed without also changing an app's build script → stop and report.
- `tsc` rejects `types: []` because a needed DOM/type package is missing → report the exact error;
  do not silently add dependencies.
- Any existing app build, typecheck, or test result changes → stop and report the diff.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the exact commands run, the test counts before/after, and the root build order.
