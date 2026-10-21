import { expect, test } from '@playwright/test';

import {
  addPinAt,
  captureConsoleErrors,
  detailsText,
  expectWarningsBadgeAbsent,
  importFixture,
  meshCenters,
  showInspectorTab,
} from './editorHelpers';

test('inspector defaults to Pins with semantic, keyboard-operable tabs and both panels mounted', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await page.goto('/');

  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await expect(inspector).toBeVisible();
  await expect(inspector).toHaveAttribute('aria-busy', 'false');

  const tabList = page.getByRole('tablist', { name: 'Inspector sections' });
  await expect(tabList).toBeVisible();
  const pinsTab = page.getByTestId('pins-tab');
  const documentTab = page.getByTestId('document-tab');

  // Stable IDs, ARIA wiring, and both panels stay mounted.
  await expect(pinsTab).toHaveAttribute('role', 'tab');
  await expect(pinsTab).toHaveAttribute('aria-selected', 'true');
  await expect(pinsTab).toHaveAttribute('aria-controls', 'pins-panel');
  await expect(documentTab).toHaveAttribute('role', 'tab');
  await expect(documentTab).toHaveAttribute('aria-selected', 'false');
  await expect(documentTab).toHaveAttribute('aria-controls', 'document-panel');

  const pinsPanel = page.getByTestId('pins-panel');
  const documentPanel = page.getByTestId('document-panel');
  await expect(pinsPanel).toHaveCount(1);
  await expect(documentPanel).toHaveCount(1);
  await expect(pinsPanel).toHaveAttribute('role', 'tabpanel');
  await expect(pinsPanel).toHaveAttribute('aria-labelledby', 'pins-tab');
  await expect(documentPanel).toHaveAttribute('role', 'tabpanel');
  await expect(documentPanel).toHaveAttribute('aria-labelledby', 'document-tab');
  await expect(pinsPanel).toBeVisible();
  await expect(documentPanel).toBeHidden();

  // Empty states are accurate and actionable.
  await expect(page.getByTestId('inspector-pins-empty')).toContainText(
    'Import an SVG to add pins',
  );
  await expect(page.getByTestId('pins-empty-import')).toBeVisible();
  await expect(page.getByTestId('inspector-selected-empty')).toContainText('Select a pin');

  // Mouse switching.
  await documentTab.click();
  await expect(documentTab).toHaveAttribute('aria-selected', 'true');
  await expect(pinsTab).toHaveAttribute('aria-selected', 'false');
  await expect(pinsPanel).toBeHidden();
  await expect(documentPanel).toBeVisible();
  await pinsTab.click();
  await expect(pinsTab).toHaveAttribute('aria-selected', 'true');
  await expect(pinsPanel).toBeVisible();

  // Arrow/Home/End navigation activates and focuses tabs (wrapping included).
  await pinsTab.focus();
  await page.keyboard.press('ArrowRight');
  await expect(documentTab).toBeFocused();
  await expect(documentTab).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(pinsTab).toBeFocused();
  await expect(pinsTab).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(documentTab).toBeFocused();
  await expect(documentTab).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(pinsTab).toBeFocused();
  await expect(pinsTab).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(documentTab).toBeFocused();
  await expect(documentTab).toHaveAttribute('aria-selected', 'true');

  // Tab leaves the tab list and enters the active panel (the solver disclosure
  // is the first focusable control in the empty Document panel).
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('solver-advanced').locator('summary')).toBeFocused();
  await showInspectorTab(page, 'pins');
  await pinsTab.focus();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('pins-empty-import')).toBeFocused();

  expect(consoleCapture.errors).toEqual([]);
});

test('adding a pin activates Pins while canvas selection leaves the tab unchanged', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  await expect(page.getByTestId('pins-tab')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('inspector-pins-empty')).toContainText('No pins yet');

  // The empty-state Add Pin action activates the tool without adding a pin.
  await page.getByTestId('pins-empty-add').click();
  await expect(page.getByTestId('tool-add-pin')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('status-pins')).toHaveText('0');

  // A successful add from the Document tab switches back to Pins.
  await showInspectorTab(page, 'document');
  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  await expect(page.getByTestId('pins-tab')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('pins-panel')).toBeVisible();
  await expect(page.getByTestId('pin-row-pin-1')).toContainText('Pin 1');
  await expect(page.getByTestId('pin-row-pin-1')).toContainText('Movable · 100%');
  await expect(page.getByTestId('pin-row-select-pin-1')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  const centers = await meshCenters(page, 8);
  const second = centers[7];
  expect(second).toBeDefined();
  if (second === undefined) return;
  await addPinAt(page, second);
  await expect(page.getByTestId('pin-pin-2')).toBeVisible();
  await expect(page.getByTestId('pins-tab')).toHaveAttribute('aria-selected', 'true');

  // Selecting another pin from the canvas never switches tabs.
  await showInspectorTab(page, 'document');
  await page.getByTestId('pin-pin-1').click();
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-selected', 'true');
  await expect(page.getByTestId('document-tab')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('document-panel')).toBeVisible();
  await expect(page.getByTestId('pins-panel')).toBeHidden();
  expect(await detailsText(page, 'status-selected-pin')).toBe('Pin 1');

  await showInspectorTab(page, 'pins');
  await expect(page.getByTestId('pin-row-select-pin-1')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByTestId('pin-row-select-pin-2')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.getByTestId('selected-pin-heading')).toContainText('Pin 1');
  await expect(page.getByTestId('selected-pin-heading')).toContainText('Movable');

  expect(consoleCapture.errors).toEqual([]);
});

test('inline rename focuses and selects the name, commits on Enter/blur, and reverts on Escape', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });

  const row = page.getByTestId('pin-row-pin-1');
  const input = page.getByTestId('pin-row-name-input-pin-1');

  // Double-clicking the name opens the inline field, focused with the text selected.
  await page.getByTestId('pin-row-name-pin-1').dblclick();
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute('aria-label', 'Pin name');
  expect(
    await input.evaluate((element) => {
      const field = element as HTMLInputElement;
      return [field.selectionStart, field.selectionEnd];
    }),
  ).toEqual([0, 'Pin 1'.length]);

  // Blur commits, and one committed edit is one history entry.
  await input.fill('Blurred');
  await page.getByTestId('selected-pin-heading').click();
  await expect(input).toHaveCount(0);
  await expect(row).toContainText('Blurred');
  await expect(page.getByTestId('selected-pin-heading')).toContainText('Blurred');
  await page.getByTestId('undo-button').click();
  await expect(row).toContainText('Pin 1');
  await page.getByTestId('redo-button').click();
  await expect(row).toContainText('Blurred');

  // Escape reverts the draft and adds no history entry.
  await page.getByTestId('pin-row-name-pin-1').dblclick();
  await expect(input).toBeFocused();
  await input.fill('Discarded');
  await page.keyboard.press('Escape');
  await expect(input).toHaveCount(0);
  await expect(row).toContainText('Blurred');
  await page.getByTestId('undo-button').click();
  await expect(row).toContainText('Pin 1');
  await page.getByTestId('redo-button').click();
  await expect(row).toContainText('Blurred');

  // Empty names are rejected: the field closes and the stored name stands.
  await page.getByTestId('pin-row-name-pin-1').dblclick();
  await input.fill('   ');
  await page.keyboard.press('Enter');
  await expect(input).toHaveCount(0);
  await expect(row).toContainText('Blurred');

  // The editor Rename action selects the pin and starts the inline edit.
  await page.getByTestId('pin-rename').click();
  await expect(input).toBeFocused();
  await input.fill('Wrist');
  await page.keyboard.press('Enter');
  await expect(input).toHaveCount(0);
  await expect(row).toContainText('Wrist');
  expect(await detailsText(page, 'status-selected-pin')).toBe('Wrist');

  // Selecting a pin, locking it via the editor, and deleting it keeps working.
  await page.getByTestId('pin-row-select-pin-1').click();
  await page.getByTestId('inspector-pin-fixed').check();
  await expect(row).toContainText('Fixed · 100%');
  await expect(page.getByTestId('selected-pin-heading')).toContainText('Fixed');
  await expect(page.getByTestId('inspector-pin-fixed')).toBeChecked();

  await page.getByTestId('pin-rename').click();
  await expect(input).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(input).toHaveCount(0);
  await expect(row).toContainText('Wrist');

  expect(consoleCapture.errors).toEqual([]);
});

test('inline rename rejects empty input and allows duplicate names', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const centers = await meshCenters(page, 8);
  const first = centers[0];
  const second = centers[7];
  expect(first).toBeDefined();
  expect(second).toBeDefined();
  if (first === undefined || second === undefined) return;

  await addPinAt(page, first, { expectPin: 'pin-pin-1' });
  await addPinAt(page, second);
  await expect(page.getByTestId('pin-pin-2')).toBeVisible();

  const input = page.getByTestId('pin-row-name-input-pin-2');
  await page.getByTestId('pin-row-name-pin-2').dblclick();
  await expect(input).toBeFocused();
  await input.fill('Same');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('pin-row-pin-2')).toContainText('Same');

  // Duplicate names are allowed: no new rule, no warning.
  await page.getByTestId('pin-row-name-pin-1').dblclick();
  await expect(page.getByTestId('pin-row-name-input-pin-1')).toBeFocused();
  await page.getByTestId('pin-row-name-input-pin-1').fill('Same');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('pin-row-pin-1')).toContainText('Same');
  await expect(page.getByTestId('pin-row-pin-2')).toContainText('Same');
  await expectWarningsBadgeAbsent(page);
  await expect(page.getByTestId('status-pins')).toHaveText('2');

  // An empty draft is rejected without a history entry: undo reverts the last
  // real rename only.
  await page.getByTestId('pin-row-name-pin-1').dblclick();
  await page.getByTestId('pin-row-name-input-pin-1').fill('');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('pin-row-name-input-pin-1')).toHaveCount(0);
  await expect(page.getByTestId('pin-row-pin-1')).toContainText('Same');
  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('pin-row-pin-1')).toContainText('Pin 1');
  await expect(page.getByTestId('pin-row-pin-2')).toContainText('Same');

  expect(consoleCapture.errors).toEqual([]);
});
