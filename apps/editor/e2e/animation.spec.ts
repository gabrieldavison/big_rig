import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';

import {
  addPinAt,
  allPathData,
  captureConsoleErrors,
  dragPin,
  importFixture,
  meshCenters,
  readPins,
  showInspectorTab,
  waitForPose,
} from '../test/editorHelpers';

interface Point {
  x: number;
  y: number;
}

async function readPinPosition(page: Page, id: string): Promise<Point | null> {
  const pin = (await readPins(page)).find((candidate) => candidate.id === id);
  return pin === undefined ? null : { x: pin.x, y: pin.y };
}

/** Poll until the pin sits at `target` viewport-independent root coordinates. */
async function expectPinAt(page: Page, id: string, target: Point): Promise<void> {
  await expect
    .poll(async () => {
      const current = await readPinPosition(page, id);
      if (current === null) return Number.POSITIVE_INFINITY;
      return Math.max(Math.abs(current.x - target.x), Math.abs(current.y - target.y));
    })
    .toBeLessThan(0.5);
}

test('stop-motion frames apply poses, show onion skin, and export a ZIP', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  await showInspectorTab(page, 'animation');

  await expect(page.getByTestId('animation-hint')).toHaveText(
    'Animation is not saved with the project.',
  );
  await expect(page.getByTestId('animation-empty')).toHaveText('No frames yet.');
  await expect(page.getByTestId('animation-export')).toBeDisabled();

  // 1. One frame captures the import's rest pose.
  await page.getByTestId('animation-add').click();
  await expect(page.getByTestId('animation-frame-0')).toBeVisible();
  await expect(page.getByTestId('animation-export')).toBeEnabled();

  // 2. Pose capture: drag the pin twice, adding a frame after each drag.
  const [center] = await meshCenters(page, 1);
  if (center === undefined) throw new Error('Expected a mesh centre to pin.');
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  // Adding a pin is the one action that switches the inspector back to Pins.
  await showInspectorTab(page, 'animation');

  const restPaths = await allPathData(page);
  await dragPin(page, 'pin-pin-1', 24, 12);
  await waitForPose(page, restPaths);
  await page.getByTestId('animation-add').click();
  const poseA = await readPinPosition(page, 'pin-1');
  if (poseA === null) throw new Error('Expected pin-1 after the first drag.');

  const posedPaths = await allPathData(page);
  await dragPin(page, 'pin-pin-1', -18, 16);
  await waitForPose(page, posedPaths);
  await page.getByTestId('animation-add').click();
  const poseB = await readPinPosition(page, 'pin-1');
  if (poseB === null) throw new Error('Expected pin-1 after the second drag.');

  expect(Math.abs(poseA.x - poseB.x) + Math.abs(poseA.y - poseB.y)).toBeGreaterThan(0.5);
  await expect(page.getByTestId('animation-frame-2')).toBeVisible();

  // Loop is session-only: available once frames exist, unchecked by default.
  const loop = page.getByTestId('animation-loop');
  await expect(loop).toBeVisible();
  await expect(loop).not.toBeChecked();
  await loop.check();
  await expect(loop).toBeChecked();

  // Forward propagation is session-only and on by default.
  await expect(page.getByTestId('animation-propagate')).toBeChecked();

  // 3. Onion skin: frame index 1 has a previous frame, frame index 0 does not.
  await page.getByTestId('animation-select-1').click();
  await expectPinAt(page, 'pin-1', poseA);
  await expect(page.locator('[data-testid^="ghost-layer-"]')).toHaveCount(1);

  await page.getByTestId('animation-select-0').click();
  await expect(page.locator('[data-testid^="ghost-layer-"]')).toHaveCount(0);

  // Switching back to the later frame re-applies its captured pose.
  await page.getByTestId('animation-select-2').click();
  await expectPinAt(page, 'pin-1', poseB);

  // 4. Export every frame as numbered SVGs inside one ZIP.
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('animation-export').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/-frames\.zip$/);
  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  if (downloadPath === null) return;

  const entries = unzipSync(readFileSync(downloadPath));
  const names = Object.keys(entries).sort();
  expect(names).toEqual(['frame-001.svg', 'frame-002.svg', 'frame-003.svg']);
  const decoder = new TextDecoder();
  for (const name of names) {
    const bytes = entries[name];
    expect(bytes).toBeDefined();
    if (bytes === undefined) continue;
    expect(decoder.decode(bytes)).toMatch(/^<svg\b/);
  }

  await expect(page.getByTestId('status-message')).toContainText(/Exported 3 frames/);

  // 5. Keyboard: ] advances, [ steps back, and k adds a frame.
  await page.getByTestId('animation-select-0').click();
  await page.keyboard.press(']');
  await expect(page.getByTestId('animation-frame-1')).toHaveAttribute(
    'aria-current',
    'true',
  );
  await page.keyboard.press('[');
  await expect(page.getByTestId('animation-frame-0')).toHaveAttribute(
    'aria-current',
    'true',
  );

  await page.keyboard.press('k');
  await expect(page.getByTestId('animation-frame-3')).toBeVisible();

  // 6. Help lists the animation shortcut group.
  await page.keyboard.press('Shift+/');
  await expect(page.getByTestId('shortcut-help-dialog')).toBeVisible();
  const animationShortcuts = page.getByTestId('shortcut-help-animation');
  await expect(animationShortcuts).toContainText('K');
  await expect(animationShortcuts).toContainText('[');
  await expect(animationShortcuts).toContainText(']');
  await page.keyboard.press('Escape');

  expect(consoleCapture.errors).toEqual([]);
});
