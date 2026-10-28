import { expect, test } from '@playwright/test';

import {
  activeArtworkRoot,
  addPinAt,
  allPathData,
  captureConsoleErrors,
  dragPin,
  expectImported,
  fixturePath,
  importFile,
  meshCenters,
  waitForPose,
} from './editorHelpers';

/**
 * Definition-path policy through the browser UI.
 *
 * A `<path>` inside `defs`/`clipPath`/… is a definition, not rendered artwork, so
 * the live preview must leave its `d` alone exactly like the exporter does. The
 * definition path sits inside the visible square, so the mesh silhouette is the
 * same as the visible path alone. The unit test in `editorState.test.ts` asserts
 * the same rule at the store boundary.
 */
test('preview deforms the visible path and leaves the clipPath path untouched', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await page.goto('/?bridge=off');
  await importFile(page, fixturePath('definition-paths.svg'));
  await expectImported(page);

  const root = activeArtworkRoot(page);
  await expect(root.locator('path')).toHaveCount(2);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });

  // Document order: the clipPath definition path first, the visible square second.
  const before = await allPathData(page);
  expect(before).toHaveLength(2);
  expect(before[0]).toBe('M20 20 H40 V40 H20 Z');

  await dragPin(page, 'pin-pin-1', 18, 12);
  await waitForPose(page, before);

  const after = await allPathData(page);
  expect(after).toHaveLength(2);
  expect(after[0]).toBe('M20 20 H40 V40 H20 Z');
  expect(after[0]).toBe(before[0]);
  expect(after[1]).not.toBe(before[1]);
  await expect(root.locator('path')).toHaveCount(2);

  expect(consoleCapture.errors).toEqual([]);
});
