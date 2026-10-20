import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

const INK_GESTURE = fileURLToPath(
  new URL('../../../fixtures/ink-gesture.svg', import.meta.url),
);

interface MeshCenter {
  rootX: number;
  rootY: number;
  x: number;
  y: number;
}

async function importFixture(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(INK_GESTURE);
  await expect(page.getByTestId('artwork-root')).toBeVisible();
  await expect(page.getByTestId('mesh-overlay')).toBeVisible();
  await expect(page.getByTestId('export-svg')).toBeEnabled();
}

async function meshCenters(page: Page, count = 1): Promise<MeshCenter[]> {
  return page.evaluate((wanted) => {
    const wire = document.querySelector('[data-testid="mesh-wireframe"]');
    const canvas = document.querySelector('[data-testid="artboard-svg"]');
    if (!(wire instanceof SVGPathElement) || !(canvas instanceof SVGSVGElement)) return [];

    const tokens = (wire.getAttribute('d') ?? '').match(
      /-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi,
    );
    const values = (tokens ?? []).map(Number);
    const triangles: { area: number; x: number; y: number }[] = [];

    for (let index = 0; index + 5 < values.length; index += 6) {
      const x0 = values[index] ?? 0;
      const y0 = values[index + 1] ?? 0;
      const x1 = values[index + 2] ?? 0;
      const y1 = values[index + 3] ?? 0;
      const x2 = values[index + 4] ?? 0;
      const y2 = values[index + 5] ?? 0;
      const area = Math.abs((x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0));
      triangles.push({ area, x: (x0 + x1 + x2) / 3, y: (y0 + y1 + y2) / 3 });
    }

    triangles.sort((first, second) => second.area - first.area);
    const matrix = canvas.getScreenCTM();
    if (matrix === null) return [];

    return triangles.slice(0, wanted).map((triangle) => {
      const point = canvas.createSVGPoint();
      point.x = triangle.x;
      point.y = triangle.y;
      const screen = point.matrixTransform(matrix);
      return { rootX: triangle.x, rootY: triangle.y, x: screen.x, y: screen.y };
    });
  }, count);
}

async function allPathData(page: Page): Promise<string[]> {
  return page
    .getByTestId('artwork-root')
    .locator('path')
    .evaluateAll((paths) => paths.map((path) => path.getAttribute('d') ?? ''));
}

function numericTokens(d: string): number[] {
  return (d.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? []).map(Number);
}

function maxTokenDelta(first: readonly string[], second: readonly string[]): number {
  let worst = 0;
  for (let pathIndex = 0; pathIndex < Math.max(first.length, second.length); pathIndex += 1) {
    const a = numericTokens(first[pathIndex] ?? '');
    const b = numericTokens(second[pathIndex] ?? '');
    if (a.length !== b.length) return Number.POSITIVE_INFINITY;
    for (let index = 0; index < a.length; index += 1) {
      worst = Math.max(worst, Math.abs((a[index] ?? 0) - (b[index] ?? 0)));
    }
  }
  return worst;
}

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
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));

  await importFixture(page);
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
  expect(svg).toMatch(/viewBox="11\.969478988647461 -0\.8742710113525392 /);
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
  expect(browser.viewBox).toBe(
    '11.969478988647461 -0.8742710113525392 55.97249526977539 81.67250747680664',
  );

  await expect(page.getByTestId('status-message')).toContainText(/Exported ink-gesture-deformed\.svg/);
  expect(consoleErrors).toEqual([]);
});
