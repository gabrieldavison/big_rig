/**
 * Shared, test-only Playwright helpers for the editor specs.
 *
 * This module is not a spec: Playwright's `testMatch` only accepts files ending
 * in `.spec.ts`, and Vitest's `include` only accepts `.test.ts`. Keeping the
 * duplicated helpers here lets the UI refactor migrate selectors in one place
 * without changing any assertion. No production code imports this file.
 *
 * Waits are preserved exactly as they were when each helper was local to a
 * spec. Where a spec used a different (stronger) wait, that variant stays
 * explicit as a separate helper or option instead of weakening the wait.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, type Page } from '@playwright/test';

/** Committed example artwork used by most editor specs. */
export const INK_GESTURE = fileURLToPath(
  new URL('../../../fixtures/ink-gesture.svg', import.meta.url),
);

/** Committed paired rig for {@link INK_GESTURE}. */
export const INK_GESTURE_RIG = fileURLToPath(
  new URL('../../../fixtures/ink-gesture.rig.json', import.meta.url),
);

/** Committed posed export for {@link INK_GESTURE}. */
export const INK_GESTURE_POSED = fileURLToPath(
  new URL('../../../fixtures/ink-gesture.posed.svg', import.meta.url),
);

/** Path to a small local fixture under `apps/editor/test/fixtures/`. */
export function fixturePath(name: string): string {
  return fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
}

export interface ConsoleCapture {
  errors: string[];
}

/** Collect console errors and page errors for a test's final assertion. */
export function captureConsoleErrors(page: Page): ConsoleCapture {
  const capture: ConsoleCapture = { errors: [] };
  page.on('console', (message) => {
    if (message.type() === 'error') capture.errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => {
    capture.errors.push(`pageerror: ${error.message}`);
  });
  return capture;
}

export interface FilePayload {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/**
 * Build a `setInputFiles` payload. `source` is inline text (encoded as UTF-8)
 * or raw bytes; bytes are copied verbatim.
 */
export function filePayload(
  name: string,
  mimeType: string,
  source: string | Uint8Array,
): FilePayload {
  return { name, mimeType, buffer: Buffer.from(source) };
}

/** Choose a file through the editor's SVG file input (no navigation). */
export async function importFile(page: Page, path: string): Promise<void> {
  await page.getByTestId('file-input').setInputFiles(path);
}

/** Wait for the artwork, mesh overlay, and mesh wireframe to be mounted. */
export async function expectImported(page: Page): Promise<void> {
  await expect(page.getByTestId('artwork-root')).toBeVisible();
  await expect(page.getByTestId('mesh-overlay')).toBeVisible();
  await expect(page.getByTestId('mesh-wireframe')).toHaveAttribute('d', /^M/);
}

/**
 * Navigate, import {@link INK_GESTURE}, and wait for the full imported state,
 * including the fitted viewport commit (`status-zoom` above 100%).
 */
export async function importFixture(page: Page): Promise<void> {
  await page.goto('/');
  await importFile(page, INK_GESTURE);
  await expectImported(page);
  // The artboard updates the fitted viewport in an effect; wait for that commit.
  await expect
    .poll(async () => {
      const text = (await page.getByTestId('status-zoom').textContent()) ?? '';
      return Number(text.replace('%', ''));
    })
    .toBeGreaterThan(100);
}

/**
 * Export-spec import variant: waits for `Export SVG` to become enabled instead
 * of the fitted-zoom commit.
 */
export async function importExportableFixture(page: Page): Promise<void> {
  await page.goto('/');
  await importFile(page, INK_GESTURE);
  await expect(page.getByTestId('artwork-root')).toBeVisible();
  await expect(page.getByTestId('mesh-overlay')).toBeVisible();
  await expect(page.getByTestId('export-svg')).toBeEnabled();
}

export interface MeshCenter {
  /** Root viewBox coordinates. */
  rootX: number;
  rootY: number;
  /** Viewport CSS coordinates. */
  x: number;
  y: number;
}

/**
 * Mesh wireframe triangles are emitted as repeated `M x y L x y L x y Z` runs.
 * Return the centroids of the largest triangles (root coordinates) and their
 * current screen positions, so tests click points that are guaranteed to be on
 * the mesh without depending on any hidden editor state.
 */
export async function meshCenters(page: Page, count: number): Promise<MeshCenter[]> {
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

export interface AddPinOptions {
  /** Also wait for this pin test id to become visible. */
  expectPin?: string;
}

/** Click Add Pin and click the given screen point to insert a pin. */
export async function addPinAt(
  page: Page,
  point: { x: number; y: number },
  options: AddPinOptions = {},
): Promise<void> {
  await page.getByTestId('tool-add-pin').click();
  await page.mouse.click(point.x, point.y);
  if (options.expectPin !== undefined) {
    await expect(page.getByTestId(options.expectPin)).toBeVisible();
  }
}

export interface DragPinOptions {
  /** Emit an intermediate pointer move at 35% of the delta before the final move. */
  leadIn?: boolean;
  /** Interpolation steps for the final pointer move (default `3`). */
  steps?: number;
}

/** Drag a pin by `(dx, dy)` viewport pixels from the centre of its box. */
export async function dragPin(
  page: Page,
  testId: string,
  dx: number,
  dy: number,
  options: DragPinOptions = {},
): Promise<void> {
  const pin = page.getByTestId(testId);
  await expect(pin).toBeVisible();
  const box = await pin.boundingBox();
  expect(box).not.toBeNull();
  if (box === null) return;
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  if (options.leadIn === true) {
    await page.mouse.move(startX + dx * 0.35, startY + dy * 0.35, { steps: 2 });
  }
  await page.mouse.move(startX + dx, startY + dy, { steps: options.steps ?? 3 });
  await page.mouse.up();
}

/**
 * Read every canvas pin's identity and current root-space position.
 *
 * Pins are drawn in root viewBox coordinates, so their `transform` carries the
 * exact position a drag or a mesh rebuild must preserve.
 */
export interface PinSnapshot {
  id: string;
  label: string | null;
  fixed: string | null;
  x: number;
  y: number;
}

export async function readPins(page: Page): Promise<PinSnapshot[]> {
  return page.locator('[data-testid^="pin-pin-"]').evaluateAll((groups) =>
    groups.map((group) => {
      const values = (group.getAttribute('transform') ?? '').match(
        /-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi,
      );
      const tokens = (values ?? []).map(Number);
      return {
        id: group.getAttribute('data-pin-id') ?? '',
        label: group.getAttribute('aria-label'),
        fixed: group.getAttribute('data-pin-fixed'),
        x: tokens[0] ?? Number.NaN,
        y: tokens[1] ?? Number.NaN,
      };
    }),
  );
}

/** The current `d` attribute of every mounted artwork path. */
export async function allPathData(page: Page): Promise<string[]> {
  return page
    .getByTestId('artwork-root')
    .locator('path')
    .evaluateAll((paths) => paths.map((path) => path.getAttribute('d') ?? ''));
}

/** Numeric tokens of a path-data string, in order. */
export function numericTokens(d: string): number[] {
  return (d.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? []).map(Number);
}

/** Largest absolute numeric-token difference between two path-data sets. */
export function maxTokenDelta(first: readonly string[], second: readonly string[]): number {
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

/** Wait until the preview paths differ from `original` (a pose was applied). */
export async function waitForPose(page: Page, original: readonly string[]): Promise<void> {
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), original), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
}

/** Wait until the preview paths match `original` again (the rest pose). */
export async function waitForRest(page: Page, original: readonly string[]): Promise<void> {
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), original), { timeout: 15_000 })
    .toBeLessThan(0.000001);
}

/** Text content of a `data-testid` element (`''` when unmounted). */
export async function statusText(page: Page, testId: string): Promise<string> {
  return (await page.getByTestId(testId).textContent()) ?? '';
}

/** Parse a status-bar number, tolerating `1,377` grouping separators. */
export async function statusNumber(page: Page, testId: string): Promise<number> {
  return Number((await statusText(page, testId)).replace(/,/g, ''));
}

/** Read the warnings-badge count from its visible `Warnings: <n>` text. */
export async function warningBadgeCount(page: Page): Promise<number> {
  const text = await statusText(page, 'status-warnings');
  return Number(text.replace(/^\s*Warnings:\s*/, ''));
}

/** The badge is absent at zero warnings (no empty/zero badge). */
export async function expectWarningsBadgeAbsent(page: Page): Promise<void> {
  await expect(page.getByTestId('status-warnings')).toHaveCount(0);
}

/** Open the Details popover if it is currently closed. */
export async function openDetails(page: Page): Promise<void> {
  const trigger = page.getByTestId('details-button');
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') {
    await trigger.click();
  }
  await expect(page.getByTestId('details-popover')).toBeVisible();
}

/** Close the Details popover if it is currently open. */
export async function closeDetails(page: Page): Promise<void> {
  const trigger = page.getByTestId('details-button');
  if ((await trigger.getAttribute('aria-expanded')) === 'true') {
    await trigger.click();
  }
  await expect(page.getByTestId('details-popover')).toHaveCount(0);
}

/** Read a Details value, opening and closing the popover around the read. */
export async function detailsText(page: Page, testId: string): Promise<string> {
  await openDetails(page);
  const text = (await page.getByTestId(testId).textContent()) ?? '';
  await closeDetails(page);
  return text;
}

/** Parse a Details number, tolerating `1,377` grouping separators. */
export async function detailsNumber(page: Page, testId: string): Promise<number> {
  return Number((await detailsText(page, testId)).replace(/,/g, ''));
}

/** Read an attribute from an element inside the Details popover. */
export async function detailsAttribute(
  page: Page,
  testId: string,
  name: string,
): Promise<string | null> {
  await openDetails(page);
  const value = await page.getByTestId(testId).getAttribute(name);
  await closeDetails(page);
  return value;
}

/** Open the Save options popover if it is currently closed. */
export async function openSaveOptions(page: Page): Promise<void> {
  const trigger = page.getByTestId('save-options-button');
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') {
    await trigger.click();
  }
  await expect(page.getByTestId('save-options-popover')).toBeVisible();
}

/** Close the Save options popover if it is currently open. */
export async function closeSaveOptions(page: Page): Promise<void> {
  const trigger = page.getByTestId('save-options-button');
  if ((await trigger.getAttribute('aria-expanded')) === 'true') {
    await trigger.click();
  }
  await expect(page.getByTestId('save-options-popover')).toHaveCount(0);
}

/**
 * Open Save options and set `Embed source` to `embed`, asserting the visible
 * mode text. Toggling never saves or dirties the document.
 */
export async function setEmbedSource(page: Page, embed: boolean): Promise<void> {
  await openSaveOptions(page);
  const checkbox = page.getByTestId('embed-source');
  if (embed) await checkbox.check();
  else await checkbox.uncheck();
  await expect(checkbox).toBeChecked({ checked: embed });
  await expect(page.getByTestId('save-options-state')).toHaveText(
    embed ? 'Embedded source' : 'Paired source',
  );
}

/**
 * Activate one of the inspector tabs (`pins` or `document`) and wait for its
 * panel to be shown. Tab state lives in `App`, not in the store.
 */
export async function showInspectorTab(
  page: Page,
  tab: 'pins' | 'document',
): Promise<void> {
  const button = page.getByTestId(`${tab}-tab`);
  if ((await button.getAttribute('aria-selected')) !== 'true') await button.click();
  await expect(button).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId(`${tab}-panel`)).toBeVisible();
}

/**
 * Set a React-controlled range/number input and dispatch the input/change
 * events React listens for.
 */
export async function setRangeValue(
  page: Page,
  testId: string,
  value: number,
): Promise<void> {
  await page.getByTestId(testId).evaluate((element, nextValue) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, String(nextValue));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

export interface SavedRig {
  fileName: string;
  document: Record<string, unknown>;
  text: string;
}

/** Click Save Rig and read the downloaded rig document. */
export async function saveRig(page: Page): Promise<SavedRig> {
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

/** Feed the rig file input (and, when supplied, a paired SVG). */
export async function loadRigFiles(page: Page, files: FilePayload[]): Promise<void> {
  await page.getByTestId('rig-file-input').setInputFiles(files);
}
