# Technical approach

This document describes how `big_rig` actually works, the conventions it relies on, what was
measured, and where the implementation stops. It is grounded in the code and the M2/M3/M4
review artifacts plus the feature-003/004 measurements. Numbers are environment-specific rather
than performance guarantees; the feature-003 figures were measured on an Apple M1 Pro running
macOS (Darwin 27.0.0) with Node 24.18.0, npm 11.16.0, and Chromium from Playwright 1.64.1.

Related documents: [README](../README.md) · [Project format](rig-format.md) ·
[UI guidelines](ui-guidelines.md) · [Fixture guide](../fixtures/README.md) ·
[Simple animation](../apps/simple-animation/README.md).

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
  → cage mode: outer silhouette (default) or legacy ink with holes
  → constrained Delaunay triangulation (holes only in ink mode)
  → deterministic grid Steiner refinement at the per-mode target edge
  → mesh validation
  → pin insertion (rest mesh splits)
  → ARAP solve (prepared whole-layer global by default, opt-in local region) from immutable rest geometry
  → barycentric deformation field
  → adaptive Bézier reconstruction in root space
  → structure-preserving SVG export
```

The editor adds a browser-side DOMPurify pass before mounting each layer's sanitized source; the
core pipeline itself is framework-independent and deterministic. A v3 project stores the artboard,
the ordered layers, each layer's canonical embedded source, mesh, pins, solver settings, groups,
and poses so a later load reuses every stored mesh verbatim instead of regenerating it.

## Projects and layers

A `RigProject` is one artboard plus an ordered list of independent `RigSession`s. Layer order is
bottom→top and is both the render order and the export order. Each layer owns its own source,
mesh, pins, groups, poses, and solver options; there is no shared/cross-layer mesh and no scene
solve. Placement (`x`, `y`, uniform `scale`) lives outside the sessions: pins, mesh vertices, and
exported paths remain in layer-local source-SVG units, and the editor/export apply the placement
transform in the DOM/XML layer only. This preserves the engine's one-coordinate-space-per-artwork
invariant.

New layers are contain-fitted into the artboard with
`s = min(1, min(aw/vw, ah/vh))`, centered, accounting for a non-zero source viewBox origin:
`x = ax + (aw - vw*s)/2 - vx*s`, `y = ay + (ah - vh*s)/2 - vy*s`. The first layer uses
`{x:0,y:0,scale:1}`, so the artboard equals its working viewBox. Editing scale later does not
re-center the layer. The artboard is a project property and is not recomputed when layers change.

## Project export mapping

`exportProjectSVG` writes one root `<svg>` and one
`<g data-layer-id data-layer-name transform="translate(x y) scale(s)">` per visible layer. Inside
each group is the layer's single-layer `exportSvg` result as a nested
`<svg x="vx" y="vy" width="vw" height="vh" viewBox="vx vy vw vh" overflow="visible">`. The nested
viewBox comes from the exported layer root, so a pose-driven viewBox expansion moves with it and
layer-local coordinates map 1:1 into artboard space. The root viewBox starts at the project
artboard and grows to the union of every exported layer's placed viewBox and its actual placed
painted content — paths, shapes, and images, with stroke width included — so artwork drawn outside
a layer's viewBox is never cropped. `<text>` and `<use>` are not measured directly; their content is
covered only by the layer viewBox union (opacity, filters, markers, and clip/mask effects are also
not measured). Hidden layers are omitted by default. The
editor preview uses the same placement-group plus nested-SVG nesting, which is why export is
WYSIWYG.

## Remote control

The editor talks to a local bridge over HTTP and SSE. The bridge process owns the queue and ack
correlation; the editor owns command semantics. `POST /commands` carries a batch with an optional
`wait` and `converge` flag; the bridge assigns a monotonic `seq`, forwards one `commands` SSE frame
to every connected editor, and allows at most one in-flight batch. The editor executes the commands,
solves/paints the affected layers, then `POST /ack` with `{seq, ok, results, state}`. `wait:true`
holds the HTTP response until that ack; `wait:false` returns `202` immediately but the batch still
runs. Timeouts return `504`, disconnects fail in-flight `wait:true` requests with `503`, and later
batches remain FIFO.

Remote commands are motion-only: `translate` moves by a delta from current positions, `setOffset`
uses `rest + offset` (idempotent), `reset` returns a layer to rest, and `selectLayer` changes the
batch target. Fixed pins are skipped; unknown layer/pin/group names are reported in per-command
results without aborting other commands. Each affected layer receives one `setPins`/`resetPose`
and one solve, and all affected layers are committed in a single editor state update. The default
is one warm-started interactive ARAP step per batch; `converge:true` requests the full convergence
solve. Remote edits never create history and never set the project dirty flag.

## Coordinate and transform conventions

- **All persisted layer coordinates are source-SVG viewBox user units, `y` down.** Screen pixels,
  zoom, pan, selection, hidden-UI state, and other editor state are never serialized into a
  project or geometry; placement is stored separately per layer.
- **Path-local → root user space.** Each parsed path record carries a `ctm` that accumulates
  element and ancestor `transform` attributes plus nested `<svg>` viewBox mapping. It maps the
  raw `d` coordinates to root viewBox user space. A root viewBox→viewport transform and a root
  `transform` attribute are deliberately not applied.
- **Deform in root space, then inverse-map.** Solvers and the field operate in root viewBox
  space. Reconstruction maps each segment to root space, transforms it, error-checks it, then
  inverse-maps the result into the path's local space so the element's own transform and
  subpath structure remain intact.
- **Mesh and pins share the layer-local root space.** A pin is inserted into that layer's rest
  mesh at the inverse-mapped click position; a pin added while posed inverse-maps through the
  deformation field so the visible pose does not jump.
- **Missing viewBox.** If the root has no usable viewBox, the editor derives a working space
  from numeric width/height, or else from filled path bounds plus 1% padding. The canonical
  source is not rewritten; the derived choice is recorded and warned about, and the working
  viewBox is what a saved layer records.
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
  approximate Euclidean offset. The resolved default is scale-aware (see
  [Scale-aware mesh defaults](#scale-aware-mesh-defaults)); on the reference fixture it resolves
  to **0.5 viewBox units** (12.538 px). `0` is a no-op.
- The raster is only a temporary analysis artifact. It is never embedded in an export and is
  not a fallback rendering path.

On the fixture at defaults, raw ink coverage is 10.73% with 42 eight-connected components at
2048 px; its resolved 0.5-unit dilation raises coverage to 20.21% and joins them into **one**
dominant component. (Connectivity counts are resolution-sensitive; the investigation's 1120 px analysis
reported 168 components.)

### 3. Contours, simplification, and cage modes

- `extractContours` is a deterministic marching-squares level set at 0.5 with logical background
  padding so every loop closes. Diagonal ink corners are split into two segments: ink is
  treated as 4-connected and background as 8-connected, so loops never pinch or self-cross.
- Outer loops are clockwise (positive shoelace area in y-down space); holes are counter-clockwise.
- RDP simplification uses the resolved simplify tolerance (scale-aware, with an absolute floor of
  **0.08 units**; see [Scale-aware mesh defaults](#scale-aware-mesh-defaults)). If simplification would drop
  below three points, flip orientation, or self-intersect, the original loop is kept. Sliver
  holes thinner than the tolerance can therefore stay dense.
- Nesting depth sampled just outside each loop decides outer vs hole; each filtered hole is
  attached to the smallest containing outer. Holes below the default **0.02 units²** are
  removed in `'ink'` mode only.

`MeshOptions.cage` selects the cage:

- **`'outer'` (default)** keeps each simplified outer loop, discards hole loops, and triangulates
  with `holes: []`. The cage deliberately spans holes and gaps; each outer group becomes one
  component in the single `MeshData`. `minHoleArea` is not consulted.
- **`'ink'` (legacy)** keeps the previous hole-aware behaviour: filtered holes are attached to
  their containing outer and become constraint edges. Its output is unchanged by the scale-aware
  defaults on the reference fixture and remains the regression reference.
- Dilation and simplify are shared by both modes; only the target-edge floor differs. The
  absolute floors are **0.5** units dilation, **0.08** units simplify, and **3.0** units density
  for `'outer'` / **1.0** for `'ink'`. Fresh imports derive the actual values from the document
  scale (see below); an explicit caller value always wins. The editor's Cage control is an
  explicit caller: it re-applies the new mode's floor (`outer` 3.0 / `ink` 1.0) in the same
  rebuild, so a custom density is discarded when the cage is switched.

Fixture contour evidence is unchanged: **41 contours = 1 outer + 40 holes**, of which **27
holes** survive `minHoleArea`; contour points **16,823 → 719** after simplification (dominant
outer 9,710 → 257). In outer mode those holes are deliberately not subtracted.

#### Scale-aware mesh defaults

Fresh `generateMesh`, `createSession`, and `createSessionFromParsed` calls that generate a mesh
resolve the omitted density fields from the document's viewBox scale and raster pixel size
instead of using fixed absolute units everywhere. The resolver
(`resolveMeshOptionsForDocument`) computes, after resolving `rasterResolution` (caller value,
else 2048, clamped by the 4096 cap):

```text
pixel      = max(viewBox.width, viewBox.height) / rasterResolution
shortSide  = min(viewBox.width, viewBox.height)
dilation          = max(0.5,  6 × pixel)                          round to 3 decimals
simplifyTolerance = max(0.08, 2 × pixel)                          round to 3 decimals
targetEdgeLength  = max(3.0 outer | 1.0 ink, shortSide / 60)      round to 3 decimals
```

- Explicit caller values for `dilation`, `simplifyTolerance`, and `targetEdgeLength` always win:
  they are never rounded and never coarsened. `DEFAULT_MESH_OPTIONS` and the pure absolute
  `resolveMeshOptions` resolver keep the floor values `0.5 / 0.08 / 3.0` (and `1.0` for `ink`).
- Bounds fallback: a valid root `viewBox` is used first, then finite positive root `width` and
  `height`, then the absolute floors. Path-extent bounds are deliberately not estimated during
  option resolution, so a document with neither a usable viewBox nor numeric size gets the
  floors.
- The vertex guard applies only to calls with at least one auto-derived density field: if the
  final mesh exceeds a **12,000-vertex budget**, only the auto fields are coarsened (target edge
  ×1.5, dilation ×1.25, simplify ×1.25) and the mesh is regenerated, for the initial generation
  plus at most **three** regenerations. A coarsened result carries exactly one
  `mesh-auto-coarsened` warning with the final values and whether the budget was met; the same
  warning reports when the budget is still exceeded after three retries. The solver error
  `linear-system-too-large` remains authoritative: the guard is a conservative gross net, not a
  feasibility proof.
- Calibration is **import-only**. `rebuildMesh`, loaded projects, and prebuilt meshes pass concrete
  options and never re-derive or re-guard. Changing Raster after import does not re-derive
  dilation/simplify; the import-time concrete values persist. The existing Cage switch still
  resets Target edge to the new mode's floor (`outer` 3.0 / `ink` 1.0).

Resolved fixture values and measured output:

- `ink-gesture.svg` resolves to `0.5 / 0.08 / 3.0` and `1.0` target edge for the ink cage; output
  stays **357 vertices / 455 triangles** (outer) and **1,371 / 2,142** (ink).
- `sketch.svg` resolves to `0.5 / 0.081 / 3.0`: `2 × 82.967… / 2048 = 0.08102…`, so its auto
  simplify is `0.081`, not the `0.08` floor. Its meshes stay valid and deterministic, but their
  counts are diagnostics rather than a byte-identity gate.
- `fixtures/big_test.svg` (2427 × 3501) resolves to `10.257 / 3.419 / 40.45` at the default
  2048 px raster.
- The shared synthetic 2427 × 3501 probe (four rectangles, same geometry as the bench and test
  document) measured **3,112 vertices / 6,184 triangles / 4 components**, valid, no warnings,
  and `prepareArap` succeeds with two pins.
- Fixture meshes must stay valid and deterministic for identical inputs, but their hashes and
  counts are diagnostics, not an acceptance gate.

### 4. Triangulation and refinement

- The adapter uses **`poly2tri` 1.5.0** for constrained Delaunay triangulation with holes and
  Steiner points. It cleans duplicate/collinear loop points, normalizes orientation, rejects
  self-touching loops, and hides all library types. `delaunator` + `@kninnug/constrainautor`
  was retained as a documented alternative but was not needed; `poly2tri` succeeded on the
  fixture on the first attempt.
- Interior points are placed on a deterministic grid at the resolved `targetEdgeLength`, kept a
  margin from constraints, and capped by safety limits. This is grid refinement, not full
  Ruppert refinement.
- Triangle winding is normalized; duplicate vertices/triangles and degenerate triangles are
  cleaned; the mesh is validated for finite vertices, in-range distinct indices, and positive
  orientation.
- If refinement fails for a component, generation retries without Steiner points and emits
  `mesh-refinement-fallback`; if triangulation still fails, that component is skipped with a
  warning rather than emitting invalid geometry.

Fixture mesh at the new defaults: the outer cage produces **357 vertices / 455 triangles / 1
component** with no warnings and no hole constraints. Median edge `2.884`, p90 `4.243`, max
`9.508`; minimum angle `4.37°`, with **2 triangles below 5°**. Generation measured **~93 ms
mean** (five samples, 91–97 ms; the benchmark reported ~99 ms mean). The legacy ink cage still
produces **1,371 vertices / 2,142 triangles / 1 component**, no warnings, median edge `1.000`,
p90 `1.475`, max `9.508`, minimum angle `0.50°`, and **173 triangles below 5°**; its vertices
and triangles hash to `3932f5f9dd5bea2e5e8b9a72d6f352ecafa8dd154e2639f63851318a4fa67a24`
(unchanged).

### 5. Determinism

- No random IDs, unordered iteration, or nondeterministic triangulation is used.
- `MESH_GENERATOR_VERSION` is **2** because the default output changed; the rig format version
  is unchanged. The legacy ink path still produces the pre-change hash above; fixture hashes and
  counts are diagnostics, not an acceptance gate.
- Repeated generation on identical input produced byte-identical output in the task-06,
  task-21, and feature-003 checks.
- Grid/CSR construction, contour ordering, and triangle ordering are deterministic.
- Serialization is deterministic for identical state plus a fixed `meta.createdAt`; otherwise
  only `createdAt` changes.
- Rigs store the generator name, version, and options as provenance, but the stored mesh is
  authoritative: loading **never regenerates** it.

## Solvers and the deformation field

### ARAP solver

ARAP is the only deformation solver. A prepared ARAP session precomputes the edge list,
degrees, component freezing, reduced Laplacian, Cholesky factor, and free-index map for one
mesh/pin set. That cached object is built lazily on the first drag frame or commit after an
invalidation and then reused across position-only pin moves; mesh, pin-set, and solver-option
changes invalidate it. A drag frame runs **one warm-started local/global iteration**.
Pointer-up does not pretend to converge in one frame: the local/global iteration approaches its
fixed point at roughly 0.95 per step and needs dozens of steps even for a small drag, so a
normal non-interactive `session.solve()` **with a valid warm start** continues the preview by
the deliberately small `SOLVE_COMMIT_CONTINUATION_STEPS = 2` budget and returns that pose. It
reports the honest `iterations`/`converged` values but suppresses `arap-not-converged`, because
this is an intentional bounded continuation rather than a failed full solve. The warm-start pose
is just `x, y` per vertex, so it survives pin-set and solver-option changes (the prepared system
is rebuilt, but the starting pose is still valid); only a mesh change, reset, or a restore whose
mesh differs discards it. A commit **with no continuation source** (fresh load, reset, or a mesh
change) runs the full convergence solve cold from rest, exactly as before the continuation
optimisation. Repeating `solve()` with no pin change returns the cached field and moves nothing.
Full convergence is an explicit, separate operation: `session.solve({ converge: true })` runs
`solveArap` to the configured tolerance, starting from the current pose when one exists and warns
if it misses. `SolveInput` also accepts a per-call `maxIterations` override that takes precedence
over `options.maxIterations`.

**Why warm-starting full convergence is safe.** Earlier the explicit full solve started cold from
rest because a warm start was treated as an approximation. Convergence is now genuine: every
full solve runs until the maximum free-vertex coordinate change is within
`tolerance × rest-mesh bbox diagonal` (or the iteration cap, which warns). Starting from the
current pose therefore reaches the same convergence target; it only takes fewer passes, which is
why a strength edit or undo/redo after a converged pose no longer pays the full cold cost.
Because the stopping rule bounds per-pass movement rather than the distance to the fixed point,
two different starting poses can stop at slightly different points even though both report
`converged: true`: on the ink fixture a warm-started post-strength-edit solve differed from a
cold-from-rest solve of the same edit by **0.056 units max** (effective tolerance **0.0095**).
Determinism is unaffected: a fixed edit sequence with fixed starting poses produces identical
geometry. A bare `arapSolver.solve({ ... })` with no `previous` remains cold from rest, so the
committed fixture generator is unchanged. ARAP is locally rigid and shape-aware. Its defaults are the whole-layer
global solve (Photopea-style): no region freeze and no band. The opt-in `influence: 'local'`
mode resolves an `influenceRadius` from the rest-mesh cage density (or the persisted option),
freezes vertices outside the posed pins' regions at rest, and ramps a soft-to-rest band at the
region edge. Feature 004 introduced that local mode; it remains available as the explicit
locality trade-off. There is no solver-selection field in the rig format, the session, the
editor, or the runtime, and nothing substitutes a second deformation model.

The solver options are
`{ maxIterations?, tolerance?, weights?, influenceRadius?, influence? }` with defaults
`{ maxIterations: 400, tolerance: 1e-4, weights: 'uniform', influenceRadius: 'auto', influence:
'layer' }`; ARAP implements the `Solver` contract:

- uniform edge weights over unique mesh edges, stored as a deterministic CSR graph Laplacian;
- local step: per-triangle optimal proper rotation from cyclic rest/current edge vectors;
- global step: one-time sparse Cholesky factorization of the constant reduced matrix, with a
  documented band-memory budget (`SPARSE_CHOLESKY_MAX_BAND_VALUES = 4_194_304`). The direct
  solve is the only linear solver: there is no iterative or dense fallback. If a factor would
  exceed the budget, `prepareArap` throws `SolveError` (`linear-system-too-large`) and the
  actionable remedy is to rebuild the mesh at a coarser Target edge length (or lower the mesh
  density); a non-positive pivot throws `SolveError` (`linear-system-not-positive-definite`).
  A deterministic probe solve/residual validates the factor once in `prepareArap` and throws if
  it fails, so a mapping bug cannot silently claim convergence;
- hard pins (`strength = 1`) are eliminated from the reduced system; soft pins add a diagonal
  penalty;
- components with no constraints are frozen at rest so the reduced matrix stays SPD;
- an explicit full-convergence solve starts from the current pose when a valid warm start
  exists (or the immutable rest mesh otherwise), with the default iteration cap **400** and
  relative tolerance **1e-4**; a per-call `maxIterations` overrides that cap for one call. There
  is exactly one convergence criterion for every
  influence mode: `effective bound = options.tolerance × rest-mesh bbox diagonal` (about
  **0.0095 viewBox units** on the fixture). The local/global iteration shrinks the maximum
  coordinate change by roughly 5–7% per pass, so an absolute `1e-6` target is unreachable even
  in hundreds of passes; the relative target is reachable and `converged: true` means it was
  actually met. Measured default pass counts are **81** on the folded three-pin review pose,
  **322** on the committed ink-cage rig pose, and **52** for a 2-unit drag. A region-inactive
  solve, an effectively-global huge radius, and a region that freezes vertices all use the same
  relative bound; an explicitly persisted `maxIterations`/`tolerance` still wins.

**Region and band (feature 004 phase 2).** The region is the union of balls of radius `R`
around the **rest** position of every *posed* pin (`strength > 0`, not fixed, position ≠ rest).
The auto radius is `4 × mesh.generator.options.targetEdgeLength` (`INFLUENCE_RADIUS_EDGE_MULTIPLIER
= 4`), giving **12 units** on the 3.0-unit outer cage and **4 units** on the legacy 1.0-unit ink
cage; a persisted explicit value wins. The outer **35%** of the radius is a smoothstep band
(`INFLUENCE_FALLOFF_BAND_RATIO = 0.35`; inner radius 7.8 units at R = 12) with a soft-to-rest
constraint that reaches the full rest target at the outer edge. Vertices beyond `R` are hard
Dirichlet constraints at rest. Region membership depends only on pin rest positions and
posed-ness, so position-only drags reuse the prepared system; changing posed-ness rebuilds it
once. Measured on the fixture outer cage (357 vertices / 455 triangles, environment below):

| Region measurement | Result |
| --- | --- |
| Resolved radius / band inner (outer / ink cage) | **12 / 7.8 units** and **4 / 2.6 units** |
| One-pin 20-unit drag: free / band / frozen | **41 / 5 / 311** vertices |
| Three-pin review pose: free / band / frozen | **71 / 33 / 256** vertices (360-vertex posed mesh) |
| Iteration budget | **400** local/global iterations maximum; relative tolerance **1e-4** (effective **0.0095** on the fixture), same for layer and local influence |
| ARAP far field (>40 units), one-pin 20-unit drag | local mode: **46.62% → 0.00%** mean displacement, all 208 far vertices bitwise at rest; whole-layer mode: **9.324 units mean = 46.62%** of the drag |
| ARAP far field (>40 units), three-pin review pose | local mode: **0.0000 units** over 21 far vertices; whole-layer mode: **1.7196 units mean / 1.7834 units max** |
| ARAP near field (<5 units), same one-pin drag | **104.19% → 90.97%** mean displacement |
| Max band-boundary edge displacement jump | **4.6807 units** (documented bound **6**; no crease spike above twice the widest edge) |
| Inversions on the aggressive review pose | **8 of 10** sampled full-solve fractions (`0.1 … 1.0`) contain finite inverted triangles, kept and warned (historical M2 measurement) |

The opt-in local mode concentrates strain at the region edge: on the outer fixture a single-pin
drag near **4.5 units** can fold one triangle (reported as `arap-inverted-triangles`), while **3.4 units** stays
fold-free. The dedicated editor folding test still covers the warning path; non-folding routing
and save/reload tests use the smaller distance. This is a documented consequence of local
radius, not a reason to swap solvers.

**Influence modes: whole layer versus local radius.** `solver.options.influence` is additive and
optional: `'layer'` (the default) returns an inactive region (radius recorded for diagnostics
only, `active: false`, zero free/band/frozen counts) and prepares exactly the pre-region global
ARAP system; the opt-in `'local'` mode applies the radius/band/freeze described above. Layer
mode therefore produces bitwise the same positions as an explicit huge `influenceRadius` that
freezes no vertex, and it uses the same scale-relative convergence tolerance as local mode. Both modes share the same pins, mesh, prepared-cache invalidation, and full/interactive
solve routing; the mode is part of the prepared region fingerprint, so changing it without a
re-prepare is rejected.

The modes exist because the two failure shapes are different. Local radius removes far-field
motion (0 on the fixture) but hard-freezes most of the mesh; on a 214-path sketch the review
showed all but ~20–40 vertices frozen and spikes at the region boundary. Photopea instead warps
the whole layer mesh globally, so its poses stay smooth and internally consistent but distant
marks move with the drag. Whole layer is therefore the default, while local radius is the
opt-in locality mode. On the fixture one-pin 20-unit drag the >40-unit far field moves **9.324
units mean (46.62% of the drag)** across 208 vertices in whole-layer mode, and the three-pin
review pose moves **1.7196 units mean / 1.7834 max** across 21 far vertices. The local mode
keeps those same fields at **exactly 0**. The trade-off is deliberate: rigid global consistency
by default versus opt-in locality, with the user choosing the influence mode in Document →
Solver advanced.

Prepared-session routing in the editor:

- only a **pin-pose drag** transaction calls `session.solve({ interactive: true })`: one prepared
  step from the previous solved positions, and no per-frame warning accumulation. Every step
  back-substitutes the Cholesky factor cached in `prepareArap`; there is no per-step tolerance
  or iterative fallback to configure;
- a **strength-slider edit** changes the solver input (pin strengths), so it invalidates the
  prepared system and re-solves non-interactively instead of taking the one-step pose-drag path;
  the warm-start pose is retained and makes that full solve cheap because convergence is real;
- pointer-up after a live drag runs the bounded non-interactive commit
  (`SOLVE_COMMIT_CONTINUATION_STEPS = 2`) from the warm start; repeated `solve()` with no change
  returns the cached field. Import/load, reset, and mesh changes have no warm start, so they run
  the full convergence solve from rest; a history restore keeps it when the restored mesh matches.
  Export is WYSIWYG: it serializes the current field and does not replace the visible pose or
  warnings. A caller that wants a refined pose calls `session.solve({ converge: true })` first;
- an interactive request with no posed pin is served by the rest solve, so for example an
  interactive solve immediately after reset is the exact identity fast path;
- position-only pin moves reuse the prepared system and cached rest-field grid; pin-set, mesh,
  and solver-option changes drop it;
- the prepared object and warm-start positions are never serialized; `restore()` clears the
  prepared object and discards the warm start only when the restored mesh differs.

Finite inverted ARAP results are kept and warned. The solve returns the finite ARAP result with
its `arap-inverted-triangles` warning and a `converged` flag; there is no substitution policy and
no second solver to switch to. Output that is **not** finite never reaches the field: the ARAP
solve paths call the finite guard and throw a typed `SolveError` (`code: 'non-finite-solve'`) out
of `RigSession.solve()`, which the editor already renders as a status/error message instead of a
NaN pose. The committed example pose demonstrates the finite case: it folds, and the reported
`arap-inverted-triangles` warning (5 inverted triangles) is the intended result; the default
solve still reaches `converged: true`. Interactive drag frames do not accumulate warnings, and
each non-interactive solve refreshes the ARAP warnings instead of duplicating them. The
aggressive three-pin M2 review pose now converges at the default relative tolerance (81 passes,
`converged: true`, no inverted triangles in the measured run); finite inversions remain possible
on other poses and are kept with the warning. (Environment-specific measurements: Apple M1 Pro,
macOS Darwin 27.0.0, Node 24.18.0, Chromium from Playwright 1.64.1.)

### Pin constraints

Pins store:

| Field | Meaning |
| --- | --- |
| `id` | Stable deterministic ID (`pin-1`, `pin-2`, …) unless loaded from a rig; the persistent solver/mesh/pose reference. |
| `name` | Unique, trimmed, non-empty, exact/case-sensitive programmatic address. |
| `rest` | Immutable reference position in viewBox units. |
| `position` | Current target position. |
| `fixed` | Constrained to `rest`; cannot be dragged. |
| `strength` | Soft-constraint weight `0–1`; `1` is a hard constraint. |
| `meshVertex` | Index into the rest mesh `vertices` array. |

Pin names are addresses for runtime and editor code, not solver input. ARAP consumes a pin's
`position`, `fixed`, `strength`, and `meshVertex`; internal IDs remain the reference used by
poses, mesh vertex insertion, history, and editor selectors. Named groups are
presentation/runtime metadata and are never sent to ARAP. `translateGroup` is ordinary
rest-relative pin movement (`rest + (dx, dy)`) for every movable member through the bulk
`setPins` path, so prepared-system and warm-start invalidation is identical to `setPins`; fixed
members are skipped. Names and groups do not change solver semantics.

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
  ascending triangle-index order. The grid targets roughly one cell per triangle and is cached
  per rest-mesh revision, so interactive solves do not rebuild it. Measured on the fixture
  (environment-specific: Apple M1 Pro, macOS Darwin 27.0.0, Node 24.18.0, Chromium from
  Playwright 1.64.1), the 455-triangle outer cage produces an **18 × 26 grid (468 cells, cell
  edge 3.028 units)** and the legacy 2,142-triangle ink cage produces **38 × 57 (2,166 cells,
  cell edge 1.396 units)**.
- Point location uses barycentric `POINT_LOCATION_BARYCENTRIC_EPSILON = 1e-12`; a point may sit
  a hair outside an edge and still be located. Shared edges/vertices resolve to the first
  containing triangle in ascending index order and produce identical interpolated points.
- Forward mapping interpolates posed triangle vertices with rest barycentrics.
- Inverse mapping (used by posed pin insertion) builds a lazily-created grid over the deformed
  triangles and maps current barycentrics back onto the rest triangle; posed points outside the
  deformed mesh return `null` (no extrapolation).
- The field is invalidated by any pin or mesh edit and always re-solves from the immutable rest
  mesh. Deformed coordinates are never fed back as a new rest state.

Outside the mesh, the forward mapping is nearest-point only: the closest surface point of the
closest rest triangle, mapped with clamped edge barycentrics. It is continuous but
piecewise-linear (folds at the boundary), and there is no outside option. Inverse mapping never
extrapolates, so a posed click outside the deformed mesh still rejects pin insertion
(`pin-outside-posed-mesh`).

Round-trip inverse/forward checks over 127 interior fixture probes measured max error
`6.1e-14` (ARAP pose). Batched 4,000 interior transforms took 4.2 ms and matched repeated scalar
calls exactly.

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

Measured on the M2 review pose with the current defaults (outer cage; 8 paths / 112 subpaths;
the aggressive pose keeps the folded ARAP result and surfaces `arap-inverted-triangles`):

- source vs export was **630 → 984 drawing segments (1.56×)**;
- the drag-tolerance `0.05` preview is included in the **~5.50 ms** drag-frame bench;
- final preview geometry and export were pixel-identical in the M3 visual test
  (**0 / 336,000 pixels**); drag-tolerance preview differed by **29 / 336,000 pixels
  (0.0086%)**;
- dense source-sample error stayed **≤ 0.0088 root units** in the earlier task-15 measurement;
  treat absolute segment counts as implementation-dependent, not the growth direction.

The editor intentionally uses `curveTolerance: 0.05` while dragging and flushes `0.01` on
pointer-up and at the end of a strength edit. Final preview and export use the same
reconstruction, so they agree.

## Stop-motion animation (session-only)

The editor keeps a timeline in its own animation slice: an ordered list of frames, each holding a
whole-scene pose (`layer id → pin id → [x, y]` in layer-local viewBox units), plus the active
index, a 1–60 fps rate, and a playing flag. None of it is part of `big-rig` v3, a save, an import,
or undo history; reloading clears it.

**Frame apply is deterministic.** Selecting a frame captures the outgoing frame's current pose,
then calls `setFramePose` for the target: `session.resetPose()` followed by
`session.setPins(pose[layerId] ?? {})` on every layer, and finally
`session.solve({ converge: true })`. Resetting first makes the result depend only on the captured
pin coordinates, not on the pose left behind by a drag; the full convergence solve reproduces the
same geometry on replay and export. Solved renders are cached per frame/layer, keyed by the frame
pose object and `rig.revision`; a cache hit adopts the solved field via
`session.adoptDeformationField()` without re-running ARAP. The cache invalidates on rig revision
changes (pin edits, solver/mesh changes, undo/redo), frame pose capture changes, project load, and
frame deletion. Playback uses the same path on an interval, without pushing history or bumping
`rig.revision`, and it skips a tick while a layer is unready. Unchanged outgoing frames keep the
existing frame list reference, so ordinary ticks no longer rewrite `animation.frames`. When the
session-only **Loop** setting is enabled, playback optionally wraps from the last frame to frame 0
over that same frame-apply path instead of stopping.

**Onion skin.** The ghost is the previous frame's pose, reusing that frame's cached per-layer render
instead of running a separate solve. On a cache miss it is computed offline under a
`snapshot()`/`restore()` with the live field re-adopted afterwards, then cached for later frame
applies. The result is a separate, faint, pointer-transparent mount behind the active artwork; it
is recomputed only when the timeline, layer set, or a layer revision changes.

**Frame export.** `buildFrameEntries` snapshots every layer session first, applies each frame pose,
serializes it through the ordinary `exportProjectSVG` WYSIWYG pipeline, and restores every snapshot
in a `finally` so a mid-loop failure cannot leave the editor posed. The editor packs the numbered
SVGs (`frame-001.svg`, …) with `fflate` into one ZIP. Export is synchronous over the rendered scene,
so hidden layers are excluded exactly as in **Export SVG**.

## Export structure preservation

`exportSvg` deep-clones one layer's sanitized document, deforms rendered `<path>` records through the
reconstruction above, inverse-maps with each record's CTM, and sets only `d`. It preserves:

- element order, groups, transforms, and nested `<svg>` (these are transformed SVG `<g>`
  containers, unrelated to rig pin groups);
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

Fixture review-pose export with the current defaults (relative tolerance `1e-4`, 400-pass cap): 12,220 → **32,362
bytes (2.65×)**, 630 → **984 drawing segments (1.56×)**, 8 paths / 112 subpaths before and after,
built-core export median **~5.9 ms** (plan target <300 ms). The local/source raster diff was
**5,130 / 336,000 pixels (1.5268%)**, confined to the posed limbs. The no-op
source-vs-identity-export raster diff was **0 / 336,000 pixels**.

## Render layer (view)

`@big-rig/view` is the browser-side layer between `@big-rig/core` and a host. It stays
single-session: a multi-layer host mounts one view per layer inside that layer's placement
`<g>` and sets the mounted root's `x`/`y`/`width`/`height` from the layer viewBox so local
coordinates map 1:1. The editor and `apps/simple-animation` are the reference hosts.

It exists because
the same glue — sanitize, parse, mount, pair path records with mounted `<path>` elements, apply
a pose, write `d` — had been implemented three times with three DOMPurify profiles and three
different answers to “which paths are artwork” (investigation §3.1–3.2). Core stays DOM-free; the
view package is the only workspace package with DOM libs, DOMPurify, and a mount lifecycle.

The contract is mount once, then patch data. `mountRig` sanitizes through the shared profile
owned by `purifySvgText` (by default), parses and inserts the source root once, and pairs records
with mounted paths through the pure `pairPathIndexes`. `render()` and `paint()` never
re-sanitize, re-parse, or re-mount; they compute `d` strings for artwork and write only changed
`d` attributes. `deformedPathData` is the single selector, built on core
`isInsideNonRenderedContainer`, so hosts and the exporter skip descendants of
`defs`/`clipPath`/`mask`/`filter`/`pattern`/`marker`/`symbol`/`foreignObject` alike. The identity
fast path is free: an identity field yields all `null` from `deformedPathData`, and `paint` or
`showRest` restores the source `d` without solving.

Solve ownership is explicit. A host that owns the solve calls `session.setPins()` +
`session.solve()` + `view.paint(field)`; `render()` is sugar that solves first and defaults to
`mode: 'full'`, which converges with the deterministic `0.01` tolerance. `paint()` never solves.
`render({ mode: 'interactive' })` and plain `paint()` use the mount tolerance (default
`PREVIEW_CURVE_TOLERANCE = 0.05`) unless an explicit tolerance wins. Interactive mode is
warm-started and history-dependent, so it is for live/continuous frames only — never seek,
export, or any frame that must be reproduced. A seek/scrub, paused render, initial render, or
`mode: 'full'` render converges (or resets the warm start), so the pose is a function of time.

`setTransform` writes a display-only transform on the mounted root (preserving any source root
transform); it never mutates the session, solves, or reaches `exportSVG()`. The editor adopts only
the pure policy pieces (`purifySvgText`, `deformedPathData`, and the shared preview tolerance)
and keeps its nested mount, working viewBox, `pathOrdinals`, and React paint (D4). The runtime
example and animation demo mount once through `mountRig`; the demo uses the bounded
continuation for continuous playback frames and an explicit full solve for initial, paused,
scrubbed, restarted, and clip-selection frames.

Paint benchmarks are pure and DOM-free in `packages/view/bench/paths.bench.ts`. Measured
render-layer numbers belong in `md/features/005_render_api/reviews/performance.md` (task 11) and
are not duplicated here.

## Measured performance

Feature-003/004 figures are from the fixture at the new defaults on **Apple M1 Pro, macOS
(Darwin 27.0.0), Node 24.18.0, npm 11.16.0, Chromium from Playwright 1.64.1**; they are
headless measurements, not a guarantee for other machines or artworks. The final task-05 bench
run is recorded here. The scale-aware (feature-008) bench sample was measured on the same
machine with vitest 5.0.5 and `npm run bench`. The earlier M2/M3 figures are
retained only where they describe historical comparisons. Render-layer paint timings are
measured separately by `packages/view/bench/paths.bench.ts` and recorded in
`md/features/005_render_api/reviews/performance.md` (task 11); the table below remains
core/editor measurements.

| Measurement | Result | Notes |
| --- | --- | --- |
| Outer-cage mesh generation | **~101 ms mean** (95–118 ms, 5 samples); bench ~101 ms | 357 vertices / 455 triangles / 1 component. |
| Large-viewBox synthetic mesh generation (calibrated defaults) | **~88–94 ms mean** (86.5–101.5 ms across three bench runs) | 2427 × 3501 four-rectangle probe resolving `10.257 / 3.419 / 40.45`; 3,112 vertices / 6,184 triangles / 4 components, no `mesh-auto-coarsened`. |
| Ink-cage mesh generation (legacy) | **~109 ms mean** (108–111 ms); bench ~109 ms | 1,371 / 2,142 regression output. |
| Prepared ARAP `prepareArap` (region restricted, incl. factor probe) | **~0.85 ms mean** in the bench (0.75–1.22 ms) | Built once per region/pin-set revision; the unrestricted measurement on the same pose was ~1.56 ms (one run). |
| One warm-started ARAP step (region restricted) | **~0.18 ms mean** in the bench (0.13–0.24 ms) | One local/global iteration with the exact back-substitution. |
| Interactive session solve (step + field) | **~1.17 ms** (one measured interactive frame) | Reuses the prepared system and rest grid. |
| ARAP bounded commit (`SOLVE_COMMIT_CONTINUATION_STEPS = 2`) + field build | **~0.35 ms mean** in the bench (0.28–0.65 ms) | Two warm-started `stepArap` steps on the cached prepared system plus field build; a position-only commit never re-prepares or re-factorizes. `SolveResult.iterations` reports the two steps with the final step's `converged`/inversions/warnings. |
| ARAP full-convergence solve + field build | **~0.7 ms warm mean** in the bench (already-converged pose); **~19 ms cold from rest** for **81 passes** | Explicit `solve({ converge: true })` on the aggressive folded three-pin review pose (outer cage) at the default relative tolerance; warm-started when a current pose exists, cold from rest otherwise. A post-edit warm solve reaches the same tolerance in a handful of passes. |
| Settle: interactive vs full convergence, review pose | **10.5798 → 0.0000 units** after 228 steps | First interactive step vs the explicit full-convergence solve on the region-restricted 3-pin pose; the full solve converges in 228 passes at the default relative tolerance. |
| Example fixture full solve (ink cage, default ARAP) | **~334 ms** per cold solve (322 passes) | Whole-layer ARAP on the 1,377-vertex ink cage for the documented pose; converges in 322 passes, folds 5 triangles, and reports `arap-inverted-triangles`. No solve-time budget is enforced for the example. |
| Drag frame total (one interactive step + 8-path preview) | **~6.30 ms mean** in the bench (5.91–6.71 ms) | Includes solve and the 0.05-tolerance preview; plan target <33 ms: pass. |
| Preview regeneration, 8 paths | **~10.73 ms mean** in the bench at tolerance `0.02` (10.05–11.19 ms) | Drag frames use `0.05` (included in the drag-frame row). |
| Export | **~5.9 ms median** | Plan target <300 ms: pass. |
| 3 pose + solve + reset cycles (default ARAP) | **~10.42 ms mean** in the bench (10.09–10.71 ms) | Includes three bounded commits on the folded review pose; reset remains exact. |
| Reset exactness | **10/10 core, 5/5 browser** (M2 evidence) | Byte-identical `d` strings. |

**Interactive caveat, stated honestly:** the prepared one-step drag path is comfortably inside
the plan's <33 ms target, but it is a warm-start approximation. The max vertex delta falls from
**10.5798** after one step to **0.0000** after the converged 228 warm-started steps on the
region-restricted three-pin fixture pose, so pointer-up is a bounded continuation rather than a
full convergence: on the 20-pointermove acceptance drag (20 × 0.1 units on the 357-vertex cage)
the commit moves the preview by **0.108 coordinate / 0.110 vertex-Euclidean units**, versus
**1.530 / 1.668** if it ran the full convergence solve. The two-step commit policy is unchanged.
Export is WYSIWYG and serializes that visible pose; a caller that wants the explicit full
convergence calls `session.solve({ converge: true })` first. The aggressive pose inverts under
ARAP and the commit keeps that finite folded ARAP result with `arap-inverted-triangles`; a
non-finite result
would instead throw `SolveError` and produce no pose at all. Locality concentrates strain, so a
single-pin centre drag near 4.5 units can fold one triangle on the outer cage; 3.4 units stays
fold-free and is used by the non-folding routing
tests. The full historical M2 evidence, including raw ARAP edge-stretch and area-ratio tables and
the MLS comparison that was current at the time, is in
[M2 review](../md/features/001_initial_implementation/reviews/m2-review.md).

Visual/fidelity caveats are in the
[M3 review](../md/features/001_initial_implementation/reviews/m3-review.md): no-op export is
pixel-identical, final preview/export are pixel-identical, and human/vector-editor inspection
was **not** performed. Persistence evidence is in the
[M4 review](../md/features/001_initial_implementation/reviews/m4-review.md): mesh, pins, pose,
solver settings, field, and export round-trip exactly.

## Technical compromises and limitations

- **Thin bridges and ARAP inversion.** Dilation joins thin/disconnected ink into one component,
  but thin regions can still invert under ARAP. The outer cage has 2 sub-5° triangles on the
  fixture (down from 173 in the ink cage); the committed ink-cage example pose still folds 5
  triangles even after convergence. Finite inversions are kept and surfaced as
  `arap-inverted-triangles`; that committed pose is exactly this case. Non-finite output is not a warning: the
  solve throws `SolveError` (`non-finite-solve`) before any geometry reaches the field, preview,
  or exporter. A pin placed within a few thousandths of a vertex can create a very thin split
  triangle.
- **Bézier growth.** Adaptive reconstruction is bounded by tolerance/depth but still grows
  segments (~1.56×) and output size (~2.65×) on the current-default review pose. Nonlinear or
  larger poses can grow more. Drag previews are looser (`0.05`) until pointer-up.
- **Unsupported content.** Text, images, filters, masks, clip paths, `<use>`, and
  `foreignObject` content are preserved but not deformed; definition/reference paths are not
  deformed either. Users should not expect those features to follow a pose.
- **Transforms and coordinate edge cases.** Group/nested-SVG CTMs are handled and tested, but a
  root-level `transform` or root CSS geometry is not applied to the overlay/artboard. Percentage
  and font-relative lengths are unresolved headlessly. A rig saved from a derived working
  viewBox can remesh differently later because `rebuildMesh` uses the parsed SVG.
- **Outside-mesh mapping.** Nearest-point mapping is continuous but folds at the boundary, and
  it is the only outside-mesh behaviour. Posed clicks outside the deformed mesh are rejected
  (`pin-outside-posed-mesh`) rather than extrapolated.
- **Local strain concentration and radius bluntness (opt-in mode).** Restricting the ARAP domain
  removes the far field but concentrates strain at the region edge: a centre-pin drag near 4.5
  units can fold one triangle on the coarse outer cage (3.4 units does not), and the resolved
  radius is a blunt lever on a 3-unit cage. The smooth 35% band keeps the measured boundary jump
  at 4.6807 units (documented bound 6), but visual crease risk remains on other artworks; the
  radius is explicit in the solver options. On a 214-path sketch with the local radius, only
  ~20–40 vertices remained free and the frozen boundary produced spikes. This mode is now the
  explicit `Local radius` option, not the default.
- **Whole-layer mode is global and is the default.** `influence: 'layer'` removes the freeze/band
  and the spikes, but the far field moves with the pose: measured mean **9.324 units** over 208
  far vertices for a one-pin 20-unit drag and **1.7196 units** over 21 far vertices on the review
  pose (local mode: exactly 0). It is the Photopea-style default; choose `Local radius` for
  locality. It also pays the full-mesh global solve cost instead of the smaller regional system;
  the prepared cache and interactive one-step path are otherwise shared.
- **Relative convergence tolerance and iteration budget.** Every influence mode uses the same
  scale-relative bound, `tolerance × bbox diagonal` (default `1e-4`, ~0.0095 units on the review
  fixture), with a default cap of 400 passes. The iteration shrinks the maximum coordinate change
  by roughly 5–7% per pass, so an absolute tolerance is not a meaningful target; the relative
  target is reachable, and `converged: true` now means it was met. Measured default pass counts:
  81 (three-pin review), 322 (committed ink-cage rig pose), 52 (2-unit drag). A deliberately
  bounded continuation still reports `converged: false` because it performs only two passes.
- **Mesh quality is not proven.** The loader validates schema references, orientation, and
  duplicate/repeated indices, but a hand-edited schema-valid mesh can still solve poorly.
- **Warnings are diagnostics.** Solver/generation warnings are not serialized; the warning list
  after a load starts from load-time warnings plus a post-load solve.
- **Bundle size.** Core + Zod + DOMPurify produce a Vite >500 kB chunk warning; no
  code-splitting optimization is included.
- **No animation timeline.** This is a static pose editor. Named poses are schema-only. The local
  bridge is the external animation interface; the core has no timeline or playback API.
- **Structural layer operations are not undoable.** Import, rename, visibility, placement,
  reorder, and delete clear history; pin, mesh, and solver edits are per-layer undoable.
- **No older-format migration or companion files.** v1/v2 projects are rejected with an
  actionable version error, and every v3 source is embedded.

## Future improvements (unapproved possibilities)

The following are recorded for context only. **None is approved, scheduled, or partially
implemented.**

- **P2 — Texture-warp drag preview (unapproved possibility).** Rasterise once per drag and draw
  the posed triangles; commit the vector refit on release. Would remove refit wobble and the
  drag-tolerance pop, but adds a new rendering subsystem with seam/DPR/alpha edge cases.
- **P3 — Per-pin radius control (unapproved possibility).** The resolved global solve radius is
  implemented without a UI control; a per-pin radius slider or a `strength` definition that does
  not cancel would add schema/UI and is not approved.
- **P4 — Preview/commit tolerance unification (unapproved possibility).** Remove the separate
  preview tolerance or set it to the export tolerance; cheap, but worth revisiting with P2.
- **P5 — Traced-source cleanup (unapproved possibility).** Pre-simplify traced SVGs; lower value
  now that holes no longer constrain the default cage.
- **Adjacent possibilities (unapproved).** Rotation around a pin, worker-based meshing/solving,
  a shape-aware hybrid solver, animation runtime, and human/vector-editor validation.
  These are not part of v1 or feature 003.
- **Deliberately not copied from Photopea.** Ear clipping, one mesh per contour, pin-to-nearest-
  vertex snapping, pin depth ordering, and pin rotation.
