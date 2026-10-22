import { expect, test } from '@playwright/test';

import {
  addPinAt,
  allPathData,
  captureConsoleErrors,
  closeDetails,
  expectWarningsBadgeAbsent,
  importFixture,
  meshCenters,
  openDetails,
  showInspectorTab,
} from './editorHelpers';

test('compact status bar exposes the live task state and Details renders every group', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });

  await expect(page.locator('footer[aria-label="Status"]')).toBeVisible();
  await expect(page.getByTestId('status-message')).toHaveAttribute('aria-live', 'polite');
  await expectWarningsBadgeAbsent(page);
  await expect(page.getByTestId('status-zoom')).toHaveText(/%$/);
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await expect(page.getByTestId('status-solver-type')).toHaveText('ARAP');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');

  const trigger = page.getByTestId('details-button');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toHaveAttribute('aria-controls', 'details-popover');

  await openDetails(page);
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const popover = page.getByTestId('details-popover');
  await expect(popover).toBeVisible();

  for (const heading of ['Document', 'Mesh', 'Solver', 'Selected pin', 'Warnings', 'About']) {
    await expect(popover.getByRole('heading', { name: heading, exact: true })).toBeVisible();
  }

  await expect(page.getByTestId('status-source-name')).toHaveText('ink-gesture.svg');
  await expect(page.getByTestId('status-source-hash')).toHaveText(/^[0-9a-f]{8}…$/);
  await expect(page.getByTestId('status-rig-file')).toHaveText('—');
  await expect(page.getByTestId('status-rig-file')).toHaveAttribute('data-hash-status', 'none');
  await expect(page.getByTestId('status-vertices')).not.toHaveText('—');
  await expect(page.getByTestId('status-triangles')).not.toHaveText('—');
  await expect(page.getByTestId('status-dilation')).toHaveText('0.5 u');
  await expect(page.getByTestId('details-generator')).toHaveText('silhouette-cdt v2');
  await expect(page.getByTestId('status-mesh-time')).not.toHaveText('—');
  await expect(page.getByTestId('details-solver-type')).toHaveText('ARAP');
  // Fresh imports now default to whole-layer ARAP, so radius is not the readout.
  await expect(page.getByTestId('details-solver-influence')).toHaveText(
    'Whole layer (global)',
  );
  await expect(page.getByTestId('details-tolerance')).toHaveText('0.000001');
  await expect(page.getByTestId('details-weights')).toHaveText('uniform');
  await expect(page.getByTestId('status-solve')).toHaveText('—');
  await expect(page.getByTestId('status-preview')).toHaveText('—');
  await expect(page.getByTestId('status-selected-pin')).toHaveText('Pin 1');
  await expect(page.getByTestId('details-pin-position')).toHaveText(
    /^-?\d+(?:\.\d+)?, -?\d+(?:\.\d+)?$/,
  );
  await expect(page.getByTestId('details-warnings')).toHaveText('0');
  await expect(page.getByTestId('core-version')).toHaveText(/^core \d+\.\d+\.\d+$/);
  await expect(popover).toContainText('SVG puppet warp');

  await closeDetails(page);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(popover).toHaveCount(0);
  expect(consoleCapture.errors).toEqual([]);
});

test('Details influence readout is ARAP-only and marks MLS as global', async ({ page }) => {
  await importFixture(page);
  await openDetails(page);
  // Fresh ARAP sessions default to whole-layer mode.
  await expect(page.getByTestId('details-solver-influence')).toHaveText(
    'Whole layer (global)',
  );
  await closeDetails(page);

  await showInspectorTab(page, 'document');
  await page.getByTestId('solver-advanced').locator('summary').click();
  const influence = page.getByTestId('inspector-solver-influence');
  await expect(influence).toHaveValue('layer');
  await influence.selectOption('local');
  await openDetails(page);
  // The local radius remains available as an explicit opt-in.
  await expect(page.getByTestId('details-solver-influence')).toHaveText('12 units (auto)');
  await closeDetails(page);

  await page.getByTestId('inspector-solver-type').selectOption('mls');
  await expect(page.getByTestId('status-solver-type')).toHaveText('MLS');

  await openDetails(page);
  // MLS is the global solver and ignores the ARAP influence radius (D8).
  await expect(page.getByTestId('details-solver-influence')).toHaveText('MLS global');
});

test('Escape closes Details, restores focus, and does not clear the selected pin', async ({
  page,
}) => {
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-selected', 'true');

  const trigger = page.getByTestId('details-button');
  await openDetails(page);
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');

  await page.keyboard.press('Escape');

  await expect(page.getByTestId('details-popover')).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-selected', 'true');
  await expect(page.getByTestId('status-pins')).toHaveText('1');

  await openDetails(page);
  await expect(page.getByTestId('status-selected-pin')).toHaveText('Pin 1');
});

test('outside pointerdown closes Details and leaves the document unchanged', async ({ page }) => {
  await importFixture(page);
  const original = await allPathData(page);

  const trigger = page.getByTestId('details-button');
  await openDetails(page);
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');

  await page.getByTestId('status-message').click();

  await expect(page.getByTestId('details-popover')).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
  expect(await allPathData(page)).toEqual(original);
});

test('Details is safe without a document and reports zero warnings', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await page.goto('/');

  await expect(page.getByTestId('status-zoom')).toHaveText('—');
  await expect(page.getByTestId('status-pins')).toHaveText('0');
  await expect(page.getByTestId('status-solver-type')).toHaveText('—');
  await expectWarningsBadgeAbsent(page);
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');

  await openDetails(page);
  const popover = page.getByTestId('details-popover');
  await expect(popover).toBeVisible();
  await expect(page.getByTestId('status-source-name')).toHaveText('No document');
  await expect(page.getByTestId('status-source-hash')).toHaveText('—');
  await expect(page.getByTestId('status-rig-file')).toHaveText('—');
  await expect(page.getByTestId('status-rig-file')).toHaveAttribute('data-hash-status', 'none');
  await expect(page.getByTestId('status-vertices')).toHaveText('—');
  await expect(page.getByTestId('status-triangles')).toHaveText('—');
  await expect(page.getByTestId('status-dilation')).toHaveText('—');
  await expect(page.getByTestId('details-generator')).toHaveText('—');
  await expect(page.getByTestId('status-mesh-time')).toHaveText('—');
  await expect(page.getByTestId('details-solver-type')).toHaveText('—');
  await expect(page.getByTestId('details-solver-influence')).toHaveText('—');
  await expect(page.getByTestId('details-tolerance')).toHaveText('—');
  await expect(page.getByTestId('details-weights')).toHaveText('—');
  await expect(page.getByTestId('status-solve')).toHaveText('—');
  await expect(page.getByTestId('status-preview')).toHaveText('—');
  await expect(page.getByTestId('status-selected-pin')).toHaveText('—');
  await expect(page.getByTestId('details-pin-position')).toHaveText('—');
  await expect(page.getByTestId('details-warnings')).toHaveText('0');
  await expect(page.getByTestId('core-version')).toHaveText(/^core \d+\.\d+\.\d+$/);
  await expect(popover).toContainText('SVG puppet warp');

  expect(consoleCapture.errors).toEqual([]);
});
