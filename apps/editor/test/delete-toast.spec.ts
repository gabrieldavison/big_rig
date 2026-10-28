import { expect, test, type Page } from '@playwright/test';

import {
  INK_GESTURE,
  addPinAt,
  allPathData,
  captureConsoleErrors,
  dragPin,
  expectImported,
  importFile,
  importFixture,
  maxTokenDelta,
  meshCenters,
  waitForPose,
} from './editorHelpers';

/**
 * Pick a screen point on the currently posed artwork, away from pin 1, using
 * the deformed preview paths so a double-click add inverse-maps into the mesh.
 */
async function posedArtworkPoint(page: Page): Promise<{ x: number; y: number } | null> {
  return page.evaluate(() => {
    const pin = document.querySelector('[data-testid="pin-pin-1"]');
    const pinBox = pin?.getBoundingClientRect() ?? null;
    const paths = Array.from(
      document.querySelectorAll('[data-testid^="artwork-root-"][data-active="true"] path'),
    ) as SVGPathElement[];

    const candidates: { x: number; y: number }[] = [];
    for (const path of paths) {
      const matrix = path.getScreenCTM();
      if (matrix === null) continue;
      const length = path.getTotalLength();
      if (!Number.isFinite(length) || length <= 0) continue;
      for (const fraction of [0.1, 0.25, 0.4, 0.55, 0.7, 0.85]) {
        const point = path.getPointAtLength(length * fraction);
        const screen = point.matrixTransform(matrix);
        if (!Number.isFinite(screen.x) || !Number.isFinite(screen.y)) continue;
        if (pinBox !== null) {
          const dx = screen.x - (pinBox.x + pinBox.width / 2);
          const dy = screen.y - (pinBox.y + pinBox.height / 2);
          if (Math.hypot(dx, dy) < 48) continue;
        }
        candidates.push({ x: screen.x, y: screen.y });
      }
    }

    const canvas = document.querySelector('[data-testid="artboard-svg"]');
    if (!(canvas instanceof SVGSVGElement)) return candidates[0] ?? null;
    const box = canvas.getBoundingClientRect();
    const centerX = box.x + box.width / 2;
    const centerY = box.y + box.height / 2;
    candidates.sort(
      (first, second) =>
        Math.hypot(first.x - centerX, first.y - centerY) -
        Math.hypot(second.x - centerX, second.y - centerY),
    );
    return candidates[0] ?? null;
  });
}

test('inspector delete shows the named toast; toast Undo restores the pin', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });

  // Rename first so the toast proves it captured the name before deletion.
  await page.getByTestId('selected-pin-name').dblclick();
  const nameInput = page.getByTestId('pin-name-input-pin-1');
  await expect(nameInput).toBeFocused();
  await nameInput.fill('Wrist');
  await nameInput.press('Enter');
  await expect(nameInput).toHaveCount(0);

  await page.getByTestId('inspector-pin-delete').click();
  const toast = page.getByTestId('delete-toast');
  await expect(toast).toBeVisible();
  await expect(toast).toContainText('Pin “Wrist” deleted.');
  await expect(toast).toHaveAttribute('role', 'status');
  await expect(toast).toHaveAttribute('aria-live', 'polite');
  await expect(page.getByTestId('toast-undo')).toHaveAccessibleName('Undo');
  await expect(page.getByTestId('toast-dismiss')).toHaveAccessibleName('Dismiss');
  await expect(page.getByTestId('pin-pin-1')).toHaveCount(0);

  await page.getByTestId('toast-undo').click();
  await expect(toast).toHaveCount(0);
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-selected', 'true');
  await expect(page.getByTestId('selected-pin-name')).toHaveText('Wrist');

  // The toast Undo used the same history stack as the toolbar: the next undo
  // reverts the rename, and redo re-applies it with the pin still present.
  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('selected-pin-name')).toHaveText('Pin 1');
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  await page.getByTestId('redo-button').click();
  await expect(page.getByTestId('selected-pin-name')).toHaveText('Wrist');
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  await expect(page.getByTestId('delete-toast')).toHaveCount(0);

  expect(consoleCapture.errors).toEqual([]);
});

test('deleting a pin while posed keeps the toast; Undo restores pin and pose', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  const original = await allPathData(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  await dragPin(page, 'pin-pin-1', 46, 24);
  await waitForPose(page, original);

  const posedPoint = await posedArtworkPoint(page);
  expect(posedPoint).not.toBeNull();
  if (posedPoint === null) return;
  await addPinAt(page, posedPoint, { expectPin: 'pin-pin-2' });
  await expect(page.getByTestId('status-pins')).toHaveText('2');
  await waitForPose(page, original);
  const posedBeforeDelete = await allPathData(page);

  await page.getByTestId('inspector-pin-delete').click();
  const toast = page.getByTestId('delete-toast');
  await expect(toast).toBeVisible();
  await expect(toast).toContainText('Pin “Pin 2” deleted.');
  await expect(page.getByTestId('pin-pin-2')).toHaveCount(0);

  // The deletion's own preview flush must have completed before the toast was
  // recorded. Give any stray frame time to run and confirm it stays visible.
  await page.waitForTimeout(150);
  await expect(toast).toBeVisible();
  await waitForPose(page, original);

  await page.getByTestId('toast-undo').click();
  await expect(toast).toHaveCount(0);
  await expect(page.getByTestId('pin-pin-2')).toBeVisible();
  await waitForPose(page, original);
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), posedBeforeDelete))
    .toBeLessThan(0.01);

  expect(consoleCapture.errors).toEqual([]);
});

test('Delete and Backspace both open the undo toast', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });

  await page.keyboard.press('Delete');
  await expect(page.getByTestId('delete-toast')).toBeVisible();
  await expect(page.getByTestId('pin-pin-1')).toHaveCount(0);

  // Adding again is a later revision, so it replaces/dismisses the old toast.
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  await expect(page.getByTestId('delete-toast')).toHaveCount(0);
  await page.keyboard.press('Backspace');
  const toast = page.getByTestId('delete-toast');
  await expect(toast).toBeVisible();
  await expect(toast).toContainText('Pin “Pin 1” deleted.');
  await expect(page.getByTestId('pin-pin-1')).toHaveCount(0);

  await page.getByTestId('toast-undo').click();
  await expect(toast).toHaveCount(0);
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();

  expect(consoleCapture.errors).toEqual([]);
});

test('Dismiss removes the toast but keeps the deletion; toolbar Undo restores it', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  await page.getByTestId('inspector-pin-delete').click();

  const toast = page.getByTestId('delete-toast');
  await expect(toast).toBeVisible();
  await page.getByTestId('toast-dismiss').click();
  await expect(toast).toHaveCount(0);
  await expect(page.getByTestId('pin-pin-1')).toHaveCount(0);

  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  await expect(page.getByTestId('delete-toast')).toHaveCount(0);

  expect(consoleCapture.errors).toEqual([]);
});

test('a later edit dismisses the toast; toolbar Undo reverts that later edit first', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  await page.getByTestId('inspector-pin-delete').click();

  const toast = page.getByTestId('delete-toast');
  await expect(toast).toBeVisible();
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  await expect(toast).toHaveCount(0);

  // Undo the later add first: the deletion remains, then the next undo brings
  // the deleted pin back (same deterministic ID).
  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('pin-pin-1')).toHaveCount(0);
  await expect(page.getByTestId('status-pins')).toHaveText('0');
  await expect(page.getByTestId('delete-toast')).toHaveCount(0);

  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  await expect(page.getByTestId('status-pins')).toHaveText('1');

  expect(consoleCapture.errors).toEqual([]);
});

test('selection change after deletion dismisses the approved toast guard', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [first, second] = await meshCenters(page, 2);
  expect(first).toBeDefined();
  expect(second).toBeDefined();
  if (first === undefined || second === undefined) return;
  await addPinAt(page, first, { expectPin: 'pin-pin-1' });
  await addPinAt(page, second, { expectPin: 'pin-pin-2' });

  await page.getByTestId('inspector-pin-delete').click();
  const toast = page.getByTestId('delete-toast');
  await expect(toast).toBeVisible();
  await expect(page.getByTestId('pin-pin-2')).toHaveCount(0);

  await page.getByTestId('pin-pin-1').click();
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-selected', 'true');
  await expect(toast).toHaveCount(0);

  // Selection is not a history entry, so toolbar Undo still recovers the pin.
  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('pin-pin-2')).toBeVisible();
  await expect(page.getByTestId('delete-toast')).toHaveCount(0);

  expect(consoleCapture.errors).toEqual([]);
});

test('importing another document dismisses the toast even when its revision resets to 0', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  await page.getByTestId('inspector-pin-delete').click();
  await expect(page.getByTestId('delete-toast')).toBeVisible();

  // The document is dirty, so the file input opens the discard prompt.
  await importFile(page, INK_GESTURE);
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-discard').click();
  await expectImported(page);
  await expect(page.getByTestId('status-pins')).toHaveText('0');
  await expect(page.getByTestId('delete-toast')).toHaveCount(0);

  expect(consoleCapture.errors).toEqual([]);
});

test('the toast auto-dismisses after eight seconds', async ({ page }) => {
  test.setTimeout(25_000);
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  await page.getByTestId('inspector-pin-delete').click();
  await expect(page.getByTestId('delete-toast')).toBeVisible();

  // One real eight-second wait is acceptable for the single timer test; the
  // rest of the suite never waits on the timeout.
  await expect(page.getByTestId('delete-toast')).toHaveCount(0, { timeout: 12_000 });
  await expect(page.getByTestId('pin-pin-1')).toHaveCount(0);

  expect(consoleCapture.errors).toEqual([]);
});
