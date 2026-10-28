import { expect, test } from '@playwright/test';

import {
  addPinAt,
  captureConsoleErrors,
  expectHiddenUi,
  expectVisibleUi,
  importFixture,
  meshCenters,
  toggleHiddenUi,
} from './editorHelpers';

test('H and the toolbar button hide chrome, pins, and mesh while artwork remains', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  const [center] = await meshCenters(page, 1);
  if (center === undefined) throw new Error('Expected a mesh centre');
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });

  await toggleHiddenUi(page);
  await expectHiddenUi(page);
  await expect(page.getByTestId('artwork-root-layer-1')).toBeVisible();
  await expect(page.getByTestId('app-title')).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toHaveCount(0);
  await expect(page.locator('.status-bar')).toHaveCount(0);
  await expect(page.locator('.canvas-toolbar')).toHaveCount(0);

  await page.getByTestId('ui-restore').click();
  await expectVisibleUi(page);
  await expect(page.getByTestId('artwork-root-layer-1')).toBeVisible();
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();

  await page.getByTestId('hide-ui').click();
  await expectHiddenUi(page);
  await toggleHiddenUi(page);
  await expectVisibleUi(page);
  expect(consoleCapture.errors).toEqual([]);
});

test('hidden mode keeps pan and zoom working', async ({ page }) => {
  await importFixture(page);
  await toggleHiddenUi(page);
  await expectHiddenUi(page);

  const canvas = page.getByTestId('artboard-svg');
  const surface = page.getByTestId('artboard-surface');
  const viewBox = async (): Promise<string | null> => canvas.getAttribute('viewBox');
  const before = await viewBox();

  const box = await surface.boundingBox();
  if (box === null) throw new Error('Expected artboard surface');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -240);
  await expect.poll(viewBox).not.toBe(before);

  const zoomed = await viewBox();
  await page.keyboard.press('0');
  await expect.poll(viewBox).not.toBe(zoomed);
  await expectHiddenUi(page);
});

test('H is ignored while a dialog is open and hidden mode is not persisted', async ({
  page,
}) => {
  await importFixture(page);
  await page.getByTestId('help-button').click();
  await expect(page.getByTestId('shortcut-help-dialog')).toBeVisible();
  await page.keyboard.press('h');
  await expect(page.getByTestId('shortcut-help-dialog')).toBeVisible();
  await expectVisibleUi(page);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('shortcut-help-dialog')).toHaveCount(0);

  await toggleHiddenUi(page);
  await expectHiddenUi(page);
  await page.reload();
  await expect(page.getByTestId('artboard-empty')).toBeVisible();
  await expectVisibleUi(page);
});
