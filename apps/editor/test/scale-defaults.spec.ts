/**
 * Scale-aware mesh defaults in the editor (task 04).
 *
 * A fresh import derives dilation/simplify/target edge from the document scale
 * (plan §3.1, §3.5) and the Document → Mesh panel shows the resolved concrete
 * numbers. These tests use an inline large-viewBox document so the browser suite
 * never pays for `fixtures/big_test.svg` (610 KB, 974 paths; manual asset only).
 *
 * Measured for this document at the default 2048 px raster: 2030 vertices /
 * 4030 triangles / 3 components, no warnings, and calibrated options
 * dilation 10.257, simplify 3.419, target edge 40.45.
 */
import { expect, test } from '@playwright/test';

import {
  captureConsoleErrors,
  detailsNumber,
  expectImported,
  expectWarningsBadgeAbsent,
  filePayload,
  showInspectorTab,
} from './editorHelpers';

const LARGE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2427 3501">' +
  '<path fill="#000" d="M300 300 H1200 V1600 H300 Z ' +
  'M1500 500 H2200 V1200 H1500 Z M500 2000 H1900 V3200 H500 Z"/></svg>';

/** Import the inline document and land in the Document inspector tab. */
async function importLarge(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/?bridge=off');
  await page
    .getByTestId('file-input')
    .setInputFiles(filePayload('large-viewbox.svg', 'image/svg+xml', LARGE_SVG));
  await expectImported(page);
  await showInspectorTab(page, 'document');
}

async function openMeshAdvanced(page: import('@playwright/test').Page): Promise<void> {
  const meshAdvanced = page.getByTestId('mesh-advanced');
  await meshAdvanced.locator('summary').click();
  await expect(meshAdvanced).toHaveAttribute('open', '');
  await expect(page.getByTestId('inspector-mesh-simplify')).toBeVisible();
}

test('a fresh large-viewBox import shows calibrated mesh defaults', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importLarge(page);
  await openMeshAdvanced(page);

  await expect(page.getByTestId('mesh-cage')).toHaveText('Outer silhouette');
  await expect(page.getByTestId('mesh-dilation')).toHaveText('10.257 units');
  await expect(page.getByTestId('mesh-density')).toHaveText('40.5 units');
  await expect(page.getByTestId('inspector-mesh-simplify')).toHaveValue('3.419');
  await expect(page.getByTestId('inspector-mesh-raster')).toHaveValue('2048');

  const vertices = await detailsNumber(page, 'status-vertices');
  const triangles = await detailsNumber(page, 'status-triangles');
  expect(vertices).toBeGreaterThan(0);
  expect(vertices).toBeLessThan(12_000);
  expect(triangles).toBeGreaterThan(vertices);

  // Routine calibration is silent: the resolved values are visible in the panel.
  await expectWarningsBadgeAbsent(page);
  expect(await detailsNumber(page, 'details-warnings')).toBe(0);
  expect(consoleCapture.errors).toEqual([]);
});

test('a Raster change keeps the import-time concrete dilation and simplify', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importLarge(page);
  await openMeshAdvanced(page);

  await page.getByTestId('inspector-mesh-raster').fill('1024');
  await page.getByTestId('inspector-mesh-raster').press('Enter');
  // The panel sets this status only after the synchronous rebuild commits.
  await expect(page.getByTestId('status-message')).toContainText('Mesh rebuilt in');

  // Import-only policy: a Raster edit re-uses the stored concrete values.
  await expect(page.getByTestId('mesh-dilation')).toHaveText('10.257 units');
  await expect(page.getByTestId('mesh-density')).toHaveText('40.5 units');
  await expect(page.getByTestId('inspector-mesh-simplify')).toHaveValue('3.419');
  await expect(page.getByTestId('inspector-mesh-raster')).toHaveValue('1024');
  expect(await detailsNumber(page, 'status-vertices')).toBeGreaterThan(0);
  expect(consoleCapture.errors).toEqual([]);
});

test('a Cage switch keeps the documented target-edge reset', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importLarge(page);
  await openMeshAdvanced(page);

  await page.getByTestId('inspector-mesh-cage').selectOption('ink');
  await expect(page.getByTestId('status-message')).toContainText('Mesh rebuilt in');

  // The pre-existing cage reset re-applies the mode floor for Target edge and
  // leaves the calibrated dilation/simplify concrete (out of scope for change).
  await expect(page.getByTestId('mesh-cage')).toHaveText('Ink with holes');
  await expect(page.getByTestId('mesh-density')).toHaveText('1.0 units');
  await expect(page.getByTestId('mesh-dilation')).toHaveText('10.257 units');
  await expect(page.getByTestId('inspector-mesh-simplify')).toHaveValue('3.419');
  expect(await detailsNumber(page, 'status-vertices')).toBeGreaterThan(0);
  expect(consoleCapture.errors).toEqual([]);
});
