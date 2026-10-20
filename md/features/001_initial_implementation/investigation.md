# Investigation: big_rig — Browser-Based SVG Puppet Warp Editor

**Feature:** `001_initial_implementation`  
**Status:** Investigation complete; contract approved for planning  
**Date:** 2026-10-20  
**Artifacts:** `investigation.md`, `plan.md`

---

## 1. Aim

Build a browser-based, desktop-first application for posing existing SVG artwork with draggable pins, similar to Photopea/Photoshop Puppet Warp, while preserving genuine vector geometry. The deformation engine, rig format, and runtime must be reusable outside the editor.

The guiding principle is:

> Manipulate the drawing, not reconstruct it.

The application must accept the supplied `ink-gesture.svg` as-is, including its large compound path and thin, disconnected ink marks, and produce convincing static poses without requiring manual path splitting or Bézier-node editing.

This is a pose/rig editor, not an animation tool.

---

## 2. Repository and instructions inspected

| Path | Finding |
|---|---|
| `/Users/gabriel/Code/faust/big_rig` | Empty directory. No git repository, package files, source, tests, or project-level `AGENTS.md`. |
| `/Users/gabriel/.pi/agent/AGENTS.md` | Global model-routing/delegation policy. Planning remains with the orchestrator; implementation will be delegated according to the policy. |
| `/Users/gabriel/.pi/agent/skills/plan/SKILL.md` | Planning workflow used here: evidence first, explicit scope/contract approval, then write `investigation.md` and `plan.md`; no implementation or task backlog. |
| `https://github.com/gingerbeardman/apple-human-interface-guidelines/.../1995 Macintosh Human Interface Guidelines.pdf` | Downloaded and inspected. Chapter 1 principles extracted for grounding. |
| `/Users/gabriel/Downloads/ink-gesture.svg` | Canonical reference artwork. |
| `/Users/gabriel/Downloads/ink-gesture(1).svg` | Grouped variant (`<g role="img" aria-label="illustration">`) with identical path data. Useful as an accessibility fixture if desired. |

Because the repository is greenfield, no existing conventions constrain the package layout, test framework, or UI stack. The approved stack is therefore defined in `plan.md`, not inherited.

---

## 3. Reference artwork evidence

### 3.1 Confirmed structure

Measured directly from `ink-gesture.svg`:

| Property | Value |
|---|---|
| Root `viewBox` | `11.969478988647461 -0.8742710113525392 55.97249526977539 81.67250747680664` |
| Root `width` × `height` | `55.97249526977539` × `81.67250747680664` |
| Drawing bounding box | approximately `13.92, 1.07` to `65.99, 78.83` (52.07 × 77.76 user units) |
| `<path>` elements | 8 |
| Subpaths | 112 total; one compound path contains 105 |
| Cubic curves | 218 |
| Line commands | 406 `L`, 5 `H`, 1 `V` |
| Close commands | 112 `Z` |
| Paint | every path is `fill="#000"`; no strokes, gradients, patterns, or transforms |
| Other SVG content | no groups (plain file), no text, no images, no filters, no masks, no external references |

The grouped variant has identical path data and only adds an accessible `<g>` wrapper.

### 3.2 Flattened and raster analysis

At 16 samples per cubic, the artwork flattens to approximately **4,012 points**. This is small enough that a vector live-preview is plausible.

A 1120 px raster analysis found:

| Metric | Result |
|---|---|
| Ink coverage | ~10.7% of the page |
| Connected ink components | **168** |
| Dominant component | one large figure; most others are tiny marks/specks |
| Ink thickness, median | **~0.60 viewBox units** |
| Ink thickness, 75th percentile | ~1.19 units |
| Ink thickness, 90th percentile | ~1.94 units |
| Ink thickness, 25th percentile | ~0.24 units |

The artwork is therefore dominated by thin strokes and many disconnected marks. A raw silhouette mesh would have many components and very thin triangles.

A binary dilation experiment showed:

| Dilation | Connected components | Coverage |
|---|---|---|
| 0 units | 168 | 10.7% |
| 0.4 viewBox units | 2 | ~18.5% |
| **0.5 viewBox units** | **1** | **~20.3%** |
| 1.0 viewBox units | 1 | ~25.6% |

This is the evidence for the approved **0.5-unit default dilation** with a user control.

### 3.3 Exploratory mesh prototype

A throwaway prototype performed: PNG alpha mask → pixel-boundary tracing → RDP simplification → `poly2tri` constrained triangulation with holes → grid Steiner refinement.

| Target edge length | Vertices | Triangles | Median edge | 90th-percentile edge |
|---|---|---|---|---|
| 1.5 units | 825 | 1,258 | 1.50 | 2.12 |
| **1.0 units** | **1,339** | **2,286** | **1.00** | **1.41** |
| 0.8 units | 1,854 | 3,316 | 0.80 | 1.13 |

At the default 1.0-unit target, the solver scale is roughly **1.3k vertices / 2.3k triangles**, which is comfortably interactive for a 2D ARAP solver. The prototype also exposed boundary slivers and many small holes, so the real implementation needs hole filtering and quality checks.

**Caveat:** the prototype used a raster PNG and simplified boundary tracing, not the planned pure-TS rasterizer/marching-squares pipeline. The vertex/triangle counts are directional evidence, not final numbers.

### 3.4 Implications

1. Vector live deformation is feasible; a raster-only fallback is not required for the fixture.
2. Raw silhouette meshing will fragment; configurable dilation is necessary.
3. The mesh scale is modest; ARAP is practical without WASM.
4. The compound path and fill rules must be preserved by rewriting only path geometry.
5. An identity/no-op fast path is essential for exact reset and source fidelity.

---

## 4. HIG principles and UI implications

The approved UI direction is **classic Mac-inspired but restrained**: Platinum-like grays, 1px borders, beveled/segmented controls, Geneva-like system sans, square-ish corners, and minimal ornamentation. The 1995 guidelines are used for interaction principles, not for literal skeuomorphic imitation.

Relevant principles extracted from the 1995 HIG:

| Principle | Implication for this editor |
|---|---|
| Metaphors | Pins, tool palette, artboard, and inspector map to familiar drawing-tool concepts. |
| Direct manipulation | Dragging a pin directly deforms the artwork with live feedback; no “Apply” step. |
| See-and-point | Tools, pins, and settings are visible; keyboard shortcuts are secondary. |
| Consistency | Same pin behavior across add/select/move/lock/delete; stable layout and terminology. |
| WYSIWYG | The editor preview and exported SVG must represent the same geometry. |
| User control | The user chooses pins, fixed regions, mesh visibility, solver settings, and pose resets. |
| Feedback and dialog | Show hover/active/drag states, solver duration, warnings, and clear errors. |
| Forgiveness | Undo/redo, reset pose, cancelable drags, and warnings before destructive imports. |
| Perceived stability | Three-pane layout stays fixed; unavailable actions are disabled, not hidden. |
| Aesthetic integrity | Restrained classic-Mac palette and typography; no decorative noise competing with the artwork. |
| Modelessness | Switching between select/add-pin/pan does not block other inspector actions. |
| Progressive disclosure | Advanced mesh/solver settings are collapsed by default. |
| Accessibility | Pin states use shape as well as color; visible focus; keyboard operation; contrast. |

The UI should not use arbitrary symbols. Standard cursors, labeled toolbar actions, tooltips, and standard shortcuts are preferred.

---

## 5. Technical options evaluated

### 5.1 Shape-aware mesh: raster silhouette vs vector arrangement

| Option | Assessment |
|---|---|
| Rectangular grid over bounding box | Rejected. Explicitly outside the design goal; does not follow thin or disconnected geometry. |
| Raw vector arrangement of all path outlines | Accurate but complex: 112 subpaths, overlaps, holes, and self-intersections require robust planar arrangement. Higher implementation risk. |
| Raster alpha mask → contours → CDT | Approved. Tractable, deterministic, handles compound paths and holes, and supports dilation/refinement controls. Temporary raster is only an analysis artifact. |

Rasterization must be **pure TypeScript and deterministic** so the core is portable and testable in Node and the browser. A scanline polygon rasterizer honoring `nonzero`/`evenodd` is sufficient. Default resolution: 2048 px on the longest side, capped for safety.

### 5.2 Disconnected and thin marks

| Option | Assessment |
|---|---|
| No dilation | Preserves exact silhouette but produces 168 components. Components without pins would not follow neighboring motion in an ARAP solve. |
| Approximate nearest-component linking | More semantic, but complex and easy to make unpredictable. |
| **0.5-unit dilation, configurable** | Approved. Measured to connect the fixture into one component. Adds a small visual buffer but keeps the mesh shape-aware. Raw-silhouette mode remains available. |
| Manual bridges/regions in v1 | Deferred. Valuable later, but not required for a working first implementation. |

### 5.3 Deformation solver

| Option | Assessment |
|---|---|
| MLS (rigid/similarity) | Excellent for arbitrary pins, thin/disconnected geometry, and robustness. Global falloff is less shape-aware and can affect distant marks; large motions can feel less locally rigid. |
| **2D ARAP on the mesh** | Approved primary. Locally rigid, shape-preserving, exact pin vertices, and interactive at ~1–3k vertices. Requires dilation, quality meshing, and inversion handling. |
| MLS fallback | Approved. Used for A/B evaluation, ARAP failure, and points outside the mesh. Same solver interface. |
| Skeleton/bone skinning | Rejected for v1. Requires anatomical inference and conflicts with “no automatic rigging.” |

ARAP details:
- Local/global iterations with uniform edge weights for stability and determinism.
- Pins inserted as mesh vertices by splitting the containing triangle, making constraints exact.
- Fixed pins constrained to rest positions; movable pins constrained to current positions.
- A pin “strength” can be implemented as a soft constraint weight; radius-based influence can follow later.
- Always solve from the immutable rest mesh.
- Detect inverted triangles; warn and/or fall back to MLS for that solve.
- Deterministic iteration order and convergence criteria.

### 5.4 SVG deformation and export

| Option | Assessment |
|---|---|
| Raster preview embedded in SVG | Rejected. Violates the vector-output requirement. |
| Transform only original Bézier control points | Rejected. Nonlinear deformation makes this inaccurate. |
| **Adaptive subdivision + control-point transform + error check** | Approved. Keeps curve counts reasonable while staying within a tolerance. |
| Dense polyline output | Rejected as a default. Preserves fidelity but creates huge files and poor editability. |

Export requirements:
- Preserve original path subpaths, fill rules, styles, group structure, transforms, and root viewBox.
- Deform in root viewBox coordinates; inverse-map back into local path coordinates when a transform is preserved.
- Convert arcs/quadratics/smooth commands to cubic form internally; output valid absolute path data.
- Identity fast path: if the pose is at rest, return the source unchanged (or an equivalent untouched serialization).
- Unsupported elements (text, images, filters, masks, external references) are preserved but not deformed, with warnings.
- Security-sensitive content (scripts, event handlers, external references) is stripped or rejected; the editor uses DOMPurify as an additional boundary.

### 5.5 Library evaluation

| Need | Candidate | Notes |
|---|---|---|
| Path data parsing | `svg-pathdata` | Mature, typed, handles relative/absolute and normalization helpers. |
| Bézier math | `bezier-js` or small in-house helpers | In-house may be sufficient; use a library only where it reduces risk. |
| Polygon simplification | `simplify-js` or in-house RDP | RDP is small and easy to make deterministic. |
| Polygon boolean/offset | `polygon-clipping`, `clipper-lib`, `js-angusj-clipper` | Not required for v1 if raster dilation is used. Evaluate only if vector bridging is added. |
| Constrained triangulation | `poly2tri` | Direct support for holes and Steiner points. Older (2017) but well understood. Keep triangulator swappable. Alternative: `delaunator` + `@kninnug/constrainautor`. |
| Raster/contour | In-house pure TS | Deterministic and environment-independent; avoids native dependencies. |
| Sanitization | `dompurify` (editor), core validator | DOMPurify is browser-oriented; core also rejects dangerous constructs. |
| XML DOM | `@xmldom/xmldom` | Works in Node and browser; no layout/CTM implementation, so affine transforms are handled in core. |
| Schema validation | `zod` | Ergonomic schema + TypeScript inference + migrations. |
| Testing | `vitest`, `@playwright/test`, `@resvg/resvg-js`, `pngjs`, `pixelmatch` | Unit, browser workflow, raster comparison. |

No mature TypeScript ARAP package was found; the solver will be implemented in the core (small, auditable, deterministic).

---

## 6. Decisions

| Decision | Choice |
|---|---|
| UI direction | Classic Mac-inspired, restrained; Platinum grays, 1px borders, Geneva-like system sans, minimal ornamentation. |
| Primary solver | 2D ARAP over a shape-aware mesh. |
| Fallback solver | Rigid MLS behind the same interface; used for A/B, ARAP failure, and outside-mesh points. |
| Mesh source | Rasterized silhouette with marching-squares contours and CDT. |
| Thin/disconnected handling | Default 0.5 viewBox-unit dilation, configurable; raw-silhouette mode available. |
| Mesh density | Default target edge 1.0 viewBox unit; configurable. |
| Rig packaging | Paired SVG + rig JSON by default; optional embedded sanitized source. |
| Unsupported SVG content | Preserve and warn; do not deform. |
| Security | Sanitize/strip dangerous content; no external resource loading. |
| Delivery | Plan all five milestones; implementation review gate after Milestone 3. |
| Artifacts location | `md/features/001_initial_implementation/`. |

---

## 7. Assumptions

1. The canonical fixture is `ink-gesture.svg`; the grouped variant is optional.
2. Desktop Chrome/Safari/Firefox are the primary targets; mobile is not optimized in v1.
3. The source SVG is trusted enough to render after sanitization; untrusted input must still be handled safely.
4. The user will accept a small default dilation (0.5 units) to make thin marks participate in one deformation field.
5. ARAP quality will be judged visually on the fixture; if it is not convincing, the MLS fallback can become the default without changing the editor.
6. Path-only deformation is sufficient for v1; non-path content is preserved but not posed.
7. A live vector preview is fast enough for the fixture; if not, drag-time tolerance reduction or a worker is acceptable.
8. Named poses and optional embedded source are useful but not required for the first end-to-end demo.

---

## 8. Unknowns, open questions, and risks

| Item | Risk / unknown | Mitigation |
|---|---|---|
| ARAP quality on thin bridges | Creases, folds, or collapsed triangles could make poses look wrong. | Mesh density/quality controls, uniform weights, inversion detection, MLS fallback, visual review on the fixture. |
| Pin influence semantics | “Influence/rigidity” can mean strength, radius, or region. | Implement strength in v1; document radius-based influence as future work. |
| Bézier output growth | Adaptive subdivision may create many cubic segments. | Error tolerance, max depth, segment caps, benchmark and document. |
| Exact no-op fidelity | Nonlinear reconstruction could alter the source even at rest. | Identity fast path; never deform rest geometry; raster-diff test. |
| Transform/nested-SVG handling | Incorrect CTM handling could deform the wrong space. | Accumulate transforms explicitly; deform in root viewBox coordinates; inverse-map to local; test with transformed groups. |
| Unsupported content | Users may expect text/images/masks to deform. | Preserve, warn clearly, and document. |
| Triangulator robustness | Slivers, duplicate points, and tiny holes can break CDT. | Filter/merge points, filter tiny holes, robust point location, validate mesh, allow triangulator swap. |
| Point location outside mesh | Path geometry may fall outside the dilated mesh due to fill/stroke edge cases. | Nearest-triangle/closest-point fallback plus MLS for outside points. |
| Performance | Mesh generation or per-frame updates may exceed targets on slower machines. | Benchmark; tune density; drag-time tolerance; worker if necessary. |
| Classic Mac typography | Chicago/Geneva may not exist on all platforms. | Use a Geneva-first system stack with a modern fallback; do not bundle unlicensed fonts. |
| Security | SVG can contain scripts and external resources. | DOMPurify, core validation, external-ref rejection, file/size limits. |

---

## 9. Approved contract summary

- npm-workspaces monorepo: `packages/core`, `apps/editor`, `apps/runtime-example`, `fixtures`, `docs`.
- Core: framework-independent TypeScript, deterministic, browser-compatible, no React.
- Pipeline: sanitize → rasterize → contour → simplify → dilate → CDT/refine → ARAP/MLS → barycentric field → adaptive vector export.
- Rig: versioned JSON in source viewBox coordinates with source hash, mesh, pins, solver settings, optional poses, optional embedded source.
- Editor: classic-Mac-inspired three-pane UI with direct pin manipulation, mesh overlay, undo/redo, reset, save/load, export.
- Runtime example: vanilla TS app using the same core.
- Review gate after Milestone 3.

---

## 10. References

- Source artwork: `/Users/gabriel/Downloads/ink-gesture.svg`
- Grouped variant: `/Users/gabriel/Downloads/ink-gesture(1).svg`
- HIG PDF: `1995 Macintosh Human Interface Guidelines`, Chapter 1 “Human Interface Principles”; Chapter 3 “Human Interface Design and the Development Process” (progressive disclosure, feature cascade, 80% solution).
- Planned implementation details: `plan.md`.
