# 16 — Export structure preservation and validation

Batch C (M3) · Depends on: 03, 15 · Blocks: 17, 18, 21.

## Goal

Produce the final deformed SVG: preserve the source document's groups, transforms, styles,
fill rules, compound paths, and viewBox while rewriting only the deformed path geometry.
Preserve unsupported safe content with warnings, and validate that the result is genuine,
well-formed vector SVG with no raster fallback or external resources.

## Read first

- [../plan.md](../plan.md) §5.8 (export requirements), §9 (security), §11.3 (visual/raster
  tests).
- [../investigation.md](../investigation.md) §3.1 (compound paths), §5.4 (export),
  §8 (transform fidelity).
- Tasks 03 (parsed document/CTM), 15 (reconstruction).

## Contract

Create `packages/core/src/svg/export.ts`.

1. Public API:
   ```ts
   interface ExportOptions {
     precision?: number;          // default 3
     curveTolerance?: number;     // default 0.01
     maxSubdivisionDepth?: number;// default 8
     preserveUnsupported?: boolean;// default true
   }
   function exportSvg(parsed: ParsedSvg, field: DeformationField, options?): {
     svg: string;
     warnings: Warning[];
   };
   ```
2. For every supported `<path>` record:
   - deform in root viewBox space;
   - inverse-map into the path's local space using its CTM;
   - reconstruct via task 15 and set only the `d` attribute.
   - Preserve all other attributes, presentation styles, classes, fill rule, clip rule, and
     ancestor structure/transforms.
3. Preserve:
   - element order, groups, nested `<svg>` structure, root `viewBox`/`width`/`height`;
   - styles, classes, fill/stroke attributes, filters/masks/clip paths attached to elements;
   - unsupported safe elements (text, image, filters, masks, use) untouched.
4. Unsupported content:
   - do not deform it;
   - return one warning per unsupported kind with a stable code;
   - never drop content silently.
5. Identity fast path:
   - if the field is identity, return the sanitized source SVG unchanged (or a serialization
     that preserves rendering exactly) and no warnings for supported paths.
6. Validation of the result:
   - XML is well-formed and parses;
   - path count and subpath count are as expected;
   - no `<script>`, event handlers, external `href`, or newly introduced raster/`<image>`;
   - no NaN/Infinity in path data;
   - the output can be parsed again by the core.
7. Editor integration:
   - enable the Export SVG toolbar action from task 07 (it may remain disabled until this
     task);
   - export the current parsed document + field, download a `.svg` file, and show a clear
     error on failure;
   - do not implement save/load or the runtime example here.
8. Export from the core index.

## Validation

Add tests under `packages/core/test/svg/export.test.ts`:

- identity export preserves the source rendering and path data;
- a translated pose changes geometry without changing path/subpath counts;
- a transformed group stays transformed and the path geometry is correct in the group's local
  space;
- compound paths and fill rules (nonzero/evenodd) remain correct;
- a donut/hole fixture keeps its hole;
- unsupported text/image/filter/mask content is preserved with warnings;
- output has no raster `<image>` or external references introduced by the exporter;
- output is valid XML and re-parseable;
- deterministic output for identical input;
- a Playwright check imports the fixture, moves a pin, invokes Export SVG, and receives a
  valid vector SVG download.

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/svg/export.test.ts
```

## Acceptance criteria

- The exported SVG is genuine vector geometry that opens correctly in a browser/vector editor.
- Compound paths, holes, fill rules, styles, groups, and transforms are preserved.
- Unsupported content is preserved with warnings.
- Identity export is exact.
- The editor's Export SVG action downloads the final vector export.
- No raster fallback or external resource is introduced.

## Out of scope / do not change

- Do not implement rig persistence or editor save/load (tasks 18–19).
- Do not implement the runtime example.
- Do not rasterize the artwork as an export fallback.
- Do not add manual bridge/region tools.
- Do not edit the fixture or planning artifacts.

## Stop conditions

- A supported path cannot be reconstructed in its local space correctly → stop and report the
  CTM/reconstruction case; do not bake transforms or flatten groups silently.
- Fill-rule/hole behavior changes → stop; this is a correctness failure.
- Unsupported content would have to be dropped to produce valid output → report the trade-off
  instead of dropping it.
- Export introduces external references or raster content → stop immediately.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include evidence for compound paths/holes/transforms, unsupported
warning behavior, and output size/segment counts.
