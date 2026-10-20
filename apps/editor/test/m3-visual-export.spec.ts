import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

const INK_GESTURE = fileURLToPath(
  new URL('../../../fixtures/ink-gesture.svg', import.meta.url),
);
const ASSETS_DIR = fileURLToPath(
  new URL('../../../md/features/001_initial_implementation/reviews/assets/', import.meta.url),
);
const WRITE_EVIDENCE = process.env['M3_WRITE_EVIDENCE'] === '1';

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

async function pathData(page: Page): Promise<string[]> {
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
  const original = await pathData(page);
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
  await page.mouse.move(startX + dx, startY + dy, { steps: 6 });
  await page.mouse.up();

  await expect
    .poll(async () => maxTokenDelta(await pathData(page), original), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  // Pointer-up flushes the export tolerance and React publishes the preview `d`.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );

  return original;
}

interface BrowserDiff {
  previewWidth: number;
  previewHeight: number;
  exportWidth: number;
  exportHeight: number;
  changedPixels: number;
  totalPixels: number;
  maxChannelDelta: number;
}

/** Render preview and export SVG into equal canvases and compare pixels. */
async function compareInBrowser(
  page: Page,
  previewSvg: string,
  exportedSvg: string,
): Promise<BrowserDiff> {
  return page.evaluate(
    async ({ preview, exported }) => {
      async function rasterize(text: string): Promise<ImageData> {
        const blob = new Blob([text], { type: 'image/svg+xml' });
        const url = URL.createObjectURL(blob);
        try {
          const image = new Image();
          image.src = url;
          await image.decode();
          const width = 480;
          const height = Math.round((width * image.naturalHeight) / image.naturalWidth);
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const context = canvas.getContext('2d');
          if (context === null) throw new Error('Canvas 2D context unavailable.');
          context.fillStyle = '#ffffff';
          context.fillRect(0, 0, width, height);
          context.drawImage(image, 0, 0, width, height);
          return context.getImageData(0, 0, width, height);
        } finally {
          URL.revokeObjectURL(url);
        }
      }

      const first = await rasterize(preview);
      const second = await rasterize(exported);
      let changedPixels = 0;
      let maxChannelDelta = 0;
      const length = Math.min(first.data.length, second.data.length);

      for (let index = 0; index < length; index += 4) {
        let pixelDelta = 0;
        for (let channel = 0; channel < 4; channel += 1) {
          const a = first.data[index + channel] ?? 0;
          const b = second.data[index + channel] ?? 0;
          pixelDelta = Math.max(pixelDelta, Math.abs(a - b));
        }
        maxChannelDelta = Math.max(maxChannelDelta, pixelDelta);
        if (pixelDelta > 8) changedPixels += 1;
      }

      return {
        previewWidth: first.width,
        previewHeight: first.height,
        exportWidth: second.width,
        exportHeight: second.height,
        changedPixels,
        totalPixels: first.width * first.height,
        maxChannelDelta,
      };
    },
    { preview: previewSvg, exported: exportedSvg },
  );
}

test('editor preview geometry and downloaded export render identically in Chromium', async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));

  await importFixture(page);
  await addPinAndMove(page, 42, 24);

  const previewSvg = await page.evaluate(() => {
    const root = document.querySelector('[data-testid="artwork-root"]');
    if (!(root instanceof SVGSVGElement)) throw new Error('Artwork root not mounted.');
    return new XMLSerializer().serializeToString(root);
  });

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('export-svg').click();
  const download = await downloadPromise;
  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  if (downloadPath === null) return;
  const exportedSvg = readFileSync(downloadPath, 'utf8');

  const comparison = await compareInBrowser(page, previewSvg, exportedSvg);
  // eslint-disable-next-line no-console
  console.log(
    `[m3] browser preview vs export: ${comparison.changedPixels}/${comparison.totalPixels} pixels ` +
      `(${((comparison.changedPixels / comparison.totalPixels) * 100).toFixed(4)}%), ` +
      `max channel delta ${comparison.maxChannelDelta}, ` +
      `${comparison.previewWidth}x${comparison.previewHeight} vs ` +
      `${comparison.exportWidth}x${comparison.exportHeight}`,
  );

  expect(comparison.previewWidth).toBe(comparison.exportWidth);
  expect(comparison.previewHeight).toBe(comparison.exportHeight);
  expect(comparison.changedPixels).toBe(0);

  if (WRITE_EVIDENCE) {
    mkdirSync(ASSETS_DIR, { recursive: true });
    const exportedPage = await page.context().newPage();
    try {
      const dataUrl = `data:image/svg+xml;base64,${Buffer.from(exportedSvg, 'utf8').toString('base64')}`;
      await exportedPage.setContent(
        `<html><body style="margin:0;background:#fff">` +
          `<img id="exported-artwork" alt="" src="${dataUrl}" style="display:block;width:480px"/>` +
          `</body></html>`,
      );
      await exportedPage.locator('#exported-artwork').waitFor({ state: 'visible' });
      await exportedPage.waitForFunction(() => {
        const image = document.querySelector('#exported-artwork');
        return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0;
      });
      await exportedPage.locator('#exported-artwork').screenshot({
        path: join(ASSETS_DIR, 'm3-browser-pose.png'),
      });
    } finally {
      await exportedPage.close();
    }
  }

  expect(consoleErrors).toEqual([]);
});
