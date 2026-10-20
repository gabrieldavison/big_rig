import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

const INK_GESTURE = fileURLToPath(
  new URL('../../../fixtures/ink-gesture.svg', import.meta.url),
);

interface ConsoleCapture {
  errors: string[];
}

interface MeshCenter {
  rootX: number;
  rootY: number;
  x: number;
  y: number;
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

async function importFixture(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(INK_GESTURE);
  await expect(page.getByTestId('artwork-root')).toBeVisible();
  await expect(page.getByTestId('mesh-overlay')).toBeVisible();
  await expect(page.getByTestId('mesh-wireframe')).toHaveAttribute('d', /^M/);
  await expect
    .poll(async () => {
      const text = (await page.getByTestId('status-zoom').textContent()) ?? '';
      return Number(text.replace('%', ''));
    })
    .toBeGreaterThan(100);
}

async function allPathData(page: Page): Promise<string[]> {
  return page
    .getByTestId('artwork-root')
    .locator('path')
    .evaluateAll((paths) => paths.map((path) => path.getAttribute('d') ?? ''));
}

function numericTokens(d: string): number[] {
  return (d.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? []).map(Number);
}

function maxTokenDelta(first: readonly string[], second: readonly string[]): number {
  let worst = 0;
  for (let pathIndex = 0; pathIndex < Math.max(first.length, second.length); pathIndex += 1) {
    const a = numericTokens(first[pathIndex] ?? '');
    const b = numericTokens(second[pathIndex] ?? '');
    if (a.length !== b.length) return Number.POSITIVE_INFINITY;
    for (let index = 0; index < a.length; index += 1) {
      worst = Math.max(worst, Math.abs((a[index] ?? 0) - (b[index] ?? 0)));
    }
  }
  return worst;
}

async function meshCenters(page: Page, count = 6): Promise<MeshCenter[]> {
  return page.evaluate((wanted) => {
    const wire = document.querySelector('[data-testid="mesh-wireframe"]');
    const canvas = document.querySelector('[data-testid="artboard-svg"]');
    if (!(wire instanceof SVGPathElement) || !(canvas instanceof SVGSVGElement)) return [];

    const tokens = (wire.getAttribute('d') ?? '').match(/-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi);
    const values = (tokens ?? []).map(Number);
    const triangles: { area: number; x: number; y: number }[] = [];

    for (let index = 0; index + 5 < values.length; index += 6) {
      const x0 = values[index] ?? 0;
      const y0 = values[index + 1] ?? 0;
      const x1 = values[index + 2] ?? 0;
      const y1 = values[index + 3] ?? 0;
      const x2 = values[index + 4] ?? 0;
      const y2 = values[index + 5] ?? 0;
      const area = Math.abs((x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0));
      triangles.push({ area, x: (x0 + x1 + x2) / 3, y: (y0 + y1 + y2) / 3 });
    }

    triangles.sort((first, second) => second.area - first.area);
    const matrix = canvas.getScreenCTM();
    if (matrix === null) return [];

    return triangles.slice(0, wanted).map((triangle) => {
      const point = canvas.createSVGPoint();
      point.x = triangle.x;
      point.y = triangle.y;
      const screen = point.matrixTransform(matrix);
      return { rootX: triangle.x, rootY: triangle.y, x: screen.x, y: screen.y };
    });
  }, count);
}

async function addPinAt(page: Page, center: MeshCenter): Promise<void> {
  await page.getByTestId('tool-add-pin').click();
  await page.mouse.click(center.x, center.y);
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
}

async function dragPin(page: Page, testId: string, dx: number, dy: number): Promise<void> {
  const pin = page.getByTestId(testId);
  await expect(pin).toBeVisible();
  const box = await pin.boundingBox();
  expect(box).not.toBeNull();
  if (box === null) return;
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + dx * 0.35, startY + dy * 0.35, { steps: 2 });
  await page.mouse.move(startX + dx, startY + dy, { steps: 4 });
  await page.mouse.up();
}

async function waitForPose(page: Page, original: readonly string[]): Promise<void> {
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), original), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
}

async function waitForRest(page: Page, original: readonly string[]): Promise<void> {
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), original), { timeout: 15_000 })
    .toBeLessThan(0.000001);
}

async function setRangeValue(page: Page, testId: string, value: number): Promise<void> {
  await page.getByTestId(testId).evaluate((element, nextValue) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, String(nextValue));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

test('inspector pin list renames, locks, changes strength and deletes with undo/redo', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center);

  const row = page.getByTestId('pin-row-pin-1');
  await expect(row).toContainText('Pin 1');
  await expect(row).toContainText('Movable · 100%');

  await page.getByTestId('pin-row-rename-pin-1').click();
  await expect(page.getByTestId('inspector-pin-name')).toBeFocused();
  await page.getByTestId('inspector-pin-name').fill('Wrist');
  await page.keyboard.press('Enter');
  await expect(row).toContainText('Wrist');
  await expect(page.getByTestId('status-selected-pin')).toHaveText('Wrist');

  await page.getByTestId('undo-button').click();
  await expect(row).toContainText('Pin 1');
  await expect(page.getByTestId('status-selected-pin')).toHaveText('Pin 1');
  await page.getByTestId('redo-button').click();
  await expect(row).toContainText('Wrist');

  await page.getByTestId('pin-row-lock-pin-1').click();
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-fixed', 'true');
  await expect(row).toContainText('Fixed · 100%');
  await expect(page.getByTestId('inspector-pin-fixed')).toBeChecked();

  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-fixed', 'false');
  await expect(row).toContainText('Movable · 100%');
  await page.getByTestId('redo-button').click();
  await expect(page.getByTestId('pin-pin-1')).toHaveAttribute('data-pin-fixed', 'true');

  await setRangeValue(page, 'inspector-pin-strength', 0.35);
  await expect(page.getByTestId('inspector-pin-strength-value')).toHaveText('0.35');
  await expect(row).toContainText('Fixed · 35%');

  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('inspector-pin-strength-value')).toHaveText('1.00');
  await page.getByTestId('redo-button').click();
  await expect(page.getByTestId('inspector-pin-strength-value')).toHaveText('0.35');

  await page.getByTestId('inspector-pin-delete').click();
  await expect(page.getByTestId('pin-pin-1')).toHaveCount(0);
  await expect(page.getByTestId('status-pins')).toHaveText('0');
  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await page.getByTestId('redo-button').click();
  await expect(page.getByTestId('pin-pin-1')).toHaveCount(0);

  expect(consoleCapture.errors).toEqual([]);
});

test('undo/redo covers add, drag, delete and reset; one drag is one history entry', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  const original = await allPathData(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center);
  await expect(page.getByTestId('status-pins')).toHaveText('1');

  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('status-pins')).toHaveText('0');
  await page.getByTestId('redo-button').click();
  await expect(page.getByTestId('status-pins')).toHaveText('1');

  const restBox = await page.getByTestId('pin-pin-1').boundingBox();
  expect(restBox).not.toBeNull();
  await dragPin(page, 'pin-pin-1', 48, 26);
  await waitForPose(page, original);

  // A multi-step pointer drag is a single undo entry: one undo returns the pin
  // to its drag-start (rest) pose without deleting it.
  await page.getByTestId('undo-button').click();
  await waitForRest(page, original);
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  await expect(page.getByTestId('status-pins')).toHaveText('1');

  await page.getByTestId('redo-button').click();
  await waitForPose(page, original);

  await page.getByTestId('reset-pose').click();
  await waitForRest(page, original);
  await page.getByTestId('undo-button').click();
  await waitForPose(page, original);
  await page.getByTestId('redo-button').click();
  await waitForRest(page, original);

  await page.keyboard.press('Control+z');
  await waitForPose(page, original);
  await page.keyboard.press('Control+Shift+z');
  await waitForRest(page, original);

  await page.getByTestId('pin-pin-1').click();
  await page.getByTestId('inspector-pin-delete').click();
  await expect(page.getByTestId('status-pins')).toHaveText('0');
  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();

  expect(consoleCapture.errors).toEqual([]);
});

test('changing mesh density preserves pins and is one undo entry', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center);
  await page.getByTestId('pin-row-rename-pin-1').click();
  await page.getByTestId('inspector-pin-name').fill('Keep me');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('pin-row-pin-1')).toContainText('Keep me');

  const verticesBefore = Number(
    (await page.getByTestId('status-vertices').textContent())?.replace(/,/g, ''),
  );
  const trianglesBefore = Number(
    (await page.getByTestId('status-triangles').textContent())?.replace(/,/g, ''),
  );

  await page.getByTestId('inspector-mesh-density').fill('1.6');
  await page.keyboard.press('Enter');

  await expect
    .poll(
      async () =>
        Number((await page.getByTestId('status-vertices').textContent())?.replace(/,/g, '')),
      { timeout: 30_000 },
    )
    .not.toBe(verticesBefore);

  await expect(page.getByTestId('pin-row-pin-1')).toContainText('Keep me');
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  await expect(page.getByTestId('mesh-density')).toHaveText('1.6 units');
  await expect(page.getByTestId('status-mesh-time')).not.toHaveText('—');
  await expect(page.getByTestId('warning-list')).not.toContainText('mesh-rebuild-aborted');

  await page.getByTestId('undo-button').click();
  await expect
    .poll(
      async () =>
        Number((await page.getByTestId('status-vertices').textContent())?.replace(/,/g, '')),
      { timeout: 30_000 },
    )
    .toBe(verticesBefore);
  await expect(page.getByTestId('mesh-density')).toHaveText('1.0 units');
  await expect(page.getByTestId('pin-row-pin-1')).toContainText('Keep me');
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  expect(Number((await page.getByTestId('status-triangles').textContent())?.replace(/,/g, ''))).toBe(
    trianglesBefore,
  );

  expect(consoleCapture.errors).toEqual([]);
});

test('changing solver type re-solves the current pose', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  const original = await allPathData(page);

  const centers = await meshCenters(page, 8);
  const center = centers[0];
  const anchor = centers[7];
  expect(center).toBeDefined();
  expect(anchor).toBeDefined();
  if (center === undefined || anchor === undefined) return;
  await addPinAt(page, center);
  await page.getByTestId('tool-add-pin').click();
  await page.mouse.click(anchor.x, anchor.y);
  await expect(page.getByTestId('pin-pin-2')).toBeVisible();
  await page.getByTestId('pin-row-lock-pin-2').click();
  await expect(page.getByTestId('pin-pin-2')).toHaveAttribute('data-pin-fixed', 'true');

  // The approved M2 default is MLS. A small pose keeps ARAP away from its
  // inversion fallback, so the ARAP and MLS outputs genuinely differ.
  await dragPin(page, 'pin-pin-1', 14, 7);
  await waitForPose(page, original);
  await expect(page.getByTestId('warning-list')).not.toContainText('solver-fallback-mls');
  const defaultPose = await allPathData(page);
  await expect(page.getByTestId('status-solver-type')).toHaveText('MLS');

  await page.getByTestId('solver-advanced').locator('summary').click();
  await expect(page.getByTestId('inspector-solver-current')).toHaveText('MLS');
  await page.getByTestId('inspector-solver-type').selectOption('arap');
  await expect(page.getByTestId('status-solver-type')).toHaveText('ARAP');
  await expect(page.getByTestId('inspector-solver-current')).toHaveText('ARAP');
  await expect(page.getByTestId('status-solve')).not.toHaveText('—');
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), defaultPose), { timeout: 15_000 })
    .toBeGreaterThan(0.000001);
  const arapPose = await allPathData(page);

  await page.getByTestId('inspector-solver-type').selectOption('mls');
  await expect(page.getByTestId('status-solver-type')).toHaveText('MLS');
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), arapPose), { timeout: 15_000 })
    .toBeGreaterThan(0.000001);

  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('status-solver-type')).toHaveText('ARAP');
  await page.getByTestId('redo-button').click();
  await expect(page.getByTestId('status-solver-type')).toHaveText('MLS');

  expect(consoleCapture.errors).toEqual([]);
});

test('status counts update and the dirty flag only clears on a new import', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  await expect(page.getByTestId('status-vertices')).not.toHaveText('0');
  await expect(page.getByTestId('status-triangles')).not.toHaveText('0');
  await expect(page.getByTestId('status-warnings')).toHaveText('0');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');
  await expect(page.getByTestId('undo-button')).toBeDisabled();
  await expect(page.getByTestId('redo-button')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Save Rig' })).toBeEnabled();
  await expect(page.getByTestId('load-rig')).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Export SVG' })).toBeEnabled();

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center);

  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await expect(page.getByTestId('status-selected-pin')).toHaveText('Pin 1');
  await expect(page.getByTestId('status-solver-type')).toHaveText('MLS');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');
  await expect(page.getByTestId('undo-button')).toBeEnabled();

  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('status-pins')).toHaveText('0');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');
  await page.getByTestId('redo-button').click();
  await expect(page.getByTestId('status-pins')).toHaveText('1');

  // A rejected add shows a stable warning code and updates the warning count.
  await page.getByTestId('tool-add-pin').click();
  const surface = await page.getByTestId('artboard-surface').boundingBox();
  expect(surface).not.toBeNull();
  if (surface !== null) await page.mouse.click(surface.x + 6, surface.y + 6);
  await expect(page.getByTestId('warning-list')).toContainText('pin-outside-mesh');
  await expect(page.getByTestId('status-warnings')).not.toHaveText('0');

  await page.getByTestId('file-input').setInputFiles(INK_GESTURE);
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-discard').click();
  await expect(page.getByTestId('status-pins')).toHaveText('0');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');
  await expect(page.getByTestId('undo-button')).toBeDisabled();

  expect(consoleCapture.errors).toEqual([]);
});
