# 07 — Editor project model and project I/O

Batch C · Depends on: 03, 04, 05 · Blocks: 08–10, 13.

**Status:** Not started.

## Goal

Replace the editor’s single-document state with a project of layers, add placement math and layer
lifecycle actions, tag history entries with a layer, and move save/load/export to the project API.
After this task the editor compiles and the store speaks layers; the Layers UI and per-layer
rendering land in tasks 08–09.

---

## Read first

- [../plan.md](../plan.md) §3.3–§3.5, §3.7, §4.
- [../investigation.md](../investigation.md) §3.1–§3.7, §3.10.
- [entry.md](entry.md) decisions D3–D10, D14, D17–D19 and amendments A-1, A-2.
- `apps/editor/src/state/editorState.ts` (whole file: types, `commitRig`, `captureEntry`,
  `applyHistoryEntry`, `applyPreparedLoad`, `beginImport`/`completeImport`/`failImport`,
  `saveRig`, `loadRig`, `exportSvg`, `allWarnings`).
- `apps/editor/src/import/rigIO.ts`, `import/importSvg.ts`, `import/mountArtwork.ts`,
  `import/viewBox.ts`, `export/downloadRig.ts`, `export/downloadSvg.ts`.
- `apps/editor/src/App.tsx` (import/load/save/export wiring, dirty prompt, delete toast).
- `apps/editor/src/components/AppHeader.tsx`, `SaveOptionsPopover.tsx`, `StatusBar.tsx`,
  `Inspector.tsx`.
- `apps/editor/test/editorState.test.ts` (helpers and mocking pattern; owned by task 11 for runtime
  rewrite, but reuse its `vi.mock` approach).
- `packages/core/src/rig/project.ts`, `load.ts`, `serialize.ts`, `export.ts` (tasks 02–04).

---

## Confirmed context

- `EditorState` is single-document: `artwork`, `rig`, `phase`, `embedSource`, `pendingLoad`.
- `HistoryEntry` stores one `SessionSnapshot` and the selection; `captureEntry` reads
  `state.rig`; `applyHistoryEntry` restores and re-solves.
- `beginImport` clears the document and history; `completeImport` builds `RigEditorState` from
  `ImportedArtwork` via `createSessionFromParsed(artwork.parsed, {mesh, meshSource})` (no source
  file name).
- `saveRig` passes `fileName`/`viewBox` overrides to `session.serializeRig`, and honours
  `state.embedSource`.
- `loadRig` supports paired SVG + mismatch confirmation (`pendingLoad`, `confirmLoad`,
  `cancelLoad`).
- `exportSvg` calls `exportSvgDocument(rig.parsed, field)` for the single document.
- `allWarnings` merges global `importWarnings`, `operationWarnings`, and the active session’s
  warnings.
- `App.tsx` derives `working`, `selectedPin`, tab behaviour, delete toast, and header props from
  the single document.

---

## Contract

### 1. New modules

`apps/editor/src/state/placement.ts`

```ts
import type { Placement, Vec2, ViewBox } from '@big-rig/core';

export function fitPlacement(artboard: ViewBox, viewBox: ViewBox): Placement;
export function placementIsValid(placement: Placement): boolean;
export function placementTransform(placement: Placement): string; // `translate(x y) scale(s)`
export function pointToLayer(placement: Placement, point: Vec2): Vec2;
export function pointToArtboard(placement: Placement, point: Vec2): Vec2;
```

`fitPlacement` implements plan §3.3 exactly: `s = min(1, min(aw/vw, ah/vh))`, centered, with
`x = ax + (aw - vw*s)/2 - vx*s`, `y = ay + (ah - vh*s)/2 - vy*s`. All functions are pure and
finite-safe; `placementIsValid` requires finite `x`/`y` and `scale > 0`.

`apps/editor/src/state/layerModel.ts`

```ts
export function fileBaseName(fileName: string): string;        // strip .svg, trim, fallback 'layer'
export function nextLayerId(layers: readonly { id: string }[]): string;   // 'layer-N', N=max+1
export function uniqueLayerName(layers: readonly { name: string }[], base: string): string;
```

Names are trimmed, non-empty, case-sensitive, and deduplicated with ` (2)`, ` (3)`. Import only
types from `editorState.ts` (`import type`) so there is no runtime cycle.

### 2. State shape

```ts
export interface LayerEditorState {
  readonly id: string;
  readonly name: string;
  readonly visible: boolean;
  readonly placement: Placement;
  readonly phase: ImportPhase;
  readonly errorMessage: string | null;
  readonly artwork: ImportedArtwork | null;
  readonly rig: RigEditorState | null;
  readonly importWarnings: readonly EditorWarning[];
}

export interface EditorState {
  readonly artboard: ViewBox;                 // placeholder until the first layer loads
  readonly layers: readonly LayerEditorState[];
  readonly activeLayerId: string | null;
  readonly meshVisible: boolean;
  readonly statusMessage: string;
  readonly errorMessage: string | null;
  readonly warnings: readonly EditorWarning[];
  readonly viewport: ViewportState;
  readonly dirty: boolean;
  readonly busy: string | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly rigFile: RigFileInfo | null;
  readonly projectFileName: string | null;
}

export interface RigFileInfo {
  readonly fileName: string;
  readonly hashStatus: 'match' | 'mismatch';   // `mode` is removed
}
```

- `DEFAULT_ARTBOARD = { x: 0, y: 0, width: 1000, height: 1000 }` in `initialEditorState`; the first
  successful layer import replaces it with that layer’s `workingViewBox`.
- Export selectors: `activeLayer(state)`, `activeLayerIndex(state)`, `activeRig(state)`,
  `activeArtwork(state)` from `editorState.ts`. They return `null` for an empty project.
- `warnings` is the merged list (see §6). Per-layer import warnings live on the layer.

### 3. Store API changes

Remove: `beginImport`, `completeImport`, `failImport`, `setEmbedSource`, `loadRig`,
`confirmLoad`, `cancelLoad`. Replace `saveRig` with `saveProject`.

Add:

```ts
beginLayerImport(fileName: string): string | null;
completeLayerImport(layerId: string, artwork: ImportedArtwork, warnings: EditorWarning[]): void;
failLayerImport(layerId: string, message: string): void;
selectLayer(id: string): void;
renameLayer(id: string, name: string): NameMutationResult;
setLayerVisible(id: string, visible: boolean): void;
setLayerPlacement(id: string, patch: Partial<Placement>): void;
moveLayer(id: string, direction: 'up' | 'down'): void;
removeLayer(id: string): void;
saveProject(): Promise<boolean>;
loadProject(input: ProjectFileInput): Promise<RigLoadOutcome>;   // 'loaded' | 'failed'
```

Behaviour:

- `beginLayerImport(fileName)`: appends a placeholder layer (`phase: 'loading'`, `artwork: null`,
  `rig: null`, `importWarnings: []`) with `nextLayerId`/`uniqueLayerName`, activates it, sets
  `statusMessage: 'Importing <fileName>…'`, clears `errorMessage`. It does **not** clear other
  layers, history, dirty, or the viewport. Returns the layer id.
- `completeLayerImport`: if the id is gone (a project load replaced the state), ignore. Build the
  session exactly like the old `completeImport`; on failure set that layer to `phase: 'error'`
  with the message and leave other layers untouched. On success:
  - if this is the first layer with a rig, set `artboard = artwork.workingViewBox`, placement
    `{x:0,y:0,scale:1}`, and `viewport.fitted = true`;
  - otherwise use `fitPlacement(artboard, artwork.workingViewBox)`;
  - clear undo/redo (adding a layer is a structural change, D10), set `dirty = true`,
    `projectFileName` if still null (`rigFileNameFor(firstFileName)`), `rigFile = null`, activate
    the layer, and set a status message naming the layer. The App selects the Pins tab, not the
    store.
- `failLayerImport`: layer `phase: 'error'`, `errorMessage`; global `statusMessage`/`errorMessage`;
  no history/dirty change.
- `selectLayer`: if a pointer transaction is open, cancel it first (restore the drag-start
  snapshot and drop the pending entry). Switching layers never solves, never changes dirty, never
  touches history.
- `renameLayer`: trim; reject empty (`invalid`) and duplicates among other layers (`conflict`);
  no-op when unchanged. On change: clear history, `dirty = true`.
- `setLayerVisible` / `setLayerPlacement` / `moveLayer` / `removeLayer`: validate, no-op on
  unchanged/boundary, clear history, `dirty = true`. `setLayerPlacement` rejects non-finite
  numbers and `scale <= 0` (no change). `removeLayer` activates the previous layer (or the next
  when removing the first); removing the last layer returns to the empty project
  (`layers: []`, `activeLayerId: null`, `projectFileName` unchanged, `dirty = true`).
- All existing pin/group/mesh/solver/selection actions operate on `activeRig(state)` and no-op
  when it is `null`. Their behaviour on the active layer is unchanged.

### 4. History

```ts
interface HistoryEntry {
  readonly layerId: string;
  readonly snapshot: SessionSnapshot;
  readonly selectedPinId: string | null;
  readonly selectedPinIds: readonly string[];
}
```

- `captureEntry` reads the active layer; `captureBeforeEdit`/`commitEdit`/transactions keep their
  current semantics, tagged with the active layer id.
- `applyHistoryEntry`: activate the entry’s layer, restore the snapshot, restore the selection for
  that layer, and re-solve with full convergence (existing behaviour). The status message names the
  layer when it had to switch.
- `clearHistory()` empties both stacks and updates `canUndo`/`canRedo`; every structural layer
  action calls it after cancelling any pending preview/transaction.
- Undo/redo never merges entries across layers.

### 5. Project I/O

`apps/editor/src/import/rigIO.ts` becomes:

```ts
export interface ProjectFileInput {
  readonly fileName: string;
  readonly text: string;
}

export async function readProjectFile(file: File): Promise<ProjectFileInput>;
export function importedArtworkFromProjectLayer(layer: ProjectLayer): ImportedArtwork;
```

- `readProjectFile`: accept `.json`/`application/json`, read text, reject empty content with an
  actionable message. No SVG pairing, no multi-file handling.
- `importedArtworkFromProjectLayer` builds:
  - `parsed = layer.session.parsed`;
  - `canonicalSource = parsed.svgText`;
  - `domSafeSource = purifyCanonicalSvg(canonicalSource)`;
  - `sourceHash = layer.session.source.sha256`;
  - `pathOrdinals = collectPathOrdinals(parsed)`;
  - `workingViewBox = layer.viewBox`;
  - `preserveAspectRatio = parsed.root.getAttribute('preserveAspectRatio') ?? 'xMidYMid meet'`;
  - `viewBoxDecision = { kind: 'source', workingViewBox, message: null }`;
  - `pathCount = parsed.paths.length`, `mesh = layer.session.mesh`, `meshSource = parsed`;
  - `timings` all zero (load is not an import).
- In `editorState.ts`, export a pure helper:

```ts
export function projectFromState(state: EditorState): RigProject;
```

It maps each ready layer to `{id, name, visible, placement, fileName: artwork.fileName,
viewBox: artwork.workingViewBox, session: rig.session}` and throws an `Error` naming the layer if
any layer has no artwork/session. `saveProject`/`exportSvg` refuse (status message, return
`false`/no-op) when the project is empty or any layer is not ready.

- `saveProject`: `serializeProject(projectFromState(state))` (always embedded) →
  `downloadRigText(defaultProjectFileName(state), json)`; on success clear `dirty`, set
  `rigFile = {fileName, hashStatus: 'match'}`, `projectFileName = fileName`, status message with
  size. Saving adds no history.
- `loadProject(input)`: call core `loadProject({rig: input.text})`; on failure report
  (`'Load failed: …'`) and leave the current project untouched. On success replace all layers with
  `LayerEditorState`s built from `importedArtworkFromProjectLayer`, set `artboard =
  project.artboard`, `activeLayerId = first layer`, `projectFileName = input.fileName`,
  `rigFile = {fileName: input.fileName, hashStatus: 'match'}`, clear history/transactions/
  dismissed warnings, reset `viewport` to fitted on the artboard, `dirty = false`.
- `exportSvg`: `exportProjectSVG(projectFromState(state))` → `downloadSvgText(
  exportedSvgFileName(state), result.svg)`; merge `result.warnings` into operation warnings and
  status message. Export never solves.
- Name helpers, exported for tests and the header:
  - `defaultProjectFileName(state)`: `projectFileName`, else `rigFileNameFor(first layer
    fileName)`, else `'untitled.rig.json'`.
  - `exportedSvgFileName(state)`: `${base}-posed.svg` where `base` is the project file name
    without `.rig.json`/`.json`, else the first layer’s base name, else `artwork`.

### 6. Warnings, dirty, busy

- `allWarnings()` merges `operationWarnings`, each layer’s `importWarnings`, and each ready
  layer’s solver warnings (coalesced per layer, with the layer name appended when more than one
  layer has warnings). Dismissed keys stay global. A layer in `error` phase contributes its
  `errorMessage` through the global error banner, not as a warning.
- `dirty` becomes true on layer import completion, structural layer changes, pin/group/mesh/solver
  edits, undo/redo; false on save/load. `beginLayerImport` does not set it.
- `busy` stays global and blocks solve/import completion as today.

### 7. App and component wiring (compile + current UX only)

- `App.tsx`: derive `layer = activeLayer(state)`, `artwork = activeArtwork(state)`,
  `rig = activeRig(state)`, `phase = layer?.phase ?? 'empty'`; pass those to the existing
  components so their props do not change yet.
- Import flow: `beginLayerImport` → `nextPaint()` → `importSvgFile` → `completeLayerImport`, with
  the existing import token guarding staleness; failure → `failLayerImport`.
- Project load input: single `.json` file, `accept=".json,application/json"`, `multiple` removed,
  `data-testid="rig-file-input"` kept; use `readProjectFile`.
- Header: `saveProject`, label `Save Project`; remove `embedSource`/`onEmbedSourceChange` and the
  save-options caret; delete `SaveOptionsPopover.tsx` if nothing else imports it and remove the
  now-unused `SaveCaretIcon` export only if unreferenced (verify with `rg`).
- Dirty prompt: unchanged, but save uses `saveProject`.
- `onZoom100` centers on `state.artboard`; `onFitView` unchanged.
- Delete toast: replace `documentRef: ImportedArtwork` with `layerId: string` and compare against
  `activeLayerId`.
- `canSaveRig`/`canExport`: `layers.length > 0 && layers.every(layer => layer.rig !== null)`.
- `StatusBar`/`Inspector`/`AppHeader` keep their prop names; only `App` changes in this task.

---

## Tests (this task)

`apps/editor/test/projectHelpers.ts` (new, not a spec): build synthetic `ImportedArtwork`s with
`parseSvg` + `resolveWorkingViewBox` + `generateMesh` (mirroring `editorState.test.ts`), and
export `importLayer(store, artwork, name?)` returning the new layer id. Include a
`vi.mock('../src/import/importSvg', …)` pattern for `purifyCanonicalSvg` in the spec, not the
helper.

`apps/editor/test/placement.test.ts`:

1. Equal viewBoxes → identity placement.
2. Wider/taller layer viewBoxes → contain-fit scale and center offsets (assert exact numbers).
3. `scale` never exceeds 1.
4. Non-zero `viewBox.x/y` offsets are accounted for.
5. `pointToLayer`/`pointToArtboard` round-trip.
6. `placementIsValid` rejects `scale <= 0`, `NaN`, `Infinity`.
7. `placementTransform` serializes the expected string.

`apps/editor/test/editorProject.test.ts`:

1. First import creates `layer-1` named from the file base, sets the artboard, placement identity,
   activates it, `dirty === true`, `projectFileName` set.
2. Second import creates `layer-2` with contain-fit placement inside the first artboard and
   activates it; the first layer’s state is unchanged.
3. `beginLayerImport` adds a loading layer without clearing existing layers or history;
   `completeLayerImport` on an unknown id is ignored.
4. `failLayerImport` marks only that layer as `error` and surfaces the message.
5. Pin/group actions affect only the active layer (add a pin in layer 2; layer 1’s snapshot is
   unchanged).
6. History: edit layer 1, switch to layer 2, edit, undo → layer 1 becomes active and its state is
   restored; the status message names the layer.
7. Structural actions (`renameLayer`, `setLayerVisible`, `setLayerPlacement`, `moveLayer`,
   `removeLayer`) clear `canUndo`/`canRedo`, set `dirty`, and validate their input.
8. Removing the last layer returns `layers: []`/`activeLayerId: null`; removing a middle layer
   activates the previous one.
9. `selectLayer` during a drag cancels the transaction without leaving a history entry.
10. `projectFromState` produces the expected `RigProject` (ids, names, visibility, placement,
    fileName, viewBox, session) and throws for a loading layer.
11. `serializeProject(projectFromState(state))` embeds every layer source and preserves layer
    order (use a fixed `createdAt`).
12. `loadProject` with a serialized two-layer project restores the layers, artboard,
    `projectFileName`, `dirty === false`, and empty history; a malformed document leaves the
    existing project untouched.
13. `defaultProjectFileName`/`exportedSvgFileName` cover the saved-project, first-layer, and
    `artwork` fallbacks.
14. `saveProject`/`exportSvg` refuse while a layer is loading and report the layer name.
15. Warnings: two layers with solver warnings merge into one list; dismissing a warning removes it
    for both layers.

Do not rewrite `apps/editor/test/editorState.test.ts` here; task 11 owns it.

---

## Validation

```bash
npx tsc --project apps/editor/tsconfig.json --noEmit 2>&1 | grep -v -E '^apps/editor/(test|e2e)/'
npx vitest run apps/editor/test/placement.test.ts apps/editor/test/editorProject.test.ts
rg -n "state\.artwork|state\.phase|state\.embedSource|state\.pendingLoad|confirmLoad|serializeRig|loadRig|beginImport\(|completeImport\(|failImport\(" apps/editor/src
```

- The filtered typecheck output is empty (every error under `apps/editor/src/` is fixed).
- Both new test files pass.
- The final search returns nothing. `importSvgFile` and `importLayer`-style names are fine; the
  search targets removed store/document APIs only.

---

## Stop conditions

- `importedArtworkFromProjectLayer` cannot reconstruct a field without guessing (for example the
  original `viewBoxDecision.kind`). Report the field; do not invent a `kind`.
- The merged warning list cannot attribute solver warnings to a layer without changing warning
  text that tests/UI rely on. Report the conflict.
- Serializing the editor project requires a per-layer viewBox/file name that `ImportedArtwork`
  cannot supply (A-1/A9).
- A structural action cannot clear history without discarding an in-flight transaction safely.

## Do not

- Add the Layers tab, placement fields, or hidden-UI mode (tasks 09–10).
- Implement the bridge client or remote executor (task 13).
- Keep paired loading, source-mismatch confirmation, `embedSource`, or a single-document
  save/load path.
- Change `RigEditorState`, `ImportedArtwork`, solver/mesh behaviour, or selection semantics.
- Touch editor Playwright specs; task 11 owns them.

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[08](08-editor-layer-rendering.md).
