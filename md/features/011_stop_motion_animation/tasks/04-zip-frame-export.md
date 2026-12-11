# 04 — ZIP frame export

Batch C · Depends on: 01, 02 · Blocks: 05.

**Status:** Not started.
**Files expected to change:** `apps/editor/package.json`, `apps/editor/src/export/downloadBlob.ts`
(new), `apps/editor/src/state/animation.ts`, `apps/editor/src/state/editorState.ts`,
`apps/editor/test/frame-export.test.ts` (new).

## Goal

Implement "Export Frames…" as a ZIP of numbered SVG frames, each produced by the standard
`exportProjectSVG` pipeline, via the `fflate` dependency. Export is a read of the live pose: it
restores the active pose afterward and never marks dirty or creates history.

---

## Read first

- [../plan.md](../plan.md) §3 (Frame export), §4.
- [../investigation.md](../investigation.md) §3 (evidence 5, 7, 9).
- [entry.md](entry.md) decisions D2, D3, D5; amendment A-1.
- [01](01-animation-state-and-helpers.md) (`applyFramePose`, `frameFileName`).
- `apps/editor/src/export/downloadSvg.ts` (`downloadSvgText` Blob+anchor pattern),
  `apps/editor/src/state/editorState.ts` (`exportSvg` at L2409, `exportedSvgFileName` at L382,
  `appendOperationWarning`, `notReadyMessage`).

---

## Confirmed context

- `exportProjectSVG(project): { svg, warnings }` (imported from `@big-rig/core`) serializes the
  current field of each visible layer; it solves nothing itself. `applyFramePose` (task 01) sets
  pins and solves `{ converge: true }` per layer, so the field is the frame's converged pose.
- `exportSvg` (store) is the reference for status/error handling: `notReadyMessage('Export')` guard,
  `exportProjectSVG`, `downloadSvgText`, and `appendOperationWarning('export-failed', …)` on error.
- `fflate` is **not** yet a dependency anywhere in the repo. Its `zipSync`, `strToU8`, and
  `unzipSync` are the intended API. `fflate` works in Node (Vitest) and the browser build.

---

## Contract

### 1. Dependency

Add `"fflate": "^0.8.2"` to `apps/editor/package.json` `dependencies`, then run `npm install` so
`package-lock.json` updates. Do not add any other dependency.

### 2. `apps/editor/src/export/downloadBlob.ts` (new)

```ts
export function downloadBlob(
  fileName: string,
  data: BlobPart,
  mimeType: string,
): number;
```

Same Blob + `URL.createObjectURL` + hidden anchor + `rel="noopener"` + revoke pattern as
`downloadSvgText` (which stays unchanged), but for an arbitrary `mimeType`. Return the byte size
(`blob.size`).

### 3. `buildFrameEntries` in `apps/editor/src/state/animation.ts`

```ts
export interface FrameEntry { name: string; svg: string; }
export function buildFrameEntries(
  project: RigProject,
  frames: readonly AnimationFrame[],
): FrameEntry[];
```

- Capture `const snapshots = new Map(layerId, session.snapshot())` for every layer first.
- For `i` in `0..frames.length-1`: `applyFramePose(project, frames[i].pose)`; push
  `{ name: frameFileName(i, frames.length), svg: exportProjectSVG(project).svg }`.
- Finally restore every layer with `session.restore(snapshots.get(layer.id))`.
- Throwing inside the loop still restores snapshots (use `try/finally`). Merge export warnings into
  a returned side channel or leave them for the store to surface via `exportProjectSVG` return —
  simplest: also return warnings, but keep `FrameEntry[]` as the primary contract; the store may
  call `exportProjectSVG` warnings handling as `exportSvg` does.

### 4. `animationExportFrames()` store action (`editorState.ts`)

Add `animationExportFrames(): Promise<void>` to `EditorStore` and implement it:

1. Guard `frames.length === 0` → `notify('Add a frame before exporting.')` and return.
2. Guard `notReadyMessage('Export')` like `exportSvg`.
3. `const project = projectFromState(state); const entries = buildFrameEntries(project,
   state.animation.frames);`
4. `import { zipSync, strToU8 } from 'fflate'`; build
   `zipSync(Object.fromEntries(entries.map(e => [e.name, strToU8(e.svg)])))` (a `Uint8Array`).
5. `const zipName = animationFramesZipFileName(state)` (new small helper: same base as
   `exportedSvgFileName` but `${base}-frames.zip`, falling back to `artwork-frames.zip`).
6. `downloadBlob(zipName, zipBytes, 'application/zip')`.
7. Status on success: `Exported N frames to ${zipName}.`; on error mirror `exportSvg`'s
   `appendOperationWarning('export-failed', …)` + `errorMessage`.

Export does **not** mark dirty, does not push history, and leaves the session/`rig.previewPaths` at
the pre-export active pose (snapshots restored in `buildFrameEntries`).

---

## Validation

```bash
npx vitest run apps/editor/test/frame-export.test.ts
npx tsc --project apps/editor/tsconfig.json --noEmit
```

- `buildFrameEntries` returns `N` entries named `frame-001.svg` … `frame-NNN.svg` (check padding
  for `N` = 1, 5, 100); each `svg` starts with `<svg` and parses; after the call, every layer's
  `session.pins[].position` equals its pre-call value (snapshots restored).
- Editor typecheck clean.

---

## Stop conditions

- `fflate` fails to install/resolve, or `zipSync`/`unzipSync` are missing from the resolved version
  (report the version; do not swap in another zip library).
- `buildFrameEntries` restore leaves a layer's pins different from the pre-call values (report; the
  restore path is broken, do not ship).

## Do not

- Add a simplification/minification step, or change export tolerance/precision (D3).
- Change `exportProjectSVG` or any core/view file.
- Mark dirty or push history from export.
- Write the ZIP with anything other than `fflate`.

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[05](05-animation-panel-ui.md).
