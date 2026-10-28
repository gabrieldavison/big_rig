import { expect, test, type Page } from '@playwright/test';

import {
  captureConsoleErrors,
  detailsNumber,
  expectImported,
  expectWarningsBadgeAbsent,
  fixturePath,
  importFile,
  showInspectorTab,
  warningBadgeCount,
} from './editorHelpers';

async function importWarningsFixture(page: Page): Promise<void> {
  await page.goto('/?bridge=off');
  await importFile(page, fixturePath('unsupported-content.svg'));
  await expectImported(page);
}

test('warnings badge opens the Document tab and focuses the warnings list', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importWarningsFixture(page);

  const warningCount = await detailsNumber(page, 'details-warnings');
  expect(warningCount).toBeGreaterThan(0);

  const badge = page.getByTestId('status-warnings');
  await expect(badge).toBeVisible();
  await expect(badge).toHaveText(`Warnings: ${warningCount}`);
  await expect(badge).toHaveAccessibleName(
    `Warnings: ${warningCount}. Show warnings in the Document tab.`,
  );
  await expect(page.getByTestId('document-tab')).toHaveAttribute('aria-selected', 'false');

  await badge.click();

  await expect(page.getByTestId('document-tab')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('document-panel')).toBeVisible();
  const warnings = page.getByTestId('warning-list');
  await expect(warnings).toBeVisible();
  await expect(warnings).toBeFocused();
  await expect(warnings).toContainText('Unsupported SVG <text> content');
  await expect(warnings).toContainText('filter');
  expect(await warningBadgeCount(page)).toBe(warningCount);
  expect(consoleCapture.errors).toEqual([]);
});

test('activating the badge again still focuses the warnings list', async ({ page }) => {
  await importWarningsFixture(page);
  await showInspectorTab(page, 'document');

  const warnings = page.getByTestId('warning-list');
  await expect(warnings).toBeVisible();
  await expect(warnings).not.toBeFocused();

  await page.getByTestId('status-warnings').click();
  await expect(page.getByTestId('document-tab')).toHaveAttribute('aria-selected', 'true');
  await expect(warnings).toBeFocused();
});

test('dismissing every warning removes the badge without losing focus', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importWarningsFixture(page);

  const total = await detailsNumber(page, 'details-warnings');
  expect(total).toBeGreaterThan(0);

  await page.getByTestId('status-warnings').click();
  await expect(page.getByTestId('warning-list')).toBeFocused();

  for (let remaining = total; remaining > 0; remaining -= 1) {
    const dismiss = page.getByRole('button', { name: /^Dismiss warning:/ }).first();
    await dismiss.focus();
    await expect(dismiss).toBeFocused();
    await page.keyboard.press('Enter');

    // The dismissed row (and its button) is removed; focus moves to the
    // permanently available Details control instead of the document body.
    await expect(page.getByTestId('details-button')).toBeFocused();
    if (remaining > 1) {
      await expect(page.getByTestId('status-warnings')).toHaveText(
        `Warnings: ${remaining - 1}`,
      );
    }
  }

  await expectWarningsBadgeAbsent(page);
  expect(await detailsNumber(page, 'details-warnings')).toBe(0);
  await expect(page.getByTestId('warning-list')).toHaveText('No warnings.');
  await expect(page.getByTestId('details-button')).toBeFocused();
  expect(consoleCapture.errors).toEqual([]);
});
