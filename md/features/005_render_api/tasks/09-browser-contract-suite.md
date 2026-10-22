# 09 — Animation-demo Playwright project and view contract specs

Batch F · Depends on: 05, 08 · Blocks: 10, 11.

## Goal

Add the `animation-demo` Playwright project on port 4782 and a spec that exercises the `RigView`
contract in a real browser:

- mount produces the expected path count;
- `setPin` changes only `d`, with no node replacement;
- `showRest` restores the source geometry;
- `setTransform` changes no `d` and does not affect `exportSVG`;
- fixed pins still warn through `view.warnings`;
- `remount` and `dispose` behave as documented.

Definition-path skipping is covered by task 07's editor spec and task 02's unit test, not here (D8).

---

## Read first

- [../plan.md](../plan.md) §5.2 (browser validation), §5.4.
- [entry.md](entry.md) decisions D1, D3–D5, D7, D8; execution rule 8.
- `playwright.config.ts` (projects, `webServer`, ports, `reuseExistingServer`).
- `apps/animation-demo/src/main.ts` (task 08: `window.bigRigView`, `mountRig`, badges),
  `apps/animation-demo/src/ui.ts` (test ids), `apps/animation-demo/src/demo.ts` (paused/playing).
- `apps/animation-demo/vite.config.ts` (port 4782, strict).
- `apps/runtime-example/test/runtime.spec.ts` (style: helpers, `artworkPathData`, console capture).
- `fixtures/ink-gesture.svg` (8 paths) — the demo's source.
- Task 05 output: `RigView` API and error messages.

---

## Confirmed context

- The demo starts paused when `prefers-reduced-motion: reduce`; `page.emulateMedia` before `goto`
  makes the initial state deterministic.
- `animation-stage` is the container; the mounted root is a direct child `<svg>`. `animation-paths`
  shows `${pathCount} paths patched`.
- `window.bigRigView` is set by task 08 and exposes `session`, `root`, `warnings`, `pathCount`,
  `render`, `paint`, `showRest`, `setPin`, `setPins`, `setTransform`, `exportSVG`, `remount`,
  `dispose`.
- The rig's saved pose is non-identity; `pin-1` and `pin-2` are fixed (investigation §3.4),
  `session.setPinPosition` on them appends a `pin-fixed` warning each call.
- `setTransform({x:5,y:-2,scale:1.2})` with no base transform yields
  `translate(5 -2) scale(1.2)`.
- The demo's paused tolerance is `CURVE_TOLERANCE` (0.01); playing is `PREVIEW_CURVE_TOLERANCE`
  (0.05) and full solve is preserved. Do not assert playback timing.
- There is no existing `animation-demo` Playwright project; `apps/animation-demo/test/animation.test.ts`
  must remain a Vitest file (not matched by `*.spec.ts`).

---

## Contract

### 1. `playwright.config.ts`

1. Add `const ANIMATION_URL = 'http://localhost:4782';` next to the runtime constant.
2. Add one project:

```ts
{
  name: 'animation-demo',
  testDir: './apps/animation-demo',
  testMatch: ['test/**/*.spec.ts'],
  use: { ...devices['Desktop Chrome'], baseURL: ANIMATION_URL },
}
```

3. Add one `webServer` entry:

```ts
{
  command: 'npm run dev:animation',
  url: ANIMATION_URL,
  reuseExistingServer: !process.env['CI'],
  timeout: 120_000,
}
```

4. Do not change the editor or runtime project entries.

### 2. `apps/animation-demo/test/view.spec.ts` (new)

Declare the automation surface in the spec:

```ts
declare global {
  interface Window { bigRigView?: import('@big-rig/view').RigView }
}
```

Helper `openDemo(page)`:

- `await page.emulateMedia({ reducedMotion: 'reduce' })` **before** `goto('/')`;
- `await page.goto('/')`;
- `await expect(page.getByTestId('animation-workspace')).toBeVisible()`;
- `await page.waitForFunction(() => window.bigRigView !== undefined)`.

Add a local `pathData(page)` helper: `animation-stage svg path` → `d` array in document order.

Tests:

1. **Mount count.** 8 mounted paths; `animation-paths` badge contains `8 paths patched`;
   `await page.evaluate(() => window.bigRigView?.pathCount)` is `8`.
2. **`setPin` writes only `d`, never replaces nodes.**
   - Capture element handles for every path and one attribute snapshot (name/value pairs) per path.
   - `const timing = await page.evaluate(() => window.bigRigView?.setPin('pin-3', 58, 12))`.
   - Assert `timing.mode === 'full'`, `timing.identity === false`, `timing.solveMs > 0`, and
     `timing.paths > 0`.
   - Poll until at least one `d` changes.
   - Assert every captured handle still `isConnected`, the stage still contains exactly one `<svg>`,
     and every non-`d` attribute is unchanged. (Compare `getAttributeNames()`/values, excluding `d`.)
   - Then, in the page, solve once and paint the same field:
     `const t = view.paint(view.session.solve(), { tolerance: 0.05 })`; assert `t.mode === 'paint'`,
     `t.solveMs === 0`. This is the "paint never solves" contract.
3. **`showRest` restores the source.** Call `view.setPin('pin-3', 58, 12)` first, then `showRest()`
   and expect the `d` array to equal the `d` values extracted from `fixtures/ink-gesture.svg` exactly
   (same helper as the runtime spec's `filePathData`). Also assert `pathCount` is unchanged.
4. **`setTransform` is display-only.**
   - Capture `const beforeD = await pathData(page)` and `const beforeSvg = view.exportSVG()`.
   - `view.setTransform({ x: 5, y: -2, scale: 1.2 })`.
   - Root `transform` attribute equals `translate(5 -2) scale(1.2)`.
   - `await pathData(page)` equals `beforeD`; `view.exportSVG()` equals `beforeSvg`.
   - `setTransform({ x: 0, y: 0, scale: 1 })` → `transform` attribute is `null`.
5. **Fixed pins warn, unfiltered.** `view.setPin('pin-1', 10, 10)` twice; assert `view.warnings.length`
   grew by 2 and the last two warnings have `code === 'pin-fixed'`. Do not assert message text.
6. **`remount` rebuilds and returns to rest.** Apply a pose, `view.remount()`; assert one `<svg>`,
   8 paths, and `d` equal to the source fixture. Then `view.render()` and poll until the saved pose
   is back (geometry differs from source).
7. **`dispose` detaches and locks.** `view.dispose()`; assert the stage has no `svg` child, a second
   `dispose()` does not throw, and `view.render()` throws an error whose message is
   `RigView has been disposed.` (use `page.evaluate` with a try/catch returning the message).

Capture console errors as the runtime spec does and assert none in test 1.

---

## Validation

```bash
npm run typecheck
npx playwright test --project=animation-demo
npm run test:e2e              # editor + runtime + animation
npm run test:e2e:editor
npm run test:e2e:runtime
npm run build
```

If a stale server holds 4782 (or 24780/4781), use the isolated config from
[entry.md](entry.md) execution rule 8 and say which config was used.

Recording evidence:

- Report the number of specs and the pass/skip count per project.
- If a test is flaky, report the failing step and the observed values instead of adding retries or
  sleeps.

---

## Acceptance criteria

- `animation-demo` is a Playwright project with a `webServer` on 4782 and does not disturb the other
  projects.
- The specs prove: one mount, `d`-only updates, no node replacement, identity restore, display-only
  transform, unfiltered fixed-pin warnings, remount, and dispose.
- All three Playwright projects pass together.
- The demo's Vitest file is unchanged and still runs under `vitest`.

## Out of scope / do not change

- Do not change the demo UI or add test-only buttons/controls (the `window.bigRigView` hook from
  task 08 is the only surface).
- Do not assert absolute timings, FPS, or animation easing.
- Do not add definition-path specs here (D8).
- Do not change the editor/runtime specs, ports, or `reuseExistingServer` policy.
- Do not add new dependencies.

## Stop conditions

- The demo cannot be paused deterministically (media emulation ignored) → report the observed
  playing state; do not add sleeps.
- A contract assertion fails because the implementation differs → stop and report the failing
  expectation; do not weaken the spec.
- Adding the project breaks the editor/runtime projects or their ports → stop and report the port
  collision.
- A test requires changing the demo or view API → stop and report.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the per-project pass/skip counts, the exact transform string observed, and the
`pin-fixed` warning counts.
