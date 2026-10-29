# 05 — CodeMirror IDE, controls, status pane, wiring

Batch D · Depends on: 02, 04 · Blocks: 06.

**Status:** Not started.
**Files expected to change:** `apps/live-coding/src/ide.ts`, `apps/live-coding/src/main.ts`,
`apps/live-coding/index.html`.

## Goal

Assemble the browser app: a CodeMirror editor (JavaScript language, dark theme), Run/Stop/Reset
controls, an auto-run toggle with ~500 ms debounce, and a status pane, all wired to the bridge
client (task 02) and the run controller (task 04). The editor window (open elsewhere) is the
display; this app renders no artwork.

---

## Read first

- [../plan.md](../plan.md) §1, §3 (Bridge client), §5 (step 6).
- [../investigation.md](../investigation.md) §3.9, §3.11.
- [entry.md](entry.md) decisions D10, D11; amendment A-3.
- `apps/live-coding/src/bridge.ts` (task 02), `apps/live-coding/src/sketch.ts` (task 04),
  `apps/live-coding/src/types.ts`.
- `apps/simple-animation/index.html` (layout/CSS conventions).

---

## Confirmed context

- `resolveBridgeUrl(location.search)` returns the base URL or `null` (disabled). The editor's own
  connection uses `?bridge=` the same way; the live-coding app is a pure HTTP client (no SSE).
- `createRunController({ baseUrl, getState, sendBatch, report })` exposes `run`/`stop`/`resetPose`/
  `refreshState`; `report(level, message)` is the single status sink.
- CodeMirror 6: `codemirror` exports `basicSetup`, `EditorView`, `keymap`; `@codemirror/lang-
  javascript` exports `javascript()`. A custom `EditorView.theme({…}, {dark:true})` provides the
  dark theme (no `one-dark` dependency — A-3).

---

## Contract

### 1. `src/ide.ts`

Export a `mountIde(root: HTMLElement, deps: IdeDeps): Ide` where:

```ts
export interface IdeDeps {
  readonly controller: RunController | null; // null when the bridge is disabled
  readonly baseUrl: string | null;           // resolved URL or null (off)
  readonly initialSource: string;
  readonly report: (level: 'info' | 'warn' | 'error', message: string) => void;
}
```

`Ide` exposes `dispose()`. `mountIde` must:

- Build a CodeMirror `EditorView` with `extensions: [basicSetup, javascript(),
  EditorView.lineWrapping, darkTheme, keymap.of([{ key: 'Mod-Enter', run: () => { runCurrent(); return true; } }])]`
  and an `updateListener` that, when auto-run is on, debounces a `runCurrent()` ~500 ms after the
  last document change.
- Render controls bound to the run controller:
  - **Run** (`#run-button`) → `runCurrent()`; **Stop** (`#stop-button`) → `controller.stop()`;
    **Reset pose** (`#reset-button`) → `controller.resetPose()`; **auto-run** toggle (`#auto-run`, a
    checkbox) → toggles the debounced re-run; a small bridge URL readout (`#bridge-url`) showing
    `baseUrl ?? 'off'`.
- `runCurrent()` = `controller?.run(editor.state.doc.toString())` (no-op when `controller` is null).
- When `controller` is null (disabled), disable Run/Reset and call `report('warn', 'Bridge disabled.')`.
- Implement `darkTheme` as a `EditorView.theme({…}, { dark: true })` with a dark background/foreground
  and reasonable selection/cursor/gutter colors.
- Render every `report(level, message)` call into the `#status` pane: append a timestamped line
  prefixed by level, newest at the bottom, capping the log (e.g. last 200 lines). `report` must
  never throw.

### 2. `src/main.ts`

- Resolve `const baseUrl = resolveBridgeUrl(location.search)`.
- Query `#app` and `#status` (throw if missing).
- Build a `report` sink that renders a line into `#status` (shared with `mountIde`).
- If `baseUrl` is a string, bind `getState`/`sendBatch` from task 02 to it and build
  `createRunController({ baseUrl, getState, sendBatch, report })` (task 04); otherwise pass
  `controller: null`.
- Call `mountIde(root, { controller, baseUrl, initialSource, report })` with a starter sketch, e.g.
  `function draw(t) { move("Hands", Math.sin(t) * 10, Math.cos(t) * 10) }`.
- Call `report('info', …)` on mount with the resolved bridge URL and connection intent.

### 3. `index.html`

Two-pane layout: editor left (`#editor`), controls + status right (`#controls`, `#status`). Include
the buttons/checkbox ids above and `#bridge-url`. Reuse the simple-animation reset styles (no
default margin, full-height grid); keep it self-contained and readable.

---

## Validation

```bash
npx tsc --project apps/live-coding/tsconfig.json --noEmit
npm run build --workspace @big-rig/live-coding
```

- Typecheck and build are clean.
- Manual (record in the progress log, not an automated gate): `npm run dev:live-coding` opens at
  `http://localhost:4784` with the editor, Run/Stop/Reset, auto-run checkbox, and status pane;
  Cmd/Ctrl+Enter triggers a run; `?bridge=off` shows the disabled state.

---

## Stop conditions

- CodeMirror's `Mod-Enter` keymap or `updateListener` cannot be made to fire reliably in the built
  bundle (report the version/behavior; do not ship a broken hotkey silently).
- The app fails to build because `codemirror`/`@codemirror/lang-javascript` are not installed as
  expected (report; task 01 declared them).

## Do not

- Add `@codemirror/theme-one-dark` or any other dependency (A-3).
- Import editor code, `@big-rig/core`, or `@big-rig/view`.
- Add a sketch persistence/`localStorage` layer or multi-tab UI (out of scope).
- Capture `console.log` from the sketch into the pane (out of scope).

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[06](06-docs-and-final-gate.md).
