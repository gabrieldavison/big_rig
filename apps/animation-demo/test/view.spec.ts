/**
 * Animation demo view-contract browser suite (task 09).
 *
 * These specs drive `window.bigRigView`, the demo's automation surface, exactly
 * as a host would: mount once, move a pin, restore the rest pose, transform the
 * display, read warnings, remount, and dispose. The demo UI is never clicked
 * here and the page starts paused through the reduced-motion preference.
 *
 * Definition-path skipping is covered by the editor suite and the view unit
 * tests (entry.md D8), not here.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, test, type ElementHandle, type Page } from '@playwright/test';

declare global {
  interface Window { bigRigView?: import('@big-rig/view').RigView }
}

const FIXTURE_DIR = fileURLToPath(new URL('../../../fixtures/', import.meta.url));
const SOURCE_PATH = `${FIXTURE_DIR}/ink-gesture.svg`;
const SOURCE_PATH_COUNT = 8;
const DISPOSED_MESSAGE = 'RigView has been disposed.';

function trackConsoleErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

/**
 * Open the demo deterministically paused, then let its initial scheduled frame
 * settle so the specs below can drive the view without the demo clock stepping
 * on the pose. Media emulation must happen before the first navigation.
 */
async function openDemo(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByTestId('animation-workspace')).toBeVisible();
  await page.waitForFunction(() => window.bigRigView !== undefined);
  await expect(page.getByTestId('animation-play')).toHaveText('Play');
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

/** Mounted artwork `d` values in document order (the pin overlay adds no paths). */
async function pathData(page: Page): Promise<string[]> {
  return page
    .getByTestId('animation-stage')
    .locator('svg path')
    .evaluateAll((paths) => paths.map((path) => path.getAttribute('d') ?? ''));
}

/** Source `d` values from the committed fixture, in document order. */
function filePathData(path: string): string[] {
  const svg = readFileSync(path, 'utf8');
  return Array.from(svg.matchAll(/<path\b[^>]*\sd="([^"]*)"/g), (match) => match[1] ?? '');
}

/** True when any path's `d` string differs (or the path counts do). */
function pathDataDiffers(first: readonly string[], second: readonly string[]): boolean {
  if (first.length !== second.length) return true;
  return first.some((value, index) => value !== second[index]);
}

/** Every attribute except `d`, read from a captured element handle. */
function pathAttributes(
  handle: ElementHandle,
): Promise<Array<[string, string]>> {
  return handle.evaluate((element) =>
    Array.from((element as Element).attributes)
      .filter((attribute) => attribute.name !== 'd')
      .map((attribute): [string, string] => [attribute.name, attribute.value]),
  );
}

test('mounts the artwork once with the expected path count', async ({ page }) => {
  const consoleErrors = trackConsoleErrors(page);
  await openDemo(page);

  await expect(page.getByTestId('animation-stage').locator('svg')).toHaveCount(1);
  await expect(page.getByTestId('animation-stage').locator('svg path')).toHaveCount(
    SOURCE_PATH_COUNT,
  );
  await expect(page.getByTestId('animation-paths')).toContainText(
    `${SOURCE_PATH_COUNT} paths patched`,
  );
  expect(await page.evaluate(() => window.bigRigView?.pathCount)).toBe(SOURCE_PATH_COUNT);

  expect(consoleErrors).toEqual([]);
});

test('setPin writes only d and never replaces mounted nodes', async ({ page }) => {
  await openDemo(page);

  const stage = page.getByTestId('animation-stage');
  const paths = stage.locator('svg path');
  const before = await pathData(page);
  expect(before).toHaveLength(SOURCE_PATH_COUNT);

  const handles = await paths.elementHandles();
  expect(handles).toHaveLength(SOURCE_PATH_COUNT);
  const attributesBefore = await Promise.all(handles.map(pathAttributes));

  const timing = await page.evaluate(() => {
    const view = window.bigRigView;
    if (view === undefined) return null;
    return view.setPin('pin-3', 58, 12);
  });
  expect(timing).not.toBeNull();
  expect(timing?.mode).toBe('full');
  expect(timing?.identity).toBe(false);
  expect(timing?.solveMs ?? 0).toBeGreaterThan(0);
  expect(timing?.paths ?? 0).toBeGreaterThan(0);

  await expect
    .poll(async () => pathDataDiffers(await pathData(page), before), { timeout: 15_000 })
    .toBe(true);

  // The very same elements are still mounted: no node was replaced.
  const connected = await Promise.all(
    handles.map((handle) => handle.evaluate((element) => element.isConnected)),
  );
  expect(connected).toEqual(handles.map(() => true));
  await expect(stage.locator('svg')).toHaveCount(1);
  await expect(paths).toHaveCount(SOURCE_PATH_COUNT);

  const attributesAfter = await Promise.all(handles.map(pathAttributes));
  expect(attributesAfter).toEqual(attributesBefore);

  // `paint()` reuses a solved field: it never solves.
  const paintTiming = await page.evaluate(() => {
    const view = window.bigRigView;
    if (view === undefined) return null;
    const field = view.session.solve();
    return view.paint(field, { tolerance: 0.05 });
  });
  expect(paintTiming).not.toBeNull();
  expect(paintTiming?.mode).toBe('paint');
  expect(paintTiming?.solveMs).toBe(0);
});

test('showRest restores the source geometry exactly', async ({ page }) => {
  await openDemo(page);
  const source = filePathData(SOURCE_PATH);
  expect(source).toHaveLength(SOURCE_PATH_COUNT);

  await page.evaluate(() => {
    const view = window.bigRigView;
    if (view === undefined) throw new Error('window.bigRigView is not available.');
    view.setPin('pin-3', 58, 12);
  });
  await expect
    .poll(async () => pathDataDiffers(await pathData(page), source), { timeout: 15_000 })
    .toBe(true);

  await page.evaluate(() => {
    const view = window.bigRigView;
    if (view === undefined) throw new Error('window.bigRigView is not available.');
    view.showRest();
  });

  expect(await pathData(page)).toEqual(source);
  expect(await page.evaluate(() => window.bigRigView?.pathCount)).toBe(SOURCE_PATH_COUNT);
});

test('setTransform is display-only and leaves export untouched', async ({ page }) => {
  await openDemo(page);

  const beforeD = await pathData(page);
  const beforeSvg = await page.evaluate(() => {
    const view = window.bigRigView;
    if (view === undefined) throw new Error('window.bigRigView is not available.');
    return view.exportSVG();
  });

  const appliedTransform = await page.evaluate(() => {
    const view = window.bigRigView;
    if (view === undefined) throw new Error('window.bigRigView is not available.');
    view.setTransform({ x: 5, y: -2, scale: 1.2 });
    return view.root.getAttribute('transform');
  });
  console.log(`[animation-demo] setTransform wrote "${String(appliedTransform)}"`);
  expect(appliedTransform).toBe('translate(5 -2) scale(1.2)');

  expect(await pathData(page)).toEqual(beforeD);
  expect(
    await page.evaluate(() => {
      const view = window.bigRigView;
      if (view === undefined) throw new Error('window.bigRigView is not available.');
      return view.exportSVG();
    }),
  ).toBe(beforeSvg);

  const resetTransform = await page.evaluate(() => {
    const view = window.bigRigView;
    if (view === undefined) throw new Error('window.bigRigView is not available.');
    view.setTransform({ x: 0, y: 0, scale: 1 });
    return view.root.getAttribute('transform');
  });
  expect(resetTransform).toBeNull();
});

test('fixed pins still warn through the unfiltered warning list', async ({ page }) => {
  await openDemo(page);

  const before = await page.evaluate(() => window.bigRigView?.warnings.length ?? 0);

  const after = await page.evaluate((initialCount) => {
    const view = window.bigRigView;
    if (view === undefined) throw new Error('window.bigRigView is not available.');
    view.setPin('pin-1', 10, 10);
    view.setPin('pin-1', 10, 10);
    const warnings = view.warnings;
    return {
      count: warnings.length,
      grewBy: warnings.length - initialCount,
      lastCodes: warnings.slice(-2).map((warning) => warning.code),
    };
  }, before);

  console.log(
    `[animation-demo] pin-1 fixed-pin warnings: ${before} -> ${after.count} ` +
      `(+${after.grewBy}), last codes ${JSON.stringify(after.lastCodes)}`,
  );
  expect(after.grewBy).toBe(2);
  expect(after.lastCodes).toEqual(['pin-fixed', 'pin-fixed']);
});

test('remount rebuilds the DOM at rest and render restores the pose', async ({ page }) => {
  await openDemo(page);
  const source = filePathData(SOURCE_PATH);

  await page.evaluate(() => {
    const view = window.bigRigView;
    if (view === undefined) throw new Error('window.bigRigView is not available.');
    view.setPin('pin-3', 58, 12);
  });
  await expect
    .poll(async () => pathDataDiffers(await pathData(page), source), { timeout: 15_000 })
    .toBe(true);

  await page.evaluate(() => {
    const view = window.bigRigView;
    if (view === undefined) throw new Error('window.bigRigView is not available.');
    view.remount();
  });

  const stage = page.getByTestId('animation-stage');
  await expect(stage.locator('svg')).toHaveCount(1);
  const remounted = await pathData(page);
  expect(remounted).toHaveLength(SOURCE_PATH_COUNT);
  expect(remounted).toEqual(source);

  const renderTiming = await page.evaluate(() => {
    const view = window.bigRigView;
    if (view === undefined) throw new Error('window.bigRigView is not available.');
    return view.render();
  });
  expect(renderTiming.mode).toBe('full');

  await expect
    .poll(async () => pathDataDiffers(await pathData(page), source), { timeout: 15_000 })
    .toBe(true);
});

test('dispose detaches the root, locks the view, and is idempotent', async ({ page }) => {
  await openDemo(page);

  await page.evaluate(() => {
    const view = window.bigRigView;
    if (view === undefined) throw new Error('window.bigRigView is not available.');
    view.dispose();
  });
  await expect(page.getByTestId('animation-stage').locator('svg')).toHaveCount(0);

  const secondDispose = await page.evaluate(() => {
    const view = window.bigRigView;
    if (view === undefined) throw new Error('window.bigRigView is not available.');
    try {
      view.dispose();
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  });
  expect(secondDispose).toBeNull();

  const renderError = await page.evaluate(() => {
    const view = window.bigRigView;
    if (view === undefined) throw new Error('window.bigRigView is not available.');
    try {
      view.render();
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  });
  expect(renderError).toBe(DISPOSED_MESSAGE);
});
