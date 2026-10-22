# 10 — Documentation, dead-helper removal, reproducible paint bench

Batch G · Depends on: 06, 07, 08, 09 · Blocks: 11.

## Goal

Close the feature's written contract and remove leftovers:

1. `packages/view/README.md` — the public contract, invariants, and solve-mode rule.
2. Root `README.md` — package boundaries, layout, e2e/ports, animation-demo description.
3. `docs/technical-approach.md` — a short "render layer" section.
4. Both demo READMEs — how rendering works now.
5. Delete dead helpers and duplicated sanitizer/artwork logic.
6. Add a reproducible pure bench for `deformedPathData` (no DOM) so task 11 can record paint numbers.

No behaviour changes.

---

## Read first

- [../plan.md](../plan.md) §2 "Documentation", §3.2, §3.3, §5.5, §7 (DoD 5).
- [../investigation.md](../investigation.md) §3.1, §3.5, §4.2, §5 (D1–D10), §7 (risks).
- [entry.md](entry.md) all decisions, especially D1, D4, D5, D7, D8.
- `packages/view/src/index.ts` (final surface), `packages/view/src/view.ts`,
  `packages/view/src/paths.ts`, `packages/view/src/tolerance.ts`.
- `README.md:67-95` (commands/notes), `:233-270` (layout, package boundaries, docs links),
  `:296-340` (known limitations).
- `docs/technical-approach.md` section list (`:13`, `:379`, `:417`, `:441`, `:486`).
- `apps/animation-demo/README.md`, `apps/runtime-example/README.md:35-80`.
- `apps/animation-demo/src/demo.ts` and `apps/runtime-example/src/ui.ts` (what actually happens).
- Task 09 spec names (evidence links).

---

## Confirmed context

- The view public surface after tasks 02–05: `mountRig`, `RigView`, `FrameTiming`, `MountRigOptions`,
  `RenderOptions`, `PaintOptions`, `ViewTransform`, `deformedPathData`, `DeformedPathOptions`,
  `pairPathIndexes`, `purifySvgText`, `PurifyOptions`, `CURVE_TOLERANCE`, `PREVIEW_CURVE_TOLERANCE`.
  `renderTolerance`/`paintTolerance`/`isArtworkRecord` stay internal.
- Contract invariants to state: sanitize/parse/mount once; only `d` writes; artwork-only; identity is
  free; deterministic paint; fixed pins never driven; display-only transform; mode defaults; no
  hidden caches; `warnings` is the session's unfiltered list.
- Tolerance policy: full = 0.01, interactive/paint = 0.05 by default; explicit wins. Interactive is
  warm-started and must not be used for seek/export/reproducible frames.
- The animation demo keeps full solve (D1) and uses 0.05 while playing / 0.01 when paused.
- The runtime example uses `render({mode:'full'})` and the core exporter for downloads.
- `window.bigRigView` is a demo-only automation surface (D7); `window.bigRig` is unchanged.
- `vitest bench` picks up `**/*.bench.ts`; core already has `packages/core/bench/*.bench.ts`.
- There is no repository link-check script; use a one-off relative-link check and report the count.

---

## Contract

### 1. `packages/view/README.md` (new)

Sections, all concise and evidence-based:

- **What it is** — one browser-side layer between `@big-rig/core` and a host; core stays DOM-free.
- **Quick start** — the four-line example:
  `mountRig` → `view.render()` → `view.setPin(...)` → `view.exportSVG()`.
- **Public API table** — every exported name from §Confirmed context, with one-line semantics.
- **Contract and invariants** — the list above, including "`paint()` never solves", "`render()`
  defaults to full", "definition paths are never written", "identity restores source `d`".
- **Solve modes and tolerance** — 0.01/0.05, explicit override, the warm-start warning: interactive
  mode is history-dependent and must not be used for seek, export, or any frame that must be
  reproduced.
- **Artwork paths** — one shared rule with the exporter (core
  `isInsideNonRenderedContainer`), `includeDefinitions` is diagnostics-only.
- **Display transform** — display-only, about the SVG origin, never in `exportSVG()`.
- **Warnings** — delegated to the session, never filtered; never drive fixed pins from a loop.
- **Lifecycle** — mount once; `remount()` returns to rest; `dispose()` locks the instance.
- **Testing** — Vitest for pure functions, Playwright `animation-demo`/`runtime-example`/editor for DOM.

Do not invent performance claims; reference `reviews/performance.md` once task 11 writes it.

### 2. Root `README.md`

- Repository layout tree: add `packages/view/` with a one-line description.
- Package boundaries: add `packages/view` (the only package with DOM/DOMPurify and the mount
  lifecycle; no deformation logic).
- Commands/notes: `npm run test:e2e` now starts three projects/servers (24780/4781/4782); mention
  `npm run build` includes the view package.
- Animation-demo paragraph: rendering goes through `@big-rig/view`, full solve per frame, 0.05 while
  playing / 0.01 paused.
- Documentation list: add `packages/view/README.md` and the animation-demo README (if not linked).
- Known limitations: if it mentions the editor preview or rendering duplication, update it; do not
  add new claims.

### 3. `docs/technical-approach.md`

Add `## Render layer (view)` after `## Export structure preservation` and before
`## Measured performance`. Cover:

- why the layer exists (three copies; investigation §3.1);
- one mount, `d`-only patch, identity fast path, no re-sanitize/re-parse;
- the single artwork-path rule shared with the exporter and the pure pairing algorithm;
- solve ownership: host vs `render()` vs `paint()`, full vs interactive, tolerance policy;
- display-only transform and why it never reaches export;
- the editor's policy-only adoption (D4) and why its mount/ordinals stay.

Update the `## Measured performance` intro if it claims all timings come from core; add a pointer to
the view bench/review, without duplicating numbers.

### 4. Demo READMEs

- `apps/animation-demo/README.md`:
  - "What the page does": mounted through `@big-rig/view`; path-only `d` updates.
  - Replace the hand-written patch loop in "How the animation layer works" with
    `session.setPins(...) → session.solve() → view.paint(field, { tolerance })`; keep the clip step.
  - State: full solve per frame; `PREVIEW_CURVE_TOLERANCE` while playing, `CURVE_TOLERANCE` paused.
  - Mention `window.bigRigView` as the automation surface used by the Playwright project.
- `apps/runtime-example/README.md`: replace the "exportSVG + remount" steps with mount-once +
  `view.render({mode:'full'})`; the download still uses `session.exportSVG()`; `window.bigRig`
  unchanged.

### 5. Dead-helper removal

Grep the tree (excluding `node_modules`, `dist`, `md/`) for:

- `dompurify` — must appear only in `packages/view/package.json`, `package-lock.json`,
  `packages/view/src/sanitize.ts`, `packages/view/README.md`.
- `PURIFY_CONFIG` — must not exist.
- `NON_RENDERED_CONTAINERS` — must appear only in `packages/core/src/svg/export.ts`.
- `mountSvg`, `pairRenderedPaths`, `isRenderedRecord`, `mountArtwork`, `PathPair` — must not exist.
- `0.04` — must not appear as a tolerance; `0.05` only in `packages/view/src/tolerance.ts` and docs.
- `DRAG_PREVIEW_CURVE_TOLERANCE` — must not exist.

Delete any remaining dead exports/imports (for example an unused `PathElementRecord` import or a
stale doc comment) without changing behaviour. Do not delete the editor's `pathOrdinals`.

### 6. Bench — `packages/view/bench/paths.bench.ts` (new)

Pure, no DOM. Following `packages/core/bench/*.bench.ts` style:

- Setup once per suite:
  - `ink-gesture`: `loadRig({ svg, rig })` → `session.solve()` → non-identity field;
  - `sketch`: `parseSvg` + `generateMesh` + `createDeformationField(mesh, rest + (1, 0))`;
  - the identity field for ink (`createDeformationField` with rest positions).
- Benchmarks:
  - `deformedPathData(ink, posed, { tolerance: CURVE_TOLERANCE })` (8 paths);
  - `deformedPathData(ink, posed, { tolerance: PREVIEW_CURVE_TOLERANCE })`;
  - `deformedPathData(ink, identity)` (must be a cheap `map`);
  - `deformedPathData(sketch, posed, { tolerance: CURVE_TOLERANCE })` (214 paths).
- No assertions in the bench; setup costs must be excluded from the measured callbacks.
- `npm run bench` must pass and print the numbers.

---

## Validation

```bash
npm run typecheck
npm test
npm run test:e2e
npm run bench
npm run build
```

Plus:

- Grep checks from §5 with their exact results.
- Relative-link check over every changed Markdown file (one-off Node script; report
  `checked/total`).
- `git diff --stat fixtures/` is empty.
- No `packages/view/src` behaviour change: `git diff` on `src/` shows only comment/export cleanup, no
  logic edits (bench and README are additive).

---

## Acceptance criteria

- `packages/view/README.md` states the contract, invariants, and solve-mode rule.
- Root README, technical approach, and both demo READMEs describe the shipped behaviour, not the old
  pipelines.
- One DOMPurify config, one artwork-path rule, one preview tolerance, one record→DOM algorithm.
- The bench exists, runs, and measures only the pure paint work.
- No fixture, core-behaviour, editor-data-flow, or demo-UI change.

## Out of scope / do not change

- Do not change any source behaviour to match documentation; fix the documentation.
- Do not add performance claims that task 11 has not measured.
- Do not delete `pathOrdinals`, the editor's mount, or the demo's pin overlay.
- Do not touch `md/features/00*` history or the plan/investigation.
- Do not add new npm dependencies or scripts.

## Stop conditions

- A documented behaviour does not match the code → stop and report the mismatch; do not silently
  document the intended behaviour.
- A grep target still has a live duplicate not listed above → report it; do not delete code that is
  still used.
- The bench setup changes measured semantics (for example solving inside the callback) → fix the bench
  or stop.
- The link check finds broken links outside the files you changed → report, do not rewrite unrelated
  docs.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the grep results, link-check counts, bench output, and every doc section added or rewritten.
