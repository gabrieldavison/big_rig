# Plan: big_rig — Multi-layer editing and remote control

**Feature:** `009_layers_and_remote_control`
**Status:** Contract approved by the user on 2026-10-28. Implementation not started.
**Date:** 2026-10-28
**Investigation:** [`investigation.md`](investigation.md)
**Versioning:** `big-rig` v3, breaking. v1/v2 loading is removed; fixtures are regenerated and
rig tests rewritten (explicitly approved).

---

## 1. Product outcome

After this feature:

1. The editor holds a **project**: one artboard and an ordered list of layers, each layer being
   one imported SVG with its own mesh, pins, groups, poses, and solver, plus placement
   (`x`, `y`, `scale`), a name, and visibility.
2. Importing an SVG (button or drag-and-drop) **adds a layer**; the first import defines the
   artboard. Each new layer is contain-fitted into that artboard with `scale = min(1, fit)` and
   centered.
3. A **Layers** inspector tab lists layers and supports select, rename, show/hide, reorder
   (up/down), delete, and editing the active layer's `x`/`y`/`scale`. Only the active layer's pins
   are drawn and editable; every layer's artwork is visible.
4. **Save Project** writes one `big-rig` v3 JSON with every layer's source embedded. **Export
   SVG** writes one combined SVG with a `<g data-layer-id>` per visible layer carrying its
   placement transform. The editor's preview and the export use the same nesting, so the export
   is WYSIWYG.
5. A local bridge process exposes an HTTP endpoint that moves pins and groups by delta or by
   rest-relative offset, resets a layer's pose, and selects the active layer. A batch is applied,
   solved, and painted before the HTTP response returns, so an external app can drive a short
   animation frame by frame.
6. **Hidden UI** mode (local button and `H`) hides the header, inspector, status bar, toolbar,
   pins, and mesh, leaving only the artwork, plus a small floating restore button.

---

## 2. Scope

### In scope

- `big-rig` v3 schema: `artboard`, `layers[]` (id, name, visible, placement, source, mesh, pins,
  groups, poses, solver), embedded-only source.
- Removal of v1/v2 migration (`rig/migrate.ts` and its tests), paired rig+SVG loading, the
  source-hash mismatch confirmation flow, and the `Embed source` save option.
- Core project API: `loadProject`, `serializeProject`, `exportProjectSVG`, per-layer session
  construction; removal of `loadRig`, `serializeRig`, and `RigSession.serializeRig`.
- Editor: project/layer state, active-layer scoping of all pin and group actions, layer history
  entries, layer lifecycle actions, placement math, per-layer mounting and preview painting,
  combined export, dirty/save/load changes, warnings per layer.
- Layers inspector tab and the shell changes it requires (tabs, header, status bar).
- Hidden-UI mode with a floating restore button and `H` shortcut.
- `scripts/bridge.mjs` (HTTP + SSE, zero new dependencies), the editor-side client and status
  indicator, the remote command executor, and `scripts/remote-demo.mjs` as the executable test
  driver.
- Fixture regeneration to v3, `apps/simple-animation` and `packages/view/bench` updates, and
  documentation updates listed in §7.

### Out of scope

- Shared or cross-layer meshes, deformation between layers, or layer masks/blend modes.
- Project-level (structural) undo/redo: layer add/remove/reorder/rename/placement clear the
  undo/redo stacks instead of being undoable.
- Remote pin/group creation, remote pin deletion, per-pin `setPosition`, and any remote UI
  toggle (hidden UI is local only).
- Multi-artboard or nested scenes; artboard editing UI; re-fitting existing layers automatically.
- Layer-level mesh/solver presets, per-layer export, encrypted or authenticated bridge access.
- Persisting hidden-UI mode, viewport, or bridge URL in the project file.
- Timeline/keyframe animation features in the editor (the bridge is the animation interface).

---

## 3. Contract

### 3.1 `big-rig` v3 document

```json
{
  "format": "big-rig",
  "version": 3,
  "artboard": { "viewBox": [0, 0, 1200, 1200] },
  "layers": [
    {
      "id": "layer-1",
      "name": "body",
      "visible": true,
      "placement": { "x": 0, "y": 0, "scale": 1 },
      "source": {
        "fileName": "body.svg",
        "sha256": "3f2c…",
        "viewBox": [0, 0, 1200, 1200],
        "embeddedSvg": "<svg …>…</svg>"
      },
      "mesh": { "generator": { "name": "silhouette", "version": 1, "options": { … } }, "vertices": [], "triangles": [] },
      "pins": [ … ],
      "groups": [ … ],
      "poses": [ … ],
      "solver": { "options": { … } }
    }
  ],
  "meta": { "appVersion": "0.1.0", "createdAt": "2026-10-28T12:00:00.000Z" }
}
```

Rules enforced by `rigProjectSchema` and the document `superRefine`:

- `version: 3` exactly; `SUPPORTED_RIG_VERSIONS = [3]`; unknown/newer/older versions raise
  `RigVersionError` telling the user to re-save with the current version (no migration).
- `layers.length >= 1`; array order is bottom→top and is the render order.
- Layer `id` values are unique, non-empty; layer `name` values are trimmed, non-empty, unique,
  case-sensitive (they are remote addresses). Namespacing uses the existing
  `session/names.ts` conventions where practical.
- `placement.scale > 0`, all placement numbers finite.
- `source.embeddedSvg` is a non-empty string; the stored `sha256` must match the canonical
  sanitized source (`hashCanonicalSource`). A mismatch loads with a
  `rig-source-hash-mismatch` warning instead of an error, because there is no external file to
  compare against.
- Each layer's `mesh`, `pins`, `groups`, `poses`, `solver` keep their current v2 validation rules
  and reference checks, scoped to that layer.
- Derived data (mesh stats, timings, warnings) is not serialized, matching the current policy.

`artboard.viewBox` is the first layer's working viewBox at creation time and is otherwise a
project property; it is not recomputed when layers change.

### 3.2 Core API

New/changed exports in `packages/core/src/rig/`:

```ts
export interface Placement { readonly x: number; readonly y: number; readonly scale: number }

export interface RigLayerDocument { id, name, visible, placement, source, mesh, pins, groups, poses, solver }

export interface RigDocument {           // v3 project document
  format: 'big-rig'; version: 3;
  artboard: { viewBox: ViewBox };
  layers: RigLayerDocument[];
  meta: RigMeta;
}

export interface ProjectLayer {
  readonly id: string;
  readonly name: string;
  readonly visible: boolean;
  readonly placement: Placement;
  readonly session: RigSession;
}

export interface RigProject {
  readonly artboard: ViewBox;
  readonly layers: readonly ProjectLayer[];
  layerById(id: string): ProjectLayer | undefined;
  layerByName(name: string): ProjectLayer | undefined;
}

export async function loadProject(options: { rig: unknown }): Promise<RigProject>;
export async function serializeProject(
  project: RigProject,
  options?: { createdAt?: string; appVersion?: string },
): Promise<RigDocument>;
export function exportProjectSVG(
  project: RigProject,
  options?: { includeHidden?: boolean },
): ExportResult;   // { svg: string; warnings: Warning[] }
```

- `loadProject` validates the document, then for each layer sanitizes/parses
  `source.embeddedSvg` (`parseSvg`), verifies the hash, and constructs a `RigSession` with the
  **stored** mesh (`createSessionFromParsed`, no regeneration), plus pins, groups, poses, solver,
  and source metadata. Failures identify the layer by id/name.
- `serializeProject` writes one layer document per `project.layers`, always embedding the
  canonical source (hashed the same way as today). Key order and pose-key ordering stay
  deterministic; `meta.createdAt` is the only nondeterministic field.
- `exportProjectSVG`:
  - root `<svg xmlns viewBox="artboard.x artboard.y artboard.w artboard.h">`;
  - per layer in array order (visible only unless `includeHidden`), one
    `<g data-layer-id="…" data-layer-name="…" transform="translate(x y) scale(scale)">`;
  - inside the group, the layer's single-layer export as a nested
    `<svg x="vx" y="vy" width="vw" height="vh" viewBox="vx vy vw vh" overflow="visible">`, using
    the **exported** root viewBox (which `exportSvg` may expand when the pose would be cropped) so
    layer-local coordinates map 1:1;
  - warnings from every layer are merged and returned.
- `RigSession` keeps `exportSVG`, `snapshot`, `restore`, and all pin/group APIs. `serializeRig` is
  removed; the per-layer serialization helper is internal to `rig/serialize.ts`.
- `rig/migrate.ts` and its exports are deleted; `RigVersionError` remains the envelope error.

### 3.3 Placement and fit math

Artboard `A = [ax, ay, aw, ah]`. For a layer with source viewBox `V = [vx, vy, vw, vh]`:

```
s = min(1, min(aw / vw, ah / vh))
x = ax + (aw - vw * s) / 2 - vx * s
y = ay + (ah - vh * s) / 2 - vy * s
local → artboard:  X = x + s * lx    Y = y + s * ly
artboard → local:  lx = (X - x) / s  ly = (Y - y) / s
```

- The first layer always gets `{ x: 0, y: 0, scale: 1 }` in its own working viewBox, so the
  artboard equals that working viewBox.
- Placement is uniform (no rotation/shear). The editor edits `x`, `y`, `scale` only; changing
  `scale` does not re-center.
- Render units: pins, mesh wireframe, and artwork stay in layer-local units; the placement group is
  the only transform. Pointer mapping for the active layer uses that group's `getScreenCTM()`
  inverse, falling back to root coordinates plus the inverse placement math.

### 3.4 Editor state model

```ts
export interface LayerEditorState {
  readonly id: string;
  readonly name: string;
  readonly visible: boolean;
  readonly placement: Placement;
  readonly phase: ImportPhase;                 // per-layer empty/loading/ready/error
  readonly errorMessage: string | null;
  readonly artwork: ImportedArtwork | null;    // unchanged shape
  readonly rig: RigEditorState | null;         // unchanged shape
  readonly importWarnings: readonly EditorWarning[];
}

export interface EditorState {
  readonly artboard: ViewBox;                  // project artboard
  readonly layers: readonly LayerEditorState[];
  readonly activeLayerId: string | null;
  readonly meshVisible: boolean;
  readonly statusMessage: string;
  readonly errorMessage: string | null;
  readonly viewport: ViewportState;
  readonly dirty: boolean;
  readonly busy: string | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly warnings: readonly EditorWarning[]; // merged across layers
  readonly rigFile: RigFileInfo | null;
  readonly projectFileName: string | null;
  readonly uiHidden: boolean;
  readonly bridge: BridgeStatus;               // { state: 'off'|'connecting'|'connected'|'error'; detail?: string }
}
```

Removed: `artwork`, `rig`, `phase`, `embedSource`, `pendingLoad` (`artwork`/`rig`/`phase` are
replaced by `activeLayer(state)`). `warnings` stays merged for the status bar and Details
popover; `importWarnings` moves into the layer.

All existing pin/group/mesh/solver actions operate on `activeLayer(state).rig` and must no-op when
the project is empty. `rigFile`/`dirty` are project-level.

New actions:

| Action | Behaviour |
| --- | --- |
| `importLayer(file)` | Adds a layer, computes placement by §3.3, activates it, sets `dirty`. First layer also sets `artboard` and fits the viewport. |
| `selectLayer(id)` | Activates an existing layer (no history, no dirty). |
| `renameLayer(id, name)` | Validates uniqueness and non-empty; clears undo/redo; sets `dirty`. |
| `setLayerVisible(id, visible)` | Clears undo/redo; sets `dirty`. |
| `setLayerPlacement(id, patch)` | Validates `scale > 0`; clears undo/redo; sets `dirty`. |
| `moveLayer(id, 'up' \| 'down')` | Reorders the array; clears undo/redo; sets `dirty`. |
| `removeLayer(id)` | Requires confirmation in the UI; activates the neighbour; clears undo/redo; sets `dirty`. Removing the last layer returns the project to the empty state. |
| `saveProject()` | Serializes all layers (embedded) and downloads; clears `dirty` on success. |
| `loadProject(input)` | Replaces the project or leaves it untouched on failure. No paired SVG, no mismatch confirmation. |
| `exportSvg()` | Combined export of visible layers (§3.2). |
| `setUiHidden(hidden)` / `toggleUiHidden()` | Editor-only UI state; never serialized, never undoable. |
| `applyRemoteBatch(commands, options)` | Executor for the bridge (§3.6); bypasses history and dirty. |

History entries become:

```ts
interface HistoryEntry {
  readonly layerId: string;
  readonly snapshot: SessionSnapshot;
  readonly selectedPinId: string | null;
  readonly selectedPinIds: readonly string[];
}
```

`applyHistoryEntry` activates the entry's layer when it differs and reports it in the status
message. Undo/redo never merges across layers. `clearHistory()` empties both stacks and
`canUndo`/`canRedo`; it is called by every structural layer action.

### 3.5 Editor UI

- **Header:** project name (or `Untitled project`), layer count, `Clean`/`Unsaved`,
  `Import…` (adds a layer), `Load Project…`, `Save Project`, `Export SVG`. The `Embed source`
  caret and `SaveOptionsPopover` are removed. A new `hide-ui` icon button lives in
  `CanvasToolbar`.
- **Inspector:** tabs become `Pins | Layers | Document`.
  - `Layers`: ordered rows (top first) with visibility toggle, active selection, inline rename,
    delete; selected row expands `x` / `y` / `scale` numeric fields with unit labels; reorder
    up/down buttons; `Add layer…` action.
  - `Pins`: current panel, scoped to the active layer.
  - `Document`: current panel, scoped to the active layer (artwork, mesh, solver, warnings) plus
    read-only project artboard information.
- **Artboard:** one `<g data-testid="layer-<id>" data-layer-id transform="translate(x y) scale(s)">`
  per layer containing the mounted artwork (existing `mountArtwork` nested SVG), the mesh
  wireframe when `meshVisible` and the layer is active, and `PinLayer` when the layer is active and
  visible. Inactive layers are artwork-only. Marquee, pin drag, double-click add-pin, and
  `screenToLayer` operate on the active layer group. `fitViewport` uses the project artboard, and
  Fit/`0`/`Cmd/Ctrl+0` still fit the project.
- **Status bar:** active layer name, that layer's pin count, layer count, and a bridge indicator
  (`Bridge: off | connecting | connected | error`) with a tooltip carrying the bridge URL/detail.
- **Hidden UI:** `uiHidden` toggles a `app--ui-hidden` class that hides header, inspector, status
  bar, and canvas toolbar; `PinLayer` and the mesh overlay are not rendered; the artboard surface
  fills the viewport; double-click add-pin, pin drag, pin keyboard handling, and marquee are
  disabled while hidden (pan and zoom remain). A small floating restore button
  (`data-testid="ui-restore"`, bottom-right) and `H` restore the UI. `H` also hides it from the
  normal view.
- **Empty state:** unchanged copy, but the action is `Add first layer…`; after the first import the
  empty state is never shown while any layer exists.

### 3.6 Bridge protocol

Process: `scripts/bridge.mjs`, ESM, `node:http` only, launched by `npm run dev:bridge`.
Defaults: `host 127.0.0.1`, `port 4789` (`BIG_RIG_BRIDGE_PORT`), editor bridge URL selectable with
`?bridge=http://host:port`, else `VITE_BIG_RIG_BRIDGE`, else the default.

| Endpoint | Request | Response |
| --- | --- | --- |
| `GET /health` | — | `{ ok, editorConnected, queued, seq }` |
| `GET /state` | — | Last editor state, or 503 when no editor has reported (see below) |
| `GET /events` | SSE stream from the editor | `event: commands`, `data: { seq, commands }`; `event: state` for pushed state |
| `POST /ack` | `{ seq, ok, results, state }` from the editor | `204` |
| `POST /commands` | Batch (below) | `200` result, `202` when `wait:false`, `400/409/503/504` errors |

Batch request:

```json
{
  "wait": true,
  "converge": false,
  "commands": [
    { "op": "translate",   "layer": "body", "pins": ["hand_L"], "groups": ["Hands"], "by": { "dx": 4, "dy": 0 } },
    { "op": "setOffset",   "layer": "body", "groups": ["Hands"], "offset": { "dx": 0, "dy": -12 } },
    { "op": "reset",       "layer": "body" },
    { "op": "selectLayer", "layer": "body" }
  ]
}
```

- `op`: `translate` | `setOffset` | `reset` | `selectLayer`; unknown ops are rejected per command.
- `layer`: layer id or unique layer name; omitted means the active layer.
- `pins` / `groups`: arrays of names; a command needs at least one of them except `reset` and
  `selectLayer`. Duplicates are unioned by pin id.
- `translate` requires `by: {dx, dy}`: `newPosition = currentPosition + delta`.
- `setOffset` requires `offset: {dx, dy}`: `newPosition = rest + offset` (idempotent, matches
  `translateGroup`).
- Fixed pins are skipped and reported in `skipped` with `{ pin, reason: "fixed" }`.
- Units are **layer-local viewBox units**.
- Commands execute in order, then all changed layers solve once and paint once before the ack.
  `converge: true` runs the full convergence solve for the batch; the default is one warm-started
  interactive ARAP step per batch (the same path as a drag frame).
- Limits: ≤ 1,000 commands per batch, 1 MiB body, 2,000 ms ack timeout (bridge flags can change the
  last two), at most one in-flight batch; later requests queue FIFO.

Success response:

```json
{
  "ok": true,
  "seq": 12,
  "converge": false,
  "results": [
    { "op": "translate", "layer": "layer-1", "moved": [{ "pin": "hand_L", "layer": "layer-1", "x": 118.4, "y": 62.0 }], "skipped": [] }
  ],
  "state": { "…": "same shape as GET /state" }
}
```

`GET /state` / ack `state`:

```json
{
  "connected": true,
  "seq": 12,
  "project": { "fileName": "scene.rig.json", "dirty": true },
  "artboard": { "viewBox": [0, 0, 1200, 1200] },
  "activeLayer": "layer-1",
  "layers": [
    {
      "id": "layer-1", "name": "body", "visible": true, "posed": true,
      "placement": { "x": 0, "y": 0, "scale": 1 },
      "pins": [{ "id": "pin-1", "name": "hand_L", "rest": { "x": 100, "y": 60 }, "position": { "x": 118.4, "y": 62 }, "fixed": false }],
      "groups": [{ "id": "group-1", "name": "Hands", "pins": ["hand_L"] }]
    }
  ]
}
```

Errors: transport-level `400 invalid-batch`, `413 batch-too-large`, `409 busy` (a local drag or
strength edit is open), `503 editor-not-connected`, `504 ack-timeout`. Per-target failures do not
abort other commands: results carry `skipped`/`error` entries with codes `unknown-layer`,
`ambiguous-layer`, `unknown-pin`, `unknown-group`, `fixed-pin`, `no-active-layer`.

Editor client behaviour:

- Connect on load unless `?bridge=off`; use `EventSource` with automatic reconnect, and push the
  initial state after `open`.
- On `commands`, call `applyRemoteBatch`, then `POST /ack` with the results and the fresh state.
- If a batch arrives during a local transaction, ack `409 busy` without applying it.
- Remote application never pushes history and never sets `dirty`; the status message reads
  `Remote: <n> pins on <layer>` and the bridge state is shown in the status bar.
- `applyRemoteBatch` writes positions via `session.setPins` per layer and then uses the existing
  preview/paint pipeline with an explicit interactive (or converging) solve mode; the current
  `renderPose` signature gains an explicit mode parameter rather than inferring it from the
  transaction kind.

Demo driver: `scripts/remote-demo.mjs` (plain Node, `fetch`):

1. waits for `/health` to report a connected editor;
2. reads `/state`, picks a layer with a group (or the first movable pin) or accepts `--layer`,
   `--group`, `--pin`, `--frames`, `--converge`, `--bridge` flags;
3. posts N frames of `translate` between `+A` and `-A` derived from **rest** positions (using
   `setOffset` for drift-free playback) and prints per-frame round-trip latency;
4. asserts the returned positions match the requested ones and `/state` agrees, exiting non-zero on
   mismatch;
5. prints a summary (frames, mean/max latency, warnings).

### 3.7 Persistence changes and removals

- `docs/rig-format.md` becomes the v3 project format; the v1/v2 sections and the migration text are
  removed and the versioning policy says version 3 only, breaking changes still bump.
- `import/rigIO.ts` reduces to reading one JSON file and calling `loadProject`; `RigLoadInput.svg`,
  `PreparedRigLoad.mode/hashStatus`, `confirmLoad`, `cancelLoad`, and `pendingLoad` are removed.
- `rigFileNameFor` keeps producing `<base>.rig.json`; the project file name is remembered for
  subsequent saves. Export file naming becomes `<projectBase>-posed.svg` (falling back to the first
  layer's name, then `artwork`).
- `SaveOptionsPopover`, `state.embedSource`, `setEmbedSource`, and the `Embed source` header caret
  are removed; `rigFile` keeps `{ fileName, hashStatus }` without `mode`.
- `apps/simple-animation` loads a v3 project (generated multi-layer or single-layer fixture), mounts
  each visible layer through `@big-rig/view` inside its own placement `<g>`, and animates named
  groups per layer.
- `packages/view/bench/paths.bench.ts` switches from paired `loadRig` to project loading.

---

## 4. Design constraints and invariants

1. **Engine stays scene-agnostic.** `RigSession`, mesh, ARAP, deformation field, and `@big-rig/view`
   operate on one artwork. Placement is applied by the editor (DOM) and by `exportProjectSVG`
   (XML), never inside a session.
2. **One coordinate space per layer.** Session positions remain layer-local viewBox units; the
   remote protocol documents that unit. No scene-unit conversion is implicit.
3. **Per-layer solve.** A pin edit, undo/redo, or remote batch re-solves only the layers it
   changes. Selection, active-layer switches, visibility, and placement never solve.
4. **Preview/export parity.** Both nest each layer as
   `<g transform="translate(x y) scale(s)">` + nested `<svg>` using the same viewBox mapping; the
   existing visual-parity tests must be extended to a two-layer scene.
5. **Determinism.** The same project and edit sequence produce the same session state; project
   serialization is deterministic except `meta.createdAt`. Layer order and pin order are stable.
6. **No hidden state in files.** `uiHidden`, viewport, selection, bridge URL, and revision counters
   are never serialized.
7. **Additive UI, minimal shell churn.** The existing Pins/Document panels keep their structure and
   test ids; Layers is a new third tab. Existing pin interactions keep their bindings on the active
   layer.
8. **Zero new dependencies.** Bridge uses only Node built-ins; the editor uses `EventSource`/`fetch`.
9. **Breaking but coherent.** v3 rejects v1/v2 with an actionable message, and no code path writes
   v2 documents.

---

## 5. Implementation outline

Sequenced so the repository stays runnable at each step. This is an outline, not the task backlog.

### W1 — Core v3 format and project API

- Replace `rig/schema.ts` v2 document schema with the v3 project schema (artboard, layers,
  placement, embedded-only source, per-layer validation, uniqueness checks).
- Delete `rig/migrate.ts`; update `rig/errors.ts` version messages; update `rig/index.ts`,
  `rig/types.ts`, `load.ts` (`loadProject`), `serialize.ts` (`serializeProject` + internal layer
  serializer).
- Remove `RigSession.serializeRig`; keep `exportSVG` and `snapshot`/`restore`.
- Add `exportProjectSVG` (xmldom assembly, visible-layer filtering, merged warnings).
- Update `scripts/generate-example-fixtures.mjs` to write v3 projects and regenerate
  `fixtures/ink-gesture.rig.json`, `fixtures/simple/*.rig.json`, and
  `fixtures/ink-gesture.posed.svg` through the combined exporter.
- Rewrite core rig tests: schema validation, roundtrip, hash, names, groups, solver options,
  example fixtures, project export (single and two layers), removal of migration tests.

### W2 — Core placement/export verification

- Node tests for the fit math (including `min(1, fit)` and center offsets for mixed viewBoxes),
  combined export nesting/attributes, cross-layer warning merge, and identity export parity.
- Visual test: render a two-layer project through `@resvg/resvg-js` and compare against the
  expected composed image; optionally regenerate evidence under an explicit env flag like the
  existing M3 tests.

### W3 — Editor state refactor (layers, history, save/load/export)

- Introduce `LayerEditorState`, `layers`, `activeLayerId`, `artboard`, `activeLayer()` helper;
  convert all 48 `state.rig` reads and the `artwork`/`phase` reads; keep per-layer
  `RigEditorState` semantics unchanged.
- Layer lifecycle actions with validation; placement math module (e.g.
  `apps/editor/src/state/placement.ts`) shared by import, import-load, and tests.
- Layer-aware `HistoryEntry`; `applyHistoryEntry` activates the entry's layer; structural actions
  clear history.
- Rework import/load/save/export paths: `importLayer`, project load, project save (embedded),
  combined export, dirty/`rigFile`/project-name handling; delete the paired-load flow and
  `embedSource`.
- Per-layer import warnings merged into `state.warnings`.
- Store tests for layer lifecycle, active-layer scoping, history activation, dirty semantics, and
  save/export payloads.

### W4 — Editor rendering and shell

- Extract a per-layer mounted subtree (new `LayerCanvas` component or keyed child): nested SVG mount
  via `mountArtwork`, preview `d` patching per `rig.previewPaths`, placement group, mesh overlay
  and `PinLayer` only for the active layer.
- `screenToLayer` using the layer group CTM; marquee and pin hit-testing in layer-local units;
  fit/Fit/`0`/`Cmd/Ctrl+0` use the project artboard.
- Layers inspector tab (list, visibility, rename, delete confirmation, reorder, x/y/scale),
  header/status-bar changes, project-level empty state.
- Hidden-UI mode: state, `H` shortcut, toolbar button, floating restore button, CSS class, and
  interaction disabling.
- Playwright coverage for layer creation/selection, visibility, reorder, delete, per-layer pin
  edits, combined export, and hidden UI; update existing editor suites for the new shell and
  labels.

### W5 — Bridge server and remote executor

- `scripts/bridge.mjs`: HTTP routes, SSE client registry, FIFO batch queue, ack correlation with
  timeout, CORS/preflight, body limits, state cache, `--host`/`--port`/`--timeout` flags, and
  structured logging.
- Editor client: URL resolution, `EventSource` lifecycle, ack/state posting, reconnect, bridge status
  in the store/status bar; `?bridge=off`.
- `applyRemoteBatch` in the store: layer/target resolution, delta vs rest-relative application,
  fixed-pin skipping, per-layer single solve with explicit interactive/converge mode, no history,
  no dirty, `busy` handling.
- `scripts/remote-demo.mjs` plus a bridge protocol test (`scripts/test/bridge.test.mjs`, wired into
  `vitest.config.ts` include patterns) using real HTTP + a fake SSE reader, covering
  success, unknown targets, `wait:false`, timeouts, and disconnection.
- Playwright end-to-end: start the bridge as an extra `webServer`, open the editor with
  `?bridge=…`, POST a batch, assert pin positions in the DOM and `GET /state`, then assert
  undo/dirty were untouched.

### W6 — Examples, fixtures, and documentation

- `apps/simple-animation` (load project, mount each layer in a placement group, animate groups) and
  `packages/view/bench/paths.bench.ts`.
- `fixtures/README.md`, `README.md` (quick start, multi-layer workflow, remote control, commands
  table, repository layout), `docs/rig-format.md` (v3 rewrite), `docs/ui-guidelines.md` (Layers tab,
  hidden UI, bridge indicator, `H` shortcut, terminology), `docs/technical-approach.md` (project
  container, per-layer sessions, placement/export mapping, remote executor, "whole artwork mesh"
  clarification), `packages/view/README.md` (multi-layer mounting guidance).

---

## 6. Validation

### 6.1 Core unit tests

- v3 schema: valid single/two-layer documents; reject empty `layers`, duplicate ids, duplicate or
  blank names, `scale <= 0`, non-finite placement, missing/blank `embeddedSvg`, version 1/2, and
  unknown format; per-layer reference errors (pin `meshVertex`, pose/group references) report the
  layer id.
- `loadProject`/`serializeProject` roundtrip preserves layer order, names, visibility, placement,
  mesh, pins, groups, poses, solver; deterministic key order; embedded source re-hashes to the same
  digest; hash mismatch loads with a warning.
- Sessions from different layers are independent: editing one layer's pins leaves the other
  layer's snapshot byte-identical.
- `exportProjectSVG`: one `<g data-layer-id>` per visible layer, correct `transform`, nested SVG
  attributes matching each exported viewBox, hidden layers excluded by default and included with
  `includeHidden`, warnings merged, identity export equals the source text inside the same nesting.
- Fit math tests for equal, wider, and taller source viewBoxes, including the `min(1, …)` cap.
- Delete `migrate.test.ts`; update version assertions to 3.

### 6.2 Editor store tests (`apps/editor/test/*.test.ts`, node env)

- First import creates layer 1, sets the artboard, and fits; second import adds a centered,
  contain-fitted layer and activates it.
- Pin/group/mesh/solver actions affect only the active layer.
- Layer lifecycle: rename validation, visibility, reorder, delete (neighbour activation, empty
  project), and that each structural action clears `canUndo`/`canRedo`.
- History: undo in layer B restores B even when layer A is active, and reports the layer; snapshots
  of other layers are untouched.
- Remote batch: delta vs rest-relative results, fixed pin skipping, unknown layer/pin/group codes,
  no history growth, `dirty` unchanged, `busy` rejection during a transaction, `converge` flag
  effect on solve mode.
- Save/export: serialized document contains all layers with embedded sources; export excludes
  hidden layers; `projectFileName` handling.

### 6.3 Playwright (`apps/editor/test` + `e2e`)

- Import two SVGs, verify two layer groups on the artboard with expected transforms, active-layer
  pin visibility only.
- Select/rename/hide/reorder/delete layers; delete confirmation; deleting the last layer returns to
  the empty state.
- Add and drag a pin per layer; verify the other layer's paths are untouched.
- Combined export download: parse the file, verify two `<g data-layer-id>` wrappers and one root
  viewBox equal to the artboard.
- Hidden UI: all chrome, pins, and mesh absent; artwork visible; restore via `H` and via the
  floating button; pan/zoom still work while hidden.
- Bridge end-to-end: `/health`, `/state`, a `translate` batch (delta and `setOffset`), fixed-pin
  skip, `unknown-layer` result, and verification that undo/redo and the dirty badge are unchanged.
- Update/replace `rig-save-load.spec.ts`, `example-fixtures.spec.ts`, `export.spec.ts`,
  `m3-visual-export.spec.ts`, and `ui-evidence.spec.ts` for v3 projects and the new header/tabs.

### 6.4 Script-level validation

- `node scripts/remote-demo.mjs --frames 30` against `npm run dev:editor` + `npm run dev:bridge`
  drives an animation, prints latency, and exits 0; a deliberately wrong assertion exits non-zero.
- `npm run build` succeeds for core, view, editor, and simple-animation; `npm run typecheck` is
  clean; `npm test` and `npm run test:e2e` are green.

### 6.5 Manual verification

1. Import `fixtures/ink-gesture.svg`, then `fixtures/sketch.svg`: two layers, second fitted inside
   the first artboard; pinning and posing each layer independently.
2. Save the project, reload it, and confirm identical layer order, placement, pins, groups, poses,
   and exported SVG.
3. Hide the UI, drive a short animation from `scripts/remote-demo.mjs`, restore with `H`.
4. Confirm undo/redo restores the correct layer, and that a structural change clears history with a
   visible status message.

---

## 7. Documentation updates

- `docs/rig-format.md` — v3 project document, layer/placement semantics, embedded-only source,
  uniqueness and validation rules, export nesting, versioning policy (3 only, no migration).
- `docs/ui-guidelines.md` — Layers tab and layer states, import-adds-a-layer, hidden-UI mode and
  restore affordances, `H` in the keyboard map, bridge connection indicator, updated tabs and
  header controls, terminology ("artwork layer" vs "scene layer").
- `docs/technical-approach.md` — project container and per-layer sessions, placement math,
  combined export mapping, remote executor and solve-mode choice, bridge transport, and a note that
  ARAP `influence: 'layer'` means the whole artwork mesh.
- `README.md` — multi-layer workflow, project format, remote control section with the message
  contract and demo commands, updated commands table (`dev:bridge`, demo script), repository
  layout, and the "What it is / is not" list (no editor timeline; bridge is the animation path).
- `fixtures/README.md`, `apps/simple-animation/README.md`, `packages/view/README.md` — updated
  fixtures, project consumption, and per-layer mounting guidance.

---

## 8. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Broad editor-state refactor regresses pin/group behaviour | Convert reads through `activeLayer()` first, keep `RigEditorState` unchanged, and run the existing editor suites after each workstream. |
| Layer-aware history confuses users when undo switches layers | Status message names the layer; structural changes explicitly clear history; document the behaviour. |
| Combined export diverges from the on-screen preview | Same nesting in both paths plus a two-layer visual parity test and an e2e export parse test. |
| Interactive solve under rapid remote frames looks under-converged | Document `converge`; demo prints latency; default stays the cheap drag-frame path. |
| EventSource/ack correlation is flaky under reconnect | One in-flight batch, explicit timeouts with `504`, `/health` reporting, and `EventSource` auto-reconnect with a state push on `open`. |
| Removing migration/paired loading breaks many tests at once | Sequence W1 first, regenerate fixtures immediately, and rewrite tests per module rather than at the end. |
| Large embedded sources inflate project files | Keep the existing embedded-source measurement in status/Details; document the trade-off. |

---

## 9. Definition of done

- A user can import multiple SVGs as layers, select a layer, add and move its pins, and see other
  layers unchanged.
- A project saves and reloads as one v3 file with all layers embedded, and exports one combined,
  visually matching SVG.
- The bridge moves pins and groups by delta and rest-relative offset with 1:1 ack semantics, and
  the demo script drives a short animation successfully.
- Hidden UI hides all chrome, pins, and mesh and restores via `H` or the floating button.
- `npm run typecheck`, `npm test`, `npm run build`, and `npm run test:e2e` pass with v3 fixtures;
  the documentation and examples describe v3 only.

---

## 10. Approval gate

Contract approved on 2026-10-28. This plan stops here: no implementation and no task backlog until
the user asks for the task breakdown.
