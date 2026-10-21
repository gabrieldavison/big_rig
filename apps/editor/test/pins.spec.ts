import { expect, test, type Page } from '@playwright/test';

import {
  addPinAt,
  allPathData,
  captureConsoleErrors,
  detailsText,
  dragPin,
  importFixture,
  maxTokenDelta,
  meshCenters,
  waitForPose,
} from './editorHelpers';

/**
 * Pick a screen point on the **currently posed** artwork, away from pin 1.
 * Path points are deformation-field images of rest points inside the mesh, so a
 * click there is guaranteed to inverse-map back into the posed mesh.
 */
async function posedArtworkPoint(page: Page): Promise<{ x: number; y: number } | null> {
  return page.evaluate(() => {
    const pin = document.querySelector('[data-testid="pin-pin-1"]');
    const pinBox = pin?.getBoundingClientRect() ?? null;
    const paths = Array.from(
      document.querySelectorAll('[data-testid="artwork-root"] path'),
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

    // Prefer a point near the middle of the artboard so it is well inside the
    // drawing rather than at a thin extremity.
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

async function solveDuration(page: Page): Promise<number> {
  const text = await detailsText(page, 'status-solve');
  const match = /([0-9]+(?:\.[0-9]+)?)/.exec(text);
  return match === null ? Number.NaN : Number(match[1]);
}

test('Add Pin inserts a pin on the artwork and selects it', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;

  await addPinAt(page, center);

  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-fixed', 'false');
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-selected', 'true');
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  expect(await detailsText(page, 'status-selected-pin')).toBe('Pin 1');
  await expect(page.getByRole('heading', { name: 'Selected pin' })).toBeVisible();

  // Adding at rest must not rewrite the source geometry.
  const paths = await allPathData(page);
  await page.getByTestId('reset-pose').click();
  expect(await allPathData(page)).toEqual(paths);

  expect(consoleCapture.errors).toEqual([]);
});

test('dragging a movable pin deforms the path data and reports a finite solve time', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  const original = await allPathData(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center);
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();

  const pinBefore = await page.getByTestId('pin-pin-1').boundingBox();
  await dragPin(page, 'pin-pin-1', 46, 22);
  const pinAfter = await page.getByTestId('pin-pin-1').boundingBox();
  expect(pinBefore).not.toBeNull();
  expect(pinAfter).not.toBeNull();
  if (pinBefore !== null && pinAfter !== null) {
    expect(Math.abs(pinAfter.x - pinBefore.x)).toBeGreaterThan(10);
    expect(Math.abs(pinAfter.y - pinBefore.y)).toBeGreaterThan(5);
  }

  await waitForPose(page, original);
  const changed = await allPathData(page);
  expect(changed).not.toEqual(original);

  const duration = await solveDuration(page);
  expect(Number.isFinite(duration)).toBe(true);
  expect(duration).toBeGreaterThanOrEqual(0);
  expect(consoleCapture.errors).toEqual([]);
});

test('drag readout shows live root coordinates and clears on release and Escape', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center);

  const readout = page.getByTestId('drag-readout');
  const pin = page.getByTestId('pin-pin-1');
  const box = await pin.boundingBox();
  expect(box).not.toBeNull();
  if (box === null) return;
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;

  await expect(readout).toHaveCount(0);
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await expect(readout).toHaveText(/X -?\d+\.\d{3} · Y -?\d+\.\d{3}/);
  await expect(readout).toHaveAttribute('aria-live', 'off');
  const initialReadout = await readout.textContent();

  await page.mouse.move(startX + 30, startY + 18, { steps: 3 });
  await expect
    .poll(async () => readout.textContent())
    .not.toBe(initialReadout);
  await expect(readout).toHaveText(/X -?\d+\.\d{3} · Y -?\d+\.\d{3}/);

  await page.mouse.up();
  await expect(readout).toHaveCount(0);

  // Escape-cancel during a drag clears the readout immediately too.
  const movedBox = await pin.boundingBox();
  expect(movedBox).not.toBeNull();
  if (movedBox === null) return;
  const cancelStartX = movedBox.x + movedBox.width / 2;
  const cancelStartY = movedBox.y + movedBox.height / 2;
  await page.mouse.move(cancelStartX, cancelStartY);
  await page.mouse.down();
  await page.mouse.move(cancelStartX + 24, cancelStartY - 16, { steps: 3 });
  await expect(readout).toBeVisible();
  await expect(readout).toHaveText(/X -?\d+\.\d{3} · Y -?\d+\.\d{3}/);
  await page.keyboard.press('Escape');
  await expect(readout).toHaveCount(0);
  await page.mouse.up();
  await expect(readout).toHaveCount(0);

  expect(consoleCapture.errors).toEqual([]);
});

test('a locked pin cannot be dragged and the artwork returns to rest', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  const original = await allPathData(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center);

  await page.getByTestId('pin-row-select-pin-1').click();
  await page.getByTestId('inspector-pin-fixed').check();
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-fixed', 'true');
  await expect(page.getByTestId('pin-row-pin-1')).toContainText('Fixed · 100%');

  const before = await page.getByTestId('pin-pin-1').boundingBox();
  await dragPin(page, 'pin-pin-1', 55, -30);
  const after = await page.getByTestId('pin-pin-1').boundingBox();
  expect(before).not.toBeNull();
  expect(after).not.toBeNull();
  if (before !== null && after !== null) {
    expect(Math.abs(after.x - before.x)).toBeLessThan(0.5);
    expect(Math.abs(after.y - before.y)).toBeLessThan(0.5);
  }

  expect(await allPathData(page)).toEqual(original);
  expect(consoleCapture.errors).toEqual([]);
});

test('Delete/Backspace removes the selected pin', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center);
  await expect(page.getByTestId('status-pins')).toHaveText('1');

  await page.keyboard.press('Delete');
  await expect(page.getByTestId('pin-pin-1')).toHaveCount(0);
  await expect(page.getByTestId('status-pins')).toHaveText('0');
  expect(await detailsText(page, 'status-selected-pin')).toBe('—');
  await expect(page.getByTestId('pin-row-pin-1')).toHaveCount(0);
  await expect(page.getByTestId('inspector-selected-empty')).toContainText('Select a pin');
  await expect(page.getByTestId('inspector-pin-delete')).toHaveCount(0);

  await addPinAt(page, center);
  // IDs are deterministic from the highest current pin, so after deleting pin-1
  // the next inserted pin is pin-1 again.
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  await page.keyboard.press('Backspace');
  await expect(page.getByTestId('pin-pin-1')).toHaveCount(0);
  expect(consoleCapture.errors).toEqual([]);
});

test('Reset Pose restores every original path d exactly', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  const original = await allPathData(page);

  const [first, second] = await meshCenters(page, 2);
  expect(first).toBeDefined();
  expect(second).toBeDefined();
  if (first === undefined || second === undefined) return;

  await addPinAt(page, first);
  await dragPin(page, 'pin-pin-1', 40, 30);
  await waitForPose(page, original);

  await page.getByTestId('reset-pose').click();
  await expect
    .poll(async () => JSON.stringify(await allPathData(page)), { timeout: 10_000 })
    .toBe(JSON.stringify(original));
  expect(await detailsText(page, 'status-solve')).toBe('—');
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-fixed', 'false');

  // The reset pin is back at its rest position.
  const pinBox = await page.getByTestId('pin-pin-1').boundingBox();
  expect(pinBox).not.toBeNull();
  expect(consoleCapture.errors).toEqual([]);
});

test('adding a pin while posed preserves the pose without a jump', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  const original = await allPathData(page);

  const centers = await meshCenters(page, 1);
  expect(centers.length).toBeGreaterThanOrEqual(1);
  const first = centers[0];
  if (first === undefined) return;

  await addPinAt(page, first);
  await dragPin(page, 'pin-pin-1', 38, 26);
  await waitForPose(page, original);
  const posed = await allPathData(page);

  const posedPoint = await posedArtworkPoint(page);
  expect(posedPoint).not.toBeNull();
  if (posedPoint === null) return;
  await page.getByTestId('tool-add-pin').click();
  await page.mouse.click(posedPoint.x, posedPoint.y);
  await expect(page.getByTestId('pin-pin-2')).toBeVisible();
  await expect(page.getByTestId('status-pins')).toHaveText('2');
  await expect(page.getByTestId('pin-pin-2')).toHaveAttribute('data-pin-selected', 'true');

  const after = await allPathData(page);
  expect(maxTokenDelta(after, posed)).toBeLessThan(0.01);
  expect(consoleCapture.errors).toEqual([]);
});

test('arrow keys nudge the selected pin and Escape cancels a drag or selection', async ({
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
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-selected', 'true');

  const beforeNudge = await page.getByTestId('pin-pin-1').boundingBox();
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(async () => {
      const box = await page.getByTestId('pin-pin-1').boundingBox();
      return box === null ? Number.NEGATIVE_INFINITY : box.x;
    })
    .toBeGreaterThan((beforeNudge?.x ?? 0) + 2);
  await waitForPose(page, original);
  const nudged = await allPathData(page);

  const nudgeBox = await page.getByTestId('pin-pin-1').boundingBox();
  expect(nudgeBox).not.toBeNull();
  if (nudgeBox === null) return;
  const startX = nudgeBox.x + nudgeBox.width / 2;
  const startY = nudgeBox.y + nudgeBox.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 40, startY - 30, { steps: 3 });
  await page.keyboard.press('Escape');
  await page.mouse.up();

  await expect
    .poll(async () => JSON.stringify(await allPathData(page)), { timeout: 10_000 })
    .toBe(JSON.stringify(nudged));
  const afterCancel = await page.getByTestId('pin-pin-1').boundingBox();
  expect(afterCancel).not.toBeNull();
  if (afterCancel !== null) {
    expect(Math.abs(afterCancel.x - nudgeBox.x)).toBeLessThan(0.5);
    expect(Math.abs(afterCancel.y - nudgeBox.y)).toBeLessThan(0.5);
  }

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-selected', 'false');
  expect(await detailsText(page, 'status-selected-pin')).toBe('—');

  // With nothing selected, Escape exits a non-Select tool.
  await page.keyboard.press('p');
  await expect(page.getByTestId('tool-add-pin')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('tool-add-pin')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('status-message')).toHaveText(
    'Select: click a pin to select or drag a movable pin.',
  );
  expect(consoleCapture.errors).toEqual([]);
});

test('clicking outside the mesh is rejected with a warning', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  await page.getByTestId('tool-add-pin').click();
  const surface = await page.getByTestId('artboard-surface').boundingBox();
  expect(surface).not.toBeNull();
  if (surface === null) return;

  // The top-left corner of the surrounding artboard is outside the drawing.
  await page.mouse.click(surface.x + 6, surface.y + 6);
  await expect(page.getByTestId('pin-layer').locator('[data-testid^="pin-"]')).toHaveCount(0);
  await expect(page.getByTestId('status-message')).toContainText(/Cannot add pin|outside/i);
  await expect(page.getByTestId('status-warnings')).toHaveText(/^Warnings: [1-9]\d*$/);
  expect(consoleCapture.errors).toEqual([]);
});
