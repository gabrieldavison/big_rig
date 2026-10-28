import { expect, test, type Page } from '@playwright/test';

import {
  addPinAt,
  captureConsoleErrors,
  expectImported,
  filePayload,
  fixturePath,
  importFile,
  importFixture,
  meshCenters,
  showInspectorTab,
} from './editorHelpers';

async function expectNoDocumentHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => ({
    rootScroll: document.documentElement.scrollWidth,
    rootClient: document.documentElement.clientWidth,
    bodyScroll: document.body.scrollWidth,
    bodyClient: document.body.clientWidth,
  }));
  expect(overflow.rootScroll).toBeLessThanOrEqual(overflow.rootClient);
  expect(overflow.bodyScroll).toBeLessThanOrEqual(overflow.bodyClient);
}

async function box(page: Page, testId: string) {
  const result = await page.getByTestId(testId).boundingBox();
  expect(result).not.toBeNull();
  if (result === null) throw new Error(`${testId} has no bounding box`);
  return result;
}

test('1440×900 keeps the desktop shell visible with the artboard widest', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await importFixture(page);

  await expect(page.locator('header')).toBeVisible();
  // The left tool rail is gone; the shell is artboard + inspector only.
  await expect(page.locator('nav')).toHaveCount(0);
  await expect(page.getByRole('main', { name: 'Artboard' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible();
  await expect(page.locator('footer[aria-label="Status"]')).toBeVisible();

  const artboard = await page.getByRole('main', { name: 'Artboard' }).boundingBox();
  const inspector = await page
    .getByRole('complementary', { name: 'Inspector' })
    .boundingBox();
  expect(artboard).not.toBeNull();
  expect(inspector).not.toBeNull();
  if (artboard === null || inspector === null) return;

  expect(artboard.width).toBeGreaterThan(inspector.width);

  // Help is an icon button at the end of the canvas toolbar.
  await expect(
    page.getByRole('toolbar', { name: 'Canvas toolbar' }).getByTestId('help-button'),
  ).toBeVisible();
  await expectNoDocumentHorizontalOverflow(page);
  expect(consoleCapture.errors).toEqual([]);
});

test('1180×800 docks a 264px inspector and keeps a one-line status', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await page.setViewportSize({ width: 1180, height: 800 });
  await importFixture(page);

  const inspector = await page
    .getByRole('complementary', { name: 'Inspector' })
    .boundingBox();
  expect(inspector).not.toBeNull();
  expect(Math.round(inspector?.width ?? 0)).toBe(264);

  const artboard = await page.getByRole('main', { name: 'Artboard' }).boundingBox();
  expect(artboard).not.toBeNull();
  expect(artboard?.width ?? 0).toBeGreaterThan(264);
  await expect(
    page.getByRole('toolbar', { name: 'Canvas toolbar' }).getByTestId('help-button'),
  ).toBeVisible();

  // Status essentials stay on one compact row (the contract permits two).
  const status = await page.locator('footer[aria-label="Status"]').boundingBox();
  expect(status).not.toBeNull();
  expect(status?.height ?? 0).toBeLessThanOrEqual(44);

  await expect(page.getByTestId('header-document-name')).toBeVisible();
  for (const testId of ['import-button', 'load-rig', 'save-rig', 'export-svg']) {
    await expect(page.getByTestId(testId)).toBeVisible();
  }
  await expectNoDocumentHorizontalOverflow(page);
  expect(consoleCapture.errors).toEqual([]);
});

test('1024×768 reflows the header, keeps commands and the 264px inspector, and hides only the solver status item', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/?bridge=off');
  await importFile(page, fixturePath('unsupported-content.svg'));
  await expectImported(page);

  await expectNoDocumentHorizontalOverflow(page);

  const identity = await box(page, 'app-title');
  const commands = await page.locator('.app-header__commands').boundingBox();
  expect(commands).not.toBeNull();
  if (commands === null) return;
  // The command group starts on a new row below the brand/document identity.
  expect(commands.y).toBeGreaterThanOrEqual(identity.y + identity.height - 1);

  for (const testId of [
    'import-button',
    'load-rig',
    'save-rig',
    'export-svg',
  ]) {
    const control = page.getByTestId(testId);
    await expect(control).toBeVisible();
    const controlBox = await control.boundingBox();
    expect(controlBox).not.toBeNull();
    expect(controlBox?.height ?? 0).toBeGreaterThanOrEqual(24);
  }

  const inspector = await page
    .getByRole('complementary', { name: 'Inspector' })
    .boundingBox();
  expect(inspector).not.toBeNull();
  expect(Math.round(inspector?.width ?? 0)).toBe(264);

  // The solver readout is hidden with CSS; its data stays in Details.
  await expect(page.getByTestId('status-solver-type')).toBeHidden();
  await expect(page.getByTestId('status-warnings')).toBeVisible();
  await expect(page.getByTestId('status-warnings')).toBeEnabled();
  await expect(page.getByTestId('details-button')).toBeVisible();
  await page.getByTestId('details-button').click();
  await expect(page.getByTestId('details-popover')).toBeVisible();
  await expect(page.getByTestId('details-solver-type')).toHaveText('ARAP');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('details-popover')).toHaveCount(0);

  await showInspectorTab(page, 'document');
  await expect(page.getByTestId('document-panel')).toBeVisible();
  await expectNoDocumentHorizontalOverflow(page);
  expect(consoleCapture.errors).toEqual([]);
});

test('collapsing the inspector expands the artboard, moves focus, and preserves selection and tab', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await page.setViewportSize({ width: 1024, height: 768 });
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  await showInspectorTab(page, 'document');
  // Give the independent panel scroll position something to preserve.
  await page.getByTestId('mesh-advanced').locator('summary').click();
  await page.getByTestId('solver-advanced').locator('summary').click();
  const scrollBefore = await page.getByTestId('document-panel').evaluate((element) => {
    element.scrollTop = 80;
    return element.scrollTop;
  });
  expect(scrollBefore).toBeGreaterThan(0);

  const artboardBefore = await page.getByRole('main', { name: 'Artboard' }).boundingBox();
  expect(artboardBefore).not.toBeNull();

  await page.getByTestId('inspector-collapse').click();
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await expect(inspector).toBeHidden();
  const openButton = page.getByTestId('inspector-open');
  await expect(openButton).toBeVisible();
  await expect(openButton).toBeFocused();

  const artboardCollapsed = await page.getByRole('main', { name: 'Artboard' }).boundingBox();
  expect(artboardCollapsed).not.toBeNull();
  expect(artboardCollapsed?.width ?? 0).toBeGreaterThan(artboardBefore?.width ?? 0);

  // Hidden, not unmounted: both panels and the selected pin survive.
  await expect(page.getByTestId('pins-panel')).toHaveCount(1);
  await expect(page.getByTestId('document-panel')).toHaveCount(1);
  await expect(page.getByTestId('document-tab')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-selected', 'true');
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await expect(
    await page.getByTestId('document-panel').evaluate((element) => element.scrollTop),
  ).toBe(scrollBefore);
  await expectNoDocumentHorizontalOverflow(page);

  await openButton.click();
  await expect(inspector).toBeVisible();
  await expect(page.getByTestId('document-tab')).toBeFocused();
  await expect(page.getByTestId('document-tab')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('document-panel')).toBeVisible();
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-selected', 'true');
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await expect(
    await page.getByTestId('document-panel').evaluate((element) => element.scrollTop),
  ).toBe(scrollBefore);

  const artboardRestored = await page.getByRole('main', { name: 'Artboard' }).boundingBox();
  expect(artboardRestored).not.toBeNull();
  expect(artboardRestored?.width ?? 0).toBeLessThan(artboardCollapsed?.width ?? 0);
  await expectNoDocumentHorizontalOverflow(page);
  expect(consoleCapture.errors).toEqual([]);
});

test('long document names and warning text do not overflow and keep a full-value title', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await page.setViewportSize({ width: 1024, height: 768 });

  const longStem = 'extremely-long-artwork-name-'.repeat(8);
  const longName = `${longStem}gesture.svg`;
  const projectName = `${longStem}gesture.rig.json`;
  const longId = `warning-target-${'x'.repeat(180)}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30" viewBox="0 0 40 30">
  <path d="M5 5 H35 V25 H5 Z" fill="#000"/>
  <image id="${longId}" x="0" y="0" width="40" height="30" href="https://example.invalid/tracker.png"/>
</svg>`;

  await page.goto('/?bridge=off');
  await page
    .getByTestId('file-input')
    .setInputFiles(filePayload(longName, 'image/svg+xml', svg));
  await expectImported(page);
  await expectNoDocumentHorizontalOverflow(page);

  const headerName = page.getByTestId('header-document-name');
  await expect(headerName).toHaveText(projectName);
  await expect(headerName).toHaveAttribute('title', projectName);

  await showInspectorTab(page, 'document');
  const artworkName = page.getByTestId('artwork-file-name');
  await expect(artworkName).toHaveText(longName);
  await expect(artworkName).toHaveAttribute('title', longName);

  const warnings = page.getByTestId('warning-list');
  await expect(warnings).toContainText(longId);
  const warningBox = await warnings.boundingBox();
  expect(warningBox).not.toBeNull();
  if (warningBox !== null) {
    expect(warningBox.x + warningBox.width).toBeLessThanOrEqual(1024);
  }
  await expectNoDocumentHorizontalOverflow(page);
  expect(consoleCapture.errors).toEqual([]);
});
