# 06 — E2E spec, docs, and final gate

Batch E · Depends on: 01–05 · Blocks: —.

**Status:** Not started.
**Files expected to change:** `apps/editor/e2e/animation.spec.ts` (new),
`apps/editor/test/editorHelpers.ts`, `README.md`, `docs/ui-guidelines.md`,
`docs/technical-approach.md`.

## Goal

Add a Playwright E2E spec covering the frame/export/onion-skin flow, update the docs to match
shipped behavior, and run the final whole-repository gate. No source or test-logic changes; if a
defect surfaces, report it for a follow-up task rather than fixing it here.

---

## Read first

- [../plan.md](../plan.md) §6–§9.
- [../investigation.md](../investigation.md) §5–§8.
- [entry.md](entry.md) decisions D1–D9; amendments A-3, A-4.
- `apps/editor/test/editorHelpers.ts` (`importFixture`, `dragPin`, `addPinAt`, `showInspectorTab`,
  `readPins`, `waitForPose`), `apps/editor/e2e/editor.smoke.spec.ts` (spec style), `playwright.config.ts`.
- `README.md` §Commands/§It is not/§Known limitations, `docs/ui-guidelines.md`,
  `docs/technical-approach.md`.

---

## Confirmed context

- Playwright project `editor` matches `e2e/**/*.spec.ts` and `test/**/*.spec.ts`
  (`playwright.config.ts` L24); the new spec belongs at `apps/editor/e2e/animation.spec.ts`. Vitest
  excludes `**/e2e/**`, so the spec runs only under `npm run test:e2e`.
- `showInspectorTab` (editorHelpers L412) is typed `'pins' | 'layers' | 'document'` and must gain
  `'animation'` (A-3). `fflate`'s `unzipSync` is available in the Node test process to assert ZIP
  contents.
- `importFixture` loads `ink-gesture.svg` (no pins). The spec must add pins via `addPinAt` +
  `dragPin` before animating.

---

## Contract

### 1. `apps/editor/test/editorHelpers.ts`

Widen the `showInspectorTab` `tab` parameter type to `'pins' | 'layers' | 'document' | 'animation'`
(A-3). No behavior change otherwise.

### 2. `apps/editor/e2e/animation.spec.ts` (new)

Using the shared helpers, assert the stop-motion flow:

1. **Tab + frames**: `importFixture`, switch to the Animation tab (`showInspectorTab(page,
   'animation')`), assert the hint and empty state, click `animation-add`, assert one frame row and
   an enabled export button (when frames exist).
2. **Pose capture**: add a pin on the artwork (`addPinAt`), drag it (`dragPin`) and record the
   pose (`readPins` / `waitForPose`); `animation-add` a second frame; drag the pin differently;
   assert `animationSelectFrame` switching re-applies each frame's pin positions.
3. **Onion skin**: with two frames and frame 1 active, assert a ghost element
   `[data-testid^="ghost-layer-"]` is present; selecting frame 0 (no previous) asserts the ghost is
   absent.
4. **Export**: click `animation-export`, wait for the download, assert the suggested filename ends
   with `-frames.zip`; read the download path, `unzipSync(readFileSync(path))`, assert N entries
   named `frame-001.svg` … (one per frame) and each entry's text starts with `<svg`.

### 3. Docs

- `README.md`: add an **Animation** workflow bullet; amend the "no animation timeline" limitation
  (still no video export/persistence, but now session-only stop-motion preview + ZIP frame export);
  note `fflate` under the package/dependency note if the README lists dependencies.
- `docs/ui-guidelines.md`: add the Animation tab contract (frame list, transport, FPS, export,
  onion skin, session-only note).
- `docs/technical-approach.md`: add a short "Stop-motion animation (session-only)" section
  documenting the frame-apply determinism invariant and the non-history apply path.

### 4. Final gate

```bash
npm run typecheck
npm test
npm run build
npx playwright test --project=editor apps/editor/e2e/animation.spec.ts
```

All green; `npm test` includes the new `apps/editor/test/animation*.test.ts` files.

---

## Validation

```bash
grep -nE "animation|Animation|frames|fflate" README.md docs/ui-guidelines.md docs/technical-approach.md
```

- Docs reference the shipped control/test-ids and the `-frames.zip` output; no stale claims (e.g.
  no claim of persistence or simplification).

---

## Stop conditions

- A root gate is red and cannot be attributed to a task already logged (report the failing
  file/test; do not fix it here).
- The E2E fails in a way that contradicts the contract (report; this is a defect, not a doc fix).

## Do not

- Change source, store, or export logic (01–05 are closed).
- Add a Playwright spec beyond `apps/editor/e2e/animation.spec.ts`.
- Claim persistence, simplification, or video export in the docs.
- Rewrite historical feature docs (`md/features/001`–`010`).

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log). This is the final task; report the
feature as complete for independent review.
