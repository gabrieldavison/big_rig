import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import {
  activeArtworkRoot,
  INK_GESTURE,
  INK_GESTURE_RIG,
  captureConsoleErrors,
  filePayload,
  loadProjectPayload,
} from './editorHelpers';

function filePayloadFromPath(name: string, mimeType: string, path: string) {
  return filePayload(name, mimeType, readFileSync(path));
}

async function loadFixtureRig(page: Page): Promise<void> {
  await page.goto('/?bridge=off');
  await loadProjectPayload(page, [
    filePayloadFromPath('ink-gesture.rig.json', 'application/json', INK_GESTURE_RIG),
    filePayloadFromPath('ink-gesture.svg', 'image/svg+xml', INK_GESTURE),
  ]);
  await expect(page.getByTestId('status-message')).toContainText(
    /Loaded ink-gesture\.rig\.json/,
  );
  await expect(activeArtworkRoot(page)).toBeVisible();
  await expect(page.getByTestId('group-1')).toBeVisible();
  await expect(page.getByTestId('group-2')).toBeVisible();
}

test('fixture groups render with their names, members, and counts', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await loadFixtureRig(page);

  await expect(page.getByTestId('group-1')).toBeVisible();
  await expect(page.getByTestId('group-2')).toBeVisible();
  await expect(page.getByTestId('group-select-group-1')).toHaveText('Hands');
  await expect(page.getByTestId('group-select-group-2')).toHaveText('Lower Body');
  await expect(page.getByTestId('group-count-group-1')).toHaveText('2 pins');
  await expect(page.getByTestId('group-count-group-2')).toHaveText('2 pins');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');

  expect(consoleCapture.errors).toEqual([]);
});

test('selecting a group selects its member pins without dirtying; empty groups clear selection', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await loadFixtureRig(page);

  await page.getByTestId('group-select-group-1').click();
  await expect(page.getByTestId('pin-pin-3')).toHaveAttribute('data-pin-selected', 'true');
  await expect(page.getByTestId('pin-pin-4')).toHaveAttribute('data-pin-selected', 'true');
  await expect(page.getByTestId('pin-pin-6')).toHaveAttribute('data-pin-selected', 'false');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');

  // Empty the Lower Body group, then selecting it clears the canvas selection.
  await page.getByTestId('group-select-group-2').click();
  await page.getByTestId('group-remove-group-2').click();
  await expect(page.getByTestId('group-count-group-2')).toHaveText('0 pins');
  await page.getByTestId('group-select-group-2').click();
  await expect(page.getByTestId('pin-pin-5')).toHaveAttribute('data-pin-selected', 'false');
  await expect(page.getByTestId('pin-pin-6')).toHaveAttribute('data-pin-selected', 'false');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');

  expect(consoleCapture.errors).toEqual([]);
});

test('create group from selection validates collisions, creates a row, and undoes cleanly', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await loadFixtureRig(page);

  await expect(page.getByTestId('group-new')).toBeDisabled();
  await page.getByTestId('pin-pin-1').click();
  await page.getByTestId('pin-pin-2').click({ modifiers: ['Shift'] });
  await expect(page.getByTestId('group-new')).toBeEnabled();

  await page.getByTestId('group-new').click();
  await expect(page.getByTestId('group-create-dialog')).toBeVisible();
  await expect(page.getByTestId('group-create-dialog')).toContainText('2 pins');
  await page.getByTestId('group-create-name').fill('Hands');
  await page.getByTestId('group-create-confirm').click();
  await expect(page.getByTestId('group-create-error')).toContainText('already exists');
  await expect(page.getByTestId('group-create-dialog')).toBeVisible();
  await expect(page.getByTestId('group-3')).toHaveCount(0);
  await page.getByTestId('group-create-cancel').click();
  await expect(page.getByTestId('group-create-dialog')).toHaveCount(0);

  await page.getByTestId('group-new').click();
  await page.getByTestId('group-create-name').fill('Arms');
  await page.getByTestId('group-create-confirm').click();
  await expect(page.getByTestId('group-3')).toBeVisible();
  await expect(page.getByTestId('group-count-group-3')).toHaveText('2 pins');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');

  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('group-3')).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('group-new')).toBeDisabled();

  expect(consoleCapture.errors).toEqual([]);
});

test('add and remove selected update membership with disabled no-op states', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await loadFixtureRig(page);

  await page.getByTestId('pin-pin-5').click();
  await page.getByTestId('group-add-group-1').click();
  await expect(page.getByTestId('group-count-group-1')).toHaveText('3 pins');
  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('group-count-group-1')).toHaveText('2 pins');

  await page.getByTestId('pin-pin-3').click();
  await page.getByTestId('group-remove-group-1').click();
  await expect(page.getByTestId('group-count-group-1')).toHaveText('1 pin');
  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('group-count-group-1')).toHaveText('2 pins');

  // Remove both remaining members, then add one selected pin back.
  await page.getByTestId('pin-pin-3').click();
  await page.getByTestId('pin-pin-4').click({ modifiers: ['Shift'] });
  await page.getByTestId('group-remove-group-1').click();
  await expect(page.getByTestId('group-count-group-1')).toHaveText('0 pins');

  await page.getByTestId('pin-pin-3').click();
  await page.getByTestId('group-add-group-1').click();
  await expect(page.getByTestId('group-count-group-1')).toHaveText('1 pin');

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('group-add-group-1')).toBeDisabled();
  await expect(page.getByTestId('group-remove-group-1')).toBeDisabled();

  expect(consoleCapture.errors).toEqual([]);
});

test('inline group rename reports collisions, cancels on Escape, and undoes success', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await loadFixtureRig(page);

  await page.getByTestId('group-rename-group-1').click();
  const input = page.getByTestId('group-name-input-group-1');
  await expect(input).toBeFocused();
  await input.fill('Lower Body');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('group-name-error-group-1')).toContainText(
    'already exists',
  );
  await expect(input).toBeVisible();
  await expect(input).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(input).toHaveCount(0);
  await expect(page.getByTestId('group-select-group-1')).toHaveText('Hands');

  await page.getByTestId('group-rename-group-1').click();
  await page.getByTestId('group-name-input-group-1').fill('Upper Body');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('group-select-group-1')).toHaveText('Upper Body');

  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('group-select-group-1')).toHaveText('Hands');

  expect(consoleCapture.errors).toEqual([]);
});

test('delete group only keeps pins, shows the toast, and toast Undo restores it', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await loadFixtureRig(page);

  await page.getByTestId('group-delete-group-1').click();
  const dialog = page.getByTestId('group-delete-dialog');
  await expect(dialog).toContainText('Delete group “Hands”?');
  await expect(dialog).toContainText('Group “Hands” has 2 pins.');
  await page.getByTestId('group-delete-only').click();

  await expect(page.getByTestId('group-1')).toHaveCount(0);
  await expect(page.getByTestId('pin-pin-3')).toBeVisible();
  await expect(page.getByTestId('pin-pin-4')).toBeVisible();
  const toast = page.getByTestId('delete-toast');
  await expect(toast).toContainText('Group “Hands” deleted.');

  await page.getByTestId('toast-undo').click();
  await expect(page.getByTestId('group-1')).toBeVisible();
  await expect(page.getByTestId('group-count-group-1')).toHaveText('2 pins');

  expect(consoleCapture.errors).toEqual([]);
});

test('destructive deletion removes shared members and undoes both groups in one step', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await loadFixtureRig(page);

  await page.getByTestId('pin-pin-3').click();
  await page.getByTestId('pin-pin-6').click({ modifiers: ['Shift'] });
  await page.getByTestId('group-new').click();
  await page.getByTestId('group-create-name').fill('Right Side');
  await page.getByTestId('group-create-confirm').click();
  await expect(page.getByTestId('group-3')).toBeVisible();
  await expect(page.getByTestId('group-count-group-3')).toHaveText('2 pins');

  await page.getByTestId('group-delete-group-1').click();
  await page.getByTestId('group-delete-with-pins').click();

  await expect(page.getByTestId('pin-pin-3')).toHaveCount(0);
  await expect(page.getByTestId('pin-pin-4')).toHaveCount(0);
  await expect(page.getByTestId('group-1')).toHaveCount(0);
  await expect(page.getByTestId('group-3')).toBeVisible();
  await expect(page.getByTestId('group-count-group-3')).toHaveText('1 pin');
  const toast = page.getByTestId('delete-toast');
  await expect(toast).toContainText('Group “Hands” and 2 points deleted.');

  await page.getByTestId('toast-undo').click();
  await expect(page.getByTestId('pin-pin-3')).toBeVisible();
  await expect(page.getByTestId('pin-pin-4')).toBeVisible();
  await expect(page.getByTestId('group-count-group-1')).toHaveText('2 pins');
  await expect(page.getByTestId('group-count-group-3')).toHaveText('2 pins');

  expect(consoleCapture.errors).toEqual([]);
});

test('deleting a pin cleans every group and undo restores membership', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await loadFixtureRig(page);

  await page.getByTestId('pin-pin-3').click();
  await page.getByTestId('inspector-pin-delete').click();
  await expect(page.getByTestId('pin-pin-3')).toHaveCount(0);
  await expect(page.getByTestId('group-count-group-1')).toHaveText('1 pin');

  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('pin-pin-3')).toBeVisible();
  await expect(page.getByTestId('group-count-group-1')).toHaveText('2 pins');

  expect(consoleCapture.errors).toEqual([]);
});

test('pin rename collisions and blanks keep the inline field open with errors', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await loadFixtureRig(page);

  await page.getByTestId('pin-pin-3').click();
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');
  await page.getByTestId('selected-pin-name').dblclick();
  const input = page.getByTestId('pin-name-input-pin-3');
  await expect(input).toBeFocused();
  await input.fill('Left Hand');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('pin-name-error-pin-3')).toContainText('already exists');
  await expect(input).toBeVisible();
  await expect(input).toBeFocused();
  await expect(page.getByTestId('pin-pin-3')).toHaveAttribute(
    'aria-label',
    'Right Hand (movable)',
  );
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');

  await page.keyboard.press('Escape');
  await expect(input).toHaveCount(0);
  await expect(page.getByTestId('selected-pin-name')).toHaveText('Right Hand');

  await page.getByTestId('selected-pin-name').dblclick();
  await page.getByTestId('pin-name-input-pin-3').fill('   ');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('pin-name-error-pin-3')).toContainText(
    'cannot be empty',
  );
  await expect(page.getByTestId('pin-name-input-pin-3')).toBeVisible();
  await expect(page.getByTestId('pin-name-input-pin-3')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('selected-pin-name')).toHaveText('Right Hand');

  await page.getByTestId('selected-pin-name').dblclick();
  await page.getByTestId('pin-name-input-pin-3').fill('Right Wrist');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('pin-name-input-pin-3')).toHaveCount(0);
  await expect(page.getByTestId('selected-pin-name')).toHaveText('Right Wrist');

  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('selected-pin-name')).toHaveText('Right Hand');

  expect(consoleCapture.errors).toEqual([]);
});
