import { expect, test } from '@playwright/test';

import {
  SKETCH,
  activeArtworkRoot,
  activeLayerId,
  addLayerFile,
  addPinAt,
  captureConsoleErrors,
  deleteLayer,
  expectImported,
  importFixture,
  layerRow,
  meshCenters,
  setLayerVisible,
  showInspectorTab,
} from './editorHelpers';

async function twoLayerProject(page: import('@playwright/test').Page): Promise<void> {
  await importFixture(page);
  await addLayerFile(page, SKETCH);
  await expectImported(page);
  await showInspectorTab(page, 'layers');
}

test('layer rows are top-first and selection switches the active pin layer', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await twoLayerProject(page);
  const layer2 = await activeLayerId(page);
  expect(layer2).toBe('layer-2');

  const rowOrder = await page
    .locator('[data-testid^="layer-row-"]')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-layer-id')));
  expect(rowOrder).toEqual(['layer-2', 'layer-1']);

  await page.getByTestId('layer-select-layer-1').click();
  await expect.poll(async () => activeLayerId(page)).toBe('layer-1');
  const [center] = await meshCenters(page, 1);
  if (center === undefined) throw new Error('Expected a mesh centre');
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  await expect(page.getByTestId('status-pins')).toHaveText('1');

  await showInspectorTab(page, 'layers');
  await page.getByTestId('layer-select-layer-2').click();
  await expect.poll(async () => activeLayerId(page)).toBe('layer-2');
  await expect(page.getByTestId('status-pins')).toHaveText('0');
  await expect(page.getByTestId('pin-pin-1')).toHaveCount(0);
  expect(consoleCapture.errors).toEqual([]);
});

test('visibility and reorder update the layered DOM', async ({ page }) => {
  await twoLayerProject(page);
  await setLayerVisible(page, 'layer-2', false);
  await expect(page.getByTestId('layer-group-layer-2')).toHaveAttribute('display', 'none');
  await expect(page.getByTestId('layer-group-layer-2')).toHaveAttribute(
    'data-visible',
    'false',
  );
  // Hiding the active layer activates the nearest visible neighbour.
  await expect.poll(async () => activeLayerId(page)).toBe('layer-1');
  await setLayerVisible(page, 'layer-1', false);
  await expect(page.getByTestId('layer-group-layer-1')).toHaveAttribute('display', 'none');
  await expect(page.getByTestId('mesh-overlay')).toHaveCount(0);
  await expect(page.getByTestId('pin-layer')).toHaveCount(0);
  // With no visible layer left the current active id is kept.
  await expect.poll(async () => activeLayerId(page)).toBe('layer-1');
  await setLayerVisible(page, 'layer-2', true);
  await setLayerVisible(page, 'layer-1', true);
  await expect(page.getByTestId('layer-group-layer-2')).not.toHaveAttribute('display', 'none');

  const groupOrder = async (): Promise<(string | null)[]> =>
    page
      .locator('[data-testid^="layer-group-"]')
      .evaluateAll((groups) => groups.map((group) => group.getAttribute('data-layer-id')));
  expect(await groupOrder()).toEqual(['layer-1', 'layer-2']);
  await page.getByTestId('layer-down-layer-2').click();
  expect(await groupOrder()).toEqual(['layer-2', 'layer-1']);
});

test('placement fields move the artwork and its pins together', async ({ page }) => {
  await importFixture(page);
  await showInspectorTab(page, 'layers');
  const [center] = await meshCenters(page, 1);
  if (center === undefined) throw new Error('Expected a mesh centre');
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  await showInspectorTab(page, 'layers');

  const group = page.getByTestId('layer-group-layer-1');
  const root = activeArtworkRoot(page);
  const pin = page.getByTestId('pin-pin-1');
  const beforeGroup = await group.getAttribute('transform');
  const beforeRoot = await root.boundingBox();
  const beforePin = await pin.boundingBox();
  expect(beforeGroup).toBe('translate(0 0) scale(1)');

  const xInput = page.getByTestId('layer-placement-x');
  await xInput.fill('40');
  await xInput.blur();
  await expect(group).toHaveAttribute('transform', 'translate(40 0) scale(1)');

  const afterRoot = await root.boundingBox();
  const afterPin = await pin.boundingBox();
  expect((afterRoot?.x ?? 0) - (beforeRoot?.x ?? 0)).toBeGreaterThan(10);
  expect((afterPin?.x ?? 0) - (beforePin?.x ?? 0)).toBeGreaterThan(10);
  // Pin coordinates stay layer-local; only the placement group moved.
  await expect(pin).toHaveAttribute('transform', /translate\(/);
});

test('delete confirmation keeps or removes the layer; deleting the last returns to empty', async ({
  page,
}) => {
  await twoLayerProject(page);
  await page.getByTestId('layer-delete-layer-2').click();
  await expect(page.getByTestId('delete-layer-dialog')).toBeVisible();
  await page.getByTestId('delete-layer-cancel').click();
  await expect(layerRow(page, 'layer-2')).toBeVisible();

  await deleteLayer(page, 'layer-2', { confirm: true });
  await expect(layerRow(page, 'layer-2')).toHaveCount(0);
  await expect(layerRow(page, 'layer-1')).toBeVisible();

  await deleteLayer(page, 'layer-1', { confirm: true });
  await expect(page.getByTestId('artboard-empty')).toBeVisible();
  await expect(page.getByTestId('status-layers')).toHaveText('—');
  await expect(page.getByTestId('status-active-layer')).toHaveText('—');
});
