import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import {
  INK_GESTURE,
  INK_GESTURE_RIG,
  addPinAt,
  allPathData,
  captureConsoleErrors,
  filePayload,
  importFixture,
  loadRigFiles,
  meshCenters,
  showInspectorTab,
  waitForRest,
} from './editorHelpers';

const SELECT_MESSAGE = 'Select: click a pin to select or drag a movable pin.';
const ADD_PIN_MESSAGE = 'Add Pin: click the artwork.';
const PAN_MESSAGE = 'Pan: drag the artboard.';

/** Add two pins at well-separated mesh centroids without re-clicking Add Pin. */
async function addTwoPins(page: Page): Promise<void> {
  const centers = await meshCenters(page, 20);
  let first = centers[0];
  let second = centers[1];
  for (let index = 0; index < centers.length; index += 1) {
    for (let other = index + 1; other < centers.length; other += 1) {
      const a = centers[index];
      const b = centers[other];
      if (a === undefined || b === undefined) continue;
      if (Math.hypot(a.x - b.x, a.y - b.y) > 60) {
        first = a;
        second = b;
        break;
      }
    }
    if (first !== undefined && second !== undefined && first !== second) {
      if (Math.hypot(first.x - second.x, first.y - second.y) > 60) break;
    }
  }
  expect(first).toBeDefined();
  expect(second).toBeDefined();
  if (first === undefined || second === undefined) return;

  await page.getByTestId('tool-add-pin').click();
  await page.mouse.click(first.x, first.y);
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await page.mouse.click(second.x, second.y);
  await expect(page.getByTestId('status-pins')).toHaveText('2');
  await expect(page.getByTestId('pin-pin-2')).toBeVisible();
}

test('rail clicks and V/P/H activate each tool with a status message', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  await page.getByTestId('tool-select').click();
  await expect(page.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('status-message')).toHaveText(SELECT_MESSAGE);

  await page.getByTestId('tool-add-pin').click();
  await expect(page.getByTestId('tool-add-pin')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('status-message')).toHaveText(ADD_PIN_MESSAGE);

  await page.getByTestId('tool-pan').click();
  await expect(page.getByTestId('tool-pan')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('tool-add-pin')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('status-message')).toHaveText(PAN_MESSAGE);

  await page.keyboard.press('v');
  await expect(page.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('status-message')).toHaveText(SELECT_MESSAGE);

  await page.keyboard.press('p');
  await expect(page.getByTestId('tool-add-pin')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('status-message')).toHaveText(ADD_PIN_MESSAGE);

  await page.keyboard.press('h');
  await expect(page.getByTestId('tool-pan')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('status-message')).toHaveText(PAN_MESSAGE);
  expect(consoleCapture.errors).toEqual([]);
});

test('Add Pin stays active after two placements and selects the newest pin', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  await addTwoPins(page);

  await expect(page.getByTestId('tool-add-pin')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-selected', 'false');
  await expect(page.getByTestId('pin-pin-2')).toHaveAttribute('data-pin-selected', 'true');
  expect(consoleCapture.errors).toEqual([]);
});

test('Escape cancels a drag, clears selection, exits a tool, then no-ops in Select', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  const original = await allPathData(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center);
  await page.getByTestId('tool-select').click();

  // 1. An active drag consumes Escape and keeps the current selection.
  const box = await page.getByTestId('pin-pin-1').boundingBox();
  expect(box).not.toBeNull();
  if (box === null) return;
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 46, startY - 28, { steps: 3 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await waitForRest(page, original);
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-selected', 'true');
  await expect(page.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true');

  // 2. With no drag, Escape clears the selected pin.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-selected', 'false');

  // 3. With nothing selected, Escape leaves Add Pin/Pan for Select.
  await page.keyboard.press('p');
  await expect(page.getByTestId('tool-add-pin')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('status-message')).toHaveText(SELECT_MESSAGE);

  await page.keyboard.press('h');
  await expect(page.getByTestId('tool-pan')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true');

  // 4. Select with no selection is a no-op, including the status message.
  const status = await page.getByTestId('status-message').textContent();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('status-message')).toHaveText(status ?? '');
  expect(consoleCapture.errors).toEqual([]);
});

test('Tab cycles adjacent pin rows without wrapping and releases focus at the list ends', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  await addTwoPins(page);

  // Interior rows still cycle in both directions and select the focused row.
  await page.getByTestId('pin-row-select-pin-1').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('pin-row-select-pin-2')).toBeFocused();
  await expect(page.getByTestId('pin-row-select-pin-2')).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('Shift+Tab');
  await expect(page.getByTestId('pin-row-select-pin-1')).toBeFocused();
  await expect(page.getByTestId('pin-row-select-pin-1')).toHaveAttribute('aria-pressed', 'true');

  // At the first row, Shift+Tab is native: focus leaves the list (to the active
  // tab) instead of wrapping to the last row.
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByTestId('pins-tab')).toBeFocused();
  await expect(page.locator('.pin-row__select:focus')).toHaveCount(0);

  // At the last row, Tab is native: focus leaves the list and reaches the
  // selected-pin editor instead of wrapping to the first row.
  await page.getByTestId('pin-row-select-pin-2').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('pin-rename')).toBeFocused();
  await expect(page.locator('.pin-row__select:focus')).toHaveCount(0);

  // Outside the pin list, Tab keeps the browser's normal focus order.
  await page.getByTestId('import-button').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('load-rig')).toBeFocused();
  expect(consoleCapture.errors).toEqual([]);
});

test('tab arrow navigation switches tabs without nudging the selected pin', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await page.goto('/');
  await loadRigFiles(page, [
    filePayload(
      'ink-gesture.rig.json',
      'application/json',
      readFileSync(INK_GESTURE_RIG, 'utf8'),
    ),
    filePayload('ink-gesture.svg', 'image/svg+xml', readFileSync(INK_GESTURE, 'utf8')),
  ]);
  await expect(page.getByTestId('status-message')).toContainText(/Loaded .*\.rig\.json/);
  await expect(page.getByTestId('status-pins')).toHaveText('6');

  // The loaded rig is clean; select a movable pin without editing it.
  await page.getByTestId('pin-row-select-pin-3').click();
  await expect(page.getByTestId('pin-row-select-pin-3')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const xInput = page.getByTestId('inspector-pin-x');
  const yInput = page.getByTestId('inspector-pin-y');
  const xBefore = await xInput.inputValue();
  const yBefore = await yInput.inputValue();
  const pathsBefore = await allPathData(page);
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');
  await expect(page.getByTestId('undo-button')).toBeDisabled();

  await page.getByTestId('pins-tab').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('document-tab')).toBeFocused();
  await expect(page.getByTestId('document-tab')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('pins-panel')).toBeHidden();

  await page.keyboard.press('Shift+ArrowLeft');
  await expect(page.getByTestId('pins-tab')).toBeFocused();
  await expect(page.getByTestId('pins-tab')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('pins-panel')).toBeVisible();

  // A handled tab key must not fall through to App's nudge shortcut: no
  // position, path, dirty, or history change is allowed.
  await page.waitForTimeout(250);
  await expect(xInput).toHaveValue(xBefore);
  await expect(yInput).toHaveValue(yBefore);
  expect(await allPathData(page)).toEqual(pathsBefore);
  await expect(page.getByTestId('pin-row-select-pin-3')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');
  await expect(page.getByTestId('undo-button')).toBeDisabled();
  expect(consoleCapture.errors).toEqual([]);
});

test('a single pin row lets native Tab leave the list instead of trapping focus', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });

  const row = page.getByTestId('pin-row-select-pin-1');
  await expect(page.getByTestId('pin-list').locator('li')).toHaveCount(1);

  await row.focus();
  await page.keyboard.press('Tab');
  await expect(row).not.toBeFocused();
  await expect(page.getByTestId('pin-rename')).toBeFocused();

  await row.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(row).not.toBeFocused();
  await expect(page.locator('.pin-row__select:focus')).toHaveCount(0);

  expect(consoleCapture.errors).toEqual([]);
});

test('F2 switches to Pins and focuses/re-focuses the inline rename field', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center);

  await showInspectorTab(page, 'document');
  await page.keyboard.press('F2');
  await expect(page.getByTestId('pins-tab')).toHaveAttribute('aria-selected', 'true');
  const input = page.getByTestId('pin-row-name-input-pin-1');
  await expect(input).toBeVisible();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('Pin 1');

  await input.fill('Renamed pin');
  // A second F2 while the field is focused re-focuses it without losing the draft.
  await page.keyboard.press('F2');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('Renamed pin');

  // Escape reverts the inline rename rather than clearing the pin selection.
  await page.keyboard.press('Escape');
  await expect(input).toHaveCount(0);
  await expect(page.getByTestId('pin-row-name-pin-1')).toHaveText('Pin 1');
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-selected', 'true');
  expect(consoleCapture.errors).toEqual([]);
});

test('? opens grouped shortcut help, blocks global keys, and Escape restores Help focus', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  const status = await page.getByTestId('status-message').textContent();

  await page.keyboard.press('Shift+/');
  const dialog = page.getByTestId('shortcut-help-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('role', 'dialog');
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(page.locator('#shortcut-help-dialog-title')).toHaveText(
    'Keyboard shortcuts',
  );

  await expect(page.getByTestId('shortcut-help-tools')).toContainText('Tools');
  await expect(page.getByTestId('shortcut-help-tools')).toContainText('Select');
  await expect(page.getByTestId('shortcut-help-tools')).toContainText('Space');
  await expect(page.getByTestId('shortcut-help-pins')).toContainText('Pins');
  await expect(page.getByTestId('shortcut-help-pins')).toContainText('Shift+Tab');
  await expect(page.getByTestId('shortcut-help-view')).toContainText('View');
  await expect(page.getByTestId('shortcut-help-history')).toContainText('History');

  const isMac = await page.evaluate(
    () => /mac|iphone|ipad|ipod/i.test(navigator.platform),
  );
  const modifier = isMac ? '⌘' : 'Ctrl';
  await expect(page.getByTestId('shortcut-help-view')).toContainText(`${modifier}+0`);
  await expect(page.getByTestId('shortcut-help-history')).toContainText(`${modifier}+Z`);
  await expect(page.getByTestId('shortcut-help-history')).toContainText(
    `${modifier}+Shift+Z`,
  );
  await expect(page.getByTestId('shortcut-help-history')).toContainText(
    `${modifier}+Shift+R`,
  );

  // Global shortcuts are suppressed while the dialog owns focus.
  await expect(page.getByTestId('mesh-overlay')).toBeVisible();
  await page.keyboard.press('m');
  await expect(page.getByTestId('mesh-overlay')).toBeVisible();
  await page.keyboard.press('p');
  await expect(page.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('status-message')).toHaveText(status ?? '');

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('help-button')).toBeFocused();
  await expect(page.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true');
  expect(consoleCapture.errors).toEqual([]);
});
