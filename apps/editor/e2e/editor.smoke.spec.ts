import { expect, test } from '@playwright/test';

import { openDetails } from '../test/editorHelpers';

test('editor shell renders the scaffold', async ({ page }) => {
  await page.goto('/?bridge=off');

  await expect(page).toHaveTitle('big_rig');
  await expect(page.getByTestId('app-title')).toHaveText('big_rig');
  await expect(page.getByRole('heading', { level: 1, name: 'big_rig' })).toBeVisible();

  await openDetails(page);
  await expect(page.getByTestId('core-version')).toHaveText(/^core \d+\.\d+\.\d+$/);
});
