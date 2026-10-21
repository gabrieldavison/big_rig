import { expect, test } from '@playwright/test';

import {
  INK_GESTURE,
  addPinAt,
  allPathData,
  captureConsoleErrors,
  detailsNumber,
  detailsText,
  dragPin,
  expectWarningsBadgeAbsent,
  importFixture,
  maxTokenDelta,
  meshCenters,
  setRangeValue,
  showInspectorTab,
  waitForPose,
  waitForRest,
} from './editorHelpers';

test('inline rename commits when the selection moves to another pin', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [first, second] = await meshCenters(page, 2);
  expect(first).toBeDefined();
  expect(second).toBeDefined();
  if (first === undefined || second === undefined) return;
  await addPinAt(page, first, { expectPin: 'pin-pin-1' });
  await addPinAt(page, second, { expectPin: 'pin-pin-2' });

  // Pin 2 is selected. Start a rename and switch selection without pressing
  // Enter: the selection change must blur/commit instead of dropping the draft.
  await page.getByTestId('selected-pin-name').dblclick();
  const input = page.getByTestId('pin-name-input-pin-2');
  await expect(input).toBeFocused();
  await input.fill('Committed');
  await page.getByTestId('pin-pin-1').click();
  await expect(page.getByTestId('selected-pin-name')).toHaveText('Pin 1');
  await page.getByTestId('pin-pin-2').click();
  await expect(page.getByTestId('selected-pin-name')).toHaveText('Committed');

  // The commit is one history entry routed through the normal rename action.
  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('selected-pin-name')).toHaveText('Pin 2');
  await page.getByTestId('redo-button').click();
  await expect(page.getByTestId('selected-pin-name')).toHaveText('Committed');

  expect(consoleCapture.errors).toEqual([]);
});

test('inspector pin list renames, locks, changes strength and deletes with undo/redo', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });

  const name = page.getByTestId('selected-pin-name');
  const state = page.getByTestId('selected-pin-state');
  const nameInput = page.getByTestId('pin-name-input-pin-1');
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-selected', 'true');
  await expect(name).toHaveText('Pin 1');
  await expect(state).toHaveText('Movable · 100%');

  // Inline rename via double-clicking the selected pin's name.
  await name.dblclick();
  await expect(nameInput).toBeFocused();
  await nameInput.fill('Wrist');
  await page.keyboard.press('Enter');
  await expect(nameInput).toHaveCount(0);
  await expect(name).toHaveText('Wrist');
  expect(await detailsText(page, 'status-selected-pin')).toBe('Wrist');

  // Exactly one history entry per committed rename.
  await page.getByTestId('undo-button').click();
  await expect(name).toHaveText('Pin 1');
  expect(await detailsText(page, 'status-selected-pin')).toBe('Pin 1');
  await page.getByTestId('redo-button').click();
  await expect(name).toHaveText('Wrist');

  // Escape reverts the draft and exits the field without a history entry.
  await name.dblclick();
  await expect(nameInput).toBeFocused();
  await nameInput.fill('Discarded');
  await page.keyboard.press('Escape');
  await expect(nameInput).toHaveCount(0);
  await expect(name).toHaveText('Wrist');

  // Empty and whitespace-only names are rejected.
  await name.dblclick();
  await expect(nameInput).toBeFocused();
  await nameInput.fill('   ');
  await page.keyboard.press('Enter');
  await expect(nameInput).toHaveCount(0);
  await expect(name).toHaveText('Wrist');

  // Neither cancelled edit added an entry: undo still returns to the first name.
  await page.getByTestId('undo-button').click();
  await expect(name).toHaveText('Pin 1');
  await page.getByTestId('redo-button').click();
  await expect(name).toHaveText('Wrist');

  // The editor Rename action selects the pin and focuses the inline field.
  await page.getByTestId('pin-rename').click();
  await expect(nameInput).toBeFocused();
  await nameInput.fill('Finger');
  await page.keyboard.press('Enter');
  await expect(name).toHaveText('Finger');
  expect(await detailsText(page, 'status-selected-pin')).toBe('Finger');
  await page.getByTestId('undo-button').click();
  await expect(name).toHaveText('Wrist');
  await page.getByTestId('redo-button').click();
  await expect(name).toHaveText('Finger');

  // Lock the selected pin from the editor.
  await page.getByTestId('pin-pin-1').click();
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-selected', 'true');
  await page.getByTestId('inspector-pin-fixed').check();
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-fixed', 'true');
  await expect(state).toHaveText('Fixed · 100%');
  await expect(page.getByTestId('selected-pin-heading')).toContainText('Fixed');

  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-fixed', 'false');
  await expect(state).toHaveText('Movable · 100%');
  await page.getByTestId('redo-button').click();
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-fixed', 'true');

  const strengthSlider = page.getByTestId('inspector-pin-strength');
  const strengthInput = page.getByTestId('inspector-pin-strength-value');
  await setRangeValue(page, 'inspector-pin-strength', 0.35);
  await expect(strengthInput).toHaveValue('0.35');
  await expect(strengthSlider).toHaveValue('0.35');
  await expect(state).toHaveText('Fixed · 35%');

  await page.getByTestId('undo-button').click();
  await expect(strengthInput).toHaveValue('1');
  await expect(strengthSlider).toHaveValue('1');
  await page.getByTestId('redo-button').click();
  await expect(strengthInput).toHaveValue('0.35');
  await expect(strengthSlider).toHaveValue('0.35');

  // Numeric strength commit updates the slider and is one history entry.
  await strengthInput.fill('0.6');
  await strengthInput.press('Enter');
  await expect(strengthInput).toHaveValue('0.6');
  await expect(strengthSlider).toHaveValue('0.6');
  await expect(state).toHaveText('Fixed · 60%');
  await page.getByTestId('undo-button').click();
  await expect(strengthInput).toHaveValue('0.35');
  await page.getByTestId('redo-button').click();
  await expect(strengthInput).toHaveValue('0.6');

  // Escape reverts the draft without adding a history entry.
  await strengthInput.fill('0.9');
  await strengthInput.press('Escape');
  await expect(strengthInput).toHaveValue('0.6');
  await expect(strengthSlider).toHaveValue('0.6');
  await page.getByTestId('undo-button').click();
  await expect(strengthInput).toHaveValue('0.35');
  await page.getByTestId('redo-button').click();
  await expect(strengthInput).toHaveValue('0.6');

  // Fixed pins cannot edit position and expose a visible reason.
  await expect(page.getByTestId('inspector-pin-x')).toBeDisabled();
  await expect(page.getByTestId('inspector-pin-y')).toBeDisabled();
  await expect(page.getByTestId('inspector-pin-fixed-reason')).toContainText('locked at rest');

  await page.getByTestId('inspector-pin-delete').click();
  await expect(page.getByTestId('pin-pin-1')).toHaveCount(0);
  await expect(page.getByTestId('status-pins')).toHaveText('0');
  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await page.getByTestId('redo-button').click();
  await expect(page.getByTestId('pin-pin-1')).toHaveCount(0);

  expect(consoleCapture.errors).toEqual([]);
});

test('numeric X/Y commits once, Escape reverts, and drag/nudge update the fields', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });

  const xInput = page.getByTestId('inspector-pin-x');
  const yInput = page.getByTestId('inspector-pin-y');
  await expect(xInput).toBeEnabled();
  await expect(yInput).toBeEnabled();
  await expect(xInput).toHaveAttribute('aria-label', 'Position X');
  await expect(yInput).toHaveAttribute('aria-label', 'Position Y');

  const format = (value: number): string => Number(value.toFixed(3)).toString();
  const startX = Number(await xInput.inputValue());
  const startY = Number(await yInput.inputValue());
  expect(Number.isFinite(startX)).toBe(true);
  expect(Number.isFinite(startY)).toBe(true);

  // One X commit is one history entry; undo returns the previous position.
  const nextX = format(startX + 12);
  await xInput.fill(nextX);
  await xInput.press('Enter');
  await expect(xInput).toHaveValue(nextX);
  await expect(yInput).toHaveValue(format(startY));
  await page.getByTestId('undo-button').click();
  await expect(xInput).toHaveValue(format(startX));
  await expect(yInput).toHaveValue(format(startY));
  await page.getByTestId('redo-button').click();
  await expect(xInput).toHaveValue(nextX);

  // The same holds for Y.
  const nextY = format(startY + 7);
  await yInput.fill(nextY);
  await yInput.press('Enter');
  await expect(yInput).toHaveValue(nextY);
  await page.getByTestId('undo-button').click();
  await expect(yInput).toHaveValue(format(startY));
  await expect(xInput).toHaveValue(nextX);
  await page.getByTestId('redo-button').click();
  await expect(yInput).toHaveValue(nextY);

  // Escape reverts the draft without adding an entry: undo removes the Y commit.
  await xInput.fill(format(startX + 50));
  await xInput.press('Escape');
  await expect(xInput).toHaveValue(nextX);
  await page.getByTestId('undo-button').click();
  await expect(xInput).toHaveValue(nextX);
  await expect(yInput).toHaveValue(format(startY));

  // Empty/invalid drafts also revert without committing.
  await yInput.fill('');
  await yInput.press('Enter');
  await expect(yInput).toHaveValue(format(startY));
  await page.getByTestId('undo-button').click();
  await expect(xInput).toHaveValue(format(startX));

  // Nudge and drag both publish the new position to the fields.
  const beforeNudgeX = Number(await xInput.inputValue());
  const beforeNudgeY = Number(await yInput.inputValue());
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(async () => Number(await xInput.inputValue()))
    .toBeGreaterThan(beforeNudgeX + 0.5);
  await expect
    .poll(async () => Number(await yInput.inputValue()))
    .toBeCloseTo(beforeNudgeY, 3);

  const beforeDragX = Number(await xInput.inputValue());
  const beforeDragY = Number(await yInput.inputValue());
  await dragPin(page, 'pin-pin-1', 30, 18);
  await expect
    .poll(async () => Math.abs(Number(await xInput.inputValue()) - beforeDragX))
    .toBeGreaterThan(0.5);
  await expect
    .poll(async () => Math.abs(Number(await yInput.inputValue()) - beforeDragY))
    .toBeGreaterThan(0.5);

  expect(consoleCapture.errors).toEqual([]);
});

test('undo/redo covers add, drag, delete and reset; one drag is one history entry', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  const original = await allPathData(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  await expect(page.getByTestId('status-pins')).toHaveText('1');

  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('status-pins')).toHaveText('0');
  await page.getByTestId('redo-button').click();
  await expect(page.getByTestId('status-pins')).toHaveText('1');

  const restBox = await page.getByTestId('pin-pin-1').boundingBox();
  expect(restBox).not.toBeNull();
  await dragPin(page, 'pin-pin-1', 48, 26, { leadIn: true, steps: 4 });
  await waitForPose(page, original);

  // A multi-step pointer drag is a single undo entry: one undo returns the pin
  // to its drag-start (rest) pose without deleting it.
  await page.getByTestId('undo-button').click();
  await waitForRest(page, original);
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  await expect(page.getByTestId('status-pins')).toHaveText('1');

  await page.getByTestId('redo-button').click();
  await waitForPose(page, original);

  await page.getByTestId('reset-pose').click();
  await waitForRest(page, original);
  await page.getByTestId('undo-button').click();
  await waitForPose(page, original);
  await page.getByTestId('redo-button').click();
  await waitForRest(page, original);

  await page.keyboard.press('Control+z');
  await waitForPose(page, original);
  await page.keyboard.press('Control+Shift+z');
  await waitForRest(page, original);

  await page.getByTestId('pin-pin-1').click();
  await page.getByTestId('inspector-pin-delete').click();
  await expect(page.getByTestId('status-pins')).toHaveText('0');
  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();

  expect(consoleCapture.errors).toEqual([]);
});

test('changing mesh density preserves pins and is one undo entry', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  await page.getByTestId('selected-pin-name').dblclick();
  const nameInput = page.getByTestId('pin-name-input-pin-1');
  await expect(nameInput).toBeFocused();
  await nameInput.fill('Keep me');
  await page.keyboard.press('Enter');
  await expect(nameInput).toHaveCount(0);
  await expect(page.getByTestId('selected-pin-name')).toHaveText('Keep me');

  const verticesBefore = await detailsNumber(page, 'status-vertices');
  const trianglesBefore = await detailsNumber(page, 'status-triangles');

  await showInspectorTab(page, 'document');
  await page.getByTestId('inspector-mesh-density').fill('1.6');
  await page.keyboard.press('Enter');

  await expect
    .poll(async () => detailsNumber(page, 'status-vertices'), { timeout: 30_000 })
    .not.toBe(verticesBefore);

  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  await expect(page.getByTestId('mesh-density')).toHaveText('1.6 units');
  expect(await detailsText(page, 'status-mesh-time')).not.toBe('—');
  await expect(page.getByTestId('warning-list')).not.toContainText('mesh-rebuild-aborted');

  // The selected-pin editor keeps the inline-renamed name across the rebuild.
  await showInspectorTab(page, 'pins');
  await expect(page.getByTestId('selected-pin-name')).toHaveText('Keep me');

  await showInspectorTab(page, 'document');
  await page.getByTestId('undo-button').click();
  await expect
    .poll(async () => detailsNumber(page, 'status-vertices'), { timeout: 30_000 })
    .toBe(verticesBefore);
  // Undo restores the outer-cage default density, not the ink default.
  await expect(page.getByTestId('mesh-density')).toHaveText('3.0 units');
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  expect(await detailsNumber(page, 'status-triangles')).toBe(trianglesBefore);

  await showInspectorTab(page, 'pins');
  await expect(page.getByTestId('selected-pin-name')).toHaveText('Keep me');

  expect(consoleCapture.errors).toEqual([]);
});

test('changing solver type re-solves the current pose', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  const original = await allPathData(page);

  const centers = await meshCenters(page, 8);
  const center = centers[0];
  const anchor = centers[7];
  expect(center).toBeDefined();
  expect(anchor).toBeDefined();
  if (center === undefined || anchor === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  await page.getByTestId('tool-add-pin').click();
  await page.mouse.click(anchor.x, anchor.y);
  await expect(page.getByTestId('pin-pin-2')).toBeVisible();
  // Lock the second pin from the canvas selection and the editor.
  await page.getByTestId('pin-pin-2').click();
  await expect(page.getByTestId('pin-pin-2')).toHaveAttribute('data-pin-selected', 'true');
  await page.getByTestId('inspector-pin-fixed').check();
  await expect(page.getByTestId('pin-pin-2')).toHaveAttribute('data-pin-fixed', 'true');
  await expect(page.getByTestId('selected-pin-state')).toHaveText('Fixed · 100%');

  // ARAP is the default for a fresh import. A small pose keeps ARAP away from
  // its inversion fallback, so the ARAP and MLS outputs genuinely differ.
  await dragPin(page, 'pin-pin-1', 14, 7, { leadIn: true, steps: 4 });
  await waitForPose(page, original);
  await showInspectorTab(page, 'document');
  await expect(page.getByTestId('warning-list')).not.toContainText('solver-fallback-mls');
  await expect(page.getByTestId('status-solver-type')).toHaveText('ARAP');

  await page.getByTestId('solver-advanced').locator('summary').click();
  await expect(page.getByTestId('inspector-solver-current')).toHaveText('ARAP');

  // MLS stays selectable; its pose genuinely differs from the ARAP pose.
  await page.getByTestId('inspector-solver-type').selectOption('mls');
  await expect(page.getByTestId('status-solver-type')).toHaveText('MLS');
  await expect(page.getByTestId('inspector-solver-current')).toHaveText('MLS');
  expect(await detailsText(page, 'status-solve')).not.toBe('—');
  const mlsPose = await allPathData(page);

  // Switching back re-solves from rest; each switch is one history entry and a
  // repeated switch reproduces the same pose byte-for-byte.
  await page.getByTestId('inspector-solver-type').selectOption('arap');
  await expect(page.getByTestId('status-solver-type')).toHaveText('ARAP');
  await expect(page.getByTestId('inspector-solver-current')).toHaveText('ARAP');
  const arapPose = await allPathData(page);
  expect(maxTokenDelta(arapPose, mlsPose)).toBeGreaterThan(0.000001);

  await page.getByTestId('inspector-solver-type').selectOption('mls');
  await expect(page.getByTestId('status-solver-type')).toHaveText('MLS');
  expect(maxTokenDelta(await allPathData(page), mlsPose)).toBeLessThan(1e-9);

  await page.getByTestId('inspector-solver-type').selectOption('arap');
  await expect(page.getByTestId('status-solver-type')).toHaveText('ARAP');
  expect(maxTokenDelta(await allPathData(page), arapPose)).toBeLessThan(1e-9);

  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('status-solver-type')).toHaveText('MLS');
  await page.getByTestId('redo-button').click();
  await expect(page.getByTestId('status-solver-type')).toHaveText('ARAP');

  expect(consoleCapture.errors).toEqual([]);
});

test('status counts update and the dirty flag only clears on a new import', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  expect(await detailsText(page, 'status-vertices')).not.toBe('0');
  expect(await detailsText(page, 'status-triangles')).not.toBe('0');
  await expectWarningsBadgeAbsent(page);
  expect(await detailsText(page, 'details-warnings')).toBe('0');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');
  await expect(page.getByTestId('undo-button')).toBeDisabled();
  await expect(page.getByTestId('redo-button')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Save Rig' })).toBeEnabled();
  await expect(page.getByTestId('load-rig')).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Export SVG' })).toBeEnabled();

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });

  await expect(page.getByTestId('status-pins')).toHaveText('1');
  expect(await detailsText(page, 'status-selected-pin')).toBe('Pin 1');
  await expect(page.getByTestId('status-solver-type')).toHaveText('ARAP');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');
  await expect(page.getByTestId('undo-button')).toBeEnabled();

  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('status-pins')).toHaveText('0');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');
  await page.getByTestId('redo-button').click();
  await expect(page.getByTestId('status-pins')).toHaveText('1');

  // A rejected add shows a stable warning code and updates the warning count.
  await page.getByTestId('tool-add-pin').click();
  const surface = await page.getByTestId('artboard-surface').boundingBox();
  expect(surface).not.toBeNull();
  if (surface !== null) await page.mouse.click(surface.x + 6, surface.y + 6);
  await showInspectorTab(page, 'document');
  await expect(page.getByTestId('warning-list')).toContainText('pin-outside-mesh');
  await expect(page.getByTestId('status-warnings')).toHaveText(/^Warnings: [1-9]\d*$/);

  await page.getByTestId('file-input').setInputFiles(INK_GESTURE);
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-discard').click();
  await expect(page.getByTestId('status-pins')).toHaveText('0');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');
  await expect(page.getByTestId('undo-button')).toBeDisabled();

  expect(consoleCapture.errors).toEqual([]);
});
