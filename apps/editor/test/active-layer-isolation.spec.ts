import { expect, test } from '@playwright/test';

import {
  SKETCH,
  activeLayerId,
  addLayerFile,
  addPinAt,
  allPathData,
  dragPin,
  expectImported,
  importFixture,
  meshCenters,
  selectLayer,
} from './editorHelpers';

async function pathsFor(page: import('@playwright/test').Page, id: string): Promise<string[]> {
  return page
    .getByTestId(`artwork-root-${id}`)
    .locator('path')
    .evaluateAll((paths) => paths.map((path) => path.getAttribute('d') ?? ''));
}

test('a posed layer stays posed while another layer is active, and undo returns to it', async ({
  page,
}) => {
  await importFixture(page);
  await addLayerFile(page, SKETCH);
  await expectImported(page);
  await selectLayer(page, 'layer-1');
  await expect.poll(async () => activeLayerId(page)).toBe('layer-1');

  const [center] = await meshCenters(page, 1);
  if (center === undefined) throw new Error('Expected a mesh centre');
  const rest = await allPathData(page);
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  await dragPin(page, 'pin-pin-1', 36, 22);
  await expect
    .poll(async () => (await allPathData(page)).some((d, index) => d !== rest[index]))
    .toBe(true);
  const posed = await allPathData(page);

  await selectLayer(page, 'layer-2');
  await expect.poll(async () => activeLayerId(page)).toBe('layer-2');
  const layer2Rest = await allPathData(page);
  expect(await pathsFor(page, 'layer-1')).toEqual(posed);

  await page.getByTestId('undo-button').click();
  await expect.poll(async () => activeLayerId(page)).toBe('layer-1');
  expect(await allPathData(page)).toEqual(rest);
  expect(await pathsFor(page, 'layer-2')).toEqual(layer2Rest);
});
