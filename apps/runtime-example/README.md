# big_rig runtime example

A minimal vanilla TypeScript + Vite page that loads the saved example rig and
poses the artwork with the shared `@big-rig/core` package. There is no React and
no editor state in this app; it is the portability proof for the rig format and
deformation engine.

## Run

```bash
# from the repository root
npm run dev:runtime      # http://localhost:4781
npm run build
npm run test:e2e:runtime # Playwright project "runtime-example"
```

The editor keeps its own dev server on port 24780 (override with
`BIG_RIG_EDITOR_PORT`), the runtime example stays on 4781, and the animation
demo stays on 4782. `npm run test:e2e` runs all three projects, and
`--project=runtime-example` / `--project=editor` / `--project=animation-demo`
run them independently.

## Fixture loading

The app imports the repository fixtures directly with Vite `?raw` imports:

```ts
// apps/runtime-example/src/fixtures.ts
import sourceSvg from '../../../fixtures/ink-gesture.svg?raw';
import rigJson from '../../../fixtures/ink-gesture.rig.json?raw';
```

There is **no copy step and no duplicate fixture**. `vite.config.ts` allows the
workspace root for the dev server, and the production build inlines the same
file bytes. `test/fixtures.test.ts` asserts that the imported strings are
byte-identical to `fixtures/ink-gesture.svg` and
`fixtures/ink-gesture.rig.json` on disk.

## Rendering and deformation

1. `loadRig({ svg, rig, allowSourceMismatch: false })` sanitizes the SVG, checks
   its SHA-256 against the rig, and restores the saved pins and pose.
2. The example then intentionally overrides the rig's stored mesh and solver with
   the editor's fresh-import defaults: outer cage with a 3.0-unit target edge,
   ARAP with whole-layer influence, max 400 iterations, and the relative default tolerance. `rebuildMesh` preserves
   the stored pins and saved pose, and the source-hash/rig metadata checks are
   unchanged.
3. `@big-rig/view` mounts the sanitized SVG once. Its shared DOMPurify profile is
   the browser-side second sanitization boundary; the source is parsed, mounted,
   and paired with core path records once.
4. Every pose change calls `view.render({ mode: 'full' })`, which solves and
   patches only the artwork paths' `d` attributes in the mounted document. The
   DOM is never re-sanitized, re-parsed, or re-mounted.
5. The download button still calls the core `session.exportSVG()`. That is the
   same structure-preserving exporter used by the editor, so no solver, mesh, or
   export algorithm is reimplemented here.

## Public programmatic API

After a successful load the page publishes `window.bigRig` (typed as
`BigRigRuntimeApi` in `src/runtimeApi.ts`). The public API is unchanged by the
view adoption: mutations still forward to the same core session, and
`exportSVG()` still returns the core exporter's text. Pin coordinates are
source-SVG viewBox user units (`y` down), exactly like the rig format.

```ts
window.bigRig.version;                    // core version string
window.bigRig.source;                     // { fileName, sha256, recordedSha256, hashStatus, viewBox }
window.bigRig.rig;                        // { fileName, mode, format, version, createdAt, appVersion, sourceHashStatus }
window.bigRig.pins;                       // read-only pin metadata (rest, position, fixed, strength, meshVertex)
window.bigRig.mesh;                       // read-only { vertexCount, triangleCount, componentCount, generator, bbox }
window.bigRig.solver;                     // read-only solver settings currently used by the runtime
window.bigRig.posed;                      // boolean
window.bigRig.warnings;                   // read-only core warnings

window.bigRig.setPin('pin-3', 61.5, 7.5); // move the movable right-hand pin
window.bigRig.setPins({ 'pin-4': [22, 6], 'pin-5': [28.5, 60] });
window.bigRig.reset();                    // all pins back to their immutable rest positions
window.bigRig.exportSVG();                // deformed SVG text from the core exporter
window.bigRig.snapshot;                   // one immutable view of all of the above
```

All API mutations update the mounted artwork synchronously before the call
returns. `pins`, `mesh`, `source`, `rig`, `solver`, `warnings`, nested position
objects, and `snapshot` are frozen read-only values. Fixed pins ignore
`setPin`/`setPins` movement and record a core `pin-fixed` warning; unknown IDs
behave exactly as the core session does (`setPin` throws, `setPins` warns).

The UI's sliders and numeric inputs, Reset, and Export buttons call this same
API, so browser automation can verify the public surface directly.

## Failure behavior

A missing rig, invalid JSON/schema, or source-hash mismatch shows an actionable
error banner (`data-testid="runtime-error"`) instead of a blank page. Production
loads always use `allowSourceMismatch: false`.

Two documented test-only query parameters inject failures without weakening that
policy:

| URL | Simulated failure |
| --- | --- |
| `?rig=missing` | The rig file is unavailable. |
| `?rig=mismatch` | The rig's recorded SHA-256 is corrupted before a strict load, so `RigSourceMismatchError` is raised. |

Any other `rig` value is ignored. The parameters are exercised by
`test/runtime.spec.ts`.

## Tests

- `test/fixtures.test.ts` (Vitest): raw imports equal the repository fixture
  bytes.
- `test/runtime.spec.ts` (Playwright): fixture load without console errors,
  control-driven pose changes, `window.bigRig.setPin`/`setPins` programmatic
  changes, reset to the original artwork, downloadable/valid SVG, read-only
  metadata, and the missing/mismatched-rig error banners.

## Out of scope

No animation, timelines, playback, editor chrome, pin creation/deletion, mesh
editing, or save-to-rig UI. Those belong to the editor or later documentation
work.
