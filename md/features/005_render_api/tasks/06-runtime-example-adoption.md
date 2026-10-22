# 06 — Runtime example renders through `mountRig`

Batch D · Depends on: 05 · Blocks: 10, 11.

## Goal

Replace the runtime example's export-and-remount render loop with one `mountRig` instance:

- mount the artwork once,
- repaint `d` attributes on every pose change through `view.render({ mode: 'full' })`,
- keep `window.bigRig` and the export button exactly as they are.

This is the first browser validation of the view package, using the existing runtime-example
Playwright project unchanged.

---

## Read first

- [../plan.md](../plan.md) §2 "Hosts" (runtime example), §3.1, §5.2, §5.4, §7.2.
- [../investigation.md](../investigation.md) §3.1 (runtime pipeline), §3.5 (costs), §3.6.
- [entry.md](entry.md) decisions D1, D3, D4; execution rule 8.
- `apps/runtime-example/src/ui.ts:355-412` (`renderArtwork`, `createRuntimeUi`), `:1-10` (doc
  comment).
- `apps/runtime-example/src/dom.ts:18-62` (`PURIFY_CONFIG`, `mountSvg`) and the helpers to keep
  (`downloadSvgText`, `deformedSvgFileName`, `formatBytes`).
- `apps/runtime-example/src/runtimeApi.ts:270-340` (`RuntimeRig` fields), `:409-438`
  (`setPin`/`setPins`/`reset`/`emit`/`subscribe`).
- `apps/runtime-example/test/runtime.spec.ts` — especially the first test (posed fixture equality
  1e-9), `reset restores the original artwork` (exact source `d`), and the export/download test.
- `packages/view/src/index.ts` (task 05 output).

---

## Confirmed context

- Today every `emit()` trigger calls `renderArtwork`: `runtime.exportSVG()` → DOMPurify → parse →
  `container.replaceChildren(...)` (`ui.ts:362-371`). This replaces all path nodes on every slider
  move.
- `mountSvg` sets `data-testid="runtime-artwork"`, `role="img"`, and `aria-label="Ink gesture
  artwork"` on the mounted root; the Playwright suite locates `runtime-artwork`.
- `renderArtwork` also sets `shell.stage.dataset['pathCount']`.
- The rig's saved pose is already applied on load, so the first full render must reproduce the
  committed posed SVG within `1e-9` numeric tokens.
- `session.exportSVG()` uses the export defaults (`curveTolerance 0.01`), and the view's full mode
  uses `CURVE_TOLERANCE = 0.01`, so `view.render({mode:'full'})` produces the same `d` strings.
- The identity reset path must write `record.originalPathData`, which the reset test compares exactly
  to `fixtures/ink-gesture.svg` path data.
- `RuntimeRig.session` is currently `private`; the UI has no access to the session, only the
  `RuntimeRig` methods.
- `dompurify` is a runtime-example dependency used only by `dom.ts`.

---

## Contract

### 1. Dependencies

`apps/runtime-example/package.json`:

- add `"@big-rig/view": "*"` to `dependencies`;
- remove `"dompurify": "^3.4.17"`;
- leave scripts, devDependencies, and everything else untouched.

### 2. Session access

In `apps/runtime-example/src/runtimeApi.ts`, make the existing constructor parameter property public
read-only (drop `private`):

```ts
private constructor(
  readonly session: RigSession,
  actualSourceHash: string,
  rigMetadata: RuntimeRigMetadata,
  sourceFileName: string,
) { … }
```

No other code in the class needs renaming. Keep `BigRigRuntimeApi` unchanged: `window.bigRig` must
not expose the session. Do not move any deformation logic out of core.

### 3. `ui.ts`

1. Import `mountRig` from `@big-rig/view`.
2. In `createRuntimeUi`, after building the controls, create the view once:
   `const view = mountRig({ session: runtime.session, container: shell.stage });`
3. Set the attributes the suite and accessibility rely on, on `view.root`:
   `data-testid="runtime-artwork"`, `role="img"`, `aria-label="Ink gesture artwork"`.
4. Replace `renderArtwork` with a render step that calls
   `view.render({ mode: 'full' })`, sets `shell.stage.dataset['pathCount'] = String(view.pathCount)`,
   and keeps the existing `catch` → `shell.status.textContent = 'Render failed: …'` behaviour.
5. The `render` closure keeps `updateIdentity` and `syncControls`, then calls the render step.
6. The export button keeps calling `downloadSvgText(fileName, runtime.exportSVG())`.
7. Update the module doc comment: the artwork is mounted once and patched through `@big-rig/view`;
   the download still comes from the core exporter.

### 4. `dom.ts`

Delete `PURIFY_CONFIG`, the `DOMPurify` import, and `mountSvg`. Keep `downloadSvgText`,
`deformedSvgFileName`, and `formatBytes` unchanged.

### 5. Behaviour that must not change

- `window.bigRig` methods, snapshot shape, metadata, warnings count, and status text.
- The initial render is the saved pose, matching `fixtures/ink-gesture.posed.svg` within `1e-9`.
- Reset (button and `window.bigRig.reset()`) restores the exact source `d` strings.
- Export downloads the same SVG as `window.bigRig.exportSVG()`.
- The mounted root still has `data-testid="runtime-artwork"` and the same accessibility attributes.

---

## Validation

```bash
npm run typecheck
npm test
npm run test:e2e:runtime
npm run build
```

If a stale server holds port 4781, use the isolated Playwright config described in
[entry.md](entry.md) execution rule 8 and say so.

Manual smoke (optional but record it):

```bash
npm run dev:runtime   # http://localhost:4781
```

Check: initial artwork shows the saved pose; sliders/number inputs deform immediately without a
flash; reset restores the source; export downloads; no console errors.

---

## Acceptance criteria

- The runtime example mounts once and only `d` attributes change on pose updates.
- `dom.ts` no longer contains sanitizer/mount code and the app no longer depends on `dompurify`.
- All existing runtime-example Playwright tests pass unmodified.
- `window.bigRig` and the export behaviour are unchanged.
- No view API is exposed on `window`.

## Out of scope / do not change

- Do not change `runtime.spec.ts`, `fixtures.test.ts`, or any other test.
- Do not change `BigRigRuntimeApi`, its snapshot shape, or the UI layout.
- Do not add `setTransform`, pan/zoom controls, or animation to the runtime example.
- Do not update README/docs (task 10).
- Do not remove the `runtime-example`'s direct `@big-rig/core` dependency or import.

## Stop conditions

- The initial render cannot reproduce the committed posed SVG within `1e-9` → stop and report the
  first mismatching path and token delta; do not change the test or loosen the tolerance.
- Reset cannot restore the exact source `d` → stop and report; do not write exported SVG on identity.
- A test needs modification to pass → stop and report; the suite is the acceptance gate.
- Mounting requires exposing mutable session state or editing core → stop.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the runtime e2e pass/skip count, the observed `pathCount`, and whether a manual smoke was
run.
