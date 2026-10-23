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
 * `renderPose()` asks the session for the interactive path while a pose
 * transaction is open, so a drag frame runs one warm-started ARAP step.
 * Pointer-up continues that preview with the small bounded commit budget.
 * History restore, mesh, and solver changes have no warm start, so they run the
 * full convergence solve from rest (the P0 rule). This asserts what the UI
 * exposes: drag frames stay on ARAP, never fail, and every re-solve lands where
 * the converged solver says it should rather than on a short transient.
 */
test('drag frames stay on ARAP, pointer-up continues the preview, and re-solves converge', async ({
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
  // This runs with the default solver budget (400 iterations) and relative
  // tolerance, so normal drags do not warn.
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
  await expect(warningList).not.toContainText('arap-');
  await expectWarningsBadgeAbsent(page);
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');

  // Undo returns to rest. Redo has no warm start, so it must full-converge
  // from rest instead of replaying the two-step transient. Compare it with a
  // second full solve after an unchanged-geometry solver setting change: both
  // land on the same fixed point (the P0 regression guard).
  await page.getByTestId('undo-button').click();
  await waitForRest(page, restPaths);
  await page.getByTestId('redo-button').click();
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), restPaths), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  const redonePose = await allPathData(page);
  // Measured 0.0 on the default (`layer`) solver and 0.61 on the worst-case
  // `local` region for this drag; a bounded commit is a deliberately
  // unconverged continuation, so the re-solve is allowed to differ — but only
  // by that much. The old bounded-without-warm-start bug moved the pose
  // 3.67 units, so this bound has to stay well below that to be a guard at all.
  expect(maxTokenDelta(redonePose, committedPose)).toBeLessThan(1.5);

  await showInspectorTab(page, 'document');
  const solverAdvanced = page.getByTestId('solver-advanced');
  await solverAdvanced.locator('summary').click();
  const iterations = page.getByTestId('inspector-solver-iterations');
  await expect(iterations).toBeVisible();
  await iterations.fill('65');
  await iterations.press('Enter');
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), redonePose), { timeout: 15_000 })
    .toBeLessThan(1e-9);

  await page.getByTestId('undo-button').click();
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), redonePose), { timeout: 15_000 })
    .toBeLessThan(1e-9);
  await page.getByTestId('redo-button').click();
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), redonePose), { timeout: 15_000 })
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

  // A large drag against the fixed anchor folds the coarse cage. ARAP keeps the
  // finite result and the pointer-up commit surfaces the inversion warning.
  await dragPin(page, 'pin-pin-1', 180, 90, { leadIn: true, steps: 4 });

  const warningList = page.getByTestId('warning-list');
  await expect(page.getByTestId('status-solver-type')).toHaveText('ARAP');
  await expect(warningList).toContainText('arap-inverted-triangles');
  await expect(page.getByTestId('status-warnings')).toBeVisible();
  await expect(page.getByTestId('status-message')).not.toContainText('Solve failed');
  expect(consoleCapture.errors).toEqual([]);
});
