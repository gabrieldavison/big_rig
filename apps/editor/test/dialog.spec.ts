import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import {
  INK_GESTURE,
  INK_GESTURE_RIG,
  addPinAt,
  captureConsoleErrors,
  filePayload,
  importFixture,
  meshCenters,
} from './editorHelpers';

/** A deliberately different but valid SVG used to trigger the hash-mismatch prompt. */
const OTHER_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M0 0 H10 V10 H0 Z" fill="#000"/></svg>';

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

test('source-mismatch dialog focuses Cancel, cancels on Escape, and restores Load Rig', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await page.goto('/');

  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByTestId('load-rig').click();
  const chooser = await chooserPromise;
  await chooser.setFiles([
    filePayload('ink-gesture.rig.json', 'application/json', readFileSync(INK_GESTURE_RIG, 'utf8')),
    filePayload('other.svg', 'image/svg+xml', OTHER_SVG),
  ]);

  const dialog = page.getByTestId('mismatch-dialog');
  const shell = page.locator('.app-shell');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('role', 'dialog');
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(dialog).toHaveAttribute('aria-labelledby', 'mismatch-dialog-title');
  await expect(page.locator('#mismatch-dialog-title')).toHaveText(
    'Source SVG does not match this rig',
  );
  await expect(page.getByTestId('mismatch-cancel')).toBeFocused();
  await expect(shell).toHaveAttribute('inert', '');

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(shell).not.toHaveAttribute('inert', '');
  await expect(page.getByTestId('load-rig')).toBeFocused();
  await expect(page.getByTestId('status-message')).toContainText('Load cancelled');
  await expect(page.getByTestId('artboard-empty')).toBeVisible();
  expect(consoleCapture.errors).toEqual([]);
});
