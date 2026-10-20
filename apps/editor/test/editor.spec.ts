import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

const INK_GESTURE = fileURLToPath(
  new URL('../../../fixtures/ink-gesture.svg', import.meta.url),
);

function fixture(name: string): string {
  return fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
}

interface ConsoleCapture {
  errors: string[];
}

function captureConsoleErrors(page: Page): ConsoleCapture {
  const capture: ConsoleCapture = { errors: [] };
  page.on('console', (message) => {
    if (message.type() === 'error') capture.errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => {
    capture.errors.push(`pageerror: ${error.message}`);
  });
  return capture;
}

async function importFile(page: Page, path: string): Promise<void> {
  await page.getByTestId('file-input').setInputFiles(path);
}

async function expectImported(page: Page): Promise<void> {
  await expect(page.getByTestId('artwork-root')).toBeVisible();
  await expect(page.getByTestId('mesh-overlay')).toBeVisible();
  await expect(page.getByTestId('mesh-wireframe')).toHaveAttribute('d', /^M/);
}

async function numericValue(page: Page, testId: string): Promise<number> {
  const text = (await page.getByTestId(testId).textContent()) ?? '';
  const value = Number(text.replace(/[^0-9]/g, ''));
  return Number.isFinite(value) ? value : Number.NaN;
}

test('imports ink-gesture.svg through the file input and renders artwork with a mesh', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await page.goto('/');

  await expect(page.getByTestId('artboard-empty')).toContainText('No artwork loaded');
  await expect(page.getByTestId('status-message')).toHaveText(/Ready/);

  await importFile(page, INK_GESTURE);
  await expectImported(page);

  const artwork = page.getByTestId('artwork-root');
  await expect(artwork).toBeVisible();
  await expect(artwork.locator('path')).toHaveCount(8);
  await expect(page.getByTestId('artboard-page')).toBeVisible();

  const vertices = await numericValue(page, 'status-vertices');
  const triangles = await numericValue(page, 'status-triangles');
  expect(vertices).toBeGreaterThan(0);
  expect(triangles).toBeGreaterThan(0);
  expect(triangles).toBeGreaterThan(vertices);

  await expect(page.getByTestId('mesh-dilation')).toHaveText('0.5 units');
  await expect(page.getByTestId('mesh-density')).toHaveText('1.0 units');
  await expect(page.getByTestId('status-warnings')).toHaveText('0');
  await expect(page.getByTestId('import-timing')).toContainText('mesh');

  // The mesh must occupy most of the drawing, not just the page bounds: at the
  // defaults it is the dilated ink silhouette. Compare screen boxes as a coarse
  // shape-following check.
  const pageBox = await page.getByTestId('artboard-page').boundingBox();
  const meshBox = await page.getByTestId('mesh-wireframe').boundingBox();
  expect(pageBox).not.toBeNull();
  expect(meshBox).not.toBeNull();
  if (pageBox !== null && meshBox !== null) {
    expect(meshBox.width).toBeGreaterThan(pageBox.width * 0.5);
    expect(meshBox.height).toBeGreaterThan(pageBox.height * 0.5);
    expect(meshBox.width).toBeLessThanOrEqual(pageBox.width + 2);
    expect(meshBox.height).toBeLessThanOrEqual(pageBox.height + 2);
  }

  await page.screenshot({ path: 'test-results/task-07-ink-gesture.png', fullPage: true });
  expect(consoleCapture.errors).toEqual([]);
});

test('mesh visibility checkbox and M shortcut hide and show the wireframe', async ({ page }) => {
  await page.goto('/');
  await importFile(page, INK_GESTURE);
  await expectImported(page);

  const overlay = page.getByTestId('mesh-overlay');
  const checkbox = page.getByRole('checkbox', { name: 'Show mesh overlay' });

  await checkbox.uncheck();
  await expect(overlay).toHaveCount(0);
  await expect(checkbox).not.toBeChecked();

  await checkbox.check();
  await expect(overlay).toBeVisible();

  // Click the artboard canvas (not a form control) before using the shortcut.
  await page.getByTestId('artboard-surface').click({ position: { x: 8, y: 8 } });
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await page.keyboard.press('m');
  await expect(overlay).toHaveCount(0);
  await page.keyboard.press('m');
  await expect(overlay).toBeVisible();
});

test('wheel zoom, pan, and fit-to-view keep viewBox coordinates authoritative', async ({ page }) => {
  await page.goto('/');
  await importFile(page, INK_GESTURE);
  await expectImported(page);

  const initialZoom = await page.getByTestId('status-zoom').textContent();
  await page.getByTestId('artboard-surface').hover({ position: { x: 320, y: 260 } });
  await page.mouse.wheel(0, -420);
  await expect
    .poll(async () => page.getByTestId('status-zoom').textContent())
    .not.toBe(initialZoom);

  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  await expect
    .poll(async () => page.getByTestId('status-zoom').textContent())
    .toBe(initialZoom);

  await page.getByTestId('tool-pan').click();
  await expect(page.getByTestId('tool-pan')).toHaveAttribute('aria-pressed', 'true');

  const beforePan = await page.getByTestId('artboard-page').boundingBox();
  const surface = page.getByTestId('artboard-surface');
  const surfaceBox = await surface.boundingBox();
  expect(surfaceBox).not.toBeNull();
  if (surfaceBox !== null) {
    const startX = surfaceBox.x + surfaceBox.width / 2;
    const startY = surfaceBox.y + surfaceBox.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 90, startY + 45, { steps: 6 });
    await page.mouse.up();
  }

  const afterPan = await page.getByTestId('artboard-page').boundingBox();
  expect(beforePan).not.toBeNull();
  expect(afterPan).not.toBeNull();
  if (beforePan !== null && afterPan !== null) {
    expect(Math.abs(afterPan.x - beforePan.x)).toBeGreaterThan(20);
    expect(Math.abs(afterPan.y - beforePan.y)).toBeGreaterThan(10);
  }

  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  if (beforePan !== null) {
    await expect
      .poll(async () => {
        const box = await page.getByTestId('artboard-page').boundingBox();
        return box === null ? Number.POSITIVE_INFINITY : Math.abs(box.x - beforePan.x);
      })
      .toBeLessThan(1);
    await expect
      .poll(async () => {
        const box = await page.getByTestId('artboard-page').boundingBox();
        return box === null ? Number.POSITIVE_INFINITY : Math.abs(box.y - beforePan.y);
      })
      .toBeLessThan(1);
  }
});

test('unsupported content imports with inspectable, dismissible warnings', async ({ page }) => {
  await page.goto('/');
  await importFile(page, fixture('unsupported-content.svg'));
  await expectImported(page);

  const warnings = page.getByTestId('warning-list');
  await expect(warnings).toContainText('Unsupported SVG <text> content');
  await expect(warnings).toContainText('filter');
  await expect(page.getByTestId('status-warnings')).toHaveText(/[1-9]/);

  const warningCount = await numericValue(page, 'status-warnings');
  await page.getByRole('button', { name: /Dismiss warning: Unsupported SVG <text>/ }).click();
  await expect(warnings).not.toContainText('Unsupported SVG <text> content');
  await expect(page.getByTestId('status-warnings')).toHaveText(String(warningCount - 1));

  // Warnings are non-blocking: the artwork and mesh remain usable.
  await expect(page.getByTestId('artwork-root')).toBeVisible();
  await expect(page.getByTestId('mesh-overlay')).toBeVisible();
});

test('missing viewBox derives a recorded working space without mutating the source', async ({
  page,
}) => {
  await page.goto('/');
  await importFile(page, fixture('missing-viewbox.svg'));
  await expectImported(page);

  await expect(page.getByTestId('viewbox-decision')).toHaveText(
    'Derived from numeric width/height (source unchanged)',
  );
  await expect(page.getByTestId('viewbox-decision-note')).toContainText(
    'source SVG was not modified',
  );
  await expect(page.getByTestId('warning-list')).toContainText('derived-viewbox');
  await expect(page.getByTestId('artwork-root')).toHaveAttribute(
    'viewBox',
    '0 0 40 30',
  );

  await page.goto('/');
  await importFile(page, fixture('missing-viewbox-path-bounds.svg'));
  await expectImported(page);
  await expect(page.getByTestId('viewbox-decision')).toHaveText(
    'Derived from filled path bounds (source unchanged)',
  );
  await expect(page.getByTestId('viewbox-decision-note')).toContainText('1% padding');
});

test('malformed SVG fails gracefully and the editor can recover', async ({ page }) => {
  await page.goto('/');
  await importFile(page, fixture('malformed.svg'));

  const errorPanel = page.getByTestId('import-error');
  await expect(errorPanel).toBeVisible();
  await expect(errorPanel).toContainText('Import failed');
  await expect(errorPanel).toContainText(/Invalid SVG XML|well-formed|Invalid/i);
  await expect(page.getByTestId('status-message')).toHaveText('Import failed');
  await expect(page.getByTestId('artwork-root')).toHaveCount(0);

  await importFile(page, INK_GESTURE);
  await expectImported(page);
  await expect(page.getByTestId('status-message')).toHaveText(/Imported ink-gesture\.svg/);
});

test('unsafe SVG is sanitized without executing scripts or loading external URLs', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  const externalRequests: string[] = [];
  let dialogSeen = false;

  page.on('request', (request) => {
    if (/example\.invalid|tracker\.png/.test(request.url())) externalRequests.push(request.url());
  });
  await page.route('https://example.invalid/**', async (route) => {
    externalRequests.push(route.request().url());
    await route.abort();
  });
  page.on('dialog', async (dialog) => {
    dialogSeen = true;
    await dialog.dismiss();
  });

  await page.goto('/');
  await importFile(page, fixture('unsafe.svg'));
  await expectImported(page);

  const warnings = page.getByTestId('warning-list');
  await expect(warnings).toContainText('Removed <script>');
  await expect(warnings).toContainText('external reference');
  await expect(warnings).toContainText('Removed event-handler');

  const pwned = await page.evaluate(
    () => (window as unknown as { __bigRigPwned?: boolean }).__bigRigPwned,
  );
  expect(pwned).toBeUndefined();
  expect(dialogSeen).toBe(false);
  expect(externalRequests).toEqual([]);
  await expect(page.getByTestId('artwork-root').locator('script')).toHaveCount(0);
  await expect(page.getByTestId('artwork-root').locator('image[href]')).toHaveCount(0);
  await expect(page.getByTestId('artwork-root').locator('[onload]')).toHaveCount(0);
  expect(consoleCapture.errors).toEqual([]);
});

test('window-wide drag and drop imports an SVG', async ({ page }) => {
  await page.goto('/');
  const source = readFileSync(INK_GESTURE, 'utf8');

  const dataTransfer = await page.evaluateHandle((text) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([text], 'ink-gesture.svg', { type: 'image/svg+xml' }));
    return transfer;
  }, source);

  await page.dispatchEvent('body', 'drop', { dataTransfer });
  await expectImported(page);
  await expect(page.getByTestId('artwork-file-name')).toHaveText('ink-gesture.svg');
  await dataTransfer.dispose();
});

test('toolbar and tool placeholders stay disabled and the shell has no console errors', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await page.goto('/');

  // Saving needs a document; loading is available from an empty editor.
  await expect(page.getByRole('button', { name: 'Save Rig' })).toBeDisabled();
  await expect(page.getByTestId('load-rig')).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Export SVG' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled();
  await expect(page.getByTestId('reset-pose')).toBeDisabled();
  await expect(page.getByTestId('tool-add-pin')).toBeEnabled();

  await importFile(page, INK_GESTURE);
  await expectImported(page);
  await expect(page.getByTestId('reset-pose')).toBeEnabled();
  await expect(page.getByTestId('export-svg')).toBeEnabled();
  await expect(page.getByTestId('save-rig')).toBeEnabled();
  await page.getByRole('checkbox', { name: 'Show mesh overlay' }).uncheck();
  await page.getByRole('checkbox', { name: 'Show mesh overlay' }).check();

  expect(consoleCapture.errors).toEqual([]);
});
