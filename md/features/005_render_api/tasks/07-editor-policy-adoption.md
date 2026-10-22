# 07 — Editor policy adoption (`purifySvgText`, `deformedPathData`)

Batch E · Depends on: 02, 03 · Blocks: 10, 11.

## Goal

Delete the editor's private DOMPurify configuration and its private preview-path mapping, and use the
shared view layer for exactly those two policies:

- `purifyCanonicalSvg` delegates to `purifySvgText`.
- `previewPathsFor` delegates to `deformedPathData`.
- `DRAG_PREVIEW_CURVE_TOLERANCE` becomes the shared `PREVIEW_CURVE_TOLERANCE`.

Live preview then skips paths inside `defs`/`clipPath`/… like the exporter does. Nothing else in the
editor changes: mount, working viewBox, ordinals, React rendering, selection, history, and viewport
stay as they are.

---

## Read first

- [../plan.md](../plan.md) §2 "Editor adoption (D4)", §3.4, §4 (workstream 4), §5.3.
- [../investigation.md](../investigation.md) §3.2 (preview/export divergence), §4.4 (option chosen).
- [entry.md](entry.md) decisions D3–D6, assumptions A1/A3/A5.
- `apps/editor/src/import/importSvg.ts:1-70` (`PURIFY_CONFIG`, `purifyCanonicalSvg`).
- `apps/editor/src/state/editorState.ts:326-354` (`restPreviewPaths`, tolerance constant,
  `previewPathsFor`), call sites `:574`, `:1265`, state field `:70`.
- `apps/editor/src/components/Artboard.tsx:284-297` (`previewPaths[index] ?? originalPathData`) —
  must not change.
- `apps/editor/test/editorState.test.ts:30-58` (`artworkFor`, `importedStore`, `rigOf`) and the drag
  tests around `:88-120`.
- `apps/editor/test/editorHelpers.ts:129-229` (`meshCenters`, `addPinAt`, `dragPin`), `:248`
  (`allPathData`), `:35` (`fixturePath`).
- Task 02/03 output (`packages/view/src/index.ts`).

---

## Confirmed context

- `previewPathsFor(records, field, dragging)` currently maps **every** record through
  `computeDeformedPathData`, with `0.05` while dragging and the core default (`0.01`) otherwise; an
  identity field returns all `null` early.
- `Artboard.tsx:294` already treats `null` as "use `record.originalPathData`", so a `null` for a
  definition path keeps the source geometry.
- `pathRecords` is set from `prepared.artwork.parsed.paths` (`:788`, `:905`); the same object carries
  `parsed`, which `deformedPathData` needs for ancestry.
- The editor imports through `importFile`/`completeImport`; the mesh is generated from
  `parsed.paths`, including definition paths, but a definition path inside the visible silhouette does
  not change the silhouette.
- `unsupported-content.svg` contains `<text>`/`<filter>` but no definition *paths*; its import warning
  text must stay identical.
- No existing test asserts preview output for definition paths; `ink-gesture` has none, so its
  preview must stay byte-identical.
- `apps/editor/package.json` depends on `dompurify` only for `importSvg.ts`.

---

## Contract

### 1. Dependencies

`apps/editor/package.json`: add `"@big-rig/view": "*"`, remove `"dompurify": "^3.4.17"`. Leave React,
Vite, and scripts untouched.

### 2. `importSvg.ts`

1. Remove `import DOMPurify, { type Config } from 'dompurify'` and `PURIFY_CONFIG`.
2. Import `purifySvgText` from `@big-rig/view`.
3. `purifyCanonicalSvg(canonicalSource)` keeps its exported name and signature:
   - `const cleaned = purifySvgText(canonicalSource);`
   - keep the existing `<svg>` root validation and its exact error message;
   - remove the now-duplicated DOMParser/`parsererror` block;
   - return `cleaned`.
4. Do not change `importSvgFile`, hashing, `domSafeSource`/`canonicalSource`, warnings, or timings.

### 3. `editorState.ts`

1. Import `deformedPathData` and `PREVIEW_CURVE_TOLERANCE` from `@big-rig/view`.
2. Delete `DRAG_PREVIEW_CURVE_TOLERANCE` and its comment; the measured 0.05 note moves to the view
   package documentation (task 10).
3. Replace `previewPathsFor`:

```ts
function previewPathsFor(
  parsed: ParsedSvg,
  field: DeformationField,
  dragging = false,
): (string | null)[] {
  return deformedPathData(parsed, field, dragging ? { tolerance: PREVIEW_CURVE_TOLERANCE } : undefined);
}
```

   Remove the local identity branch (`deformedPathData` owns it) and the now-unused
   `computeDeformedPathData` import. Keep `PathElementRecord` for `RigEditorState.pathRecords`.
4. Update the two call sites (`:574`, `:1265`) to pass `rig.parsed` instead of `rig.pathRecords`.
5. Do not change `restPreviewPaths`, the state shape, `renderPose`, timings, or any other logic.

### 4. `Artboard.tsx` and `mountArtwork.ts`

No changes. Verify only that `previewPaths[index] ?? record.originalPathData` still produces the
source `d` for the new `null` entries.

### 5. Behaviour change to document and test

Preview no longer rewrites definition paths. Preview and export now agree on them. `ink-gesture`
preview output must be byte-identical to before this task.

---

## Tests

### Unit — `apps/editor/test/editorState.test.ts`

Add one `describe` block (keep the existing helper style):

1. Build artwork from an inline SVG with a visible square and a `<clipPath><path …>` inside it, e.g.
   `<svg viewBox="0 0 10 10"><defs><clipPath id="c"><path d="M2 2 H4 V4 H2 Z"/></clipPath></defs><path d="M1 1 H9 V9 H1 Z"/></svg>`.
2. Import via `completeImport(artworkFor(svg), [])`, add a pin with `store.addPinAt(5, 5)`.
3. Drive a drag (`beginPinDrag`, `movePins`, `flushPreview`) as the existing tests do.
4. Assert:
   - the definition-path index of `rigOf(store).previewPaths` is `null`;
   - the visible-path index is a non-null string that differs from `originalPathData`;
   - after a reset (`store.resetPose()` or the store's reset path), every `previewPaths` entry is
     `null`.
5. Keep the existing preview/tolerance assertions untouched; if a test imported the deleted constant,
   switch it to the shared one.

### E2E — `apps/editor/test/definition-paths.spec.ts` (new)

Add `apps/editor/test/fixtures/definition-paths.svg`:

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <defs>
    <clipPath id="clip"><path d="M20 20 H40 V40 H20 Z"/></clipPath>
  </defs>
  <path d="M10 10 H90 V90 H10 Z" fill="#111"/>
</svg>
```

The definition path must lie inside the visible square so the mesh silhouette (A5) is unchanged.

Spec outline:

1. `page.goto('/')`, `importFile(page, fixturePath('definition-paths.svg'))`, `expectImported(page)`.
2. `const [center] = await meshCenters(page, 1);` → `addPinAt(page, center, { expectPin: 'pin-pin-1' })`.
3. Record `const before = await allPathData(page);` (document order: definition path first, visible
   path second).
4. `dragPin(page, 'pin-pin-1', 18, 12)`; wait for the visible path to change
   (`waitForPose` or `expect.poll` on `allPathData`).
5. Assert:
   - `after[0] === before[0] === 'M20 20 H40 V40 H20 Z'` (definition path untouched);
   - `after[1] !== before[1]` (visible path deformed);
   - there are exactly 2 mounted `<path>` elements in `[data-testid="artwork-root"]`.
6. Capture console errors with the existing `captureConsoleErrors` helper and assert none.

Do not assert exact deformed geometry.

---

## Validation

```bash
npm run typecheck
npm test
npm run test:e2e:editor
npm run build
```

If a stale dev server holds port 24780, use the isolated Playwright config from
[entry.md](entry.md) execution rule 8 and say which config was used.

Regression checks:

- Editor e2e passes except for no new failures; `ink-gesture` preview is unchanged.
- `unsupported-content.svg` still produces the same warnings/text.
- `apps/editor/src/components/Artboard.tsx` is byte-identical (`git diff --stat` shows no change).
- No `DOMPurify`/`PURIFY_CONFIG` remains in `apps/editor/src`.

---

## Acceptance criteria

- The editor has one sanitizer policy (shared) and no private preview tolerance.
- Preview skips definition paths; preview and export agree on them; a spec proves it.
- `ink-gesture` preview output is unchanged and all existing editor tests pass.
- The editor depends on `@big-rig/view` and no longer on `dompurify`.
- Mount, ordinals, React paint, selection, history, and viewport are untouched.

## Out of scope / do not change

- Do not adopt `mountRig` in the editor or replace `pathOrdinals` with `pairPathIndexes`.
- Do not rewrite working-viewBox/nested mount, `overflow`, or presentation attributes.
- Do not change the editor's solve modes, timings, warnings UI, history, or export.
- Do not change core or fixtures (the new editor fixture is additive).

## Stop conditions

- The inline unit fixture or the new SVG fixture cannot generate a mesh → stop and report the mesh
  error; do not change mesh options.
- The definition path changes the mesh silhouette → redesign the fixture so it lies inside the
  visible area; if that is impossible, stop.
- `ink-gesture` preview differs after migration → stop and report the first differing path; do not
  adjust tolerance to compensate.
- The editor e2e drag on the new fixture is unstable → report the evidence; do not add sleeps or
  change unrelated specs.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the editor e2e pass/skip count, the definition-path `d` before/after, and confirmation that
`Artboard.tsx` is unchanged.
