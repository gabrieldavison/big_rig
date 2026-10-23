/**
 * Runtime example browser tests (task 22).
 *
 * These specs exercise the page exactly as a consumer would: the canonical
 * repository fixtures load through core, controls and `window.bigRig` change the
 * pose, reset returns to the original artwork, export downloads a valid vector
 * document, and failure injection shows an actionable error instead of a blank
 * page.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

const FIXTURE_DIR = fileURLToPath(new URL('../../../fixtures/', import.meta.url));
const APP_FIXTURE_DIR = fileURLToPath(new URL('./fixtures/', import.meta.url));
const SOURCE_PATH = `${FIXTURE_DIR}/ink-gesture.svg`;
const POSED_PATH = `${APP_FIXTURE_DIR}/ink-gesture.editor-defaults.posed.svg`;
const SOURCE_SHA256 =
  '68e26c4aef0382cfa66215069b18f3907c8bce9509cc8f3c129a64ae85776954';

function trackConsoleErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

async function openRuntime(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await expect(page.getByTestId('runtime-artwork')).toBeVisible();
  await page.waitForFunction(() => window.bigRig !== undefined);
}

async function artworkPathData(page: Page): Promise<string[]> {
  return page
    .getByTestId('runtime-artwork')
    .locator('path')
    .evaluateAll((paths) => paths.map((path) => path.getAttribute('d') ?? ''));
}

function filePathData(path: string): string[] {
  const svg = readFileSync(path, 'utf8');
  return Array.from(svg.matchAll(/<path\b[^>]*\sd="([^"]*)"/g), (match) => match[1] ?? '');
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

/**
 * Deformation can change the reconstructed command/token count, so a
 * difference in token counts is geometry change too (not a numeric delta).
 */
function geometryChanged(first: readonly string[], second: readonly string[]): boolean {
  if (first.length !== second.length) return true;
  for (let pathIndex = 0; pathIndex < first.length; pathIndex += 1) {
    const a = numericTokens(first[pathIndex] ?? '');
    const b = numericTokens(second[pathIndex] ?? '');
    if (a.length !== b.length) return true;
    for (let index = 0; index < a.length; index += 1) {
      if (Math.abs((a[index] ?? 0) - (b[index] ?? 0)) > 1e-9) return true;
    }
  }
  return false;
}

function totalNumericTokens(paths: readonly string[]): number {
  return paths.reduce((total, d) => total + numericTokens(d).length, 0);
}

test('loads the repository fixture SVG and rig without console errors', async ({ page }) => {
  const consoleErrors = trackConsoleErrors(page);
  await openRuntime(page);

  await expect(page.getByTestId('runtime-title')).toHaveText('big_rig runtime example');
  await expect(page.getByTestId('runtime-source-name')).toHaveText('ink-gesture.svg');
  await expect(page.getByTestId('runtime-source-hash')).toContainText('68e26c4a');
  await expect(page.getByTestId('runtime-source-hash')).toHaveAttribute(
    'data-full-hash',
    SOURCE_SHA256,
  );
  await expect(page.getByTestId('runtime-rig-name')).toHaveText('ink-gesture.rig.json');
  await expect(page.getByTestId('runtime-rig-identity')).toContainText('big-rig v2');
  await expect(page.getByTestId('runtime-rig-identity')).toContainText('SHA-256 match');
  await expect(page.getByTestId('runtime-solver')).toContainText('ARAP · max 400 iterations');
  await expect(page.getByTestId('runtime-mesh')).toContainText('363 vertices');
  await expect(page.getByTestId('runtime-mesh')).toContainText('467 triangles');
  await expect(page.getByTestId('runtime-pin-count')).toContainText('6 pins');
  await expect(page.getByTestId('runtime-warning-count')).toHaveText('0 warnings');
  await expect(page.getByTestId('runtime-posed')).toHaveText('posed');

  // The saved rig pose is rendered with the editor's fresh-import defaults by
  // the same core export that produced the app-scoped posed fixture, so the
  // geometry must match exactly.
  const rendered = await artworkPathData(page);
  const committed = filePathData(POSED_PATH);
  expect(rendered).toHaveLength(8);
  expect(committed).toHaveLength(8);
  expect(maxTokenDelta(rendered, committed)).toBeLessThan(1e-9);

  expect(consoleErrors).toEqual([]);
});

test('a movable-pin control updates the rendered path geometry', async ({ page }) => {
  await openRuntime(page);
  const before = await artworkPathData(page);

  const original = await page.evaluate(() => {
    const pin = window.bigRig?.pins.find((item) => item.id === 'pin-3');
    return pin === undefined ? null : { x: pin.position.x, y: pin.position.y };
  });
  expect(original).not.toBeNull();
  if (original === null) return;

  const numberInput = page.getByTestId('control-pin-3-x-number');
  await numberInput.fill(String(Number((original.x + 3).toFixed(3))));

  await expect
    .poll(async () => geometryChanged(await artworkPathData(page), before), {
      timeout: 15_000,
    })
    .toBe(true);

  const afterNumber = await page.evaluate(() => {
    const pin = window.bigRig?.pins.find((item) => item.id === 'pin-3');
    return pin === undefined ? null : { x: pin.position.x, y: pin.position.y };
  });
  expect(afterNumber?.x ?? Number.NaN).toBeCloseTo(original.x + 3, 6);

  // Sliders use the same core path as the numeric input.
  const beforeSlider = await artworkPathData(page);
  await page.getByTestId('control-pin-3-y-range').evaluate((element) => {
    const input = element as HTMLInputElement;
    input.value = String(Number(input.value) + 1);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect
    .poll(async () => geometryChanged(await artworkPathData(page), beforeSlider), {
      timeout: 15_000,
    })
    .toBe(true);
});

test('window.bigRig.setPin changes the pose programmatically', async ({ page }) => {
  await openRuntime(page);
  const before = await artworkPathData(page);

  const result = await page.evaluate(() => {
    const api = window.bigRig;
    if (api === undefined) throw new Error('window.bigRig is not available.');
    api.setPin('pin-4', 23, 6.5);
    const pin = api.pins.find((item) => item.id === 'pin-4');
    return {
      x: pin?.position.x ?? Number.NaN,
      y: pin?.position.y ?? Number.NaN,
      posed: api.posed,
      svgLength: api.exportSVG().length,
    };
  });

  expect(result.x).toBeCloseTo(23, 9);
  expect(result.y).toBeCloseTo(6.5, 9);
  expect(result.posed).toBe(true);
  expect(result.svgLength).toBeGreaterThan(1_000);

  await expect
    .poll(async () => geometryChanged(await artworkPathData(page), before), {
      timeout: 15_000,
    })
    .toBe(true);

  const after = await artworkPathData(page);
  // Programmatic demo evidence, also asserted below. Reconstruction can add or
  // remove commands, so evidence records both token counts and the change flag.
  console.log(
    `[runtime-example] window.bigRig.setPin changed rendered geometry: ` +
      `paths ${before.length} -> ${after.length}, numeric tokens ` +
      `${totalNumericTokens(before)} -> ${totalNumericTokens(after)}`,
  );
  expect(geometryChanged(after, before)).toBe(true);

  // The API export is the same core export used for the mounted preview.
  const apiPaths = await page.evaluate(() => {
    const svg = window.bigRig?.exportSVG() ?? '';
    const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
    return Array.from(document.querySelectorAll('path'), (path) => path.getAttribute('d') ?? '');
  });
  expect(apiPaths).toHaveLength(8);
  expect(maxTokenDelta(apiPaths, after)).toBeLessThan(1e-9);

  // setPins moves several pins in one call, also updating the mounted artwork.
  const beforeBatch = await artworkPathData(page);
  await page.evaluate(() => {
    window.bigRig?.setPins({
      'pin-3': [60.5, 8.5],
      'pin-5': [29, 59.5],
    });
  });
  await expect
    .poll(async () => geometryChanged(await artworkPathData(page), beforeBatch), {
      timeout: 15_000,
    })
    .toBe(true);
  const batchPositions = await page.evaluate(() => {
    const api = window.bigRig;
    const rightHand = api?.pins.find((item) => item.id === 'pin-3')?.position;
    const leftLeg = api?.pins.find((item) => item.id === 'pin-5')?.position;
    return { rightHand, leftLeg };
  });
  expect(batchPositions.rightHand?.x ?? Number.NaN).toBeCloseTo(60.5, 9);
  expect(batchPositions.rightHand?.y ?? Number.NaN).toBeCloseTo(8.5, 9);
  expect(batchPositions.leftLeg?.x ?? Number.NaN).toBeCloseTo(29, 9);
  expect(batchPositions.leftLeg?.y ?? Number.NaN).toBeCloseTo(59.5, 9);
});

test('the public API exposes read-only pin and mesh metadata', async ({ page }) => {
  await openRuntime(page);

  const metadata = await page.evaluate(() => {
    const api = window.bigRig;
    if (api === undefined) throw new Error('window.bigRig is not available.');

    const firstPin = api.pins[0];
    let mutationBlocked = false;
    try {
      if (firstPin !== undefined) {
        (firstPin as { name: string }).name = 'Mutated';
        mutationBlocked = api.pins[0]?.name === 'Torso';
      }
    } catch {
      mutationBlocked = true;
    }

    return {
      pinsFrozen: Object.isFrozen(api.pins),
      pinEntryFrozen: api.pins[0] !== undefined && Object.isFrozen(api.pins[0]),
      pinPositionFrozen:
        api.pins[0] !== undefined && Object.isFrozen(api.pins[0]?.position ?? null),
      meshFrozen: Object.isFrozen(api.mesh),
      bboxFrozen: Object.isFrozen(api.mesh.bbox),
      sourceFrozen: Object.isFrozen(api.source),
      snapshotFrozen: Object.isFrozen(api.snapshot),
      snapshotPinsFrozen: Object.isFrozen(api.snapshot.pins),
      firstName: api.pins[0]?.name ?? null,
      mutationBlocked,
      pinCount: api.pins.length,
      movableCount: api.pins.filter((pin) => !pin.fixed).length,
      vertexCount: api.mesh.vertexCount,
      triangleCount: api.mesh.triangleCount,
      componentCount: api.mesh.componentCount,
      sourceHash: api.source.sha256,
      hashStatus: api.source.hashStatus,
      solver: { ...api.solver },
      solverFrozen: Object.isFrozen(api.solver),
      hasApiMethods: ['setPin', 'setPins', 'reset', 'exportSVG'].every(
        (name) => typeof (api as unknown as Record<string, unknown>)[name] === 'function',
      ),
    };
  });

  expect(metadata.pinCount).toBe(6);
  expect(metadata.movableCount).toBe(4);
  expect(metadata.vertexCount).toBe(363);
  expect(metadata.triangleCount).toBe(467);
  expect(metadata.componentCount).toBe(1);
  expect(metadata.sourceHash).toBe(SOURCE_SHA256);
  expect(metadata.hashStatus).toBe('match');
  // ARAP is the only solver, so the metadata reports its budget and tolerance and
  // no selection/fallback/inversion-policy fields.
  expect(metadata.solver).toEqual({ maxIterations: 400, tolerance: 1e-4 });
  expect(Object.keys(metadata.solver).sort()).toEqual(['maxIterations', 'tolerance']);
  expect(metadata.solverFrozen).toBe(true);
  expect(metadata.hasApiMethods).toBe(true);
  expect(metadata.pinsFrozen).toBe(true);
  expect(metadata.pinEntryFrozen).toBe(true);
  expect(metadata.pinPositionFrozen).toBe(true);
  expect(metadata.meshFrozen).toBe(true);
  expect(metadata.bboxFrozen).toBe(true);
  expect(metadata.sourceFrozen).toBe(true);
  expect(metadata.snapshotFrozen).toBe(true);
  expect(metadata.snapshotPinsFrozen).toBe(true);
  expect(metadata.firstName).toBe('Torso');
  expect(metadata.mutationBlocked).toBe(true);
});

test('reset restores the original artwork', async ({ page }) => {
  await openRuntime(page);
  const sourcePaths = filePathData(SOURCE_PATH);
  const initialPose = await artworkPathData(page);
  expect(geometryChanged(initialPose, sourcePaths)).toBe(true);

  await page.evaluate(() => window.bigRig?.setPin('pin-3', 60, 8));
  await expect
    .poll(async () => geometryChanged(await artworkPathData(page), sourcePaths), {
      timeout: 15_000,
    })
    .toBe(true);

  await page.getByTestId('runtime-reset').click();
  await expect.poll(async () => artworkPathData(page)).toEqual(sourcePaths);
  await expect(page.getByTestId('runtime-posed')).toHaveText('rest');
  expect(await page.evaluate(() => window.bigRig?.posed)).toBe(false);

  // The programmatic reset follows the same path as the button.
  await page.evaluate(() => window.bigRig?.setPin('pin-4', 24, 6));
  await expect
    .poll(async () => geometryChanged(await artworkPathData(page), sourcePaths), {
      timeout: 15_000,
    })
    .toBe(true);
  await page.evaluate(() => window.bigRig?.reset());
  await expect.poll(async () => artworkPathData(page)).toEqual(sourcePaths);
});

test('export produces a downloadable, valid SVG', async ({ page }) => {
  await openRuntime(page);
  const sourcePaths = filePathData(SOURCE_PATH);

  await page.evaluate(() => window.bigRig?.setPin('pin-3', 60.5, 8.5));
  await expect
    .poll(async () => geometryChanged(await artworkPathData(page), sourcePaths), {
      timeout: 15_000,
    })
    .toBe(true);

  const apiSvg = await page.evaluate(() => window.bigRig?.exportSVG() ?? '');
  expect(apiSvg.length).toBeGreaterThan(1_000);

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('runtime-export').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('ink-gesture-deformed.svg');

  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  if (downloadPath === null) return;
  const downloaded = readFileSync(downloadPath, 'utf8');
  expect(downloaded).toBe(apiSvg);

  const info = await page.evaluate((svgText) => {
    const document = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    const root = document.documentElement;
    const elements = Array.from(root.querySelectorAll('*'));
    return {
      parseError: document.querySelector('parsererror')?.textContent ?? null,
      rootName: root.localName,
      viewBox: root.getAttribute('viewBox'),
      pathCount: document.querySelectorAll('path').length,
      hasScript: document.querySelector('script') !== null,
      hasImage: document.querySelector('image') !== null,
      hasEventAttribute: elements.some((element) =>
        Array.from(element.attributes).some((attribute) =>
          attribute.name.toLowerCase().startsWith('on'),
        ),
      ),
      externalReferences: elements.flatMap((element) =>
        ['href', 'xlink:href', 'src'].flatMap((name) => {
          const value = element.getAttribute(name);
          return value !== null && !value.trim().startsWith('#') ? [`${name}=${value}`] : [];
        }),
      ),
    };
  }, downloaded);

  expect(info.parseError).toBeNull();
  expect(info.rootName).toBe('svg');
  expect(info.viewBox).toContain('11.969');
  expect(info.pathCount).toBe(8);
  expect(info.hasScript).toBe(false);
  expect(info.hasImage).toBe(false);
  expect(info.hasEventAttribute).toBe(false);
  expect(info.externalReferences).toEqual([]);
  expect(downloaded).not.toMatch(/(?:NaN|Infinity)/);

  const exportedPaths = await page.evaluate((svgText) => {
    const document = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    return Array.from(document.querySelectorAll('path'), (path) => path.getAttribute('d') ?? '');
  }, downloaded);
  expect(exportedPaths).toHaveLength(8);
  expect(maxTokenDelta(exportedPaths, await artworkPathData(page))).toBeLessThan(1e-9);
  expect(geometryChanged(exportedPaths, sourcePaths)).toBe(true);
});

test('missing and mismatched rigs show a clear error, not a blank page', async ({ page }) => {
  await page.goto('/?rig=missing');
  await expect(page.getByTestId('runtime-title')).toBeVisible();
  await expect(page.getByTestId('runtime-error')).toBeVisible();
  await expect(page.getByTestId('runtime-error-message')).toContainText(
    /could not be loaded/i,
  );
  await expect(page.getByTestId('runtime-error-code')).toHaveText('missing-source');
  await expect(page.getByTestId('runtime-layout')).toBeHidden();
  await expect(page.getByTestId('runtime-artwork')).toHaveCount(0);
  expect(await page.evaluate(() => typeof window.bigRig)).toBe('undefined');

  await page.goto('/?rig=mismatch');
  await expect(page.getByTestId('runtime-title')).toBeVisible();
  await expect(page.getByTestId('runtime-error')).toBeVisible();
  await expect(page.getByTestId('runtime-error-message')).toContainText(
    /does not match this rig/i,
  );
  await expect(page.getByTestId('runtime-error-code')).toHaveText('source-hash-mismatch');
  await expect(page.getByTestId('runtime-layout')).toBeHidden();
  await expect(page.getByTestId('runtime-artwork')).toHaveCount(0);
  expect(await page.evaluate(() => typeof window.bigRig)).toBe('undefined');
});
