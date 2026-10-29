# 03 — Target/name resolution and command emission

Batch B · Depends on: 01 · Blocks: 04.

**Status:** Not started.
**Files expected to change:** `apps/live-coding/src/resolve.ts`,
`apps/live-coding/test/resolve.test.ts`.

## Goal

Implement the pure, side-effect-free logic that turns a builder call into either a well-formed
`RemoteCommand` or a warning: name/target resolution (group-first, then pin, against the active
layer), explicit `{layer, group|pin}` resolution, and finite-coordinate validation. Task 04 wires
these into the buffer; this task keeps the logic unit-testable.

---

## Read first

- [../plan.md](../plan.md) §3 (Message builders), §4.
- [../investigation.md](../investigation.md) §3.2–§3.4, §3.7.
- [entry.md](entry.md) decisions D5, D7, D8; assumptions A3, A4.
- `apps/editor/src/state/remoteCommands.ts` (`findLayer` id→name→active resolution,
  `targetPosition` setOffset/translate semantics) — for behavioral parity, not to import.
- `apps/live-coding/src/types.ts`.

---

## Confirmed context

- `RemoteCommand.op` is one of `translate | setOffset | reset | selectLayer`; `layer` is a layer
  id or name; `pins[]`/`groups[]` are arrays of pin/group names resolved against that layer.
- The editor resolves `layer` by id, then trimmed exact name, then the active layer; pins resolve
  by name (fixed pins become `skipped` server-side); groups resolve by name.
- `setOffset` uses `offset` and is rest-relative; `translate` uses `by` and is current-relative.
- Pin and group namespaces are independent per layer, so a bare name may match both — resolve
  group-first (D7). Layer lookup must match by id before name (mirror `findLayer`).

---

## Contract

### 1. `Target`

```ts
export type Target =
  | string
  | { readonly layer: string; readonly group: string }
  | { readonly layer: string; readonly pin: string };
```

### 2. Layer resolution

```ts
export type LayerResult = { layer: RemoteStateLayer } | { warning: string };
export function resolveLayer(
  reference: string | undefined,
  state: RemoteState,
): LayerResult;
```

- `undefined`/empty → the active layer (`layers.find(l => l.id === state.activeLayer)`); if none,
  `{ warning: 'No active layer is available.' }`.
- Otherwise match by `id` first, then trimmed exact `name`; if none,
  `{ warning: 'Unknown layer "…".' }`.

### 3. Target resolution

```ts
export type TargetResult =
  | { command: { layer?: string; pins?: string[]; groups?: string[] } }
  | { warning: string };
export function resolveTarget(target: Target, state: RemoteState): TargetResult;
```

- String target → resolve the active layer (via `resolveLayer(undefined, state)`); within it, match
  a **group** by name first, else a **pin** by name. Emit `{ layer: <layer.id>, groups:[name] }` or
  `{ layer: <layer.id>, pins:[name] }`. No match → `{ warning: 'Unknown target "…".' }`.
- `{ layer, group }` → resolve the layer; find the group by name; emit
  `{ layer: <layer.id>, groups:[name] }`; missing layer/group → a warning naming what was missing.
- `{ layer, pin }` → same, emitting `pins:[name]`.
- Always emit the layer **id** (never the raw name), so downstream commands are unambiguous.

### 4. Command builders (pure)

```ts
export type CommandResult = { command: RemoteCommand } | { warning: string };
export function moveCommand(target: Target, dx: number, dy: number, state: RemoteState): CommandResult;
export function nudgeCommand(target: Target, dx: number, dy: number, state: RemoteState): CommandResult;
export function resetCommand(layer: string | undefined, state: RemoteState): CommandResult;
export function selectCommand(layer: string, state: RemoteState): CommandResult;
```

- `moveCommand` → `{ op:'setOffset', ...resolved, offset:{dx,dy} }`.
- `nudgeCommand` → `{ op:'translate', ...resolved, by:{dx,dy} }`.
- `resetCommand` → `{ op:'reset' }` with `layer` only when `layer` resolves to a layer id;
  `undefined`/empty omits `layer` (active layer). Unresolvable → warning.
- `selectCommand` → `{ op:'selectLayer', layer:<layer.id> }`; unresolvable → warning.
- For `move`/`nudge`, non-finite `dx` or `dy` (per `Number.isFinite`) → a warning naming the
  offending coordinate; never emit. Run coordinate validation before target resolution only if it
  produces a clearer message; otherwise target-first is acceptable as long as non-finite values are
  always dropped.

---

## Validation

```bash
npx vitest run apps/live-coding/test/resolve.test.ts
npx tsc --project apps/live-coding/tsconfig.json --noEmit
```

- A bare name matching both a group and a pin emits the **group** (`groups:[…]`).
- A bare name matching only a pin emits `pins:[…]`; an unknown name warns.
- Explicit `{layer, group}` / `{layer, pin}` emit the layer id and the right array; unknown layer or
  member warns.
- Layer lookup matches by id before name; a missing active layer warns.
- `move`/`nudge` with `NaN`/`Infinity`/`-Infinity` dx or dy warn and emit nothing; finite values emit
  `offset`/`by` respectively.
- `reset(undefined)` emits `{ op:'reset' }` with no `layer`; `reset(name)` resolves to the layer id;
  `select(name)` emits `{ op:'selectLayer', layer:<id> }`.

Use a fixture `RemoteState` (a couple of layers, one with a `Hands` group and a `Right Hand` pin)
defined inline in the test; import `describe`/`it`/`expect` from `'vitest'`.

---

## Stop conditions

- The editor's `findLayer` resolution order (id → name → active) is observed to differ from what is
  documented here (report; do not silently match a different order).
- A name that should resolve but resolves to nothing because `/state` carries `activeLayer` as a
  name rather than an id (report the snapshot shape).

## Do not

- Import `apps/editor/src/state/remoteCommands.ts` or any `@big-rig/*` file — reimplement the
  resolution, do not depend on it.
- Perform any `fetch`/I/O; these functions are pure.
- Append to the sketch buffer here (task 04 owns the buffer and the `SketchApi` wrappers).

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[04](04-sketch-runtime.md).
