# 04 — `exportProjectSVG` with placement nesting

Batch A · Depends on: 01 · Blocks: 05, 06, 07.

**Status:** Not started.

## Goal

Add a combined, WYSIWYG project exporter: one SVG document with a placement group per visible
layer wrapping that layer’s single-layer export, so browser preview and exported vector output use
the same nesting. Warnings from every layer are merged.

---

## Read first

- [../plan.md](../plan.md) §3.2 (export), §3.3 (placement math), §4 (parity).
- [../investigation.md](../investigation.md) §3.2, §3.4, §3.9.
- [entry.md](entry.md) decisions D6, D8, D9.
- `packages/core/src/svg/export.ts` (`exportSvg`, `ExportResult`, `ExportOptions`).
- `packages/core/src/svg/xml.ts` (`parseXmlDocument`, `serializeXmlDocument`, `isElement`,
  `childElements`).
- `packages/core/src/svg/units.ts` (`parseViewBox`).
- `packages/core/src/rig/project.ts` (task 02), `packages/core/src/rig/errors.ts`.
- `apps/editor/src/import/mountArtwork.ts` (the editor’s nested-SVG mapping that export must
  mirror).

---

## Confirmed context

- `exportSvg(parsed, field, options?)` returns `{svg, warnings}`; it rewrites only `<path d>` and
  may expand the root `viewBox` when the pose would be cropped.
- `mountArtwork` mounts a nested `<svg>` with `x`/`y`/`width`/`height` set to the working viewBox
  and `overflow: visible`, mapping artwork coordinates 1:1 into the parent artboard.
- Core owns `@xmldom/xmldom` (`DOMParser`, `XMLSerializer`); `serializeXmlDocument(document)`
  returns the serialized text used by `exportSvg` (no extra declaration is added by this module).
- `RigSession.getDeformationField()` returns the current field (identity when never posed), which
  is the WYSIWYG source for a layer export.

---

## Contract

### 1. API

Add to `packages/core/src/rig/export.ts` (new module), exported from `rig/index.ts`:

```ts
export interface ExportProjectOptions {
  /** Include layers with `visible: false`. Default `false`. */
  includeHidden?: boolean;
}

export function exportProjectSVG(
  project: RigProject,
  options?: ExportProjectOptions,
): ExportResult;
```

### 2. Output structure

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="ax ay aw ah">
  <g data-layer-id="layer-1" data-layer-name="body" transform="translate(x y) scale(s)">
    <svg x="vx" y="vy" width="vw" height="vh" viewBox="vx vy vw vh"
         preserveAspectRatio="…" overflow="visible">
      <!-- that layer's exported root children, unchanged -->
    </svg>
  </g>
  <!-- next visible layer, project order, bottom → top -->
</svg>
```

Rules:

- Root `<svg>`: only the SVG namespace and `viewBox` from `project.artboard` (serialized as
  `x y width height`). No width/height unless required by the serializer’s namespace handling.
- Layer group: `data-layer-id`, `data-layer-name`, and
  `transform="translate(<x> <y>) scale(<scale>)"` using the layer’s placement. Numbers are
  serialized with `Number.prototype.toString()` (no locale, no forced precision).
- Nested `<svg>`:
  - derive `vx, vy, vw, vh` from the **exported** layer document’s root `viewBox`; if absent, fall
    back to `layer.viewBox`; if neither is resolvable, throw
    `RigSerializationError('serialization-failed', …)` naming the layer;
  - `x = vx`, `y = vy`, `width = vw`, `height = vh`, `viewBox = "vx vy vw vh"` so layer-local
    coordinates map 1:1;
  - copy the exported root’s `preserveAspectRatio` and `style` attributes when present; always set
    `overflow="visible"`;
  - move all child nodes of the exported root into the nested `<svg>` (imported into the output
    document with `document.importNode(node, true)`).
- Hidden layers are skipped unless `includeHidden: true`. A project with zero visible layers still
  returns a valid root document with no layer groups.
- Per-layer warnings from `exportSvg` are merged into the returned `warnings` (deduplicated by
  code+message, preserving first-seen order). Do not prefix layer names into warning messages.
- The returned `svg` is produced with `serializeXmlDocument`; do not add an XML declaration unless
  `exportSvg` already does.
- The output must re-parse with `parseXmlDocument` without errors.

### 3. Errors

- A layer whose export cannot be parsed (invalid XML from the exporter) →
  `SvgExportValidationError('invalid-xml', message)` naming the layer.
- A layer with no resolvable view box → `RigSerializationError('serialization-failed', message)`
  naming the layer.
- Do not throw for a hidden layer’s export problems when it is skipped.

---

## Tests (this task)

Create `packages/core/test/rig/project-export.test.ts` with at least:

1. A single-layer, unposed project exports root `<svg viewBox="artboard">` with exactly one
   `<g data-layer-id … transform="translate(0 0) scale(1)">` and one nested `<svg>`; the nested
   content preserves path count and each `d` equals the source `d` for an identity pose.
2. A two-layer project exports groups in project order with the expected `data-layer-id`,
   `data-layer-name`, and transforms for non-trivial placements (for example
   `{x: 20, y: 40, scale: 0.5}`).
3. Nested `<svg>` `x`/`y`/`width`/`height`/`viewBox` equal the exported layer’s viewBox (including
   the case where a pose expands the viewBox; construct a pose that moves paths outside the
   original viewBox and assert the nested viewBox moved with it).
4. A hidden layer is excluded by default and included with `includeHidden: true`.
5. A project with all layers hidden exports a valid root with no groups.
6. Warnings from multiple layers are merged without duplicates; a project with no warnings returns
   an empty array.
7. The output re-parses with `parseXmlDocument` and preserves unsupported-but-safe content
   (`<text>`/`<image>` preserved by `exportSvg`) inside the nesting.
8. Unsupported content warnings still map to the existing stable codes.

Use small synthetic SVGs and synthetic meshes (see `packages/core/test/rig/helpers.ts` and
`packages/core/test/mesh/meshTestDocuments.ts`) so the test is fast and deterministic.

---

## Validation

```bash
npx tsc --project packages/core/tsconfig.json --noEmit 2>&1 | grep -v '^packages/core/test/'
npx vitest run packages/core/test/rig/project-export.test.ts
```

- No type errors under `packages/core/src/`.
- The new test passes.

---

## Stop conditions

- The nested `<svg>` approach cannot preserve coordinates for an expanded viewBox. Report the
  concrete failing case with the expected and actual geometry; do not switch to copying children
  into a `<g>` without approval.
- `importNode`/serialization in `@xmldom/xmldom` duplicates or drops namespace declarations in a
  way that changes rendering. Report the serialized fragment.
- `exportSvg` returns text that `parseXmlDocument` rejects (should be impossible).

## Do not

- Solve, converge, or mutate any session during export.
- Add per-layer SVG downloads or a `<g>`-only variant.
- Change `exportSvg`’s reconstruction, tolerance, or viewBox-expansion behaviour.
- Touch the editor, view package, examples, or fixtures.

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[05](05-core-tests-and-fixtures-v3.md).
