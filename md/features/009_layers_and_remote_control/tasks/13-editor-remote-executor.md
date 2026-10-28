# 13 — Editor remote executor and bridge client

Batch E · Depends on: 07, 08, 12 · Blocks: 14.

**Status:** Not started.

## Goal

Connect the editor to the bridge, execute remote motion batches against layers and named pins or
groups, acknowledge each batch after the solve and paint, report state for `/state`, and show the
connection in the status bar. Remote edits bypass history and the dirty flag.

---

## Read first

- [../plan.md](../plan.md) §3.6 (command semantics, ack, state), §4 (invariants 3, 6).
- [../investigation.md](../investigation.md) §3.6–§3.8.
- [entry.md](entry.md) decisions D8, D11, D12, D21.
- `apps/editor/src/state/editorState.ts` (`renderPose`, `flushPreviewNow`, `schedulePreview`,
  `publishPinEdit`, `commitRig`, `captureBeforeEdit`, `allWarnings`, `state` shape).
- `apps/editor/src/App.tsx` (effects, status bar wiring).
- `apps/editor/src/components/StatusBar.tsx`.
- `packages/core/src/session/session.ts` (`setPins`, `resetPose`, `solve`, `pins`, `groups`,
  `pinByName`, `getGroup`, `pinsInGroup`).
- `scripts/bridge.mjs` (task 12) and `scripts/test/bridge.test.mjs`.

---

## Confirmed context

- `renderPose(rig, converge = false)` chooses the cheap interactive step only when the pending
  transaction kind is `'pose'`; otherwise it solves with full convergence. Remote batches need an
  explicit mode because they run outside transactions.
- `publishPinEdit` commits state and schedules one solve on the next frame; remote batches must be
  synchronous (ack after paint) and must not create history.
- `session.setPins(positions)` takes absolute positions and skips unknown ids with a warning;
  fixed pins are ignored. `session.resetPose()` returns all pins to rest.
- `commitRig` updates one `state.rig`; after task 07 it updates the active layer. A remote batch can
  touch several layers at once.
- `EditorState` does not yet have a bridge field (task 07 deliberately left it out).
- `StatusBar` reads `state.warnings`, `state.rig`, `state.phase`, etc.

---

## Contract

### 1. Types and pure helpers

`apps/editor/src/bridge/protocol.ts`:

```ts
export type RemoteOp = 'translate' | 'setOffset' | 'reset' | 'selectLayer';

export interface RemoteCommand {
  readonly op: RemoteOp;
  readonly layer?: string;
  readonly pins?: readonly string[];
  readonly groups?: readonly string[];
  readonly by?: { readonly dx: number; readonly dy: number };
  readonly offset?: { readonly dx: number; readonly dy: number };
}

export interface RemoteBatch {
  readonly seq: number;
  readonly commands: readonly RemoteCommand[];
  readonly converge?: boolean;
}

export interface RemoteCommandResult {
  readonly op: RemoteOp;
  readonly layer?: string;
  readonly moved: readonly { layer: string; pin: string; x: number; y: number }[];
  readonly skipped: readonly { pin: string; reason: 'fixed' | 'unknown-pin' | 'unknown-group' }[];
  readonly error?: { code: string; message: string };
}

export interface RemoteBatchResult {
  readonly ok: boolean;
  readonly seq: number;
  readonly results: readonly RemoteCommandResult[];
  readonly error?: { code: string; message: string };
}

export interface RemoteState { … } // shape in §4
export interface BridgeStatus {
  readonly state: 'off' | 'connecting' | 'connected' | 'error';
  readonly detail?: string;
}
```

`apps/editor/src/state/remoteCommands.ts`: pure resolution helpers used by the store (import
editor-state types with `import type` only; this module must not import `editorState.ts` at
runtime, to avoid a cycle):

```ts
export function findLayer(state: EditorState, reference: string | undefined):
  | { layer: LayerEditorState }
  | { error: { code: 'unknown-layer' | 'ambiguous-layer' | 'no-active-layer'; message: string } };

export function resolveCommandPins(layer: LayerEditorState, command: RemoteCommand): {
  pins: readonly Pin[];
  skipped: RemoteCommandResult['skipped'];
  error?: { code: string; message: string };
};

export function targetPosition(command, pin, current: Vec2): Vec2; // translate uses current; setOffset uses pin.rest
```

Layer resolution: id first, then trimmed exact name; if omitted → the active layer. A name matching
more than one layer is `ambiguous-layer` (the schema prevents this, but the executor stays
defensive). Empty projects → `no-active-layer`.

### 2. Store additions

```ts
applyRemoteBatch(batch: RemoteBatch): RemoteBatchResult;
remoteState(): RemoteState;
setBridgeStatus(status: BridgeStatus): void;
```

`EditorState` gains `readonly bridge: BridgeStatus` (default `{state:'off'}`).

`applyRemoteBatch` semantics:

1. If a local transaction (drag/strength) is open → `{ok:false, seq, results: [], error:{code:'busy',
   message:'The editor is busy with a local edit.'}}`; no state change.
2. Maintain a per-layer pending-position map and a per-layer `reset` flag. Process commands in
   order. `selectLayer` changes the batch’s current layer for later commands and is applied to the
   store at commit; it does not solve.
3. `translate`: `newPosition = currentPosition + {dx, dy}`, where `currentPosition` is the pending
   value when earlier commands in this batch changed the pin, otherwise the session’s current
   position.
4. `setOffset`: `newPosition = pin.rest + {dx, dy}` (idempotent).
5. `reset`: clear pending positions for the layer and mark it reset; a later `setPins` in the same
   batch still overrides the reset.
6. Fixed pins are skipped and reported as `{pin: <name>, reason: 'fixed'}`; unknown pin/group names
   are reported per command and do not abort the batch. A command with no resolvable layer returns
   an `error` result; other commands still run.
7. After all commands: for each affected layer, `session.resetPose()` if marked reset, then one
   `session.setPins(pending)` for that layer. Solve each affected layer once via the existing
   `renderPose`/`applyRenderedPose` path with mode `'interactive'` unless `batch.converge === true`
   (then `'converge'`), regenerate preview paths, and commit all affected layers in **one**
   `setState` (no history entry, `dirty` unchanged). Update `statusMessage` to
   `Remote: N pins on <layer>` (or `Remote: reset <layer>`; multiple layers: `Remote: N pins on M
   layers`). Include batch-level session warnings in the merged warning list as usual.
8. Return `{ok:true, seq, results}`. `moved` positions are the final layer-local positions for the
   pins actually written.
9. `applyRemoteBatch` never calls `captureBeforeEdit`/`commitEdit`, never clears history, and never
   sets `dirty`.

`renderPose` refactor (behaviour-preserving):

```ts
type SolveMode = 'commit' | 'converge' | 'interactive';
const renderPose = (rig: RigEditorState, mode: SolveMode = 'commit'): RenderedPose => { … }
```
- `'commit'`: current inference (full converge unless the transaction kind is `'pose'`, except
  `'strength'` always converges).
- `'converge'`: full solve with `{converge:true}`.
- `'interactive'`: `{interactive:true}`.
Update every existing call (`renderPose(rig)` → `'commit'`, `renderPose(rig, true)` →
`'converge'`) and keep `editorState.test.ts` expectations valid (task 11 rewrites that file).

`setBridgeStatus` only updates `state.bridge`; no dirty/history/status message.

### 3. Bridge client

`apps/editor/src/bridge/client.ts`:

```ts
export function resolveBridgeUrl(search: string, env: Record<string, unknown>): string | null;
export interface BridgeClientOptions {
  url: string;
  onCommands: (batch: RemoteBatch) => RemoteBatchResult | Promise<RemoteBatchResult>;
  getState: () => RemoteState;
  onStatus: (status: BridgeStatus) => void;
}
export interface BridgeClient {
  pushState(): void;
  dispose(): void;
}
export function connectBridge(options: BridgeClientOptions): BridgeClient;
```

URL resolution: `?bridge=off|none|0` → `null`; `?bridge=<url>` → that URL (http/https, trailing
slash removed); else `env.VITE_BIG_RIG_BRIDGE`; else `http://127.0.0.1:4789`.

Connection behaviour:

- Probe `${url}/health` once with a ~1.5 s timeout before opening `EventSource`; on failure report
  `{state:'error', detail:'Bridge not reachable at <url>'}` and retry every 3 s while mounted.
- On a healthy probe, open `new EventSource(`${url}/events`)`; status `connecting`, then
  `connected` on `open`; push the current state immediately.
- Listen for `event: commands`; `JSON.parse` the data into a `RemoteBatch`; call `onCommands`;
  then `POST ${url}/ack` with `{seq, ok, results, state: getState()}`. If the ack POST fails,
  report status `error` (the batch result is still applied locally; the bridge will time out).
- `pushState()` POSTs `${url}/state` with `getState()`; ignore failures (status already reflects
  the connection).
- `dispose()` closes the EventSource, clears retry timers, and aborts in-flight probes fetches.
- Never throw from the event handlers into React; all failures become status updates.
- No remote UI-toggle or layer-structure commands.

### 4. `remoteState()`

```ts
{
  project: { fileName: string | null; dirty: boolean },
  artboard: { viewBox: [x, y, width, height] },
  activeLayer: string | null,              // layer id
  layers: [{
    id, name, visible, posed,
    placement: { x, y, scale },
    pins: [{ id, name, rest: {x,y}, position: {x,y}, fixed }],
    groups: [{ id, name, pins: [pinName…] }]
  }]
}
```

Only ready layers appear; order is project order. `posed` mirrors `RigEditorState.posed`. Group
members are pin **names** (the remote addressing unit).

### 5. App wiring

- On mount, resolve the URL from `window.location.search` and `import.meta.env`; if `null` set
  status `off` and do nothing.
- Connect with `onCommands: batch => store.applyRemoteBatch(batch)`,
  `getState: () => store.remoteState()`, `onStatus: status => store.setBridgeStatus(status)`.
  Keep the client in a ref; dispose on unmount.
- Push state on relevant changes (`layers`, active layer, pins, warnings, dirty) throttled to at
  most one POST per 100 ms; the client also pushes on `open` and after each ack.
- `?bridge=off` must produce no network activity.
- `StatusBar`: add `Bridge: off|connecting|connected|error` (`data-testid="status-bridge"`,
  title = detail or URL); no interactions.

---

## Tests

`apps/editor/test/remoteCommands.test.ts`:

1. `translate` on a named pin moves by the delta from its current position; `setOffset` sets
   `rest + offset` and is idempotent across repeated batches.
2. Group targets affect only movable members; fixed members appear in `skipped` with `fixed`.
3. Unknown pin/group/layer produce per-command errors; other commands in the same batch apply.
4. Layer omitted → active layer; explicit id and name both resolve; ambiguous/unknown names error.
5. `selectLayer` changes the active layer and later commands in the batch use it.
6. `reset` returns a posed layer to rest and clears earlier pending moves in the same batch.
7. A batch touching two layers changes both, with one solve per layer and a single state commit.
8. `converge:true` requests the converging solve; default requests `interactive:true` (record
   `session.solve` options as `editorState.test.ts` does).
9. Remote batches add no undo entry (`canUndo` unchanged) and leave `dirty` unchanged.
10. A batch during an open pin drag returns `busy` and changes nothing.
11. Results contain final positions matching session positions.
12. `remoteState()` shape: layer order, placement, pins (rest/position/fixed), group member names,
    posed flag, project name/dirty.

`apps/editor/test/bridgeClient.test.ts`:

13. `resolveBridgeUrl` covers `off`/`none`, explicit URL, env fallback, default, trailing slash.
14. With stubbed `EventSource`/`fetch`: on `open` → `connected` and a state push; a `commands`
    event triggers `onCommands` then an ack POST with the results and state; a failed ack sets
    status `error`; `dispose` closes the EventSource and stops timers.
15. A failed `/health` probe reports `error` without constructing an EventSource; a later probe
    success connects.

Run these files directly (other editor tests remain task 11’s responsibility).

---

## Validation

```bash
npx tsc --project apps/editor/tsconfig.json --noEmit 2>&1 | grep -v -E '^apps/editor/(test|e2e)/'
npx vitest run apps/editor/test/remoteCommands.test.ts apps/editor/test/bridgeClient.test.ts
node scripts/bridge.mjs --port 4799   # leave running while manually checking status/ack if desired
```

Manual (record whether performed): with a project loaded and the bridge running, open
`http://localhost:24780/?bridge=http://127.0.0.1:4799`, confirm `Bridge: connected`, and post one
`translate` batch; the pin moves and the response contains the new position.

---

## Stop conditions

- `session.setPins` cannot express the batch atomically for multiple layers without intermediate
  solves (for example it triggers a solve internally). Report the call pattern.
- The interactive/converge refactor changes behaviour asserted by the existing solver-routing tests
  in a way that is not just a signature change. Report before changing those expectations.
- The `EventSource` browser API cannot be stubbed in the Node unit environment in a way that keeps
  the test meaningful. Report and propose a narrower test boundary.
- The bridge protocol requires a change (for example a missing ack field). Stop; task 12 owns the
  protocol.

## Do not

- Add remote pin/group creation, deletion, renaming, or UI toggling.
- Record remote edits in history or set `dirty`.
- Change fixed-pin semantics, solver options, or mesh behaviour.
- Introduce a second state store or bypass `setState`.
- Touch the bridge server or Playwright config.

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[14](14-remote-demo-and-e2e.md).
