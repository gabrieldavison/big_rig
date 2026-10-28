# Investigation: big_rig — Multi-layer editing and remote control

**Feature:** `009_layers_and_remote_control`
**Date:** 2026-10-28
**Status:** Investigation complete. Contract approved by the user on 2026-10-28; see
[`plan.md`](plan.md). Implementation has not started.
**Scope of this document:** evidence for (a) editing several imported SVGs as layers of one
scene and (b) driving pin motion from an external process through an HTTP endpoint.

---

## 1. Aim

A user should be able to import several SVGs into one scene, see them as layers on a shared
artboard, select a layer, and place and move pins on that layer. The scene should save and load
as one project file and export as one combined SVG.

A separate local process should be able to POST messages that move pins or named pin groups
(delta and rest-relative), reset a layer's pose, and select the active layer, with a small
synchronous request/response so an external app can drive animation frames. A hidden-UI mode
should leave only the artwork on screen so the editor can act as a render view.

---

## 2. Repository and sources inspected

| Area | Paths / symbols |
| --- | --- |
| Editor composition and state | `apps/editor/src/App.tsx` (909 lines), `apps/editor/src/state/editorState.ts` (1,919 lines; 48 uses of `state.rig`), `apps/editor/src/state/useEditorStore.ts`, `apps/editor/src/state/viewport.ts` |
| Editor rendering | `apps/editor/src/components/Artboard.tsx` (907 lines; `screenToRoot`, mount effect, preview-`d` effect), `ArtboardPane.tsx`, `PinLayer.tsx`, `CanvasToolbar.tsx` |
| Editor panels and shell | `components/AppHeader.tsx`, `Inspector.tsx` (`InspectorTabId = 'pins' \| 'document'`), `TabBar.tsx`, `PinsPanel.tsx`, `DocumentPanel.tsx`, `StatusBar.tsx`, `DetailsPopover.tsx`, `styles/app.css` |
| Editor import/export | `import/importSvg.ts`, `import/mountArtwork.ts`, `import/viewBox.ts`, `import/rigIO.ts`, `export/downloadRig.ts`, `export/downloadSvg.ts` |
| Core session | `packages/core/src/session/session.ts` (`translateGroup`, `setPins`, `snapshot`, `restore`, `exportSVG`, `serializeRig`), `session/pins.ts`, `session/groups.ts`, `session/names.ts`, `session/immutable.ts` |
| Core rig | `packages/core/src/rig/schema.ts` (`RIG_VERSION = 2`, `SUPPORTED_RIG_VERSIONS = [1, 2]`, `rigSourceSchema`, `rigDocumentSchema`), `load.ts` (`loadRig → RigSession`), `serialize.ts` (`serializeRig`), `migrate.ts` (v1→v2 tolerance rescale), `types.ts` |
| Core SVG/export | `packages/core/src/svg/export.ts` (`exportSvg(parsed, field)`), `svg/document.ts`, `svg/xml.ts` (xmldom boundary) |
| View layer | `packages/view/src/view.ts` (`mountRig({ session, container })`, `container.replaceChildren(root)`), `packages/view/README.md` |
| Runtime examples | `apps/simple-animation/src/main.ts`, `apps/simple-animation/README.md`, `packages/view/bench/paths.bench.ts` |
| Fixtures and generator | `fixtures/*.rig.json`, `fixtures/simple/*.rig.json`, `scripts/generate-example-fixtures.mjs`, `fixtures/README.md` |
| Tests and tooling | `vitest.config.ts` (`environment: 'node'`, `packages/*/test`, `apps/*/test`), `playwright.config.ts` (`webServer: npm run dev:editor`, port 24780), `apps/editor/test/*.spec.ts`, `apps/editor/e2e/editor.smoke.spec.ts` |
| Living docs | `README.md`, `docs/rig-format.md` (§Versioning policy), `docs/technical-approach.md`, `docs/ui-guidelines.md` |
| Conventions | `md/features/001`–`008` investigation/plan structure; no repository-level `AGENTS.md` exists, so the global agent rules apply |

---

## 3. Confirmed evidence

### 3.1 The editor is structurally single-document

`EditorState` carries exactly one `artwork: ImportedArtwork | null` and one
`rig: RigEditorState | null`. `App.tsx` passes those directly to `Artboard`, `Inspector`,
`AppHeader`, and `StatusBar`; `editorState.ts` dereferences `state.rig` in 48 places and `rig.`
in 124. `ImportPhase` (`'empty' | 'loading' | 'ready' | 'error'`) and `artwork.fileName` are
global, and `Import…` replaces the current document.

`ImportedArtwork` already holds everything a layer needs except placement and visibility:
`fileName`, `canonicalSource`, `sourceHash`, `domSafeSource`, `parsed`, `pathOrdinals`,
`workingViewBox`, `preserveAspectRatio`, `pathCount`, `mesh`, `meshSource`, `timings`.
`RigEditorState` holds the per-document live state: `session`, `parsed`, `pathRecords`,
`pathOrdinals`, `field`, `selectedPinId(s)`, `previewPaths`, timings, `posed`, `warnings`,
`meshBuildMs`, `revision`.

### 3.2 Rendering is one mount subtree plus one preview array

`Artboard.tsx` calls `mountArtwork(host, artwork)`, which parses `domSafeSource` and
`container.replaceChildren(mounted)` with a single nested `<svg data-testid="artwork-root">`.
`mountArtwork` forces the nested root's `viewBox`, `x`, `y`, `width`, `height` to the working
viewBox, so the nested SVG maps **1:1** onto the parent artboard user space, and forces
`overflow: visible` so warped geometry is not clipped.

Preview deformation is a second effect that writes `rig.previewPaths[index] ?? record.originalPathData`
onto the mounted `<path>` elements by ordinal. `meshWireframePath(session.mesh)` draws the mesh
in the same user space, and `PinLayer` renders pins at `translate(position.x position.y)`.

`screenToRoot()` converts pointer coordinates through the artboard root's `getScreenCTM()`
inverse. With per-layer placement, hit testing must use the layer group's CTM instead.

### 3.3 Memory, mesh, solver and export are all per-artwork

`packages/core/src/rig/schema.ts` defines v2 with one `source`, one `mesh`, one `pins[]`, one
`solver`, optional `poses[]` and `groups[]`. `loadRig({ rig, svg? })` returns a single
`RigSession`; `session.serializeRig()` returns one `RigDocument`; `session.exportSVG()` and
core's `exportSvg(parsed, field)` export one parsed document.

Nothing in `RigSession`, the mesh pipeline, ARAP, the deformation field, or the view layer
assumes a shared scene, so layers can be independent sessions. This is the cheapest and least
risky decomposition.

### 3.4 Placement can stay outside core sessions

Because a session's parsed paths, mesh vertices, pins, and groups are all in the source SVG's
viewBox units, a per-layer affine placement (`translate(x, y) scale(s)`) applied in the DOM and
in export leaves the engine untouched. `mountArtwork`'s 1:1 nested-SVG mapping means placing the
mounted root inside `<g transform="translate(...) scale(...)">` preserves alignment of artwork,
mesh wireframe, and pins without transform math per element.

### 3.5 History is single-session snapshots

`HistoryEntry` is `{ snapshot: SessionSnapshot, selectedPinId, selectedPinIds }`; `undoStack` /
`redoStack` are module-private arrays; `captureEntry()` reads `state.rig.session.snapshot()` and
`applyHistoryEntry()` restores it. There is no project- or layer-level entry, and layer identity
is absent from history.

### 3.6 Pin motion primitives do not include a delta

- `session.setPins(positions)` takes **absolute** positions, warns (`pin-not-found`) for unknown
  ids, and ignores fixed pins.
- `session.translateGroup(name, dx, dy)` is **rest-relative** (`position = rest + (dx, dy)`), skips
  fixed pins, and is explicitly documented as not cumulative.
- `session.setPinPosition(id, x, y)` throws for unknown ids.

Therefore a "move by (dx, dy) from the current position" command must be computed in the editor
(or bridge) from current positions, while "set offset from rest" maps directly onto
`translateGroup` / `rest + offset`.

### 3.7 The preview pipeline has no remote entry point and prefers a transaction

`renderPose(rig, converge)` chooses the cheap warm-started ARAP step only when
`transaction?.kind === 'pose'`; a bare call (no transaction) runs the full solve. `publishPinEdit`
commits state and schedules one solve on the next animation frame. Remote motion therefore needs
an explicit solve-mode parameter (interactive vs converging) and a synchronous flush before
acknowledging a command.

Undo and dirty are driven by `captureBeforeEdit`/`commitEdit` and the `markDirty` flag, so a
remote path can bypass both without touching history structures.

### 3.8 There is no network layer today

The repository has two Vite dev servers (`apps/editor` on 24780 with `BIG_RIG_EDITOR_PORT`,
`apps/simple-animation` on 4783) and no HTTP API, WebSocket, SSE, or long-running process other
than Vite. `scripts/` contains only `generate-example-fixtures.mjs`.

Node's built-in `node:http` plus Server-Sent Events covers the required transport without adding
a dependency: SSE (`EventSource`) for bridge→editor, plain `fetch` for editor→bridge and
client→bridge. The browser cannot listen for HTTP, so some out-of-browser process is required.

### 3.9 Core is DOM-free and testable in Node

`packages/core/src/svg/xml.ts` wraps `@xmldom/xmldom` (`DOMParser`/`XMLSerializer`), and
`vitest.config.ts` runs `environment: 'node'`. A combined project exporter can therefore live in
core and be verified in Node, including multi-layer nesting and viewBox handling.

### 3.10 Two known simplifications are now obsolete

- `import/rigIO.ts` supports paired rig + SVG loading with a source-hash mismatch confirmation
  (`pendingLoad`, `confirmLoad`, `cancelLoad`, `RigSourceMismatchError`). An embedded-only v3
  project file removes all of it.
- `App.tsx` exposes an `Embed source` save option via `SaveOptionsPopover` and
  `state.embedSource`; v3 always embeds sources, so the option has no meaning.

### 3.11 Existing examples already assume one view per container

`apps/simple-animation/src/main.ts` calls `mountRig` twice with the same `#stage` container;
`packages/view/src/view.ts` does `container.replaceChildren(root)`, so the first view is
unmounted and only the second renders. The example is already effectively single-view and must
be updated for a layered project (one placement group per layer).

### 3.12 Test and fixture surfaces that depend on the current format

- `packages/core/test/rig/*`: `migrate.test.ts` asserts `RIG_VERSION === 2` and
  `SUPPORTED_RIG_VERSIONS === [1, 2]`; `roundtrip`, `validation`, `example-fixtures`,
  `legacy-solver`, `solver-options`, `groups`, `hash`, `names` all construct or load v2 documents.
- `packages/view/bench/paths.bench.ts` loads a paired fixture through `loadRig`.
- `apps/editor/test/rig-save-load.spec.ts`, `example-fixtures.spec.ts`, `export.spec.ts`,
  `m3-visual-export.spec.ts`, `ui-evidence.spec.ts` exercise save/load/export and will need
  rewriting.
- `scripts/generate-example-fixtures.mjs` writes the committed fixtures through
  `session.serializeRig`; `fixtures/ink-gesture.posed.svg` is generated from the single-document
  exporter.

---

## 4. Options considered

### 4.1 Scene shape

| Option | Trade-off |
| --- | --- |
| Independent sessions per layer (chosen) | Engine untouched; one mesh/solver per artwork; scene-level concerns stay in the editor and in a thin project API. |
| One shared mesh for all layers | Cross-layer deformation would be possible, but meshing, solving, and export would need scene-level geometry and pin mapping; large, risky change to core. |
| Nested sub-editors | Reuses the current single-document UI but produces a fractal, hard-to-navigate shell and no shared artboard. |

### 4.2 Format

| Option | Trade-off |
| --- | --- |
| `big-rig` v3 with `layers[]`, no migration (chosen) | One file, one versioning story, no paired-source flow. Breaks v1/v2 loading and requires regenerated fixtures and rewritten rig tests. |
| v3 with v1/v2 migration | Keeps old files working, but keeps a migration path the project does not need during development. |
| Separate project wrapper around v2 rigs | Two formats and two validation paths to maintain. |

### 4.3 Layer placement

| Option | Trade-off |
| --- | --- |
| Contain-fit into the first layer's artboard with `scale = min(1, fit)` (chosen) | Large artwork shrinks to fit; small artwork stays 1:1; predictable and reversible via placement fields. |
| Scale 1 + union artboard | Preserves authored units but makes mixed-scale scenes unusable (an 82-unit and a 3,501-unit artwork). |
| Normalize by width | Equalizes on-screen width but distorts intentional relative scale. |

### 4.4 Remote transport

| Option | Trade-off |
| --- | --- |
| Standalone `scripts/bridge.mjs` (chosen) | Works against `vite dev`, `vite preview`, and a static build; SSE + POST with zero dependencies; one extra process. |
| Vite plugin middleware | Single port, but the browser bridge needs Vite's HMR socket and the endpoint disappears outside the dev server. |
| Browser WebSocket client | Requires the driving app to run a WS server and adds a dependency for the editor. |

### 4.5 Command semantics

| Option | Trade-off |
| --- | --- |
| `translate` (current + delta) plus `setOffset` (rest-relative), addressed by layer + pin/group name (chosen) | Covers one-shot nudges and drift-free animation; names are already the programmatic address in core (`pinByName`, `getGroup`). |
| Delta only | Accumulates drift and makes re-sending a frame non-idempotent. |
| Rest-relative only | Matches `translateGroup` but cannot express "move from where it is now". |
| Address by internal pin id | Stable but opaque; ids are not user-visible and are not guaranteed stable across re-rigging. |

### 4.6 Undo for remote and structural edits

| Option | Trade-off |
| --- | --- |
| Remote edits bypass history and dirty (chosen) | Animation frames do not flood or invalidate history; matches "view driven by another app". |
| One entry per command | History becomes a frame log. |
| Coalesced bursts | Extra bookkeeping and ambiguous boundaries. |
| Structural layer operations undoable | Would require snapshotting every layer's session on each structural change; deferred. |

---

## 5. Decisions agreed with the user (2026-10-28)

1. **Format:** `big-rig` v3 containing an artboard and `layers[]`. **No** v1/v2 migration;
   existing rig fixtures are regenerated and rig tests rewritten.
2. **Placement:** the project artboard is the first layer's working viewBox; each new layer is
   uniformly contain-fitted with `scale = min(1, fit)` and centered; `x`/`y`/`scale` are editable
   per layer.
3. **Interaction:** only the active layer's pins are drawn and editable; other layers render
   artwork only.
4. **Persistence:** one project file with each layer's source embedded; **Export SVG** produces one
   combined document with a `<g data-layer>` per layer.
5. **Transport:** standalone `scripts/bridge.mjs` (no new dependencies), default
   `127.0.0.1:4789`.
6. **Command scope:** motion only — `translate`, `setOffset`, `reset`, `selectLayer`. No remote
   pin/group creation, no remote UI toggle.
7. **Hidden UI:** local only — button and keyboard shortcut, everything except artwork hidden
   (including mesh and pins), plus a tiny floating restore button.
8. **Undo:** remote edits are not undoable and do not set dirty; layer structure changes
   (add/remove/reorder/rename/placement) are not undoable and clear the undo/redo stacks.
9. **Addressing and units:** layers and pins/groups are addressed by name (layer by id or unique
   name); motion units are layer-local viewBox units.
10. **Artifacts:** this folder, plus updates to the rig-format, technical-approach, UI, README,
    fixtures, and view documentation.

---

## 6. Assumptions

- Multiple independent `RigSession`s in one editor are affordable: mesh generation and solving stay
  per-layer, and only the edited/remote-driven layers re-solve per frame.
- The existing warm-started interactive solve is stable enough for remote-driven animation frames;
  a batch-level `converge` flag can request a full solve for final frames or exports.
- SSE through the local bridge is fast enough for frame-rate driving on localhost; the synchronous
  ack makes latency measurable by the demo script.
- Nested `<svg>` inside `<g transform>` renders identically in the editor (browser) and the
  export/visual-test renderer (`@resvg/resvg-js`).
- Embedded `source.embeddedSvg` is acceptable project-file size for the reference artwork (the
  current embedded export already exists and is measured in tens of kB).

## 7. Unknowns and risks

- **Editor refactor breadth.** `state.rig`/`rig.` are referenced ~170 times across a 1,919-line
  store and a 909-line `App`; a layer-aware state shape has real regression risk. The mitigation
  is an active-layer accessor plus incremental, test-first conversion.
- **History semantics.** Undo switching the active layer is convenient but can surprise; the status
  message must name the layer. Structural ops clearing history is a deliberate simplification.
- **Export parity.** Nested SVG + placement group must match the editor's preview, including the
  case where `exportSvg` expands a layer's viewBox to avoid cropping. This needs a visual test.
- **Interactive solve under rapid commands.** Under-converged frames may look soft at high frame
  rates; `converge` is the documented escape hatch.
- **Fixture and test churn.** Removing migration and paired loading invalidates a large set of
  existing tests and the committed fixtures; the work has to be sequenced (core first, then
  editor, then bridge) to keep the suite meaningful.
- **Terminology collision.** ARAP's `influence: 'layer'` ("whole layer mesh") now competes with
  scene layers. The schema value stays, but documentation must say "whole artwork mesh".

## 8. Open questions

None blocking. Deliberately deferred:

- Project-level (structural) undo/redo.
- A UI to edit the project artboard, or to re-fit existing layers.
- Remote commands for pin/group creation, per-pin `setPosition`, and UI toggling.
- Undo of hidden-UI state, persistence of hidden-UI state, and per-layer mesh/solver presets.
