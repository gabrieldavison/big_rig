# Plan: big_rig — Render (view) layer

**Feature:** `005_render_api`
**Status:** Planning complete. Contract agreed with the user (2026-10-22). Implementation not started.
Task backlog generated 2026-10-22: [`tasks/entry.md`](tasks/entry.md).
**Date:** 2026-10-22
**Investigation:** `investigation.md`

---

## 1. Product outcome

After this feature, a host can put a rigged drawing on screen and move a point in four lines instead
of forty-five:

```ts
const view = mountRig({ session, container: stage });
view.render();                    // saved pose, vector paths, no ceremony
view.setPin('pin-3', 58, 12);     // move one point
const svg = view.exportSVG();     // unchanged core export
```

Observable outcomes:

1. `@big-rig/view` exists as a workspace package and is consumed by the runtime example and the
   animation demo through the same source-alias pattern already used for `@big-rig/core`.
2. "Which paths are deformed artwork" is decided in exactly one function, and a `<path>` inside
   `defs`/`clipPath`/`mask`/`marker`/`symbol`/`filter`/`pattern`/`foreignObject` is never repainted by
   any host.
3. Patching is incremental: the mounted DOM is created once and only `d` attributes change. No
   re-sanitize, no re-parse, no re-mount on pose changes.
4. The unposed state is free: an identity field costs one comparison, not a solve plus a rebuild.
5. Pan / scale / translate of the whole drawing is available without touching rig geometry or export.
6. The editor stops carrying a private copy of the DOMPurify configuration and stops previewing
   geometry that the exporter would not deform.
7. Solve mode is explicit at the call site; the default is the deterministic full solve, and the
   prepared interactive step is an opt-in that hosts must not use for reproducible frames.

---

## 2. Scope

### In scope

**Package skeleton**
- `packages/view/` with `package.json` (`@big-rig/view`, `private`, `type: module`,
  `main: ./dist/index.js`, `types`, `exports`, `files: ["dist"]`, `dependencies`:
  `@big-rig/core: "*"`, `dompurify`; scripts `build: tsc -p tsconfig.build.json`,
  `typecheck: tsc -p tsconfig.json --noEmit`).
- `packages/view/tsconfig.json` (extends `tsconfig.base.json`, DOM lib kept) and
  `tsconfig.build.json` (declarations, `outDir: dist`, `rootDir: src`) copied from core's shape.
- Root `build` script gains one step, after core and before the apps.
- `resolve.alias` entry in the three `apps/*/vite.config.ts`, `paths` entry in the three
  `apps/*/tsconfig.json`, and one alias entry in `vitest.config.ts`.

**Pure layer (no DOM)**
- `purifySvgText(text, options?)`: DOMPurify with the existing SVG profile/config, followed by a
  `parsererror` check; returns the cleaned string or throws a readable error. The single owner of the
  sanitizer configuration.
- `deformedPathData(parsed, field, options?): (string | null)[]`: aligned with `parsed.paths`;
  `null` = leave the mounted node alone. Returns `null` for non-artwork paths and for an identity
  field. Options: `tolerance`, `includeDefinitions` (default `false`).
- `pairPathIndexes(mountedPathData: readonly string[], records): (number | null)[]`: the
  record→DOM algorithm, expressed over strings so it is testable without a DOM. Preserves the existing
  first-match-in-document-order queue semantics.
- `PREVIEW_CURVE_TOLERANCE = 0.05` and re-exported `RECONSTRUCT_DEFAULT_CURVE_TOLERANCE` (0.01) so
  hosts do not re-declare either.

**Imperative layer (browser)**
- `mountRig({ session, container, sanitize?, tolerance? }): RigView`.
- `RigView`:
  - `session`, `root`, `warnings`, `pathCount`;
  - `render({ mode?, tolerance? }): FrameTiming`;
  - `setPin(id, x, y, options?): FrameTiming` / `setPins(positions, options?): FrameTiming`;
  - `paint(field, options?): FrameTiming` — DOM write only, never solves;
  - `showRest(): void` — restore original `d` without solving;
  - `setTransform({ x?, y?, scale? }): void` — display-only;
  - `exportSVG(options?)`, `remount()`, `dispose()`.
- `FrameTiming { mode, identity, solveMs, paintMs, paths }`.

**Editor adoption (D4)**
- `apps/editor/src/import/importSvg.ts` uses `purifySvgText` instead of its private config.
- `apps/editor/src/state/editorState.ts` builds `previewPaths` with `deformedPathData`, replacing
  `previewPathsFor` and `DRAG_PREVIEW_CURVE_TOLERANCE`, and keeps the existing `null` handling in
  `Artboard.tsx`.
- No change to the editor's mount, ordinals, React render, selection, history, or viewport.

**Hosts**
- `apps/runtime-example` replaces its `dom.ts` mount + `exportSVG()`-remount strategy with a view:
  mount once, repaint on pose change, keep the export button on `view.exportSVG()`.
- `apps/animation-demo` replaces `mountArtwork`/`pairRenderedPaths`/in-place patching with a view, and
  drops its ad-hoc `0.04` tolerance in favour of the shared constant.

**Documentation**
- `README.md`: package-boundaries table, commands (if any change), animation-demo description.
- `docs/technical-approach.md`: short section on the render layer and where the `d`-patching fast path
  lives.
- `packages/view/README.md`: the contract, the invariants, and the solve-mode warning.
- `apps/animation-demo/README.md`, `apps/runtime-example/README.md`: update the "how it renders" text.

### Out of scope

Clips, keyframes, easing, time, playback, scrubbing, blending, pin groups, pose UI, camera/viewport,
pointer hit-testing, undo/history, baked transforms, video/GIF export, worker-based meshing/solving,
frame caching or precomputation, changes to mesh generation, solvers, reconstruction, rig schema, or
export behaviour, and any refactor of the editor artboard beyond D4.

Also explicitly out of scope: fixing the unexplained 154 ms full ARAP solve on `sketch.svg`.
It is measured and recorded, and it belongs to whichever feature next touches solve performance.

---

## 3. Design constraints

### 3.1 Package shape and boundaries

- Core stays DOM-free. `packages/view` is the only package with DOM libs, DOMPurify, and a
  mount/parse lifecycle. Anything needing `document`, `window`, or `DOMParser` lives there.
- The view imports from `@big-rig/core` and nothing else from the workspace. It must not import app
  code, fixtures, or CSS.
- No new npm dependencies in this feature (D10). `dompurify` moves from three apps to one package
  dependency; apps keep whichever deps they still use directly.
- The public surface is a single `packages/view/src/index.ts`. Internal modules are not exported.

### 3.2 Public contract (frozen for this feature)

```ts
// pure
purifySvgText(text: string, options?: { config?: Config }): string;
deformedPathData(
  parsed: ParsedSvg,
  field: DeformationField,
  options?: { tolerance?: number; includeDefinitions?: boolean },
): (string | null)[];
pairPathIndexes(mountedPathData: readonly string[], records: readonly PathElementRecord[]): (number | null)[];
PREVIEW_CURVE_TOLERANCE: number;    // 0.05
CURVE_TOLERANCE: number;            // 0.01, re-exported core default

// imperative
mountRig(options: {
  session: RigSession;
  container: Element;
  sanitize?: boolean | Config;      // default true
  tolerance?: number;               // default PREVIEW_CURVE_TOLERANCE for interactive frames
}): RigView;

interface RigView {
  readonly session: RigSession;
  readonly root: SVGSVGElement;
  readonly warnings: readonly Warning[];   // delegated to session; never filtered or deduped
  readonly pathCount: number;             // mounted artwork paths
  render(options?: { mode?: 'full' | 'interactive'; tolerance?: number }): FrameTiming;
  setPin(id: string, x: number, y: number, options?): FrameTiming;
  setPins(positions: Readonly<Record<string, readonly [number, number]>>, options?): FrameTiming;
  paint(field: DeformationField, options?: { tolerance?: number }): FrameTiming;
  showRest(): void;
  setTransform(transform: { x?: number; y?: number; scale?: number }): void;
  exportSVG(options?: ExportOptions): string;
  remount(): void;
  dispose(): void;
}
```

`setPin`/`setPins` forward to the session and then `paint()`. They are sugar, not a second source of
truth: hosts that own the solve call `session.setPins()` and `paint(field)` directly.

### 3.3 Policy rules (each becomes a test)

1. **Sanitize at mount only.** `render`/`paint` never re-parse or re-sanitize.
2. **Artwork only.** Definition/reference containers are skipped, matching `export.ts:141,211`.
   `includeDefinitions: true` exists for tests and diagnostics, not for hosts.
3. **Identity is free.** Identity field → every entry `null`; `showRest()` writes
   `originalPathData` without solving.
4. **Deterministic paint.** The same field painted twice yields byte-identical `d` values.
5. **Fixed pins are never driven.** They are left at rest; the session warning is exposed via
   `warnings` and never suppressed or re-deduped by the view. The view does not drive pins itself, so
   it cannot loop over fixed pins.
6. **`setTransform` is display-only.** It writes a transform on the mounted root (or a wrapper
   element), never mutates the session, never triggers a solve, and never affects `exportSVG()`.
7. **Mode defaults.** `render()` defaults to `mode: 'full'`; `paint()` never solves. Tolerance
   defaults: `full` → `0.01`, `interactive` → `0.05`. Interactive mode is warm-started and therefore
   history-dependent; the README states it must not be used for seek, export, or any frame that must
   be reproduced.
8. **No hidden state.** The view adds no cache beyond the session's own field/prepared-system caching;
   `FrameTiming` reports what actually ran.

### 3.4 Editor integration points (D4 only)

- `purifySvgText` replaces the body of `purifyCanonicalSvg` (`importSvg.ts:50-60`); the editor keeps its
  `domSafeSource`/`canonicalSource` split, hashing, and warnings.
- `deformedPathData` replaces `previewPathsFor` (`editorState.ts:328-353`); `Artboard.tsx:294` keeps
  reading `previewPaths[index] ?? originalPathData`, so the render path does not move.
- `DRAG_PREVIEW_CURVE_TOLERANCE` is replaced by the shared `PREVIEW_CURVE_TOLERANCE`.
- Behaviour change to document and test: preview no longer rewrites definition paths, so preview and
  export agree.

---

## 4. Workstreams

Ordered; each is independently reviewable.

| # | Workstream | Content |
| --- | --- | --- |
| 1 | Package skeleton | `packages/view` package.json + tsconfigs, aliases in 3 vite configs / 3 tsconfigs / vitest config, root build step. No behaviour. |
| 2 | Pure layer | `purifySvgText`, `deformedPathData`, `pairPathIndexes`, tolerance constants, unit tests. |
| 3 | Imperative layer | `mountRig`/`RigView`: mount+pair, `paint`, `render`, `showRest`, `setTransform`, `exportSVG`, `remount`, `dispose`, `FrameTiming`. |
| 4 | Editor adoption | `purifySvgText` + `deformedPathData` + shared tolerance; new test for definition-path skipping; no artboard refactor. |
| 5 | Host adoption | animation demo and runtime example switch to `mountRig`; demo tolerance converges on the shared constant. |
| 6 | Validation and docs | perf snapshot, README/docs updates, removal of dead helpers and duplicated configs. |

---

## 5. Validation

### 5.1 Unit (Vitest, node)

- `pairPathIndexes`: exact-document-order pairing; duplicate `d` values resolve in queue order; a
  mounted value with no record yields `null`; a record with no mounted value is skipped.
- `deformedPathData`: 8 records on `ink-gesture`; 214 on `sketch.svg`; identity field → all `null`;
  `<path>` inside `clipPath`/`defs` → `null` (new fixture); `includeDefinitions: true` returns it.
- Tolerance policy: `full` default equals `RECONSTRUCT_DEFAULT_CURVE_TOLERANCE`; `interactive` default
  equals `PREVIEW_CURVE_TOLERANCE`; explicit values are passed through.
- Determinism: same field twice → identical strings.

### 5.2 Browser (Playwright)

- New project `animation-demo` (port 4782, `webServer` entry, `testMatch: apps/animation-demo/test/**/*.spec.ts`)
  covering: mount produces the expected path count; `setPin` changes only `d` (no node replacement,
  asserted via a stable element reference); `showRest` restores the source `d`; `setTransform` does not
  change any `d`; `exportSVG` is unaffected by `setTransform`; definition paths are untouched.
- Existing `editor` and `runtime-example` projects must pass unchanged, except for the documented
  preview change (new editor spec asserting a `clipPath` path's `d` is not rewritten).

### 5.3 Editor regression

- Editor suites (`npm run test:e2e:editor`) green; preview output for `ink-gesture` is byte-identical
  to before this feature (no definition paths, so the policy change is a no-op there).
- `unsupported-content.svg` import still warns identically.

### 5.4 Performance

- Record a snapshot table in the feature review: `solve` (full/interactive), `paint`, `exportSVG` for
  `ink-gesture` (MLS and ARAP) and `sketch.svg` (ARAP), using the measured baselines in
  `investigation.md §3.5`.
- Assert only what this feature controls: mounting is one-time; `paint()` performs no solve; a second
  `render()` at the same pose does not re-mount or re-sanitize. Do not assert absolute timings.
- Do not regress the interactive path: the demo's playback must keep using `interactive`, and the
  measured per-step cost must stay in the same order of magnitude as before.

### 5.5 Documentation

- `README.md` package boundaries and commands; `packages/view/README.md`; both demo READMEs.
- `docs/technical-approach.md`: a short "render layer" section pointing at the shared path function and
  the identity fast path.

---

## 6. Risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Packaging churn (aliases, `paths`, build order) breaks a build or typecheck | Medium | Do it as workstream 1 with no behaviour change and full `npm run build` + `npm run typecheck` first. |
| Editor preview behaviour change (§3.2) surprises | Medium | Separate spec asserting definition paths are not rewritten; document in the feature review and the editor README section. |
| `d`-string pairing mispairs duplicate paths | Medium | Pure `pairPathIndexes` with explicit duplicate tests; keep document-order semantics; note the ordinal alternative as an open point. |
| Scope creep toward animation | High | Decision D2; animation is a separate feature and the plan's exclusions are explicit. |
| View slowly absorbs presentation policy (working viewBox, overflow, nesting) | Medium | Mount options stay minimal in v1; the editor keeps its own mount (D4). Revisit as its own feature. |
| Interactive solve mode used where reproducibility matters | High | Documented rule in the contract and README; `FrameTiming.mode` makes the choice visible; default is `full`. |
| Warnings growth when hosts drive fixed pins | Low | `warnings` is delegated and unfiltered; README rule: never drive fixed pins. |

---

## 7. Definition of done

1. `packages/view` builds (`npm run build --workspace @big-rig/view`) and typechecks, and the root
   `npm run build` / `npm run typecheck` pass.
2. Runtime example and animation demo render through `mountRig` with no behavioural regression in
   their Playwright/unit suites; both demos are visibly identical before and after for the same pose.
3. Editor uses `purifySvgText` and `deformedPathData`; its own DOMPurify config and `previewPathsFor`
   are gone; preview and export agree on definition paths, with a test.
4. One owner for: sanitizer configuration, artwork-path selection, preview tolerance, record→DOM
   pairing.
5. `packages/view/README.md` states the contract, the invariants, and the solve-mode rule.
6. Perf snapshot recorded in the feature review; no regression on interactive playback.
7. No new npm dependencies; no change to core, the rig format, the solver, or reconstruction.

---

## 8. Possible future work (not approved)

- A baked transform (viewBox rewrite + root transform) so a resized drawing can be exported.
- Editor adoption of `mountRig` with parameterized presentation (nested mount, working viewBox,
  `overflow: visible`), replacing `pathOrdinals` with the shared pairing.
- Frame caching or precomputation to make full-solve playback viable on heavy artwork.
- Investigating the 154 ms ARAP full solve on `sketch.svg`.
- The animation layer itself: clips as data, `evaluate(clip, t)`, a player façade, pin groups and pose
  UI in the editor.

---

## 9. Delivery approach and gate

- Workstreams 1–3 produce the package; 4–5 migrate consumers; 6 closes documentation and evidence.
- Each workstream lands with its own tests; the editor migration (4) and host migration (5) are
  separate commits so a regression is bisectable.
- **Gate:** this plan ended at the planning gate. The user approved the task-breakdown phase on
  2026-10-22; the backlog is [`tasks/entry.md`](tasks/entry.md). Implementation still requires its own
  explicit request.
