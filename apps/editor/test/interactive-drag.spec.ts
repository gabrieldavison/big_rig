import { expect, test } from '@playwright/test';

import {
  addPinAt,
  allPathData,
  captureConsoleErrors,
  detailsText,
  dragPin,
  expectWarningsBadgeAbsent,
  importFixture,
  maxTokenDelta,
  meshCenters,
  showInspectorTab,
  waitForRest,
} from './editorHelpers';

/**
 * Drag routing through the browser UI.
 *
 * `renderPose()` asks the session for `solve({ interactive: transaction !== null })`,
 * so a drag frame runs one warm-started ARAP step and pointer-up (`flushPreviewNow`
 * with no transaction) runs the full solve from rest. The solve mode is internal,
 * so this asserts what the UI exposes: drag frames stay on ARAP, never fall back or
 * fail, keep the pose live, and the pose committed at pointer-up is exactly what a
 * later full solve from rest reproduces. `editorState.test.ts` asserts the
 * `interactive` flag itself at the store boundary.
 */
test('drag frames solve on ARAP without fallback and pointer-up commits the full solve', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  const restPaths = await allPathData(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  // Adding a pin activates the Pins tab; the warning list lives in Document.
  await showInspectorTab(page, 'document');
  // This runs with the default solver budget (64 iterations) and tolerance; a
  // region-active drag uses the scale-aware floor so normal drags do not warn.
  await expect(page.getByTestId('status-solver-type')).toHaveText('ARAP');

  const box = await page.getByTestId('pin-pin-1').boundingBox();
  expect(box).not.toBeNull();
  if (box === null) return;
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;

  await page.mouse.move(startX, startY);
  await page.mouse.down();

  // Hold the drag open across several frames and inspect the live state.
  // Keep the drag inside the non-folding range for the outer cage: a local
  // ARAP drag near ~4.5 units can fold one triangle, while ~3.1 units stays
  // fold-free. Folding warnings are covered by the dedicated drag test below.
  await page.mouse.move(startX + 12, startY + 6, { steps: 4 });
  await page.mouse.move(startX + 20, startY + 10, { steps: 2 });

  const warningList = page.getByTestId('warning-list');
  await expect(page.getByTestId('drag-readout')).toBeVisible();
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), restPaths), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  await expect(page.getByTestId('status-solver-type')).toHaveText('ARAP');
  await expect(warningList).not.toContainText('solver-fallback-mls');
  await expect(warningList).not.toContainText('arap-');
  await expect(warningList).not.toContainText('solver-failed');
  await expect(page.getByTestId('status-message')).not.toContainText('Solve failed');
  await expect(page.getByTestId('status-busy')).toHaveCount(0);

  await page.mouse.up();

  // Pointer-up ends the transaction, clears the drag readout, and keeps the pose.
  await expect(page.getByTestId('drag-readout')).toHaveCount(0);
  const committedPose = await allPathData(page);
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), restPaths), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  await expect(page.getByTestId('status-solver-type')).toHaveText('ARAP');
  expect(await detailsText(page, 'status-solve')).not.toBe('—');
  expect(await detailsText(page, 'status-preview')).not.toBe('—');
  await expect(warningList).not.toContainText('solver-fallback-mls');
  await expect(warningList).not.toContainText('arap-');
  await expectWarningsBadgeAbsent(page);
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');

  // The committed pose is a full solve from rest: undo (back to rest) and redo
  // (a fresh non-interactive solve) reproduce the same geometry exactly.
  await page.getByTestId('undo-button').click();
  await waitForRest(page, restPaths);
  await page.getByTestId('redo-button').click();
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), committedPose), { timeout: 15_000 })
    .toBeLessThan(1e-9);

  expect(consoleCapture.errors).toEqual([]);
});

test('a folding drag keeps ARAP and surfaces the inverted-triangles warning at pointer-up', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const centers = await meshCenters(page, 2);
  const movable = centers[0];
  const anchor = centers[1];
  expect(movable).toBeDefined();
  expect(anchor).toBeDefined();
  if (movable === undefined || anchor === undefined) return;
  await addPinAt(page, movable, { expectPin: 'pin-pin-1' });
  await addPinAt(page, anchor, { expectPin: 'pin-pin-2' });
  await page.getByTestId('pin-pin-2').click();
  await page.getByTestId('inspector-pin-fixed').check();
  await showInspectorTab(page, 'document');

  // A large drag against the fixed anchor folds the coarse cage. The default
  // policy keeps the finite ARAP result and the pointer-up commit surfaces the
  // inversion warning instead of swapping in MLS.
  await dragPin(page, 'pin-pin-1', 180, 90, { leadIn: true, steps: 4 });

  const warningList = page.getByTestId('warning-list');
  await expect(page.getByTestId('status-solver-type')).toHaveText('ARAP');
  await expect(warningList).toContainText('arap-inverted-triangles');
  await expect(warningList).not.toContainText('solver-fallback-mls');
  await expect(page.getByTestId('status-warnings')).toBeVisible();
  await expect(page.getByTestId('status-message')).not.toContainText('Solve failed');
  expect(consoleCapture.errors).toEqual([]);
});
