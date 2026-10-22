# Technical approach

This document describes how `big_rig` actually works, the conventions it relies on, what was
measured, and where the implementation stops. It is grounded in the code and the M2/M3/M4
review artifacts plus the feature-003/004 measurements. Numbers are environment-specific rather
than performance guarantees; the feature-003 figures were measured on an Apple M1 Pro running
macOS (Darwin 27.0.0) with Node 24.18.0, npm 11.16.0, and Chromium from Playwright 1.64.1.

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
  → cage mode: outer silhouette (default) or legacy ink with holes
  → constrained Delaunay triangulation (holes only in ink mode)
  → deterministic grid Steiner refinement at the per-mode target edge
  → mesh validation
  → pin insertion (rest mesh splits)
  → solver (default prepared ARAP whole-layer global solve, opt-in local region, MLS selectable and global) from immutable rest geometry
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

### 3. Contours, simplification, and cage modes

- `extractContours` is a deterministic marching-squares level set at 0.5 with logical background
  padding so every loop closes. Diagonal ink corners are split into two segments: ink is
  treated as 4-connected and background as 8-connected, so loops never pinch or self-cross.
- Outer loops are clockwise (positive shoelace area in y-down space); holes are counter-clockwise.
- RDP simplification uses the default **0.08-unit** tolerance. If simplification would drop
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
  their containing outer and become constraint edges. Its output is byte-identical to the
  pre-feature mesh, which remains the regression gate.
- Dilation stays **0.5 viewBox units** in both modes. The per-mode density is **3.0** units for
  `'outer'` and **1.0** for `'ink'`; an explicit caller value wins. The editor's Cage control is
  an explicit caller: it re-applies the new mode's default (`outer` 3.0 / `ink` 1.0) in the same
  rebuild, so a custom density is discarded when the cage is switched.

Fixture contour evidence is unchanged: **41 contours = 1 outer + 40 holes**, of which **27
holes** survive `minHoleArea`; contour points **16,823 → 719** after simplification (dominant
outer 9,710 → 257). In outer mode those holes are deliberately not subtracted.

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
  is unchanged. The legacy ink path remains byte-identical to the pre-change hash above.
- Repeated generation on identical input produced byte-identical output in the task-06,
  task-21, and feature-003 checks.
- Grid/CSR construction, contour ordering, and triangle ordering are deterministic.
- Serialization is deterministic for identical state plus a fixed `meta.createdAt`; otherwise
  only `createdAt` changes.
- Rigs store the generator name, version, and options as provenance, but the stored mesh is
  authoritative: loading **never regenerates** it.

## Solvers and the deformation field

### Default solver: prepared ARAP

The M2 review originally selected rigid MLS as the default because a full ARAP solve on the
ink cage took roughly **133 ms**, missed the <33 ms interactive target, and could invert on thin
geometry. Feature 003 deliberately reverses that decision: the coarse outer cage reduces the
fixture from 2,142 to 455 triangles, and a prepared ARAP session precomputes the edge list,
degrees, component freezing, reduced Laplacian, and free-index map for one mesh/pin set. That
cached object is built lazily on the first interactive frame after an invalidation and then
reused across position-only pin moves; mesh, pin-set, and solver-option changes invalidate it.
A drag frame runs **one warm-started local/global iteration** instead of a full solve.
Commit/export does not use the session's prepared cache: a non-interactive solve runs `solveArap`,
which prepares its own internal system once per call and then runs the full iteration loop from
the immutable rest mesh. ARAP is locally rigid and shape-aware, so it avoids the global-bend
behaviour that motivated MLS while remaining interactive. ARAP defaults to the whole-layer
global solve (Photopea-style): no region freeze and no band. The opt-in `influence: 'local'`
mode resolves an `influenceRadius` from the rest-mesh cage density (or the persisted option),
freezes vertices outside the posed pins' regions at rest, and ramps a soft-to-rest band at the
region edge. Feature 004 introduced that local mode; it remains available as the explicit
locality trade-off. MLS stays fully selectable, remains the smooth global fallback/selection,
and old rigs keep their stored solver type and load with the whole-layer default.

ARAP uses the same `SolverOptions` and `Solver` contract:

- uniform edge weights over unique mesh edges, stored as a deterministic CSR graph Laplacian;
- local step: per-triangle optimal proper rotation from cyclic rest/current edge vectors;
- global step: sparse conjugate gradients (fixed relative tolerance `1e-10`, iteration cap
  1000, no dense fallback);
- hard pins (`strength = 1`) are eliminated from the reduced system; soft pins add a diagonal
  penalty;
- components with no constraints are frozen at rest so the reduced matrix stays SPD;
- commit/export always solves from the immutable rest mesh with the default iteration cap
  **64** and requested absolute tolerance **1e-6**. When the influence region is active and
  actually freezes vertices (`frozenVertexCount > 0`), the positional convergence bound is
  `max(options.tolerance, 1e-4 × rest-mesh bbox diagonal)` (about **0.0095 units** on the review
  fixture). The floor is a deliberate, scale-aware practical tolerance: the local/global
  iteration with a frozen boundary converges slowly (measured ~193–260 iterations to reach a
  strict `1e-6` even for 0.5–3-unit drags), so normal drags settle visually well before that. A
  region-inactive (global) solve keeps the requested tolerance exactly, and so does an
  effectively-global huge radius that freezes no vertices; an explicitly persisted
  `maxIterations`/`tolerance` still wins.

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
| Iteration budget (before / after) | **64 / 64** local/global iterations; requested tolerance **1e-6**, region floor **0.0095** on the local solve |
| ARAP far field (>40 units), one-pin 20-unit drag | local mode: **12.48% → 0.00%** mean displacement, all 208 far vertices bitwise at rest; whole-layer mode: **2.496 units mean = 12.48%** of the drag |
| ARAP far field (>40 units), three-pin review pose | local mode: **0.0000 units** over 21 far vertices; whole-layer mode: **1.9315 units mean / 1.9644 units max** |
| ARAP near field (<5 units), same one-pin drag | **104.19% → 90.97%** mean displacement |
| MLS far field (>40 units), same one-pin 20-unit drag | **48.12%** (global; unchanged by the ARAP region) |
| MLS far field (>40 units), review pose union | **24.00%** over 21 far vertices |
| Max band-boundary edge displacement jump | **4.6807 units** (documented bound **6**; no crease spike above twice the widest edge) |
| Default-policy fallbacks, review pose | **0** commits and **0 of 10** sampled full-solve fractions; 8 of 10 contain finite inversions kept under `warn` |

The opt-in local mode concentrates strain at the region edge: on the outer fixture a single-pin
drag near **4.5 units** can fold one triangle (warned by default), while **3.4 units** stays
fold-free. The dedicated editor folding test still covers the warning path; non-folding routing
and save/reload tests use the smaller distance. This is a documented consequence of local
radius, not a reason to swap solvers.

**Influence modes: whole layer versus local radius.** `solver.options.influence` is additive and
optional: `'layer'` (the default) returns an inactive region (radius recorded for diagnostics
only, `active: false`, zero free/band/frozen counts) and prepares exactly the pre-region global
ARAP system; the opt-in `'local'` mode applies the radius/band/freeze described above. Layer
mode therefore produces bitwise the same positions as an explicit huge `influenceRadius` that
freezes no vertex, and it keeps the caller's convergence tolerance rather than the regional
floor. Both modes share the same pins, mesh, prepared-cache invalidation, and full/interactive
solve routing; the mode is part of the prepared region fingerprint, so changing it without a
re-prepare is rejected.

The modes exist because the two failure shapes are different. Local radius removes far-field
motion (0 on the fixture) but hard-freezes most of the mesh; on a 214-path sketch the review
showed all but ~20–40 vertices frozen and spikes at the region boundary. Photopea instead warps
the whole layer mesh globally, so its poses stay smooth and internally consistent but distant
marks move with the drag. Whole layer is therefore the default, while local radius is the
opt-in locality mode. On the fixture one-pin 20-unit drag the >40-unit far field moves **2.496
units mean (12.48% of the drag)** across 208 vertices in whole-layer mode, and the three-pin
review pose moves **1.9315 units mean / 1.9644 max** across 21 far vertices. The local mode
keeps those same fields at **exactly 0**. The trade-off is deliberate: rigid global consistency
by default versus opt-in locality, with the user choosing the influence mode in Document →
Solver advanced.

Prepared-session routing in the editor:

- only a **pin-pose drag** transaction calls `session.solve({ interactive: true })`: one prepared
  step from the previous solved positions with relative CG tolerance **1e-5 when the influence
  region is active** (the pre-004 and whole-layer region-inactive routing keeps **1e-3**), and no
  per-frame warning accumulation;
- a **strength-slider edit** changes the solver input (pin strengths), so it keeps the full
  non-interactive solve from rest and shows the converged result instead of a warm-started step;
- pointer-up, import, load, reset, mesh/solver changes, and export call a full non-interactive
  solve from rest, so the committed/exported pose is always the fully converged result; a
  non-interactive `session.solve()` runs `solveArap`, which prepares its own internal system and
  does not create or fill the session's prepared cache (export reuses the already-committed
  field and only solves on demand when none is cached);
- an interactive request with no posed pin is served by the full rest solve, so for example an
  interactive solve immediately after reset is the exact identity fast path;
- position-only pin moves reuse the prepared system and cached rest-field grid; pin-set, mesh,
  and solver-option changes drop it;
- the prepared object and warm-start positions are never serialized, and `restore()` clears
  them.

Finite inverted ARAP results are kept and warned, not silently swapped. The default
`inversionPolicy: 'warn'` returns the finite ARAP result unchanged with its
`arap-inverted-triangles` warning. An explicit `inversionPolicy: 'fallback'` opts back into
substituting MLS and emitting `solver-fallback-mls`. With `fallback: 'mls'`, non-finite results
still always fall back regardless of policy; with `fallback: 'none'` neither fallback occurs.
**MLS never silently falls back to ARAP.** Interactive drag frames do not accumulate warnings,
so the pointer-up commit remains the authoritative warning surface; both frames and commit keep
the ARAP result for finite output. On the aggressive three-pin M2 review pose, the full
64-iteration commit reports 8 inverted triangles and `converged: false`, keeps ARAP, and
surfaces `arap-inverted-triangles`; **0 of 10** sampled drag fractions
`0.1 … 1.0` emit `solver-fallback-mls` (8 of the 10 full solves contain finite inversions, which
are kept). An explicit `inversionPolicy: 'fallback'` on the same pose still substitutes MLS and
emits `solver-fallback-mls`. A non-folding single-pin editor drag also emits no fallback, and the
editor drag test asserts no `solver-fallback-mls` during or after such a drag plus
`arap-inverted-triangles` after a folding drag. With the local region, a centre-pin drag of
**3.4 units** stays fold-free and **4.5 units** can fold one triangle; this is local strain
concentration, reported rather than hidden. (Environment-specific measurements: Apple M1 Pro,
macOS Darwin 27.0.0, Node 24.18.0, Chromium from Playwright 1.64.1.)

### MLS (selectable, global)

Rigid MLS remains available through the same option shape. It stays a smooth **global**
fallback/selection: the influence radius and falloff band apply to ARAP only, not to MLS.

- each pin contributes a rigid transform from `rest` to `position`;
- weights are `w_i = strength_i / (||p - rest_i||² + ε²)` with `ε = 1e-6` viewBox units
  (inverse-distance-squared falloff, global, no radius);
- weighted rest/current centroids and the optimal proper rotation from the weighted covariance
  define each vertex's transform;
- fixed pins use `current = rest`; `strength = 0` pins do not contribute;
- no contributing pins, or every contributing pin at rest, is the exact identity (a byte-exact
  reset fast path).

MLS is a direct O(vertices × pins) map with `iterations: 0`. Selecting it is a deliberate
choice: it is global rather than shape-aware, so distant/disconnected marks move together, and
inverse-square weights can be very localized near a pin. That trade-off is an MLS limitation,
not the default behaviour.

**Compact-support MLS was evaluated and rejected (decision D8).** A kernel such as
`w(d) = max(0, 1 − d/R)³` was implemented and reviewed; MLS then normalises the weights, so the
kernel cancels in the normalisation. With one pin the mapping is a **full translation inside
the whole radius** and a **hard cut to identity at the radius**, which visibly folds thin
strokes even for a ~2-unit drag. ARAP's opt-in local radius mode is therefore the only local
solver path, and MLS keeps its original global inverse-distance kernel. The committed ink/MLS
demo pose and posed SVG are unchanged byte-for-byte. The MLS far field remains global: **48.12%** of a one-pin 20-unit drag
beyond 40 units (review-pose union: **24.00%** over 21 far vertices).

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

Fixture review-pose export with the current defaults (64-iteration budget): 12,220 → **32,362
bytes (2.65×)**, 630 → **984 drawing segments (1.56×)**, 8 paths / 112 subpaths before and after,
built-core export median **~5.9 ms** (plan target <300 ms). The local/source raster diff was
**5,130 / 336,000 pixels (1.5268%)**, confined to the posed limbs. The no-op
source-vs-identity-export raster diff was **0 / 336,000 pixels**.

## Render layer (view)

`@big-rig/view` is the browser-side layer between `@big-rig/core` and a host. It exists because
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
`mode: 'full'`, which uses the deterministic `0.01` tolerance. `paint()` never solves.
`render({ mode: 'interactive' })` and plain `paint()` use the mount tolerance (default
`PREVIEW_CURVE_TOLERANCE = 0.05`) unless an explicit tolerance wins. Interactive mode is
warm-started and history-dependent, so it is for live frames only — never seek, export, or any
frame that must be reproduced.

`setTransform` writes a display-only transform on the mounted root (preserving any source root
transform); it never mutates the session, solves, or reaches `exportSVG()`. The editor adopts only
the pure policy pieces (`purifySvgText`, `deformedPathData`, and the shared preview tolerance)
and keeps its nested mount, working viewBox, `pathOrdinals`, and React paint (D4). The runtime
example and animation demo mount once through `mountRig`; the demo still performs a full solve per
frame and only changes its paint tolerance for playback.

Paint benchmarks are pure and DOM-free in `packages/view/bench/paths.bench.ts`. Measured
render-layer numbers belong in `md/features/005_render_api/reviews/performance.md` (task 11) and
are not duplicated here.

## Measured performance

Feature-003/004 figures are from the fixture at the new defaults on **Apple M1 Pro, macOS
(Darwin 27.0.0), Node 24.18.0, npm 11.16.0, Chromium from Playwright 1.64.1**; they are
headless measurements, not a guarantee for other machines or artworks. The final task-05 bench
run is recorded here. The earlier M2/M3 figures are
retained only where they describe historical comparisons. Render-layer paint timings are
measured separately by `packages/view/bench/paths.bench.ts` and recorded in
`md/features/005_render_api/reviews/performance.md` (task 11); the table below remains
core/editor measurements.

| Measurement | Result | Notes |
| --- | --- | --- |
| Outer-cage mesh generation | **~101 ms mean** (95–118 ms, 5 samples); bench ~101 ms | 357 vertices / 455 triangles / 1 component. |
| Ink-cage mesh generation (legacy) | **~109 ms mean** (108–111 ms); bench ~109 ms | 1,371 / 2,142 regression output. |
| Prepared ARAP `prepareArap` (region restricted) | **~0.78 ms mean** in the bench (0.59–1.28 ms) | Built once per region/pin-set revision; the unrestricted measurement on the same pose was ~1.56 ms (one run). |
| One warm-started ARAP step (region restricted) | **~0.21 ms mean** in the bench (0.20–0.27 ms) | One local/global iteration; CG tolerance `1e-5` when the region is active. Unrestricted one-run step ~1.55 ms. |
| Interactive session solve (step + field) | **~1.17 ms** (one measured interactive frame) | Reuses the prepared system and rest grid. |
| ARAP commit solve (region restricted, default 64-iteration budget) | **~15.94 ms mean** in the bench (14.55–18.44 ms) | Full solve from rest plus field build on the aggressive folded three-pin review pose, which still hits the cap. Normal single-pin commits converge much earlier: ~1.0 ms for 0.5 units (4 steps), ~1.7 ms for 3 units (12 steps), ~3.0 ms for 10 units (23 steps). |
| Fallback count, three-pin M2 pose | **0 commit** and **0 of 10 sampled full-solve fractions** (`solver-fallback-mls`); **8 of 10** contain finite inversions kept under `warn` | Fractions `0.1 … 1.0` from rest to the review targets. Explicit `inversionPolicy: 'fallback'` still opts into MLS substitution. |
| Settle: interactive vs commit, review pose | **6.5123 → 0.0216 units** after 64 steps | First interactive step vs the default 64-step ARAP commit on the region-restricted 3-pin pose; the 12-step delta is **5.4197** against that commit. |
| Drag frame total (one interactive step + 8-path preview) | **~5.50 ms mean** in the bench (5.21–5.92 ms) | Includes solve and the 0.05-tolerance preview; plan target <33 ms: pass. |
| MLS selectable commit on outer cage | **~0.78 ms mean** in the bench (0.49–1.15 ms) | Full global solve + field + transform; no prepared ARAP system. |
| Preview regeneration, 8 paths | **~6.05 ms mean** in the bench at tolerance `0.02` (5.70–6.45 ms) | Drag frames use `0.05` (included in the drag-frame row). |
| Export | **~5.9 ms median** | Plan target <300 ms: pass. |
| 3 pose + solve + reset cycles (default ARAP) | **~46.96 ms mean** in the bench (45.48–48.45 ms) | Includes three regional full ARAP solves on the folded review pose; reset remains exact. |
| Reset exactness | **10/10 core, 5/5 browser** (M2 evidence) | Byte-identical `d` strings. |

**Interactive caveat, stated honestly:** the prepared one-step drag path is comfortably inside
the plan's <33 ms target, but it is a warm-start approximation. With ARAP kept (the default
`warn` policy, or fallback disabled) the max vertex delta falls from **6.5123** after one step
to **0.0216** after the default 64 warm-started steps on the region-restricted three-pin fixture
pose (the 12-step delta is **5.4197**), so pointer-up still commits the authoritative full solve
from rest. The aggressive pose inverts under ARAP and the commit
keeps that finite folded ARAP result with `arap-inverted-triangles`; it no longer substitutes
MLS. Locality concentrates strain, so a single-pin centre drag near 4.5 units can fold one
triangle on the outer cage; 3.4 units stays fold-free and is used by the non-folding routing
tests. The full historical evidence, including raw ARAP/MLS
edge-stretch and area-ratio tables, is in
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
  fixture (down from 173 in the ink cage), yet the aggressive three-pin M2 pose still reports 8
  inverted triangles at the commit cap. The default `inversionPolicy: 'warn'` keeps that finite
  folded ARAP result and surfaces `arap-inverted-triangles`; it does not substitute MLS. Explicit
  `inversionPolicy: 'fallback'` remains available, and non-finite output still falls back to MLS
  when `fallback: 'mls'`. A pin placed within a few thousandths of a vertex can create a very
  thin split triangle.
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
- **Outside-mesh fallback.** `nearest` is continuous but folds at the boundary; `mls` is
  discontinuous at the boundary (measured ~1.96-unit gap). Posed clicks outside the deformed
  mesh are rejected rather than extrapolated.
- **MLS is global when selected.** MLS has no radius/region influence: distant marks move as a
  group, and inverse-square weights can over-localize near a pin. `strength` is the only
  influence control in v1. This is a limitation of the selectable MLS solver, not the default
  behaviour. Compact-support MLS was evaluated and rejected (D8): normalisation cancels the
  kernel, so one pin becomes a full translation inside the radius with a hard cut to identity
  at the radius, folding thin strokes even for ~2-unit drags.
- **Local strain concentration and radius bluntness (opt-in mode).** Restricting the ARAP domain
  removes the far field but concentrates strain at the region edge: a centre-pin drag near 4.5
  units can fold one triangle on the coarse outer cage (3.4 units does not), and the resolved
  radius is a blunt lever on a 3-unit cage. The smooth 35% band keeps the measured boundary jump
  at 4.6807 units (documented bound 6), but visual crease risk remains on other artworks; the
  radius is explicit in the solver options. On a 214-path sketch with the local radius, only
  ~20–40 vertices remained free and the frozen boundary produced spikes. This mode is now the
  explicit `Local radius` option, not the default.
- **Whole-layer mode is global and is the default.** `influence: 'layer'` removes the freeze/band
  and the spikes, but the far field moves with the pose: measured mean **2.496 units** over 208
  far vertices for a one-pin 20-unit drag and **1.9315 units** over 21 far vertices on the review
  pose (local mode: exactly 0). It is the Photopea-style default; choose `Local radius` for
  locality. It also pays the full-mesh global solve cost instead of the smaller regional system;
  the prepared cache and interactive one-step path are otherwise shared.
- **Region convergence floor and iteration budget.** A frozen local-region boundary makes the
  local/global iteration slow: when the region freezes at least one vertex, the effective
  positional bound is `max(tolerance, 1e-4 × bbox diagonal)` (~0.0095 units on the review
  fixture) and the default budget is 64; a huge radius that freezes no vertices and the
  whole-layer mode keep the requested tolerance exactly. Normal single-pin drags converge in
  4–23 steps, but a heavily folded pose can still hit the cap, oscillate by a few hundredths of
  a unit, and report `converged: false` (with its inversion warning). The floor is a practical
  tolerance, not a proof of absolute convergence.
- **Mesh quality is not proven.** The loader validates schema references, orientation, and
  duplicate/repeated indices, but a hand-edited schema-valid mesh can still solve poorly.
- **Warnings are diagnostics.** Solver/generation warnings are not serialized; the warning list
  after a load starts from load-time warnings plus a post-load solve.
- **Bundle size.** Core + Zod + DOMPurify produce a Vite >500 kB chunk warning; no
  code-splitting optimization is included.
- **No animation.** This is a static pose editor. Named poses are schema-only in v1.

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
  shape-aware MLS or a hybrid solver, animation runtime, and human/vector-editor validation.
  These are not part of v1 or feature 003.
- **Deliberately not copied from Photopea.** Ear clipping, one mesh per contour, pin-to-nearest-
  vertex snapping, pin depth ordering, and pin rotation.
