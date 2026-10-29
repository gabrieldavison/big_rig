# 04 — Sketch runtime (compile + run controller + API object)

Batch C · Depends on: 02, 03 · Blocks: 05.

**Status:** Not started.
**Files expected to change:** `apps/live-coding/src/sketch.ts`,
`apps/live-coding/test/sketch.test.ts`.

## Goal

Implement the sketch runtime: compile a user snippet into a `draw` function with bare-identifier
bindings, and a run controller that drives `draw` on `requestAnimationFrame`, buffers builder
output, sends one batch per frame (`wait:true`, single-flight), and stops cleanly on re-run or
Stop. This is the heart of the app and the only place with timing/abort logic.

---

## Read first

- [../plan.md](../plan.md) §3 (Sketch lifecycle, Message builders, State and frame accessors), §4.
- [../investigation.md](../investigation.md) §3.7–§3.8, §7 (frame pacing, dangling in-flight).
- [entry.md](entry.md) decisions D3–D9; amendments A-2, A-3; assumption A1.
- `apps/live-coding/src/bridge.ts` (task 02) and `apps/live-coding/src/resolve.ts` (task 03).

---

## Confirmed context

- `sendBatch(baseUrl, commands, { wait, converge }, signal)` throws `BridgeError` on failure; the
  app's loop is single-flight because it `await`s each `wait:true` batch before the next frame.
- `requestAnimationFrame` callbacks receive a DOMHighResTimeStamp; the sketch uses elapsed seconds
  since the run started as `t`.
- `setOffset` is rest-relative (drift-free) and is the recommended per-frame primitive (D5).
- `AbortController` is available in the browser; a re-run aborts the in-flight `sendBatch`.

---

## Contract

### 1. Compile

```ts
export interface CompiledSketch {
  readonly draw: ((t: number) => void | Promise<void>) | undefined;
  dispose(): void;
}
export function compileSketch(source: string, api: SketchApi): CompiledSketch;
```

Compile exactly once, in sloppy mode (no `"use strict"`), with this factory shape (A-2):

```js
new Function(
  'sketch',
  `with (sketch) {\n${source}\n}\n;return typeof draw === "function" ? draw : undefined;`,
)
```

- `sketch` is the `SketchApi` object (below). The `with` block makes `move`, `nudge`, `reset`,
  `select`, `layers`, `layer`, `pin`, `group`, `activeLayer`, `millis`, `frameCount`, `time`,
  `delta` resolve as live reads off `sketch`.
- `draw` must be declared as `function draw(t) { … }`; a `const draw = …` is **not** detected
  (documented in the README, task 06). A snippet with no `draw` still runs its top-level statements
  once and returns `undefined`.
- Wrap `new Function(...)` in a try/catch; a syntax error returns a `CompiledSketch` with
  `draw: undefined` and reports via the run controller (below), never throws out of `compileSketch`.
- `dispose()` drops the compiled function reference (no-op beyond that).

### 2. `SketchApi`

```ts
export interface SketchApi {
  move(target: Target, dx: number, dy: number): void;
  nudge(target: Target, dx: number, dy: number): void;
  reset(layer?: string): void;
  select(layer: string): void;
  readonly layers: readonly RemoteStateLayer[];
  layer(nameOrId: string): RemoteStateLayer | undefined;
  pin(name: string): RemoteStatePin | undefined;
  group(name: string): RemoteStateGroup | undefined;
  readonly activeLayer: string | null;
  readonly frameCount: number;
  readonly time: number;
  readonly delta: number;
  millis(): number;
}
```

- `move`/`nudge`/`reset`/`select` wrap `moveCommand`/`nudgeCommand`/`resetCommand`/`selectCommand`
  (task 03): on `{ command }`, append to the current frame buffer; on `{ warning }`, call
  `report('warn', warning)` and append nothing. They never throw.
- `layers`/`layer`/`pin`/`group`/`activeLayer` reflect the `/state` snapshot fetched at run start
  (and refreshed on demand). `pin(name)`/`group(name)` search the active layer (A4).
- `frameCount`, `time`, `delta` are **getter** properties reading the run's live frame context;
  `millis()` returns milliseconds since run start.

### 3. Run controller

```ts
export interface RunDeps {
  readonly baseUrl: string;                    // bridge base URL
  readonly getState: (signal?: AbortSignal) => Promise<BridgeState>;
  readonly sendBatch: typeof import('./bridge').sendBatch;
  readonly report: (level: 'info' | 'warn' | 'error', message: string) => void;
}
export interface RunController {
  run(source: string): Promise<void>;
  stop(): void;
  resetPose(): Promise<void>;
  refreshState(): Promise<void>;
}
export function createRunController(deps: RunDeps): RunController;
```

Semantics:

- A `generation` counter and a `controller: AbortController | null` and a `buffer: RemoteCommand[]`
  live in the closure. The per-frame context holds `startedAt`, `frameCount`, `prevTs`, `delta`.
- `run(source)`: increment `generation` (ending any previous loop); abort the previous `controller`
  (a caught `AbortError` from the old `sendBatch` must not surface); clear the buffer; reset the
  frame context; `await getState()` to populate the snapshot (on failure, `report('error', …)` and
  stop); build the `SketchApi`; `compileSketch`. If `draw` is undefined, report an info line (e.g.
  “No draw() defined; top-level ran once.”) and stop. Otherwise `requestAnimationFrame(step)`.
- `step(ts)`: if the generation changed, return. Compute `t = (ts - startedAt)/1000`,
  `delta = (ts - prevTs)/1000` (0 on the first frame), increment `frameCount`, set `prevTs`. Clear
  the buffer. `await draw(t)` inside a try/catch — a throw is reported as an eval error and stops
  the loop. If the buffer is non-empty, `await sendBatch(baseUrl, buffer, { wait:true, converge:false }, controller.signal)` inside a try/catch; report batch `BridgeError`s (with
  `mapBridgeError`) but do **not** kill the loop. Schedule the next `requestAnimationFrame(step)`.
- `stop()`: increment `generation`, abort `controller`, cancel any pending rAF.
- `resetPose()`: send one batch `[{ op:'reset' }]` with `{ wait:true, converge:false }` (no `layer`
  → active layer); report the result or error.
- `refreshState()`: re-`getState()` and update the snapshot the accessors read (does not touch the
  loop or buffer).
- The loop is single-flight: the next frame is scheduled only after `sendBatch` settles, so batches
  never stack (D4).

---

## Validation

```bash
npx vitest run apps/live-coding/test/sketch.test.ts
npx tsc --project apps/live-coding/tsconfig.json --noEmit
```

- `compileSketch('function draw(t){ move("Hands", t, 0) }', api)` returns a callable `draw`;
  `'const draw = () => {}'` returns `undefined`; a syntax error returns `undefined` (no throw).
- Calling the returned `draw` invokes `api.move`, which appends a `setOffset` command to the buffer.
- Buffer clears per frame: two `draw` calls produce one batch each, not an accumulation.
- Re-run increments the generation so the old `step` returns without scheduling another frame, and
  the old `AbortController` is aborted.
- `sendBatch` is called with `{ wait:true, converge:false }` and the current signal; a rejected
  `BridgeError` is reported and the loop continues.
- Frame accessors are live: after the controller mutates the frame context, `api.frameCount`/`time`/
  `delta` read the updated values.

Fake `requestAnimationFrame` and `performance`/`Date` if needed (`vi.stubGlobal` / `vi.useFakeTimers`),
and a stub `getState`/`sendBatch`; import `describe`/`it`/`expect`/`vi` from `'vitest'`.

---

## Stop conditions

- The `with (sketch){…}` factory is rejected by the test environment in a way that Annex B `function
  draw` hoisting cannot be satisfied (report the engine; do not switch to a strict-mode/destructuring
  factory, which would freeze frame values — see A-2).
- `await draw(t)` is observed to need a microtask barrier that conflicts with single-flight pacing
  (report the timing; do not stack batches).

## Do not

- Add a local render engine or import `@big-rig/*`.
- Emit `wait:false` or `converge:true` (out of scope).
- Sandbox or restrict the user JS; it runs unsandboxed by design (Plan §4).
- Implement the CodeMirror UI, buttons, or status DOM (task 05).

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[05](05-ide-and-entrypoint.md).
