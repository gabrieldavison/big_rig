import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import {
  allPathData,
  captureConsoleErrors,
  importExportableFixture,
  maxTokenDelta,
  meshCenters,
} from './editorHelpers';

const ASSETS_DIR = fileURLToPath(
  new URL('../../../md/features/001_initial_implementation/reviews/assets/', import.meta.url),
);
const WRITE_EVIDENCE = process.env['M3_WRITE_EVIDENCE'] === '1';

async function addPinAndMove(page: Page, dx: number, dy: number): Promise<string[]> {
  const original = await allPathData(page);
  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return original;

  await page.mouse.dblclick(center.x, center.y);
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
    .poll(async () => maxTokenDelta(await allPathData(page), original), { timeout: 15_000 })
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

      // Export may expand the root viewport to avoid cropping. Copy that
      // viewport onto the preview so this comparison measures geometry, not
      // framing differences.
      const previewDocument = new DOMParser().parseFromString(preview, 'image/svg+xml');
      const exportDocument = new DOMParser().parseFromString(exported, 'image/svg+xml');
      const previewRoot = previewDocument.documentElement;
      const exportRoot = exportDocument.documentElement;
      for (const name of ['viewBox', 'width', 'height', 'preserveAspectRatio']) {
        const value = exportRoot.getAttribute(name);
        if (value === null) previewRoot.removeAttribute(name);
        else previewRoot.setAttribute(name, value);
      }
      const alignedPreview = new XMLSerializer().serializeToString(previewDocument);

      const first = await rasterize(alignedPreview);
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
  const consoleCapture = captureConsoleErrors(page);

  await importExportableFixture(page);
  await addPinAndMove(page, 42, 24);

  const previewSvg = await page.evaluate(() => {
    const root = document.querySelector('[data-testid^="artwork-root-"][data-active="true"]');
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
  const exportedLayerSvg = await page.evaluate((text) => {
    const document = new DOMParser().parseFromString(text, 'image/svg+xml');
    const nested = document.querySelector('svg > g > svg');
    return nested === null ? text : new XMLSerializer().serializeToString(nested);
  }, exportedSvg);

  const comparison = await compareInBrowser(page, previewSvg, exportedLayerSvg);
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

  expect(consoleCapture.errors).toEqual([]);
});
