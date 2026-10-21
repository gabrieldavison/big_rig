import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import {
  addPinAt,
  expectImported,
  fixturePath,
  importFile,
  importFixture,
  meshCenters,
  openDetails,
  openSaveOptions,
  showInspectorTab,
} from './editorHelpers';

const WRITE_EVIDENCE = process.env['UI_WRITE_EVIDENCE'] === '1';
const ASSETS_DIR = fileURLToPath(
  new URL('../../../md/features/002_ui_refactor/reviews/assets/', import.meta.url),
);

// Ordinary editor runs collect this file but write nothing and assert nothing.
test.skip(!WRITE_EVIDENCE, 'Set UI_WRITE_EVIDENCE=1 to write review screenshots.');

async function capture(page: Page, name: string): Promise<void> {
  await page.screenshot({
    path: `${ASSETS_DIR}after-${name}.png`,
    animations: 'disabled',
  });
}

async function addSelectedPin(page: Page): Promise<void> {
  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
}

test('1440×900 desktop review states', async ({ page }) => {
  mkdirSync(ASSETS_DIR, { recursive: true });
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto('/');
  await capture(page, 'empty-1440');

  await importFixture(page);
  await capture(page, 'loaded-1440');

  await addSelectedPin(page);
  await capture(page, 'selected-1440');

  await openDetails(page);
  await capture(page, 'details-1440');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('details-popover')).toHaveCount(0);

  await openSaveOptions(page);
  await capture(page, 'save-options-1440');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('save-options-popover')).toHaveCount(0);

  await page.getByTestId('help-button').click();
  await expect(page.getByTestId('shortcut-help-dialog')).toBeVisible();
  await capture(page, 'help-1440');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('shortcut-help-dialog')).toHaveCount(0);

  await page.getByTestId('inspector-pin-delete').click();
  await expect(page.getByTestId('delete-toast')).toBeVisible();
  await capture(page, 'delete-toast-1440');
  await page.getByTestId('toast-undo').click();
  await expect(page.getByTestId('delete-toast')).toHaveCount(0);

  // Warnings state uses the unsupported-content fixture and a fresh document.
  await page.goto('/');
  await importFile(page, fixturePath('unsupported-content.svg'));
  await expectImported(page);
  await showInspectorTab(page, 'document');
  await expect(page.getByTestId('status-warnings')).toBeVisible();
  await expect(page.getByTestId('warning-list')).toContainText('Unsupported SVG');
  await capture(page, 'warnings-1440');
});

test('1024×768 narrow review states', async ({ page }) => {
  mkdirSync(ASSETS_DIR, { recursive: true });
  await page.setViewportSize({ width: 1024, height: 768 });

  await importFixture(page);
  await capture(page, 'loaded-1024');
  await capture(page, 'header-reflow-1024');

  await addSelectedPin(page);
  await capture(page, 'selected-1024');

  await page.getByTestId('inspector-collapse').click();
  await expect(page.getByTestId('inspector')).toBeHidden();
  await expect(page.getByTestId('inspector-open')).toBeVisible();
  await capture(page, 'inspector-collapsed-1024');
});
