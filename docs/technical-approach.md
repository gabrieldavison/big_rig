# Technical approach

This document describes how `big_rig` actually works, the conventions it relies on, what was
measured, and where the implementation stops. It is grounded in the code and the M2/M3/M4
review artifacts; numbers are copied from those reviews and are environment-specific rather
than performance guarantees.

Related documents: [README](../README.md) · [Rig format](rig-format.md) ·
[UI guidelines](ui-guidelines.md) · [Fixture guide](../fixtures/README.md) ·
[Runtime example](../apps/runtime-example/README.md).

## Pipeline at a glance

```text
SVG text
  → core sanitize (canonical source)
  → parse paths + accumulate CTM
  → per-path flatten
  → scanline rasterize (nonzero / evenodd)
  → distance-transform dilation
  → marching-squares contours
  → RDP simplification + outer/hole classification
  → constrained Delaunay triangulation with holes
  → deterministic grid Steiner refinement
  → mesh validation
  → pin insertion (rest mesh splits)
  → solver (default MLS; ARAP selectable) from immutable rest geometry
  → barycentric deformation field
  → adaptive Bézier reconstruction in root space
  → structure-preserving SVG export
```

The editor adds a browser-side DOMPurify pass before mounting the sanitized source; the core
pipeline itself is framework-independent and deterministic. A rig stores the resulting mesh,
pins, solver settings, and optionally the canonical source so a later load reuses the stored
mesh verbatim instead of regenerating it.

## Coordinate and transform conventions

- **All persisted coordinates are source-SVG viewBox user units, `y` down.** Screen pixels,
  zoom, pan, selection, and other editor state are never serialized into rigs or geometry.
- **Path-local → root user space.** Each parsed path record carries a `ctm` that accumulates
  element and ancestor `transform` attributes plus nested `<svg>` viewBox mapping. It maps the
  raw `d` coordinates to root viewBox user space. A root viewBox→viewport transform and a root
  `transform` attribute are deliberately not applied.
- **Deform in root space, then inverse-map.** Solvers and the field operate in root viewBox
  space. Reconstruction maps each segment to root space, transforms it, error-checks it, then
  inverse-maps the result into the path's local space so the element's own transform and
  subpath structure remain intact.
- **Mesh and pins share the root space.** A pin is inserted into the rest mesh at the
  inverse-mapped click position; a pin added while posed inverse-maps through the deformation
  field so the visible pose does not jump.
- **Missing viewBox.** If the root has no usable viewBox, the editor derives a working space
  from numeric width/height, or else from filled path bounds plus 1% padding. The canonical
  source is not rewritten; the derived choice is recorded and warned about, and the working
  viewBox is what a saved rig records.
- **Affine composition.** Transform functions compose left-to-right as
  `result = result * next`, so the rightmost function applies to a point first; this matches
  Chromium's `getCTM()` behavior as verified during implementation.

Known coordinate edge cases are listed under [Limitations](#technical-compromises-and-limitations).

## Mesh generation

### 1. Flattening

Paths are normalized internally to absolute `M`, `L`, `C`, `Q`, `Z` form. `H`/`V` become `L`,
smooth `S`/`T` commands are expanded, and arcs become one or more cubics (split at ≤90°).
Cubics are flattened deterministically at a tolerance derived from the raster pixel size
(`max(0.002, pixelSize / 20)`; at the fixture's default 2048 px this is `0.002` viewBox units).
Flattening is recomputed for each mesh generation; a closed subpath repeats its first point as
the final polygon point unless the flattened polyline already ends there.

### 2. Rasterization and dilation

- A pure-TypeScript scanline rasterizer fills each flattened path with its own `nonzero` or
  `evenodd` rule and unions the elements. Pixel centres are sampled with half-open edge
  crossings and no anti-aliasing.
- The default raster is **2048 px on the longest side** (cap 4096), so the fixture mask is
  `1404 × 2048` with pixel size `0.039879` units.
- Dilation is a two-pass chamfer distance transform (orthogonal `1`, diagonal `sqrt(2)`), an
  approximate Euclidean offset. The default is **0.5 viewBox units** (12.538 px on the
  fixture); `0` is a no-op.
- The raster is only a temporary analysis artifact. It is never embedded in an export and is
  not a fallback rendering path.

On the fixture at defaults, raw ink coverage is 10.73% with 42 eight-connected components at
2048 px; 0.5-unit dilation raises coverage to 20.21% and joins them into **one** dominant
component. (Connectivity counts are resolution-sensitive; the investigation's 1120 px analysis
reported 168 components.)

### 3. Contours, simplification, and holes

- `extractContours` is a deterministic marching-squares level set at 0.5 with logical background
  padding so every loop closes. Diagonal ink corners are split into two segments: ink is
  treated as 4-connected and background as 8-connected, so loops never pinch or self-cross.
- Outer loops are clockwise (positive shoelace area in y-down space); holes are counter-clockwise.
- RDP simplification uses the default **0.08-unit** tolerance. If simplification would drop
  below three points, flip orientation, or self-intersect, the original loop is kept. Sliver
  holes thinner than the tolerance can therefore stay dense.
- Nesting depth sampled just outside each loop decides outer vs hole; each filtered hole is
  attached to the smallest containing outer. Holes below the default **0.02 units²** are
  removed.

Fixture evidence at defaults: **41 contours = 1 outer + 40 holes**, of which **27 holes**
survive `minHoleArea`; contour points **16,823 → 719** after simplification (dominant outer
9,710 → 257). No contour was eliminated or dropped.

### 4. Triangulation and refinement

- The adapter uses **`poly2tri` 1.5.0** for constrained Delaunay triangulation with holes and
  Steiner points. It cleans duplicate/collinear loop points, normalizes orientation, rejects
  self-touching loops, and hides all library types. `delaunator` + `@kninnug/constrainautor`
  was retained as a documented alternative but was not needed; `poly2tri` succeeded on the
  fixture on the first attempt.
- Interior points are placed on a deterministic grid at roughly the **1.0-unit**
  `targetEdgeLength`, kept a margin from constraints, and capped by safety limits. This is grid
  refinement, not full Ruppert refinement.
- Triangle winding is normalized; duplicate vertices/triangles and degenerate triangles are
  cleaned; the mesh is validated for finite vertices, in-range distinct indices, and positive
  orientation.
- If refinement fails for a component, generation retries without Steiner points and emits
  `mesh-refinement-fallback`; if triangulation still fails, that component is skipped with a
  warning rather than emitting invalid geometry.

Fixture mesh at defaults: **1,371 vertices / 2,142 triangles**, one component, 27 filtered
holes, no warnings. Median edge `1.000`, p90 `1.475`, max `9.508`; minimum angle `0.50°`, with
**173 triangles below 5°** in thin marks. Those boundary slivers are reported rather than
silently removed (removing them would create holes).

### 5. Determinism

- No random IDs, unordered iteration, or nondeterministic triangulation is used.
- Repeated generation on identical input produced byte-identical output in the task-06 and
  task-21 checks.
- Grid/CSR construction, contour ordering, and triangle ordering are deterministic.
- Serialization is deterministic for identical state plus a fixed `meta.createdAt`; otherwise
  only `createdAt` changes.
- Rigs store the generator name, version, and options as provenance, but the stored mesh is
  authoritative: loading **never regenerates** it.

## Solvers and the deformation field

### Default solver: rigid MLS

The M2 review compared ARAP and MLS on a reproducible two-limb pose. The user approved its
recommendation: **the default solver is rigid MLS**, with ARAP retained as a fully selectable
alternative. This is a deliberate contract decision, not an accident of implementation.

Rigid MLS:

- each pin contributes a rigid transform from `rest` to `position`;
- weights are `w_i = strength_i / (||p - rest_i||² + ε²)` with `ε = 1e-6` viewBox units
  (inverse-distance-squared falloff, no configurable radius in v1);
- weighted rest/current centroids and the optimal proper rotation from the weighted covariance
  define each vertex's transform;
- fixed pins use `current = rest`; `strength = 0` pins do not contribute;
- no contributing pins, or every contributing pin at rest, is the exact identity (a byte-exact
  reset fast path).

MLS is a direct O(vertices × pins) map with `iterations: 0`. It is global rather than
shape-aware: distant/disconnected marks move together, and inverse-square weights can be very
localized near a pin. That is the main quality trade-off.

### ARAP (selectable)

2D local/global ARAP remains available through the same `SolverOptions` and `Solver` contract:

- uniform edge weights over unique mesh edges, stored as a deterministic CSR graph Laplacian;
- local step: per-triangle optimal proper rotation from cyclic rest/current edge vectors;
- global step: sparse conjugate gradients (fixed relative tolerance `1e-10`, iteration cap
  1000, no dense fallback);
- hard pins (`strength = 1`) are eliminated from the reduced system; soft pins add a diagonal
  penalty;
- components with no constraints are frozen at rest so the reduced matrix stays SPD;
- default iteration cap **10** and absolute tolerance **1e-6** are kept in the option shape.

ARAP is locally rigid and shape-aware, but on this fixture's thin geometry it is slow and can
invert. With `fallback: 'mls'` and `inversionPolicy: 'fallback'`, a finite inverted ARAP result
is replaced by MLS and emits `solver-fallback-mls`; non-finite results always fall back when
`fallback: 'mls'`. With `inversionPolicy: 'warn'`, the finite ARAP result is returned with its
`arap-inverted-triangles` warning. **MLS never silently falls back to ARAP.**

### Pin constraints

Pins store:

| Field | Meaning |
| --- | --- |
| `id` | Stable deterministic ID (`pin-1`, `pin-2`, …) unless loaded from a rig. |
| `name` | Human-readable label. |
| `rest` | Immutable reference position in viewBox units. |
| `position` | Current target position. |
| `fixed` | Constrained to `rest`; cannot be dragged. |
| `strength` | Soft-constraint weight `0–1`; `1` is a hard constraint. |
| `meshVertex` | Index into the rest mesh `vertices` array. |

Adding a pin locates the containing rest triangle, nearest edge, or existing vertex within an
absolute `1e-6`-unit epsilon. An interior triangle splits into three (`+2` triangles); a shared
edge splits both adjacent triangles (`+2` totals); a boundary edge splits one (`+1`); an
existing vertex is reused. New vertices append so existing indices stay valid. Clicks outside
the mesh are rejected with `pin-outside-mesh` rather than silently extrapolated. Adding a pin
while posed inverse-maps the click to rest and preserves the current mapping.

Deleting a pin removes the constraint; its inserted vertex may remain as an unused Steiner
vertex, which keeps snapshots deterministic.

### Barycentric deformation field

- A deterministic uniform grid over the **rest** triangles stores CSR cell → triangle lists in
  ascending triangle-index order. The fixture grid is **38 × 57 cells** (cell size `1.396`
  units, 6,669 cell→triangle entries).
- Point location uses barycentric `POINT_LOCATION_BARYCENTRIC_EPSILON = 1e-12`; a point may sit
  a hair outside an edge and still be located. Shared edges/vertices resolve to the first
  containing triangle in ascending index order and produce identical interpolated points.
- Forward mapping interpolates posed triangle vertices with rest barycentrics.
- Inverse mapping (used by posed pin insertion) builds a lazily-created grid over the deformed
  triangles and maps current barycentrics back onto the rest triangle; posed points outside the
  deformed mesh return `null` (no extrapolation).
- The field is invalidated by any pin or mesh edit and always re-solves from the immutable rest
  mesh. Deformed coordinates are never fed back as a new rest state.

Outside the mesh, the default is `outside: 'nearest'`: the closest surface point of the closest
rest triangle, mapped with clamped edge barycentrics. It is continuous but piecewise-linear
(folds at the boundary). The alternative `outside: 'mls'` evaluates the same rigid MLS point
transform; it does not meet the boundary interpolation (measured gap **1.96 units** just
outside the fixture mesh) and is documented as an option, not the default.

Round-trip inverse/forward checks over 127 interior fixture probes measured max error
`1.5e-13` (MLS pose) and `6.1e-14` (ARAP pose). Batched 4,000 interior transforms took 4.2 ms
and matched repeated scalar calls exactly.

## Adaptive Bézier reconstruction and identity fast path

Export and the final editor preview share `computeDeformedPathData`:

1. Normalize each source segment (lines, cubics, quadratics, arcs-as-cubics).
2. Map local → root with the path's CTM.
3. Adaptively reconstruct in posed root space: split with de Casteljau, transform candidates,
   and check the error at `t = 0.25/0.5/0.75`. Stop when the error is within
   `curveTolerance` or the max depth is reached.
4. Inverse-map the result to local space and emit compact absolute `M/L/C/Q/Z` data.

Defaults are **precision 3**, **curve tolerance 0.01 root units**, and **max subdivision depth
8**. Options validate precision `0–12` and depth `0–16`. Lines stay `L` when the transformed
midpoint is within tolerance of the chord; otherwise they become cubics. Subpath boundaries and
explicit `Z` survive, and a deformed closing line is reconstructed before `Z` rather than
shortcutting it. The depth cap emits the current candidate rather than producing invalid or
looping geometry; the error may exceed tolerance at the cap.

**Identity fast path:** when every contributing pin is at rest, reconstruction returns the
original path data before option validation or any round-trip. `exportSvg` returns the
sanitized source text exactly. Reset therefore restores the source byte-for-byte; repeated
pose/reset cycles showed no drift (10/10 core, 5/5 browser in the M2 review).

Measured on the M2 review pose (default MLS, fixture 8 paths / 112 subpaths):

- the M3 review counted **630 → 751 drawing segments (1.19×)** for source vs export;
- dense source-sample error stayed **≤ 0.0088 root units** at export tolerance (task-15
  measurement; its own segment counting reported 683 → 751, so treat the absolute segment
  baseline as counting-dependent, not the growth direction);
- drag tolerance `0.05` emitted **650 segments**, 13.4% fewer than the 751 export segments;
- built-core preview for all 8 paths was **3.6 ms median** at `0.01` (2.97 ms at `0.05`).

The editor intentionally uses `curveTolerance: 0.05` while dragging and flushes `0.01` on
pointer-up and at the end of a strength edit. Final preview and export use the same
reconstruction, so they agree.

## Export structure preservation

`exportSvg` deep-clones the sanitized document, deforms rendered `<path>` records through the
reconstruction above, inverse-maps with each record's CTM, and sets only `d`. It preserves:

- element order, groups, transforms, and nested `<svg>`;
- root `viewBox`, `width`, and `height` (preserved when the pose fits; expanded to the
  deformed content bounds when it does not so export never crops a wider/taller pose);
- styles, classes, fill rules, clip rules, filters, masks, and comments;
- unsupported safe content (text, images, filters, masks, clip paths, `<use>`, sanitized
  `foreignObject`) with one `unsupported-content` warning per kind.

Paths inside `defs`, `clipPath`, `mask`, `filter`, `pattern`, `marker`, `symbol`, and
`foreignObject` are preserved but **not deformed**. Every export is validated: the XML parses,
core re-parses it, path/subpath counts match, no script/event handler/external href or new
raster `<image>` is introduced, and path data contains no `NaN`/`Infinity`. Identity returns
the sanitized source exactly.

Fixture review-pose export: 12,220 → 23,859 bytes (1.95×), 630 → 751 drawing segments (1.19×),
8 paths / 112 subpaths before and after, built-core export median **5.63 ms** (plan target
<300 ms). The no-op source-vs-identity-export raster diff was **0 / 336,000 pixels**.

## Measured performance

These figures are from the M2/M3 reviews on the fixture at default mesh settings. They are
headless measurements on the recorded Node/Chromium environment, not a guarantee for other
machines or artworks.

| Measurement | Result | Notes |
| --- | --- | --- |
| Mesh generation | **~110 ms mean**, ~117 ms median (100–147 ms) | Plan target <1 s: pass. |
| Default MLS solve + field + all vertices | **~3.7–4.4 ms mean** (MLS core median ~1.18 ms solve) | Browser default drag solve **~0.7–0.8 ms**. |
| ARAP solve + field + all vertices | **~136.7 ms mean**; core median ~131.5 ms | Explicit ARAP; 10 iterations. |
| Default MLS interactive update (solve + preview) | Well under **33 ms** | ~2–4 ms core; browser status ~0.7 ms + ~1.5 ms. |
| ARAP interactive update | **~133–138 ms** | Misses the 33 ms target by roughly 4×; this drove the default switch to MLS. |
| Preview regeneration, 8 paths | **~1.2–3.6 ms** | Depends on tolerance/reconstruction path. |
| Export | **~5.6 ms median** | Plan target <300 ms: pass. |
| 3 pose + solve + reset cycles (default MLS) | **~3.9 ms mean** | Reset exact, no drift. |
| Reset exactness | **10/10 core, 5/5 browser** | Byte-identical `d` strings. |

**Interactive caveat, stated honestly:** ARAP does **not** meet the plan's <33 ms interactive
target on this fixture at the default mesh and 10-iteration cap. A raw ARAP run at the review
pose (fallback disabled) also produced one inverted triangle and `converged: false`. MLS is
fast and inversion-free and is therefore the default; ARAP remains available for locally rigid
poses or comparison, but it is not the interactive default. The full evidence, including raw
ARAP/MLS edge-stretch and area-ratio tables, is in
[M2 review](../md/features/001_initial_implementation/reviews/m2-review.md).

Visual/fidelity caveats are in the
[M3 review](../md/features/001_initial_implementation/reviews/m3-review.md): no-op export is
pixel-identical, final preview/export are pixel-identical, and human/vector-editor inspection
was **not** performed. Persistence evidence is in the
[M4 review](../md/features/001_initial_implementation/reviews/m4-review.md): mesh, pins, pose,
solver settings, field, and export round-trip exactly.

## Technical compromises and limitations

- **Thin bridges and slivers.** Dilation joins thin/disconnected ink into one component, but
  boundary slivers remain (173 triangles below 5° on the fixture). Thin regions can invert under
  ARAP; MLS avoids inversion but is global. A pin placed within a few thousandths of a vertex
  can create a very thin split triangle (the M2 control pose amplified ARAP distortion).
- **Bézier growth.** Adaptive reconstruction is bounded by tolerance/depth but still grows
  segments (~1.19×) and output size (~1.95×) on the review pose. Nonlinear/larger poses can grow
  more. Drag previews are looser (`0.05`) until pointer-up.
- **Unsupported content.** Text, images, filters, masks, clip paths, `<use>`, and
  `foreignObject` content are preserved but not deformed; definition/reference paths are not
  deformed either. Users should not expect those features to follow a pose.
- **Transforms and coordinate edge cases.** Group/nested-SVG CTMs are handled and tested, but a
  root-level `transform` or root CSS geometry is not applied to the overlay/artboard. Percentage
  and font-relative lengths are unresolved headlessly. A rig saved from a derived working
  viewBox can remesh differently later because `rebuildMesh` uses the parsed SVG.
- **Outside-mesh fallback.** `nearest` is continuous but folds at the boundary; `mls` is
  discontinuous at the boundary (measured ~1.96-unit gap). Posed clicks outside the deformed
  mesh are rejected rather than extrapolated.
- **Global MLS behavior.** No radius/region influence: distant marks move as a group, and
  inverse-square weights can over-localize near a pin. `strength` is the only influence control
  in v1.
- **Mesh quality is not proven.** The loader validates schema references, orientation, and
  duplicate/repeated indices, but a hand-edited schema-valid mesh can still solve poorly.
- **Warnings are diagnostics.** Solver/generation warnings are not serialized; the warning list
  after a load starts from load-time warnings plus a post-load solve.
- **Bundle size.** Core + Zod + DOMPurify produce a Vite >500 kB chunk warning; no
  code-splitting optimization is included.
- **No animation.** This is a static pose editor. Named poses are schema-only in v1.

## Future improvements

- **Radius/region pin influence.** Replace or supplement `strength` with a configurable
  radius/falloff or region control, so MLS can be locally shaped instead of globally weighted.
- **Mesh bridges and regions.** Manual bridges or semantic regions could connect or isolate
  disconnected marks without a uniform global dilation.
- **Rotation around a pin.** Add a rotation handle/constraint (explicitly out of scope for v1).
- **Worker-based meshing/solving.** Mesh generation and ARAP are synchronous and block the main
  thread; moving them behind a worker would improve responsiveness on larger artwork or slower
  machines.
- **Animation runtime.** Timelines, keyframes, and playback are a separate product surface; the
  current core would need a per-frame pose API and an animation-specific runtime.
- **Shape-aware MLS / hybrid solver.** Use ARAP-quality local rigidity with MLS robustness, or
  blend solvers per region.
- **Human and vector-editor validation.** Open exported poses in a vector editor and perform
  live human drag review; these remain unverified (see the M2/M3 gates).
