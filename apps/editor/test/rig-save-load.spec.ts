import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

const INK_GESTURE = fileURLToPath(
  new URL('../../../fixtures/ink-gesture.svg', import.meta.url),
);

/** A deliberately different (but valid) SVG used to prove hash-mismatch handling. */
const OTHER_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M0 0 H10 V10 H0 Z" fill="#000"/></svg>';

const INVALID_RIG = JSON.stringify({ format: 'big-rig', version: 1, source: {} });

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

function filePayload(name: string, mimeType: string, text: string) {
  return { name, mimeType, buffer: Buffer.from(text, 'utf8') };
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

async function meshCenters(page: Page, count = 1): Promise<MeshCenter[]> {
  return page.evaluate((wanted) => {
    const wire = document.querySelector('[data-testid="mesh-wireframe"]');
    const canvas = document.querySelector('[data-testid="artboard-svg"]');
    if (!(wire instanceof SVGPathElement) || !(canvas instanceof SVGSVGElement)) return [];

    const tokens = (wire.getAttribute('d') ?? '').match(
      /-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi,
    );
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

async function statusNumber(page: Page, testId: string): Promise<number> {
  const text = (await page.getByTestId(testId).textContent()) ?? '';
  return Number(text.replace(/,/g, ''));
}

async function saveRig(page: Page): Promise<{ fileName: string; document: Record<string, unknown>; text: string }> {
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('save-rig').click();
  const download = await downloadPromise;
  const path = await download.path();
  expect(path).not.toBeNull();
  if (path === null) throw new Error('Save Rig produced no download path');
  const text = readFileSync(path, 'utf8');
  return {
    fileName: download.suggestedFilename(),
    document: JSON.parse(text) as Record<string, unknown>,
    text,
  };
}

async function loadRigFiles(
  page: Page,
  rigText: string,
  options: { svg?: { name: string; text: string } } = {},
): Promise<void> {
  const payloads = [filePayload('ink-gesture.rig.json', 'application/json', rigText)];
  if (options.svg !== undefined) {
    payloads.push(filePayload(options.svg.name, 'image/svg+xml', options.svg.text));
  }
  await page.getByTestId('rig-file-input').setInputFiles(payloads);
}

async function waitForLoad(page: Page): Promise<void> {
  await expect(page.getByTestId('status-message')).toContainText(/Loaded .*\.rig\.json/);
  await expect(page.getByTestId('status-rig-file')).not.toHaveText('—');
}

test('saves a paired rig, reloads it, and reproduces the saved pose', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  await expect(page.getByTestId('status-source-name')).toHaveText('ink-gesture.svg');
  await expect(page.getByTestId('status-source-hash')).toHaveText(/^[0-9a-f]{8}…$/);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center);
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  const original = await allPathData(page);
  await dragPin(page, 'pin-pin-1', 42, 20);
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), original), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  await expect(page.getByTestId('status-solve')).not.toHaveText('—');

  const savedPose = await allPathData(page);
  const vertices = await statusNumber(page, 'status-vertices');
  const triangles = await statusNumber(page, 'status-triangles');

  await expect(page.getByTestId('embed-source')).not.toBeChecked();
  const saved = await saveRig(page);

  expect(saved.fileName).toBe('ink-gesture.rig.json');
  const document = saved.document as {
    format: string;
    version: number;
    source: { fileName: string; sha256: string; embeddedSvg: string | null };
    pins: unknown[];
    solver: { type: string };
    mesh: { vertices: unknown[]; triangles: unknown[] };
  };
  expect(document.format).toBe('big-rig');
  expect(document.version).toBe(1);
  expect(document.source.fileName).toBe('ink-gesture.svg');
  expect(document.source.sha256).toMatch(/^[0-9a-f]{64}$/);
  expect(document.source.embeddedSvg).toBeNull();
  expect(document.pins).toHaveLength(1);
  expect(document.solver.type).toBe('mls');
  expect(document.mesh.vertices).toHaveLength(vertices);
  expect(document.mesh.triangles).toHaveLength(triangles);

  // Saving clears the dirty flag and adds no undo entry.
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');
  await expect(page.getByTestId('undo-button')).toBeEnabled();
  await expect(page.getByTestId('status-rig-file')).toContainText('paired · hash match');

  // An edit after saving makes the document dirty and visibly different.
  await dragPin(page, 'pin-pin-1', -55, 12);
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), savedPose), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');

  await loadRigFiles(page, saved.text, {
    svg: { name: 'ink-gesture.svg', text: readFileSync(INK_GESTURE, 'utf8') },
  });
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-discard').click();
  await waitForLoad(page);

  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await expect(page.getByTestId('status-selected-pin')).toHaveText('—');
  await expect(page.getByTestId('status-warnings')).toHaveText('0');
  await expect(page.getByTestId('status-rig-file')).toContainText('paired · hash match');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');
  // The stored mesh is reused verbatim.
  expect(await statusNumber(page, 'status-vertices')).toBe(vertices);
  expect(await statusNumber(page, 'status-triangles')).toBe(triangles);
  // Phase 2: the saved pose is reproduced exactly (the same mesh, pins, and solver).
  expect(maxTokenDelta(await allPathData(page), savedPose)).toBeLessThan(1e-9);

  expect(consoleCapture.errors).toEqual([]);
});

test('saves with embedded source and loads it without a separate SVG', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center);
  const original = await allPathData(page);
  await dragPin(page, 'pin-pin-1', 36, -14);
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), original), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  const savedPose = await allPathData(page);

  await page.getByTestId('embed-source').check();
  const saved = await saveRig(page);
  const document = saved.document as {
    source: { embeddedSvg: string | null; sha256: string };
  };
  expect(document.source.embeddedSvg).not.toBeNull();
  expect(document.source.embeddedSvg).toContain('<svg');
  expect(document.source.embeddedSvg).toContain('<path');
  expect(document.source.sha256).toMatch(/^[0-9a-f]{64}$/);

  await dragPin(page, 'pin-pin-1', 30, 18);
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), savedPose), { timeout: 15_000 })
    .toBeGreaterThan(0.001);

  await loadRigFiles(page, saved.text);
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-discard').click();
  await waitForLoad(page);

  await expect(page.getByTestId('status-rig-file')).toContainText('embedded · hash match');
  await expect(page.getByTestId('status-source-name')).toHaveText('ink-gesture.svg');
  await expect(page.getByTestId('error-banner')).toHaveCount(0);
  expect(maxTokenDelta(await allPathData(page), savedPose)).toBeLessThan(1e-9);
  expect(consoleCapture.errors).toEqual([]);
});

test('a mismatched SVG requires explicit confirmation and never applies silently', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center);
  const original = await allPathData(page);
  await dragPin(page, 'pin-pin-1', 40, 16);
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), original), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  const savedPose = await allPathData(page);
  const saved = await saveRig(page);
  const savedPinPosition = (
    saved.document as { pins: { position: [number, number] }[] }
  ).pins[0]?.position;
  expect(savedPinPosition).toBeDefined();

  // Move the pin again so the unsaved document is visually different.
  await dragPin(page, 'pin-pin-1', -30, 8);
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), savedPose), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  const currentPose = await allPathData(page);

  await loadRigFiles(page, saved.text, { svg: { name: 'other.svg', text: OTHER_SVG } });
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-discard').click();
  await expect(page.getByTestId('mismatch-dialog')).toBeVisible();
  await expect(page.getByTestId('mismatch-message')).toContainText('does not match this rig');
  await expect(page.getByTestId('mismatch-rig-name')).toHaveText('ink-gesture.rig.json');
  await expect(page.getByTestId('mismatch-source-name')).toHaveText('other.svg');
  await expect(page.getByTestId('mismatch-expected')).not.toHaveText(
    (await page.getByTestId('mismatch-actual').textContent()) ?? '',
  );

  // Nothing changes while the confirmation is open.
  expect(maxTokenDelta(await allPathData(page), currentPose)).toBeLessThan(1e-9);
  await expect(page.getByTestId('status-pins')).toHaveText('1');

  await page.getByTestId('mismatch-cancel').click();
  await expect(page.getByTestId('mismatch-dialog')).toHaveCount(0);
  expect(maxTokenDelta(await allPathData(page), currentPose)).toBeLessThan(1e-9);
  await expect(page.getByTestId('warning-list')).not.toContainText('rig-source-mismatch');
  await expect(page.getByTestId('status-rig-file')).toHaveAttribute('data-hash-status', 'match');

  // The document is still dirty, so the prompt appears again; confirm this time.
  await loadRigFiles(page, saved.text, { svg: { name: 'other.svg', text: OTHER_SVG } });
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-discard').click();
  await expect(page.getByTestId('mismatch-dialog')).toBeVisible();
  await page.getByTestId('mismatch-confirm').click();
  await waitForLoad(page);

  await expect(page.getByTestId('status-rig-file')).toHaveAttribute('data-hash-status', 'mismatch');
  await expect(page.getByTestId('status-rig-file')).toContainText('mismatch');
  await expect(page.getByTestId('warning-list')).toContainText('rig-source-mismatch');
  await expect(page.getByTestId('status-source-name')).toHaveText('other.svg');
  // The rig's stored pin position is restored even though the artwork differs.
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await page.getByTestId('pin-row-select-pin-1').click();
  const [pinX, pinY] = savedPinPosition ?? [0, 0];
  const format = (value: number): string => Number(value.toFixed(3)).toString();
  await expect(page.getByTestId('inspector-pin-position')).toHaveText(
    `${format(pinX)}, ${format(pinY)}`,
  );
  expect(consoleCapture.errors).toEqual([]);
});

test('an invalid rig leaves the current document completely untouched', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);

  await importFixture(page);
  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center);
  const original = await allPathData(page);
  await dragPin(page, 'pin-pin-1', 32, 18);
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), original), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  const currentPose = await allPathData(page);
  const vertices = await statusNumber(page, 'status-vertices');

  await page.getByTestId('rig-file-input').setInputFiles(
    filePayload('broken.rig.json', 'application/json', INVALID_RIG),
  );
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-discard').click();

  const banner = page.getByTestId('error-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Load failed');
  await expect(page.getByTestId('status-message')).toContainText('Load failed');
  await expect(page.getByTestId('warning-list')).toContainText('rig-load-failed');

  // The old document and its unsaved edits are still live.
  expect(maxTokenDelta(await allPathData(page), currentPose)).toBeLessThan(1e-9);
  expect(await statusNumber(page, 'status-vertices')).toBe(vertices);
  await expect(page.getByTestId('artwork-file-name')).toHaveText('ink-gesture.svg');
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');

  await page.getByTestId('dismiss-error').click();
  await expect(banner).toHaveCount(0);

  // A newer-than-supported version also fails without replacing anything.
  await page.getByTestId('rig-file-input').setInputFiles(
    filePayload(
      'future.rig.json',
      'application/json',
      JSON.stringify({ format: 'big-rig', version: 2 }),
    ),
  );
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-discard').click();
  await expect(page.getByTestId('error-banner')).toContainText(/newer than this build supports/i);
  expect(maxTokenDelta(await allPathData(page), currentPose)).toBeLessThan(1e-9);
  await expect(page.getByTestId('status-pins')).toHaveText('1');

  expect(consoleCapture.errors).toEqual([]);
});

test('the unsaved-changes prompt offers Save, Discard, and Cancel before import and load', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center);
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');

  // Cancel keeps the current document and its unsaved pin.
  await page.getByTestId('file-input').setInputFiles(INK_GESTURE);
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-cancel').click();
  await expect(page.getByTestId('dirty-dialog')).toHaveCount(0);
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await expect(page.getByTestId('artwork-file-name')).toHaveText('ink-gesture.svg');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');

  // Save downloads a rig first, then continues with the import.
  await page.getByTestId('file-input').setInputFiles(INK_GESTURE);
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('dirty-save').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('ink-gesture.rig.json');
  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  if (downloadPath === null) return;
  const savedRigText = readFileSync(downloadPath, 'utf8');
  await expect(page.getByTestId('status-pins')).toHaveText('0');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');
  await expect(page.getByTestId('status-message')).toContainText('Imported ink-gesture.svg');

  // Load while dirty: Discard proceeds with the load.
  await addPinAt(page, center);
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');
  await loadRigFiles(page, savedRigText, {
    svg: { name: 'ink-gesture.svg', text: readFileSync(INK_GESTURE, 'utf8') },
  });
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-discard').click();
  await waitForLoad(page);
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');

  // Load while dirty: Cancel keeps the loaded document (no silent discard).
  await dragPin(page, 'pin-pin-1', 20, 10);
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');
  const posedPaths = await allPathData(page);
  await loadRigFiles(page, savedRigText, {
    svg: { name: 'ink-gesture.svg', text: readFileSync(INK_GESTURE, 'utf8') },
  });
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-cancel').click();
  await expect(page.getByTestId('dirty-dialog')).toHaveCount(0);
  expect(maxTokenDelta(await allPathData(page), posedPaths)).toBeLessThan(1e-9);
  await expect(page.getByTestId('status-rig-file')).toContainText('paired · hash match');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');

  expect(consoleCapture.errors).toEqual([]);
});

test('history stays document-scoped after save and load', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  const restPaths = await allPathData(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center);
  await dragPin(page, 'pin-pin-1', 38, 16);
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), restPaths), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  const savedPose = await allPathData(page);
  const saved = await saveRig(page);
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');

  // Undo after save returns to the pre-drag pose and re-marks the document dirty;
  // redo restores the saved pose. No history entry was added by saving itself.
  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), restPaths), { timeout: 15_000 })
    .toBeLessThan(1e-6);
  await page.getByTestId('redo-button').click();
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), savedPose), { timeout: 15_000 })
    .toBeLessThan(1e-6);

  // Loading resets the undo/redo stacks: no pre-load document is reachable.
  await loadRigFiles(page, saved.text, {
    svg: { name: 'ink-gesture.svg', text: readFileSync(INK_GESTURE, 'utf8') },
  });
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-discard').click();
  await waitForLoad(page);
  await expect(page.getByTestId('undo-button')).toBeDisabled();
  await expect(page.getByTestId('redo-button')).toBeDisabled();
  expect(maxTokenDelta(await allPathData(page), savedPose)).toBeLessThan(1e-9);

  // New edits branch from the loaded document only.
  await dragPin(page, 'pin-pin-1', -24, 10);
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), savedPose), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  const editedPose = await allPathData(page);
  await page.getByTestId('undo-button').click();
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), savedPose), { timeout: 15_000 })
    .toBeLessThan(1e-6);
  await expect(page.getByTestId('status-rig-file')).toContainText('ink-gesture.rig.json');
  await page.getByTestId('redo-button').click();
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), editedPose), { timeout: 15_000 })
    .toBeLessThan(1e-6);

  expect(consoleCapture.errors).toEqual([]);
});
