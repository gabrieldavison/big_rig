import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import {
  allPathData,
  captureConsoleErrors,
  importExportableFixture,
  maxTokenDelta,
  meshCenters,
} from './editorHelpers';

async function addPinAndMove(page: Page, dx: number, dy: number): Promise<string[]> {
  const original = await allPathData(page);
  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return original;

  await page.getByTestId('tool-add-pin').click();
  await page.mouse.click(center.x, center.y);
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();

  const pin = page.getByTestId('pin-pin-1');
  const box = await pin.boundingBox();
  expect(box).not.toBeNull();
  if (box === null) return original;

  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + dx, startY + dy, { steps: 4 });
  await page.mouse.up();

  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), original), {
      timeout: 15_000,
    })
    .toBeGreaterThan(0.001);

  return original;
}

test('Export SVG downloads a valid deformed vector document after moving a pin', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);

  await importExportableFixture(page);
  await addPinAndMove(page, 42, 24);

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('export-svg').click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toMatch(/^ink-gesture-deformed\.svg$/);
  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  if (downloadPath === null) return;

  const svg = readFileSync(downloadPath, 'utf8');
  expect(svg).toMatch(/^<svg\b/);
  expect((svg.match(/<path\b/g) ?? []).length).toBe(8);
  expect(svg).not.toMatch(/<script\b/i);
  expect(svg).not.toMatch(/<image\b/i);
  expect(svg).not.toMatch(/\son[a-z]+\s*=/i);
  expect(svg).not.toMatch(/NaN|Infinity/);
  expect(svg).not.toMatch(/\b(?:href|src|srcset)\s*=\s*["'](?!#)/i);

  // A browser parser and layout engine must accept the downloaded document and
  // still see 8 genuine vector paths (no raster fallback).
  const browser = await page.evaluate((text) => {
    const document = new DOMParser().parseFromString(text, 'image/svg+xml');
    const parseError = document.querySelector('parsererror');
    const paths = Array.from(document.querySelectorAll('path'));
    return {
      error: parseError?.textContent?.trim() ?? null,
      rootName: document.documentElement.localName.toLowerCase(),
      pathCount: paths.length,
      imageCount: document.querySelectorAll('image').length,
      firstPathData: paths[0]?.getAttribute('d') ?? '',
      viewBox: document.documentElement.getAttribute('viewBox'),
    };
  }, svg);

  expect(browser.error).toBeNull();
  expect(browser.rootName).toBe('svg');
  expect(browser.pathCount).toBe(8);
  expect(browser.imageCount).toBe(0);
  expect(browser.firstPathData).toContain('M');
  expect(browser.firstPathData).not.toMatch(/NaN|Infinity/);
  // The local ARAP pose stays inside the source viewport. Export keeps a valid
  // viewBox that fully contains the original source box instead of cropping it;
  // expanding beyond the source is optional, not required.
  expect(browser.viewBox).not.toBeNull();
  const viewBox = (browser.viewBox ?? '').trim().split(/\s+/).map(Number);
  expect(viewBox).toHaveLength(4);
  expect(viewBox.every((value) => Number.isFinite(value))).toBe(true);
  const [x = 0, y = 0, width = 0, height = 0] = viewBox;
  const sourceViewBox = [
    11.969478988647461,
    -0.8742710113525392,
    55.97249526977539,
    81.67250747680664,
  ] as const;
  expect(x).toBeLessThanOrEqual(sourceViewBox[0]);
  expect(y).toBeLessThanOrEqual(sourceViewBox[1]);
  expect(x + width).toBeGreaterThanOrEqual(sourceViewBox[0] + sourceViewBox[2]);
  expect(y + height).toBeGreaterThanOrEqual(sourceViewBox[1] + sourceViewBox[3]);
  expect(width).toBeGreaterThan(0);
  expect(height).toBeGreaterThan(0);

  await expect(page.getByTestId('status-message')).toContainText(/Exported ink-gesture-deformed\.svg/);
  expect(consoleCapture.errors).toEqual([]);
});
