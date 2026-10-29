# live-coding

A small CodeMirror sketch pad that drives a running big_rig editor through the local remote bridge.
You type JavaScript, press **Run**, and a `draw(t)` loop sends motion commands to the editor; the
editor window renders the result.

The app is a **pure HTTP client** of the bridge: it uses only `GET /state` and `POST /commands`, has
no SSE subscription, no local render engine, and no import of `@big-rig/core`, `@big-rig/view`, or
the editor. The bridge protocol is unchanged; a live-coding session looks like any other remote
client.

## Run

Start the editor with the bridge enabled, start the bridge, then start the app:

```bash
# terminal 1 — bridge
npm run dev:bridge

# terminal 2 — editor, connected to the bridge
# open http://localhost:24780/?bridge=http://127.0.0.1:4789

# terminal 3 — live-coding app
npm run dev:live-coding
```

Open <http://localhost:4784>. The main column shows the sketch editor; the sidebar shows the
controls, the resolved bridge URL, and the status log. Load a project in the editor first: the app
reads `/state` on every Run, so the targets it resolves come from the editor's current snapshot.

All three commands run from the repository root. Port **4784** is strict.

The bridge address comes from the `?bridge=` query parameter:

- omitted or empty: `http://127.0.0.1:4789`;
- `off`, `none`, or `0` (case-insensitive): the bridge is disabled — Run, Reset, and auto-run are
  disabled and the status pane says so;
- anything else: that URL, with trailing slashes trimmed.

There is no build-time or environment override. For a non-default bridge, open
<http://localhost:4784/?bridge=http://127.0.0.1:4790> (or whichever address it listens on).

## Sketch API

A sketch is the body of a function. Top-level statements run once, when you press **Run**; then, if
`draw` exists, it is called once per animation frame until you press **Stop** or run again.

```js
// top-level: runs once
const radius = 10;

function draw(t) {
  // t is elapsed seconds since this run started
  move('Right Hand', Math.sin(t) * radius, Math.cos(t) * radius);
}
```

`draw` is optional. A snippet with no `draw` runs its top-level statements once and then reports
“No draw() defined; top-level ran once.” Top-level code is for setup (values and helper functions);
commands issued at top level are not sent, because the batch buffer is flushed from the frame loop.
Issue commands from `draw`.

### `draw` must be a function declaration

`draw` is detected by declaring it with the `function` keyword:

```js
function draw(t) { … }      // detected
const draw = () => { … };   // NOT detected — treated as no draw loop
```

An arrow function or function expression assigned to a variable is not picked up; the app reports
that no `draw()` was defined. Use a `function` declaration for the frame loop.

### Builders

Each builder resolves its target against the `/state` snapshot and appends one command to the
current frame's batch; the batch is sent after `draw` returns (only if non-empty).

| Builder | Emitted op | Semantics |
| --- | --- | --- |
| `move(target, dx, dy)` | `setOffset` | Rest-relative. The target is placed at `rest + (dx, dy)`. Repeated frames with the same values do not drift. This is the recommended per-frame primitive. |
| `nudge(target, dx, dy)` | `translate` | Current-relative. The target moves `(dx, dy)` from wherever it is now, so repeated frames accumulate. |
| `reset(layer?)` | `reset` | Resets a layer to rest. With no argument, resets the active layer (the bridge's active layer for the batch). |
| `select(layer)` | `selectLayer` | Changes the batch target for later commands. The layer may be an id or a trimmed exact name. Commands built by the app always carry an explicit `layer`, so `select` mainly matters for the editor's active-layer display and for `reset()` without a layer. |

These four ops are the only commands the app ever emits.

### Targets

`move` and `nudge` accept a bare name or an explicit object:

- **Bare string** — resolved against the **active layer**: group names first, then pin names. A name
  that matches both resolves to the group. `move('Right Hand', 0, 0)` targets a group or pin named
  `Right Hand` on the active layer.
- **`{ layer, group }`** — the named group on the named layer (the unambiguous form).
- **`{ layer, pin }`** — the named pin on the named layer.

Layer references may be an id or a trimmed exact name. Bare targets are always relative to the
active layer, so use `select('Layer Name')` or the explicit object form to address another layer;
the active layer is whatever the editor currently has selected when `/state` was read.

`dx` and `dy` must be finite numbers. A non-finite value (`NaN`, `Infinity`), an unknown
target/group/pin/layer name, or a missing active layer produces a warning in the status pane and
the command is dropped — the frame loop keeps running and nothing is thrown out of `draw`.

### Accessors

State accessors read the snapshot taken when **Run** was pressed:

| Name | What it is |
| --- | --- |
| `layers` | The layer list from `/state`. |
| `layer(nameOrId)` | A layer by id, then trimmed name; `undefined` if missing. |
| `pin(name)` | A pin on the active layer by trimmed name; `undefined` if missing. |
| `group(name)` | A group on the active layer by trimmed name; `undefined` if missing. |
| `activeLayer` | The active layer id, or `null`. |

Frame accessors are live and update each frame:

| Name | What it is |
| --- | --- |
| `frameCount` | Frames drawn since this run started. |
| `millis()` | Milliseconds since this run started. |
| `time` | Seconds since this run started. |
| `delta` | Seconds since the previous frame (`0` on the first frame). |

Because the snapshot is read once per Run, press **Run** after changing the editor's selection or
pins so the sketch sees the new state.

## Controls

| Control | Behavior |
| --- | --- |
| **Run** | Reads `/state`, compiles the snippet, runs top-level code once, and starts the `draw` loop. Re-running keeps the current pose (the old loop stops and any in-flight batch is aborted); reset is explicit. |
| **Stop** | Stops the `draw` loop and cancels the pending batch. |
| **Reset pose** | Sends a single `reset` for the active layer. |
| **Auto-run on edit** | Off by default. When on, editing the sketch re-runs it ~500 ms after typing stops. |
| `Cmd/Ctrl+Enter` | Runs the sketch (same as **Run**). |

One batch is sent per frame, only when the frame produced commands, and the next frame is not
requested until that batch is acknowledged, so batches never stack. Each batch uses
`{ wait: true, converge: false }` (the default interactive ARAP step, not a full convergence).

## Background-safe scheduling

The frame loop keeps running when the live-coding tab is hidden or occluded:

- **Visible tab** — plain `requestAnimationFrame`, exactly as before.
- **Hidden tab** — a `MessageChannel` message schedules the next frame instead of rAF or a timer,
  because Chrome throttles both in background tabs. Frames use `performance.now()` and are clamped
  so `t` stays monotonic across a visibility switch.
- **Idle budget** — if a hidden sketch sends no commands for 30 consecutive frames, the loop falls
  back to a 250 ms `setTimeout` wake (possibly clamped to ~1 s by the browser) instead of message
  round-trips, so an idle background sketch does not burn a core. Sending a batch, changing
  visibility, or waking from that timer resets the budget.
- **Web Lock** — when `navigator.locks` exists, the loop holds an exclusive `big-rig-live-coding`
  lock for its lifetime as a best-effort hint to Chrome not to freeze or discard the hidden tab.
  The lock is released on Stop, on a new Run, or when the loop ends; failures are ignored.

Scheduling is still single-flight: one batch at a time, and the next wake is only requested after
the batch settles. Aborts, generation guards, and pose-preserving re-runs are unchanged.

The bridge round-trip is rarely the limit: the editor's interactive solve costs roughly 0.5 s per
pose on dense projects, so that solve time remains the fps ceiling even when the scheduler is not
throttled.

## Stats readout

The controls panel shows a live line such as `1.8 fps · batch 566 ms · raf`, polled every 250 ms:

- `fps` — frames started in the last ~1 s;
- `batch` — duration of the most recent `POST /commands` round-trip (`—` before the first batch);
- `raf` / `message` — the scheduler currently driving the loop, or `Idle` when no sketch is running.

## Status pane

Every message is timestamped and prefixed `INFO`, `WARN`, or `ERROR`. Only the newest 200 lines are
kept.

- Startup: the resolved bridge URL, or that the bridge is disabled via `?bridge=off`. The status
  pane describes the intended connection; it does not poll the bridge — the editor owns the bridge
  connection and SSE subscription.
- Compile and evaluation errors from the snippet, with the message text.
- Frame-loop errors thrown by `draw(t)` (the loop stops after reporting them, and that frame's
  buffered commands are discarded).
- Batch failures with the bridge's error code mapped to a readable message (for example “No editor
  is connected to the bridge.” or “The editor did not acknowledge the batch in time.”).
- Warnings for dropped commands: unknown targets, unknown layers/groups/pins, no active layer, and
  non-finite coordinates.

`console.log` and other console output are **not** captured. Use the status pane and the return
values of the accessors for diagnostics.

## Boundaries

- **Pure HTTP client.** Only `GET /state` and `POST /commands`; no SSE, no health polling, no
  websocket.
- **Exactly four ops.** `translate`, `setOffset`, `reset`, `selectLayer`. The app cannot change
  layer structure, project files, or the UI.
- **No local rendering.** The editor window draws; the app never mounts the artwork or the view
  package.
- **Unsandboxed code.** Snippet code is evaluated in this page's origin with no sandbox. Run only
  local, self-authored sketches; do not paste untrusted code.
- **Unchanged protocol.** The bridge and the wire format are the same as for any other remote
  client; no new endpoint or field is required.

Edits made through the bridge do not create undo history or mark the project dirty; roll back with
`reset()` or the editor's **Reset Pose**.
