import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import {
  SKETCH,
  addLayerFile,
  expectImported,
  importFixture,
  setLayerVisible,
} from './editorHelpers';

async function exportGroups(page: import('@playwright/test').Page) {
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('export-svg').click();
  const download = await downloadPromise;
  const path = await download.path();
  expect(path).not.toBeNull();
  if (path === null) throw new Error('Export produced no download path');
  const svg = readFileSync(path, 'utf8');
  const parsed = await page.evaluate((text) => {
    const document = new DOMParser().parseFromString(text, 'image/svg+xml');
    const root = document.documentElement;
    return {
      viewBox: root.getAttribute('viewBox'),
      groups: Array.from(root.querySelectorAll('g[data-layer-id]')).map((group) => ({
        id: group.getAttribute('data-layer-id'),
        name: group.getAttribute('data-layer-name'),
        transform: group.getAttribute('transform'),
      })),
    };
  }, svg);
  return { fileName: download.suggestedFilename(), svg, ...parsed };
}

test('combined export nests visible layers under the project artboard', async ({ page }) => {
  await importFixture(page);
  await addLayerFile(page, SKETCH);
  await expectImported(page);

  const exported = await exportGroups(page);
  expect(exported.fileName).toBe('ink-gesture-posed.svg');
  expect(exported.viewBox).toBe(
    '11.969478988647461 -0.8742710113525392 55.97249526977539 81.67250747680664',
  );
  expect(exported.groups).toHaveLength(2);
  expect(exported.groups.map((group) => group.id)).toEqual(['layer-1', 'layer-2']);
  for (const group of exported.groups) {
    expect(group.transform).toMatch(/^translate\(.+ .+\) scale\(.+\)$/);
  }
});

test('hidden layers are omitted from the combined export', async ({ page }) => {
  await importFixture(page);
  await addLayerFile(page, SKETCH);
  await expectImported(page);
  await setLayerVisible(page, 'layer-2', false);

  const exported = await exportGroups(page);
  expect(exported.groups).toHaveLength(1);
  expect(exported.groups[0]?.id).toBe('layer-1');
});
