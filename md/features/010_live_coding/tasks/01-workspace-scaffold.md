# 01 — Workspace scaffold, wire types, root wiring

Batch A · Depends on: — · Blocks: 02–06.

**Status:** Not started.
**Files expected to change:** `apps/live-coding/package.json`, `apps/live-coding/vite.config.ts`,
`apps/live-coding/tsconfig.json`, `apps/live-coding/index.html`, `apps/live-coding/src/types.ts`,
`apps/live-coding/src/main.ts`, `package.json` (root).

## Goal

Create the `apps/live-coding` npm workspace (Vite + vanilla TS, strict port 4784), land the
duplicated bridge wire types, and wire the root scripts so the app typechecks, builds, and can be
started with `npm run dev:live-coding`. This task changes no existing source/test/fixture file; the
only pre-existing file edited is the root `package.json`.

---

## Read first

- [../plan.md](../plan.md) §1–§2, §5 (steps 1–2).
- [../investigation.md](../investigation.md) §3.2–§3.6, §3.11.
- [entry.md](entry.md) decisions D1, D2, D8, D10, D11; amendments A-1, A-3.
- `apps/editor/src/bridge/protocol.ts` (source of the wire types to duplicate).
- `apps/simple-animation/{package.json,vite.config.ts,tsconfig.json,index.html}` (Vite app pattern).
- `tsconfig.base.json`, root `package.json`, `vitest.config.ts`.

---

## Confirmed context

- Root `build` is an explicit `npm run build --workspace …` chain over `core`, `view`, `editor`,
  `simple-animation`; it must gain `@big-rig/live-coding`.
- Root `typecheck` runs `tsc --project tsconfig.json --noEmit` then
  `npm run typecheck --workspaces --if-present`, so a workspace with a `typecheck` script is covered
  automatically — no root tsconfig change.
- `tsconfig.base.json` sets `strict`, `noUncheckedIndexedAccess`, `noUnusedLocals`,
  `noUnusedParameters`, `verbatimModuleSyntax` (use `import type` for type-only imports),
  `isolatedModules`, `moduleResolution: "Bundler"`, target ES2022.
- Vitest `include` is `apps/*/test/**/*.test.{ts,tsx}` (A-1): tests will live under
  `apps/live-coding/test/`, not `src/`.
- The app imports nothing from `@big-rig/*` or `apps/editor`, so its `vite.config.ts` and
  `tsconfig.json` need no alias/paths and no `global` `define`.
- `typescript` and `vitest` are root-hoisted devDependencies; the workspace only needs `vite`
  (plus the CodeMirror runtime deps) in its own `package.json`.

---

## Contract

### 1. `apps/live-coding/package.json`

- `name`: `@big-rig/live-coding`, `version` `0.1.0`, `private`, `type: "module"`.
- `scripts`: `dev` → `vite`, `build` → `vite build`, `preview` → `vite preview`,
  `typecheck` → `tsc --project tsconfig.json --noEmit`.
- `dependencies`: `codemirror`, `@codemirror/lang-javascript`.
- `devDependencies`: `vite` (same major as the sibling apps, `^8.3.4`).

### 2. `apps/live-coding/vite.config.ts`

No plugins, no aliases, no `define`. `server`/`preview` both `port: 4784, strictPort: true`
(hardcoded, no env override — D11). Export a `defineConfig({…})` default.

### 3. `apps/live-coding/tsconfig.json`

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "types": ["vite/client", "node"] },
  "include": ["src", "test", "vite.config.ts"]
}
```

No `paths`. `lib` and `target` come from the base (DOM + ES2022).

### 4. `apps/live-coding/index.html`

A two-pane skeleton: `<div id="app">` containing a left editor pane (`#editor`) and a right pane
(`#controls` + `#status`), plus `<script type="module" src="/src/main.ts">`. Keep it minimal; the
real layout lands in task 05.

### 5. `apps/live-coding/src/types.ts`

Duplicate the wire types from `apps/editor/src/bridge/protocol.ts`, exactly matching field names and
`readonly` modifiers, but **only** the client-relevant set: `RemoteOp`, `RemoteCommand`,
`RemoteCommandResult`, `RemoteMovedPin`, `RemoteSkippedPin`, `RemoteBatchResult`, `RemoteState`,
`RemoteStatePin`, `RemoteStateGroup`, `RemoteStateLayer`. Do **not** copy `RemoteBatch` (editor→server
`seq`-carrying batch) or `BridgeStatus` (editor-side subscription state). Use `export type` / `export
interface` and `import type` discipline per `verbatimModuleSyntax`.

### 6. `apps/live-coding/src/main.ts`

A stub that imports a type from `./types` and renders a static placeholder (e.g.
`document.querySelector('#app')!.textContent = 'live-coding scaffold'`) so `vite build` has a valid
entry. The real IDE wiring replaces this in task 05.

### 7. Root `package.json`

- Add `"dev:live-coding": "npm run dev --workspace @big-rig/live-coding"` to `scripts`.
- Append ` && npm run build --workspace @big-rig/live-coding` to the existing `build` script.

---

## Validation

```bash
npx tsc --project apps/live-coding/tsconfig.json --noEmit
npm run build --workspace @big-rig/live-coding
```

- Workspace typecheck is clean; `vite build` succeeds.

Baseline capture (record the two numbers in the progress log, **before** editing root
`package.json`):

```bash
npm run typecheck
npm test
```

- Both are green pre-change. Record the `npm test` file/test count and `typecheck` result; note in
  the progress log that `git status --short` shows only the feature folder.

---

## Stop conditions

- A pre-change root gate is red for a reason unrelated to this feature (report, do not fix here).
- `npm run build --workspace @big-rig/live-coding` fails for a CodeMirror package resolution reason
  (report the version/registry issue rather than pinning something silently).

## Do not

- Add `@codemirror/theme-one-dark` or any dependency beyond `codemirror`,
  `@codemirror/lang-javascript`, and `vite` (A-3).
- Create `src/bridge.ts`, `src/resolve.ts`, or `src/sketch.ts` (tasks 02–04).
- Edit any file outside `apps/live-coding/` and the root `package.json`.
- Make commits.

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[02](02-bridge-client.md).
