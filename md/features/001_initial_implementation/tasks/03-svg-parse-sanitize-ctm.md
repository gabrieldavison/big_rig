# 03 — SVG parsing, sanitization, CTM accumulation

Batch A (M1) · Depends on: 01, 02 · Blocks: 06, 07, 15, 16.

## Goal

Turn an SVG string into a safe, headless document model: root dimensions/viewBox, path
element records, per-element transforms to root viewBox space, warnings for unsupported
content, and a sanitizer that prevents scripts or external resource loads. No rendering and
no mesh generation in this task.

## Read first

- [../plan.md](../plan.md) §5.8 (CTM/export), §9 (security), §3.2 (constraints).
- [../investigation.md](../investigation.md) §3.1 (artwork structure), §8 (risks).
- Task 02 geometry/affine/path modules.

## Contract

Create modules under `packages/core/src/svg/`:

1. `sanitize.ts`:
   - `sanitizeSvgText(svgText, limits?): { svgText: string; warnings: Warning[] }`.
   - Strip or reject (with a warning) `<script>`, event handler attributes (`on*`),
     `javascript:` URLs, `<foreignObject>` executable content, and external
     `href`/`xlink:href` values. Do not load or fetch anything.
   - Reject external CSS `url(...)`/`@import`; preserve safe presentation attributes and
     safe `<style>` content.
   - Enforce file-size and path-count limits with clear errors.
   - Do not use DOMPurify in core; the editor adds it as a second boundary in task 07.
2. `document.ts`:
   - Use `@xmldom/xmldom` for parsing/serialization; no browser DOM or `getCTM`.
   - `parseSvg(svgText, options?): ParsedSvg`.
   - `ParsedSvg` includes: sanitized original text, root `viewBox`, `width`, `height`,
     `PathElementRecord[]`, warnings, and the parsed document.
   - `PathElementRecord` includes: element reference, original `d`, normalized path (task 02),
     fill rule (`nonzero`/`evenodd`), and `ctm` to root viewBox user space.
   - Preserve unsupported safe elements (text, image, filters, masks, clip paths, `use`) in
     the document and report one warning per unsupported kind.
3. `ctm.ts`:
   - `getCtmToRoot(element, root): AffineMatrix`.
   - Accumulate ancestor `transform` attributes and nested `<svg>` viewBox/x/y transforms.
   - Do **not** apply the root viewBox→viewport transform; path coordinates are already in
     root viewBox user space.
4. Export the public functions/types from the core index.

## Validation

Add Vitest tests under `packages/core/test/svg/` covering:

- the fixture parses with 8 path records, 112 subpaths, no warnings;
- scripts, `onload`, `javascript:` URLs, and external `href` values are stripped or rejected;
- external CSS URLs are rejected;
- group transforms accumulate correctly (compare with a browser-verified matrix);
- nested `<svg>` with its own viewBox maps correctly;
- negative-origin viewBox is preserved;
- text/image/filter/mask/use content is preserved with warnings;
- malformed XML and over-limit inputs fail with actionable errors.

Run:

```bash
npm run typecheck
npx vitest run packages/core/test/svg
```

## Acceptance criteria

- The fixture is parsed safely and no scripts/external resources can survive.
- CTMs map path geometry into root viewBox coordinates correctly.
- Unsupported safe content is preserved and warned, not silently dropped.
- The parser works in Node and browser builds without DOM globals.
- No rendering, rasterization, meshing, or solver code is introduced.

## Out of scope / do not change

- Do not render or insert the SVG into a page (task 07).
- Do not rasterize, mesh, deform, or export.
- Do not use DOMPurify in core.
- Do not edit the fixture or planning artifacts.

## Stop conditions

- `@xmldom/xmldom` cannot preserve the required document structure → stop and report the
  specific limitation; do not switch to a browser-only parser without approval.
- A security rule cannot be implemented without dropping safe content → report the
  trade-off; prefer preserving with a warning over silent removal.
- Nested `<svg>`/transform semantics remain ambiguous → stop and report; do not guess.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. List the exact sanitizer rules and any unsupported constructs.
