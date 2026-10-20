# Plan: big_rig — Initial Implementation

**Feature:** `001_initial_implementation`  
**Status:** Contract approved; planning artifacts only  
**Date:** 2026-10-20  
**Investigation:** `md/features/001_initial_implementation/investigation.md`

---

## 1. Product outcome

A locally runnable, browser-based SVG pose editor that:

1. Imports `ink-gesture.svg` as-is and renders it faithfully.
2. Builds a shape-aware deformation mesh from the visible artwork, not its bounding box.
3. Lets the user place fixed and movable pins, drag them, and see the artwork deform continuously.
4. Preserves compound paths, holes, fill rules, styles, transforms, and genuine vector geometry.
5. Exports valid deformed SVG and saves a portable, versioned rig.
6. Reuses the same framework-independent engine in a separate runtime example.
7. Reproduces poses exactly on reset and reload, without accumulated drift.

The first end-to-end demonstration is the supplied gestural ink drawing posed by moving wrist/limb pins while torso pins hold the figure in place.

---

## 2. Scope

### In scope

- npm-workspaces monorepo with a framework-independent core package.
- SVG import by file picker and drag-and-drop.
- Path geometry parsing, normalization, flattening, and transform accumulation.
- Shape-aware mesh generation from a rasterized silhouette:
  - fill-rule-aware rasterization,
  - marching-squares contours,
  - simplification,
  - configurable dilation (default 0.5 viewBox units),
  - constrained triangulation with holes,
  - interior refinement,
  - deterministic output.
- Pin model:
  - add, select, move, rename, delete, lock/unlock,
  - fixed vs movable,
  - strength/influence control,
  - stable IDs,
  - pin insertion into the rest mesh.
- Deformation:
  - 2D ARAP primary solver,
  - rigid MLS fallback behind the same interface,
  - rest→current solves only,
  - exact reset,
  - inversion detection and warnings.
- Vector deformation and export:
  - adaptive Bézier subdivision,
  - identity fast path,
  - compound-path and fill-rule preservation,
  - group/transform preservation,
  - precision and tolerance controls.
- Editor UI:
  - classic-Mac-inspired, restrained visual system,
  - top toolbar, left tool palette, center artboard, right inspector, status bar,
  - zoom/pan, mesh overlay toggle,
  - undo/redo, reset pose,
  - save/load rig,
  - export SVG,
  - warnings for unsupported content.
- Versioned rig JSON with validation and optional embedded source.
- Runtime example using the same core.
- Automated tests, visual comparison, benchmark, and technical documentation.
- A saved example rig and posed SVG for `ink-gesture.svg`.

### Out of scope

- Animation timelines, keyframes, playback, or video export.
- Automatic anatomical rigging, character recognition, or AI redrawing.
- Raster-to-vector conversion.
- A general-purpose SVG editor, brush engine, or illustration tool.
- Cloud accounts, collaboration, or server persistence.
- Deforming text, images, filters, masks, or external resources.
- Manual mesh-bridge or freeform region tools in v1.
- Rotation-around-pin in v1; this is a documented future extension.
- Mobile/touch-first optimization.

---

## 3. Design constraints

### 3.1 Interaction and visual design

The UI follows the 1995 HIG principles where they still apply, without literal skeuomorphism. The approved visual direction is **classic Mac-inspired but simple**:

- Platinum-like neutral grays for chrome; white artboard.
- 1px borders and simple bevel/inset treatment; square-ish corners; no textures or gradients.
- Geneva-first system font stack with modern fallbacks:
  `Geneva, "Helvetica Neue", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`.
- Restrained accent color for selection; black/white for primary content.
- Distinct pin shapes, not color alone:
  - movable: filled circle / target ring,
  - fixed: square or lock-marked anchor,
  - selected: added focus ring.
- Direct manipulation: dragging a pin deforms immediately; no modal “Apply”.
- Forgiveness: undo/redo, reset pose, cancelable drag, clear destructive-action warnings.
- Perceived stability: fixed three-pane layout; disabled actions are dimmed, not removed.
- Progressive disclosure: advanced mesh/solver controls collapsed by default.
- Feedback: hover, active, dragging, solver duration, mesh statistics, warning list.
- Accessibility: visible focus, keyboard operation, tooltips/labels, sufficient contrast, reduced motion.

### 3.2 Technical constraints

- Core has **no React dependency** and no editor-state dependency.
- Core is browser-compatible and deterministic; no random IDs or iteration-order-dependent output.
- Final output is genuine SVG vector geometry; no embedded raster result.
- Deformation always starts from immutable rest geometry.
- Pin positions, mesh vertices, and rig data use **source viewBox coordinates**, never screen pixels.
- Original SVG coordinate systems, groups, transforms, fill rules, and compound paths are preserved wherever possible.
- Unsupported SVG content is preserved but not deformed, with an explicit warning.
- Untrusted SVG content must not execute scripts or load external resources.
- No commits unless explicitly requested.

---

## 4. Workspace and architecture

### 4.1 Proposed layout

```text
big_rig/
  package.json                 # npm workspaces, shared scripts
  tsconfig.base.json
  vitest.config.ts
  playwright.config.ts
  packages/
    core/
      package.json
      src/
        geometry/              # affine, points, Bezier, flatten, RDP, polygons
        raster/                # scanline fill, mask, distance transform, dilation
        mesh/                  # contours, simplification, CDT, refinement, quality
        solvers/               # solver interface, ARAP, MLS
        svg/                   # sanitize, parse, normalize, CTM, reconstruct, export
        rig/                   # schema, validation, migration, serialization
        session/               # RigSession, pins, pose, deformation field
        index.ts
      test/
    editor/
      package.json
      src/
        components/            # toolbar, palette, artboard, inspector, status
        tools/                 # select/move, add pin, pan
        state/                 # session, history, viewport, warnings
        styles/                # classic-Mac-inspired tokens and controls
        main.tsx
      test/
    runtime-example/
      package.json
      src/
        main.ts
        index.html
  fixtures/
    ink-gesture.svg
    ink-gesture.rig.json
    ink-gesture.posed.svg
  docs/
    technical-approach.md
    rig-format.md
    ui-guidelines.md
  scripts/
    benchmark.ts
  md/
    features/
      001_initial_implementation/
        investigation.md
        plan.md
```

The exact folder names may be adjusted if implementation reveals a better separation, provided the public package boundary and framework independence remain intact.

### 4.2 Data flow

```text
SVG text
  → sanitize/parse
  → normalized path geometry + CTMs
  → flattened polygons
  → raster mask (fill rules)
  → dilation/closing
  → contours + holes
  → CDT + refinement
  → rest mesh
  → pins inserted into mesh
  → ARAP/MLS solve from rest mesh
  → deformation field (barycentric per rest triangle)
  → path samples transformed
  → adaptive Bézier reconstruction
  → exported SVG / editor preview
```

The rendered artwork, mesh, pins, and rig are separate concerns:

- **Artwork**: source SVG DOM plus current deformed path data.
- **Mesh**: deformation scaffold, never rendered as the artwork.
- **Pins**: rig controls with rest/current positions.
- **Rig**: portable serialized state.

---

## 5. Core engine design

### 5.1 Public API sketch

The exact names may change during implementation, but the shape should remain close to this:

```ts
export interface MeshOptions {
  rasterResolution?: number;       // default 2048 longest side
  dilation?: number;               // viewBox units, default 0.5
  simplifyTolerance?: number;      // viewBox units
  targetEdgeLength?: number;       // viewBox units, default 1.0
  minHoleArea?: number;            // viewBox², default small
  maxComponents?: number;
}

export interface SolverOptions {
  type: 'arap' | 'mls';
  maxIterations?: number;
  tolerance?: number;
  weights?: 'uniform';
  fallback?: 'mls' | 'none';
  inversionPolicy?: 'warn' | 'fallback';
}

export interface PinInput {
  x: number;
  y: number;
  name?: string;
  fixed?: boolean;
  strength?: number;
}

export interface RigSession {
  readonly rig: RigDocument;
  readonly mesh: MeshData;
  readonly pins: readonly Pin[];
  readonly warnings: readonly Warning[];

  addPin(input: PinInput): Pin;
  updatePin(id: string, patch: PinPatch): void;
  deletePin(id: string): void;
  setPinPosition(id: string, x: number, y: number): void;
  setPins(positions: Record<string, [number, number]>): void;
  setPinFixed(id: string, fixed: boolean): void;
  resetPose(): void;
  applyPose(pose: PoseInput): void;

  exportSVG(options?: ExportOptions): string;
  serializeRig(options?: SerializeRigOptions): RigDocument;

  snapshot(): SessionSnapshot;
  restore(snapshot: SessionSnapshot): void;
}

export async function createSession(options: {
  svg: string;
  mesh?: MeshOptions;
  solver?: SolverOptions;
}): Promise<RigSession>;

export async function loadRig(options: {
  svg?: string;
  rig: RigDocument | string;
  mesh?: MeshOptions;
  solver?: SolverOptions;
  allowSourceMismatch?: boolean;
}): Promise<RigSession>;

export function generateMesh(svg: string, options?: MeshOptions): MeshData;
```

A lower-level pure-function API (`parseSvg`, `generateMesh`, `solvePose`, `deformSvg`) should also be exported for tests and advanced consumers.

### 5.2 Geometry and rasterization

- Implement an affine transform type with composition and inversion.
- Normalize path commands to absolute `M`, `L`, `C`, `Q`, `Z` form internally, converting arcs to cubics and expanding smooth commands.
- Preserve original path element references and original command text for the identity fast path.
- Flatten cubics with a configurable tolerance; cache flattened rest geometry.
- Implement a pure-TS scanline rasterizer:
  - supports `nonzero` and `evenodd`,
  - supports multiple subpaths and holes,
  - uses active edge tables per scanline,
  - produces a binary/coverage mask.
- Validate and cap:
  - file size,
  - path count,
  - raster resolution,
  - mesh vertex/triangle count.

### 5.3 Mesh generation

1. Rasterize flattened path polygons with fill rule.
2. Apply dilation/closing in pixel space using a distance transform; convert the viewBox-unit setting to pixels.
3. Extract contours with marching squares.
4. Simplify contours with RDP in viewBox units.
5. Classify outer contours and holes by signed area/containment.
6. Filter holes below `minHoleArea`.
7. Triangulate with a constrained Delaunay implementation:
   - Start with `poly2tri` for hole support and Steiner points.
   - Keep a small triangulation adapter so `delaunator` + `@kninnug/constrainautor` can replace it if robustness requires.
8. Add interior Steiner points on a jittered grid or farthest-point sampling; avoid points too close to constraints.
9. Remove degenerate/sliver triangles and duplicate vertices.
10. Validate:
    - no NaN,
    - positive/known orientation,
    - triangle count/coverage,
    - deterministic output for identical input.

Mesh settings exposed in the editor:

- silhouette expansion (dilation),
- mesh density (target edge length),
- show/hide mesh,
- optionally show the dilated boundary vs original silhouette outline.

### 5.4 Pin insertion and constraints

Pins are inserted into the rest mesh so constraints are exact:

- Locate the containing rest triangle (or nearest edge/vertex).
- If inside, split into three triangles; if on an edge, split adjacent triangles.
- If at a vertex, reuse the vertex.
- Store `meshVertex` on the pin.
- When adding a pin while posed, locate the click in the **current deformed mesh**, compute barycentrics, and map back to the rest triangle to obtain the rest position. Insert at that rest position.
- If the click is outside the mesh, reject with a clear message or offer a nearest-point fallback according to settings.

Pin semantics:

- `rest`: fixed reference position in viewBox coordinates.
- `position`: current target position.
- `fixed`: constrained to `rest` and not draggable.
- `strength`: 0–1 soft-constraint weight; 1 means hard constraint.
- `meshVertex`: index into the rest mesh.

Deleting a pin removes the constraint; the inserted vertex may remain as an unused Steiner vertex. Mesh snapshots keep this deterministic.

### 5.5 ARAP solver

Implement a 2D local/global ARAP solver:

- Uniform edge weights by default for stability and determinism.
- Local step: compute the optimal rotation per triangle from rest and current edge vectors.
- Global step: solve the sparse Laplacian system for free vertices with fixed/movable pin constraints.
- Use a sparse conjugate-gradient solver with a fixed tolerance and iteration cap.
- Precompute the rest Laplacian and topology.
- Re-solve from rest geometry for every pose change.
- Detect non-finite results and inverted triangles.
- On failure or inversion:
  - warn, and
  - optionally fall back to MLS for that solve, per `inversionPolicy`.

Performance expectation: default fixture mesh ~1.3k vertices / ~2.3k triangles; target solver + field update well within an interactive frame budget.

### 5.6 MLS fallback

Implement rigid MLS:

- Each pin contributes a rigid transform from rest to current position.
- Weight by distance with a configurable falloff/radius.
- Evaluate for arbitrary points; no mesh connectivity required.
- Use for:
  - A/B comparison during Milestone 2,
  - ARAP failure/inversion fallback,
  - path points outside the mesh.
- Keep the solver behind the same `Solver` interface as ARAP.

The M2 review includes a visual comparison on `ink-gesture.svg`; if MLS is clearly better for this artwork, it can become the default without changing the editor contract.

### 5.7 Deformation field

- ARAP field:
  - point location in the rest mesh using a uniform grid or BVH,
  - barycentric coordinates in the rest triangle,
  - interpolate deformed vertex positions.
- Outside-mesh fallback:
  - nearest triangle/closest point, or
  - MLS field, depending on configuration.
- Cache rest triangle grids and path sample bindings.
- Expose both scalar `transformPoint` and batched `transformPoints` APIs.
- Never transform already-deformed coordinates.

### 5.8 SVG deformation and export

- Compute each path element's CTM to the root viewBox user space by accumulating ancestor `transform` attributes and nested `<svg>` viewBoxes.
- Deform points in root viewBox space.
- Inverse-map deformed points back into the path's local coordinate space when preserving transforms.
- Normalize each segment for reconstruction:
  - line,
  - cubic,
  - quadratic → cubic,
  - arc → cubic(s).
- Adaptive reconstruction:
  - recursively split curves with de Casteljau,
  - transform control points and error-check sample points in global space,
  - stop when error ≤ `curveTolerance` or max depth is reached,
  - preserve `M`, subpath boundaries, and `Z`.
- Output compact path data with configurable numeric precision.
- Identity fast path:
  - if all pins are at rest/identity, return the original SVG unchanged (or a serialization that preserves rendering exactly).
- Preserve:
  - element order and attributes,
  - styles, classes, fill rules, clip rules,
  - group structure and transforms,
  - root `viewBox`, `width`, `height`.
- Unsupported content:
  - leave elements untouched,
  - add warnings,
  - do not silently rasterize or drop content.
- Validate exported SVG:
  - well-formed XML,
  - path count and subpath count where applicable,
  - no raster fallback,
  - no external resources introduced.

---

## 6. Rig format

### 6.1 Version and coordinate space

- `format`: `"big-rig"`.
- `version`: integer, starts at `1`.
- All coordinates are in the source SVG viewBox user space, `y` down.
- Screen/view transforms are never serialized.
- Include generator/solver versions so incompatible behavior can be detected.

### 6.2 Proposed document shape

```json
{
  "format": "big-rig",
  "version": 1,
  "source": {
    "fileName": "ink-gesture.svg",
    "sha256": "<hash>",
    "viewBox": [11.969, -0.874, 55.972, 81.673],
    "embeddedSvg": null
  },
  "mesh": {
    "generator": {
      "name": "silhouette-cdt",
      "version": 1,
      "options": {
        "rasterResolution": 2048,
        "dilation": 0.5,
        "simplifyTolerance": 0.08,
        "targetEdgeLength": 1.0,
        "minHoleArea": 0.02
      }
    },
    "vertices": [[0, 0]],
    "triangles": [[0, 1, 2]]
  },
  "pins": [
    {
      "id": "stable-id",
      "name": "Torso",
      "rest": [30, 40],
      "position": [30, 40],
      "fixed": true,
      "strength": 1,
      "meshVertex": 42
    }
  ],
  "solver": {
    "type": "arap",
    "options": {
      "maxIterations": 10,
      "tolerance": 0.000001,
      "weights": "uniform",
      "fallback": "mls",
      "inversionPolicy": "fallback"
    }
  },
  "poses": [
    {
      "id": "pose-id",
      "name": "Dance",
      "positions": {
        "stable-id": [30, 40]
      }
    }
  ],
  "meta": {
    "createdAt": "2026-10-20T00:00:00.000Z",
    "appVersion": "0.1.0"
  }
}
```

`embeddedSvg` is optional and, when present, contains the sanitized source SVG. Paired files are the default.

### 6.3 Validation and migration

- Validate with Zod (or an equivalent runtime schema validator).
- Reject:
  - unsupported versions,
  - missing mesh/pin references,
  - out-of-range indices,
  - non-finite coordinates,
  - invalid solver options.
- Source hash mismatch:
  - warn by default,
  - allow explicit `allowSourceMismatch`,
  - never silently apply a rig to visibly different artwork.
- Migration hook:
  - `migrateRig(document): RigDocument` with explicit version steps.
- Round-trip tests for every supported version.

---

## 7. Editor design

### 7.1 Layout

```text
┌──────────────────────────────────────────────────────────────┐
│ Top toolbar: Import · Save Rig · Load Rig · Export · Undo/Redo · Reset │
├──────────┬───────────────────────────────────────┬───────────┤
│ Tool     │                                       │ Inspector │
│ palette  │              Artboard                 │           │
│          │        (SVG artwork + pins +          │ Pin list  │
│ Select   │         optional mesh overlay)        │ Selected  │
│ Add pin  │                                       │ Mesh      │
│ Pan      │                                       │ Solver    │
│          │                                       │ Poses     │
├──────────┴───────────────────────────────────────┴───────────┤
│ Status: zoom · mesh stats · solver time · warnings           │
└──────────────────────────────────────────────────────────────┘
```

### 7.2 Visual system

- Classic-Mac-inspired Platinum palette and 1px borders.
- Segmented/pressed states for tools.
- Simple beveled buttons; no gradients, textures, or ornamental shadows.
- Geneva-first font stack; 12–13px UI text.
- Black artwork on white artboard; light gray surrounding surface.
- Restrained accent for selection and movable pins.
- Fixed pins use a distinct shape (square/anchor) in addition to color.
- Mesh wireframe: thin, low-contrast, optional; original silhouette outline available for comparison.
- Focus rings and keyboard focus are always visible.

### 7.3 Interactions

- **Select/Move**: click a pin to select; drag to move; arrow keys nudge; Delete removes.
- **Add Pin**: click on artwork; pin is inserted at the corresponding rest position; new pin is selected.
- **Pan**: drag to pan; spacebar temporarily enables pan.
- **Zoom**: wheel/trackpad zoom around cursor; fit-to-view; 100% reset.
- **Pin list**: select, rename, lock/unlock, delete.
- **Fixed pins**: cannot be dragged; show anchor state.
- **Drag feedback**: live deformation, pin highlight, optional rest-position ghost.
- **Escape**: cancel current drag or clear selection.
- **Undo/redo**: all rig edits, including pin add/delete/rename/lock/position and mesh/solver changes that affect the pose. Coalesce a drag into one history entry.
- **Reset pose**: set every pin position to rest; restore the source artwork exactly.
- **Mesh toggle**: show/hide wireframe; optionally show original silhouette.
- **Warnings**: non-blocking list for unsupported SVG content, mesh issues, solver fallback, or inversion.

### 7.4 Suggested shortcuts

| Action | Shortcut |
|---|---|
| Select/Move tool | `V` |
| Add pin tool | `P` |
| Pan tool | `H` |
| Temporary pan | Space |
| Delete selected pin | Delete/Backspace |
| Undo | Cmd/Ctrl+Z |
| Redo | Cmd/Ctrl+Shift+Z |
| Reset pose | Cmd/Ctrl+Shift+R or toolbar |
| Fit artwork | Cmd/Ctrl+0 |
| Zoom in/out | Cmd/Ctrl+= / Cmd/Ctrl+- |
| Cancel drag/selection | Escape |

Shortcuts are documented in the UI (tooltips/help), not only in code.

### 7.5 Editor state and history

- Session state comes from the core `RigSession`.
- Viewport state (zoom/pan) is editor-only and not serialized.
- History stores core session snapshots (mesh + pins + solver settings) or equivalent commands.
- A pointer drag creates one history entry at drag start and commits at drag end.
- Asynchronous mesh generation shows a loading state and is cancelable on new import.
- Importing a new SVG while a rig is open:
  - warn about unsaved changes,
  - offer save/discard/cancel.

### 7.6 Import, save, load, export

- Import:
  - file picker and drag-and-drop,
  - sanitize before rendering,
  - detect viewBox; if absent, derive a stable coordinate space and record it,
  - generate mesh,
  - show warnings for unsupported content.
- Save rig:
  - download JSON,
  - paired source by default,
  - optional “embed source” toggle.
- Load rig:
  - accept rig JSON plus source SVG, or embedded source,
  - validate schema and hash,
  - restore pins, mesh, pose, and settings.
- Export SVG:
  - download deformed SVG,
  - default precision/tolerance,
  - no raster fallback,
  - preserve unsupported content.

---

## 8. Runtime example

A minimal vanilla TypeScript + Vite application that:

1. Loads `fixtures/ink-gesture.svg` and `fixtures/ink-gesture.rig.json`.
2. Renders the SVG in the browser.
3. Lets the user change a few pin positions with sliders/numeric inputs.
4. Updates the artwork through the shared core.
5. Resets the pose.
6. Exports the deformed SVG.
7. Documents the public API in code comments and a short README section.

This example proves the rig is portable and the deformation engine is editor-independent.

---

## 9. Security and error handling

- Editor sanitizes SVG with DOMPurify before inserting it into the DOM.
- Core rejects or strips:
  - `<script>`,
  - event handler attributes (`on*`),
  - `javascript:` URLs,
  - external `href`/`xlink:href` resources,
  - external CSS `url(...)`/`@import`,
  - `<foreignObject>` content that could execute.
- No network requests are made while importing or posing.
- Limits:
  - file size (e.g., 10 MB),
  - path count,
  - raster resolution,
  - mesh size.
- Errors are surfaced as clear, actionable messages, not silent failures.
- Unsupported but safe content is preserved with warnings.
- Unsafe content is stripped or the import is rejected, with an explanation.

---

## 10. Milestones and review gates

### Milestone 1 — Import, geometry analysis, and shape-aware mesh

**Observable outcome**

- The editor imports `ink-gesture.svg`, renders it faithfully, and shows a generated mesh that follows the artwork rather than its bounding rectangle.
- Mesh visibility can be toggled.
- Mesh statistics and warnings are visible.

**Work outline**

- Scaffold the npm-workspaces monorepo and Vite apps.
- Implement SVG parsing/sanitization/normalization and CTM accumulation.
- Implement flattening, pure-TS rasterization, dilation, contour extraction, simplification, CDT, and refinement.
- Implement mesh validation and deterministic output.
- Build the initial artboard and mesh overlay.
- Add fixtures and core mesh tests.

**Validation gate**

- Import the fixture successfully.
- Mesh covers the visible artwork, including thin marks after dilation.
- Mesh generation is deterministic and completes within the target time.
- No raster is used for final artwork.

### Milestone 2 — Pins and interactive deformation

**Observable outcome**

- Add fixed and movable pins, drag them, and see continuous deformation.
- Fixed regions stay reasonably stable.
- Reset restores the original artwork exactly.
- Mesh/solver controls are usable.
- ARAP and MLS can be compared on the fixture.

**Work outline**

- Implement the pin model and pin insertion into the rest mesh.
- Implement the ARAP local/global solver and the MLS fallback behind one interface.
- Implement the barycentric deformation field and point location.
- Implement editor tools, selection, drag, pin list, inspector, undo/redo, reset, zoom/pan.
- Add solver invariants and performance tests.

**Validation gate**

- Place several pins, lock some, drag others; the artwork deforms convincingly.
- No accumulated drift across repeated pose/reset cycles.
- No non-finite geometry or inverted triangles without a warning/fallback.
- Interactive update time is measured and within the target, or a mitigation is selected.
- Review decides whether ARAP remains the default or MLS replaces it.

### Milestone 3 — Vector deformation and export

**Observable outcome**

- The exported SVG contains genuine deformed paths, preserves compound paths and holes, and renders consistently with the editor preview.
- No-op export reproduces the source rendering exactly.
- An identity/reset fast path exists.

**Work outline**

- Implement adaptive Bézier subdivision and reconstruction.
- Preserve fill rules, styles, groups, transforms, and viewBox.
- Implement the identity fast path and precision/tolerance options.
- Add raster-diff tests for no-op, simple poses, and hole preservation.
- Add export validation and warnings.

**Validation gate**

- Export opens correctly in browsers and ordinary vector editors.
- Compound paths and holes remain correct.
- Exported geometry matches the preview within tolerance.
- No embedded raster output.
- This is the **implementation review gate** before persistence/runtime work.

### Milestone 4 — Rig persistence and reliable history

**Observable outcome**

- Save a rig, reload it, and reproduce the same pose.
- Schema validation and migration are in place.
- Undo/redo is reliable for all rig edits.

**Work outline**

- Finalize the versioned rig schema and Zod validation.
- Implement serialization, source hash, optional embedded source, and migrations.
- Implement save/load UI and paired/embedded file handling.
- Complete session snapshots and history coalescing.
- Add round-trip and invalid-rig tests.

**Validation gate**

- Save/load reproduces pin positions, mesh, and pose exactly.
- Source mismatch is detected.
- Invalid rigs fail gracefully with actionable errors.
- Undo/redo restores mesh and pin state.

### Milestone 5 — Portable runtime, documentation, and acceptance pass

**Observable outcome**

- A separate vanilla web page loads the fixture SVG and saved rig, changes pin positions programmatically, resets, and exports.
- Documentation explains installation, usage, architecture, limitations, and future work.
- The acceptance criteria are verified end-to-end.

**Work outline**

- Build the runtime example.
- Add a saved example rig and posed export to `fixtures/`.
- Write `README.md`, `docs/technical-approach.md`, `docs/rig-format.md`, and `docs/ui-guidelines.md`.
- Complete Playwright workflow tests and performance benchmarks.
- Run the full acceptance checklist on the fixture.

**Validation gate**

- Runtime example uses the same core package and reproduces the editor pose.
- All automated tests pass.
- Acceptance criteria 1–11 are demonstrated.
- Known limitations are documented transparently.

---

## 11. Validation strategy

### 11.1 Unit tests (Vitest)

- Affine transforms and CTM accumulation.
- Path normalization:
  - relative/absolute,
  - `H`/`V`/`S`/`T`/`A`,
  - multiple subpaths,
  - close-path behavior.
- Bézier flattening and adaptive subdivision error bounds.
- Rasterizer:
  - simple filled shapes,
  - holes with `nonzero` and `evenodd`,
  - compound paths,
  - negative-origin viewBox.
- Contour extraction and RDP simplification.
- Mesh generation:
  - coverage,
  - valid indices,
  - no duplicate/degenerate triangles,
  - hole filtering,
  - determinism.
- Pin insertion:
  - inside triangle,
  - on edge,
  - at vertex,
  - posed insertion maps back to rest.
- ARAP:
  - identity constraints produce rest,
  - global translation produces rigid translation,
  - determinism,
  - no NaN,
  - reset exactness.
- MLS:
  - identity,
  - translation,
  - determinism,
  - falloff behavior.
- Rig schema:
  - valid/invalid documents,
  - version migration,
  - round-trip,
  - hash mismatch.
- SVG export:
  - identity fast path,
  - compound paths and holes,
  - fill rules,
  - transforms,
  - unsupported-content preservation,
  - no raster output.

### 11.2 Browser workflow tests (Playwright)

- Import `ink-gesture.svg` via file input and drag-and-drop.
- Mesh overlay appears and toggles.
- Add pins, select, rename, lock, delete.
- Drag a movable pin; path geometry changes.
- Fixed pin remains stable.
- Reset restores the original.
- Undo/redo works across add, move, delete, and reset.
- Save rig downloads valid JSON.
- Reload rig reproduces the pose.
- Export downloads valid SVG.
- Unsupported content produces a warning.
- Runtime example loads the saved rig, changes pins, resets, and exports.

### 11.3 Visual and raster comparison

- Rasterize source and exported no-op SVG with `@resvg/resvg-js`; compare with `pngjs` + `pixelmatch`.
- Compare simple poses and a compound-path/hole fixture.
- Use a tolerance appropriate for anti-aliasing.
- Browser screenshot tests for the editor layout and pin states (optional if stable).

### 11.4 Performance benchmark

Measure on the fixture at default settings:

- mesh generation time,
- ARAP solve time,
- field evaluation and path regeneration time,
- export time,
- memory use.

Targets (to be measured, not assumed):

- Mesh generation: < 1 s.
- Interactive update (solve + field + path regeneration): < 33 ms at default settings.
- Export: < 300 ms at default tolerance.
- No unbounded growth across repeated poses/resets.

If targets are missed:
- reduce drag-time curve tolerance,
- lower mesh density during drag,
- optimize point location,
- or move heavy work to a worker.

### 11.5 Manual acceptance checklist

- Import the supplied drawing; verify visual fidelity.
- Generate a shape-following mesh, not a bounding rectangle.
- Place pins at arbitrary points on the artwork.
- Lock some pins and drag others.
- Confirm the artwork deforms continuously and recognizably.
- Confirm the deformation is more controllable than a global distortion.
- Reset and confirm exact restoration.
- Export and open in a browser/vector editor.
- Save/load the rig and reproduce the pose.
- Run the runtime example with the same rig.
- Review warnings and limitations.

---

## 12. Performance and fidelity targets

| Area | Target | Notes |
|---|---|---|
| Mesh generation | < 1 s for the fixture at default settings | One-time import cost; loading state acceptable. |
| Interactive update | < 33 ms per update at default mesh | Measure solve + field + path regeneration. |
| Export | < 300 ms at default tolerance | Full vector reconstruction. |
| Reset | No accumulated drift | Always solve from rest mesh; identity fast path. |
| No-op export | Visually identical to source | Raster diff within anti-aliasing tolerance. |
| Compound paths | Preserved, including holes | Rewrite `d` only; preserve `fill-rule`. |
| Determinism | Same input → same mesh/pose | Fixed iteration order, no random output. |
| Security | No script execution or external loads | Sanitize, validate, strip/reject unsafe content. |

---

## 13. Risks and mitigations

| Risk | Mitigation |
|---|---|
| ARAP creases/folds on thin bridged regions | Mesh quality controls, uniform weights, inversion detection, MLS fallback, visual review on the fixture. |
| Bézier output grows too large | Adaptive tolerance, max depth, segment caps, benchmark; document the trade-off. |
| Meshing produces slivers or tiny holes | Point deduplication, hole filtering, quality checks, triangulator swap if needed. |
| Point location outside mesh | Nearest-triangle/closest-point fallback and MLS. |
| Transform or nested-SVG mistakes | Explicit CTM accumulation; deform in root space; inverse-map to local; tests with transformed groups. |
| Unsupported content expectations | Preserve + warn; document which elements are not deformed. |
| Performance regression on larger SVGs | Limits, lower density, drag-time tolerance, worker option. |
| Classic Mac fonts unavailable | System font stack; no unlicensed bundled fonts. |
| Rig portability drift | Store generator/solver versions and mesh; hash the source; migration hooks. |
| Security | DOMPurify, core validation, external-reference rejection, size limits. |

---

## 14. Open points to resolve during implementation

1. Whether ARAP or MLS is the better default for this artwork after the M2 visual review.
2. Whether pin influence should remain a strength value or gain a radius/region control in v1.
3. Whether `poly2tri` or `delaunator` + `@kninnug/constrainautor` is the more robust triangulator on the fixture.
4. Whether mesh overlay should show the dilated solve boundary, the original silhouette, or both.
5. Whether drag-time tolerance reduction is needed after benchmarking.
6. Whether optional named poses belong in the first editor release or only in the rig schema.
7. Exact handling of an SVG without a `viewBox` (derive and record a stable coordinate space).

These are implementation-level decisions and do not change the approved contract.

---

## 15. Definition of done

The feature is done when:

1. `ink-gesture.svg` imports and renders correctly.
2. The mesh follows the artwork, not its bounding rectangle.
3. Arbitrary pins can be placed.
4. Fixed and movable pins behave distinctly.
5. Dragging pins deforms the artwork continuously.
6. Deformation is meaningfully more controllable than a global distortion.
7. The drawing’s shape and character are reasonably preserved.
8. Reset restores the original exactly.
9. Export produces genuine SVG paths, not an embedded raster.
10. A rig can be saved, reloaded, and reproduces the same pose.
11. A separate web page loads the rig and changes pin positions through the documented API.
12. No-op, reset, holes, fill rules, disconnected subpaths, and unsupported-feature warnings are covered by tests.
13. The security checks and performance measurements are documented.
14. Installation, development, testing, and usage instructions are complete.
15. The technical approach, limitations, and future improvements are documented.

---

## 16. Delivery approach and gate

Implementation will follow the global delegation policy: bounded tasks are handed to worker/utility/reviewer roles, while architecture, ambiguity resolution, integration, and final validation remain with the orchestrator. No commits will be created unless requested.

This plan stops at the implementation gate. The next step after approval is to turn the approved milestones into a fresh-context task backlog, not to implement directly from this document.
