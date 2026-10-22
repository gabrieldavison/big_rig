# 03 — `purifySvgText` and `pairPathIndexes`

Batch B · Depends on: 01, 02 · Blocks: 04, 07.

## Goal

Add the second half of the pure layer:

- `purifySvgText` — the single owner of the browser-side DOMPurify configuration, plus the
  `parsererror` check. It returns the cleaned SVG string or throws a readable error.
- `pairPathIndexes` — the record→mounted-path algorithm expressed over `d` strings, so it is fully
  testable in Node without a DOM.

No mounting or element mutation in this task.

---

## Read first

- [../plan.md](../plan.md) §2 "Pure layer", §3.2, §3.4, §5.1.
- [../investigation.md](../investigation.md) §3.1 (three sanitizer copies), §3.7 (test environments),
  §5 D9–D10.
- [entry.md](entry.md) decision D6, assumption A1.
- `apps/editor/src/import/importSvg.ts:18-69` (config, `purifyCanonicalSvg`, error text).
- `apps/runtime-example/src/dom.ts:18-62` and `apps/animation-demo/src/artwork.ts:13-47` (the other
  two copies).
- `apps/animation-demo/src/artwork.ts:53-121` (`isRenderedRecord`, `pairRenderedPaths` — the
  behaviour being extracted).
- `packages/core/src/svg/document.ts:38-49` (`PathElementRecord.originalPathData`).
- `packages/core/test/svg/document.test.ts` (Node parsing style).

---

## Confirmed context

- All three apps use the identical DOMPurify config:
  `USE_PROFILES: { svg: true, svgFilters: true }`, `ALLOW_DATA_ATTR: false`,
  `FORBID_TAGS: ['script', 'foreignObject', 'iframe', 'object', 'embed']`,
  `FORBID_ATTR: ['src', 'srcset']`, `RETURN_TRUSTED_TYPE: false`.
- The editor's post-sanitize `parsererror` message is
  `The SVG could not be prepared for rendering: <text>`; the editor additionally validates an `<svg>`
  root (kept there, D6).
- `dompurify` v3 imports cleanly in Node but `isSupported === false` and `sanitize` is not a
  function. Calling it must therefore fail with an intentional, readable error rather than a
  `TypeError`.
- Vitest is `environment: 'node'`; no `jsdom`/`happy-dom` is installed (D10 forbids adding one).
- `pairRenderedPaths` today: builds a queue per `originalPathData`, iterates
  `root.querySelectorAll('path')` in document order, shifts the matching record, and returns only
  rendered records. The new pure function keeps the queue/document-order semantics and returns
  indexes instead of elements.
- `parsed.paths` includes definition paths, and a mounted document's `querySelectorAll('path')` also
  includes them. Pairing must be container-agnostic; `deformedPathData` decides what to paint.

---

## Contract

### 1. `packages/view/src/sanitize.ts`

```ts
import DOMPurify, { type Config } from 'dompurify';

export interface PurifyOptions {
  /** Override the shared SVG profile. Defaults to the repository-wide config. */
  config?: Config;
}

export function purifySvgText(text: string, options?: PurifyOptions): string;
```

Rules:

1. The default config is exactly the five settings listed above, defined once in this module
   (module-private).
2. If DOMPurify is unavailable (`DOMPurify.isSupported !== true` or
   `typeof DOMPurify.sanitize !== 'function'`), throw
   `Error('SVG sanitization requires a browser DOM; DOMPurify is not supported in this environment.')`.
3. Otherwise sanitize with `options?.config ?? DEFAULT_CONFIG`, coerce the result to a string
   (Trusted Types safety, as the apps do today), then parse the cleaned text with
   `new DOMParser().parseFromString(cleaned, 'image/svg+xml')`.
4. If the parsed document contains a `parsererror`, throw
   `Error('The SVG could not be prepared for rendering: ' + <parsererror text or 'invalid XML after sanitization'>)`.
5. Return the cleaned text. Do not validate the root element here (D6); do not re-insert the text
   into the live document.

### 2. `packages/view/src/pairing.ts`

```ts
export function pairPathIndexes(
  mountedPathData: readonly string[],
  records: readonly PathElementRecord[],
): (number | null)[];
```

Rules:

1. Result is aligned with `records`; each entry is an index into `mountedPathData` or `null`.
2. Build one queue of mounted indexes per distinct `d` string, preserving mounted array order.
3. Visit records in their given order and take the **first unused** mounted index whose `d` equals
   `record.originalPathData`. That is the current queue/document-order semantics.
4. A record with no remaining match → `null`. A mounted entry with no matching record is ignored
   (it is not returned anywhere).
5. Each mounted index is used at most once. Empty `d` strings never match a record.
6. Pure: no DOM, no `querySelectorAll`, no element references, no mutation of inputs.

### 3. `packages/view/src/index.ts`

Export `purifySvgText`, the `PurifyOptions` type, and `pairPathIndexes`.

---

## Tests

Import the modules under test from `../src/sanitize.js` and `../src/pairing.js` (not the barrel),
so the Node tests never load the DOM-facing `view.ts`.

### `packages/view/test/sanitize.test.ts` (new)

- Importing the module in Node does not throw.
- `purifySvgText('<svg xmlns="…"></svg>')` in Node throws an `Error` whose message contains
  `browser DOM` and `DOMPurify` — it is not a `TypeError` about `sanitize`.
- Passing `{ config: {} }` does not change that (the environment check runs first).
- Do not attempt to assert sanitizer output in Node (A1).

### `packages/view/test/pairing.test.ts` (new)

Use plain strings and minimal `PathElementRecord`-shaped objects; no parsing needed
(`{ originalPathData } as PathElementRecord` is acceptable inside the test).

1. Exact order: records `[A, B, C]`, mounted `[A, B, C]` → `[0, 1, 2]`.
2. Duplicate `d`: records `[X, X]`, mounted `[X, X]` → `[0, 1]`; mounted `[X]` → `[0, null]`.
3. Unmatched mounted entries: mounted `[Z, A]`, records `[A]` → `[1]`; extra mounted entries are
   ignored.
4. A record with no mounted value yields `null` and does not shift later entries.
5. Empty mounted or empty records → `[]`.
6. Empty string mounted entries are skipped.
7. Definition-path records pair like any other record (container skipping is not this function's
   job) — assert with a record described as a `clipPath` child that still pairs.

---

## Validation

```bash
npm run typecheck
npm test
npm run build
```

Also confirm:

- `packages/view/src/pairing.ts` has no imports from DOM types and no `document`/`window`.
- The sanitizer config text exists only in `packages/view/src/sanitize.ts` (the three app copies are
  removed in tasks 06–08, not here).
- No `jsdom`/`happy-dom` dependency added.

---

## Acceptance criteria

- One shared sanitizer config and one shared `parsererror` check in the view package.
- `purifySvgText` fails predictably outside a browser and preserves the editor's error wording.
- `pairPathIndexes` reproduces the animation demo's queue/document-order semantics, including
  duplicates, and is unit-tested.
- Barrel exports exactly `purifySvgText`, `PurifyOptions`, `pairPathIndexes` from this task.

## Out of scope / do not change

- Do not edit any app yet; do not delete the three DOMPurify copies.
- Do not add a DOM test environment or a new browser project.
- Do not validate the root `<svg>` in `purifySvgText`; the editor keeps its check.
- Do not add pairing that depends on element identity or ordinals.

## Stop conditions

- DOMPurify cannot be imported in Node at all (module-load throw) → stop and report; the pure barrel
  must remain importable by Node tests.
- A pairing test needs a different semantic than queue order to pass → stop and report instead of
  changing the documented algorithm.
- Any existing test needs modification → stop and report.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the exact Node error text from `purifySvgText`, and the pairing cases covered.
