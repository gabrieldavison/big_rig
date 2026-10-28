import { expect, test } from '@playwright/test';

import {
  INK_GESTURE,
  addPinAt,
  captureConsoleErrors,
  importFixture,
  layerRow,
  meshCenters,
  showInspectorTab,
} from './editorHelpers';

test('unsaved-changes dialog traps focus, makes the shell inert, and restores Import', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center);
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');

  // Use the visible Import control so it is the invoking (and restored) focus.
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByTestId('import-button').click();
  const chooser = await chooserPromise;
  await chooser.setFiles(INK_GESTURE);

  const dialog = page.getByTestId('dirty-dialog');
  const shell = page.locator('.app-shell');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('role', 'dialog');
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(dialog).toHaveAttribute('aria-labelledby', 'dirty-dialog-title');
  await expect(page.locator('#dirty-dialog-title')).toHaveText('Unsaved changes');
  await expect(page.getByTestId('dirty-save')).toBeFocused();
  await expect(shell).toHaveAttribute('inert', '');

  // Tab and Shift+Tab wrap inside the dialog rather than reaching the shell.
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('dirty-discard')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('dirty-cancel')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('dirty-save')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByTestId('dirty-cancel')).toBeFocused();
  expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);

  // Escape cancels, releases inertness, and returns focus to Import.
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(shell).not.toHaveAttribute('inert', '');
  await expect(page.getByTestId('import-button')).toBeFocused();
  await expect(page.getByTestId('status-message')).toContainText('Action cancelled');
  expect(consoleCapture.errors).toEqual([]);
});

test('layer-delete dialog focuses Cancel, cancels on Escape, and restores Delete', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  await showInspectorTab(page, 'layers');
  await expect(layerRow(page, 'layer-1')).toBeVisible();

  const trigger = page.getByTestId('layer-delete-layer-1');
  await trigger.click();
  const dialog = page.getByTestId('delete-layer-dialog');
  const shell = page.locator('.app-shell');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('role', 'dialog');
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(dialog).toHaveAttribute('aria-labelledby', 'delete-layer-dialog-title');
  await expect(page.locator('#delete-layer-dialog-title')).toHaveText(
    'Delete layer “ink-gesture”?',
  );
  await expect(dialog).toContainText('This removes the layer and its 0 pins.');
  await expect(page.getByTestId('delete-layer-cancel')).toBeFocused();
  await expect(shell).toHaveAttribute('inert', '');

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(shell).not.toHaveAttribute('inert', '');
  await expect(trigger).toBeFocused();
  await expect(layerRow(page, 'layer-1')).toBeVisible();
  expect(consoleCapture.errors).toEqual([]);
});
