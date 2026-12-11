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

/** Committed v3 project for {@link INK_GESTURE}. */
export const INK_GESTURE_RIG = fileURLToPath(
  new URL('../../../fixtures/ink-gesture.rig.json', import.meta.url),
);

/** Committed combined posed export for {@link INK_GESTURE}. */
export const INK_GESTURE_POSED = fileURLToPath(
  new URL('../../../fixtures/ink-gesture.posed.svg', import.meta.url),
);

/** Committed sketch artwork used by path/scale specs. */
export const SKETCH = fileURLToPath(
  new URL('../../../fixtures/sketch.svg', import.meta.url),
);

/** Bridge used by the Playwright bridge project (same default as playwright.config.ts). */
export const BRIDGE_TEST_URL = `http://127.0.0.1:${
  process.env['BIG_RIG_BRIDGE_TEST_PORT'] ?? '24781'
}`;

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

/** Active layer id from the active mounted artwork root (`null` while empty). */
export async function activeLayerId(page: Page): Promise<string | null> {
  const active = page.locator('[data-testid^="artwork-root-"][data-active="true"]');
  if ((await active.count()) === 0) return null;
  const testId = await active.first().getAttribute('data-testid');
  return testId?.replace('artwork-root-', '') ?? null;
}

/** The active layer's mounted artwork root. */
export function activeArtworkRoot(page: Page) {
  return page.locator('[data-testid^="artwork-root-"][data-active="true"]');
}

/** Wait for the active layer's artwork, placement group, and mesh overlay. */
export async function expectImported(page: Page): Promise<void> {
  await expect
    .poll(async () => activeLayerId(page), { timeout: 15_000 })
    .not.toBeNull();
  const id = await activeLayerId(page);
  if (id === null) throw new Error('expectImported: no active layer');
  await expect(page.getByTestId(`layer-group-${id}`)).toBeVisible();
  await expect(page.getByTestId(`artwork-root-${id}`)).toBeVisible();
  await expect(page.getByTestId('mesh-overlay')).toBeVisible();
  await expect(page.getByTestId('mesh-wireframe')).toHaveAttribute('d', /^M/);
}

/** Navigate to the editor connected to the bridge (defaults to the test bridge). */
export async function openEditor(
  page: Page,
  options: { bridgeUrl?: string } = {},
): Promise<void> {
  const url = options.bridgeUrl ?? BRIDGE_TEST_URL;
  await page.goto(`/?bridge=${encodeURIComponent(url)}`);
}

/** Wait for the status bar to report a live bridge connection. */
export async function expectBridgeConnected(page: Page): Promise<void> {
  await expect(page.getByTestId('status-bridge')).toHaveText('connected', {
    timeout: 15_000,
  });
}

/**
 * Navigate, import {@link INK_GESTURE}, and wait for the full imported state,
 * including the fitted viewport commit (`status-zoom` above 100%).
 */
export async function importFixture(page: Page): Promise<void> {
  await page.goto('/?bridge=off');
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
  await page.goto('/?bridge=off');
  await importFile(page, INK_GESTURE);
  await expect(activeArtworkRoot(page)).toBeVisible();
  await expect(page.getByTestId('mesh-overlay')).toBeVisible();
  await expect(page.getByTestId('export-svg')).toBeEnabled();
}

export interface MeshCenter {
  /** Layer-local coordinates. */
  rootX: number;
  rootY: number;
  localX: number;
  localY: number;
  /** Viewport CSS coordinates. */
  x: number;
  y: number;
}

/**
 * Mesh wireframe triangles are emitted as repeated `M x y L x y L x y Z` runs.
 * Return the centroids of the largest triangles in the active layer's local
 * coordinates and their current screen positions.
 */
export async function meshCenters(page: Page, count: number): Promise<MeshCenter[]> {
  const layerId = await activeLayerId(page);
  if (layerId === null) return [];
  return page.evaluate(({ wanted, id }) => {
    const wire = document.querySelector('[data-testid="mesh-wireframe"]');
    const group = document.querySelector(`[data-testid="layer-group-${CSS.escape(id)}"]`);
    if (!(wire instanceof SVGPathElement) || !(group instanceof SVGGElement)) return [];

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
    const matrix = group.getScreenCTM();
    if (matrix === null) return [];

    return triangles.slice(0, wanted).map((triangle) => {
      const point = group.ownerSVGElement?.createSVGPoint();
      if (point === undefined) {
        return { rootX: triangle.x, rootY: triangle.y, localX: triangle.x, localY: triangle.y, x: 0, y: 0 };
      }
      point.x = triangle.x;
      point.y = triangle.y;
      const screen = point.matrixTransform(matrix);
      return {
        rootX: triangle.x,
        rootY: triangle.y,
        localX: triangle.x,
        localY: triangle.y,
        x: screen.x,
        y: screen.y,
      };
    });
  }, { wanted: count, id: layerId });
}

export interface AddPinOptions {
  /** Also wait for this pin test id to become visible. */
  expectPin?: string;
}

/** Double-click the given screen point on the artboard to insert a pin. */
export async function addPinAt(
  page: Page,
  point: { x: number; y: number },
  options: AddPinOptions = {},
): Promise<void> {
  await page.mouse.dblclick(point.x, point.y);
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
  return activeArtworkRoot(page)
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

/**
 * Activate one of the inspector tabs (`pins` or `document`) and wait for its
 * panel to be shown. Tab state lives in `App`, not in the store.
 */
export async function showInspectorTab(
  page: Page,
  tab: 'pins' | 'layers' | 'document' | 'animation',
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

export interface SavedProject {
  fileName: string;
  text: string;
  json: Record<string, unknown>;
  /** Deprecated alias kept for phase-B save specs. */
  document: Record<string, unknown>;
}

/** Click Save Project and read the downloaded v3 project JSON. */
export async function saveProject(page: Page): Promise<SavedProject> {
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('save-rig').click();
  const download = await downloadPromise;
  const path = await download.path();
  expect(path).not.toBeNull();
  if (path === null) throw new Error('Save Project produced no download path');
  const text = readFileSync(path, 'utf8');
  const json = JSON.parse(text) as Record<string, unknown>;
  return {
    fileName: download.suggestedFilename(),
    text,
    json,
    document: json,
  };
}

/** Load a v3 project JSON through the single project file input. */
export async function loadProjectFile(page: Page, path: string): Promise<void> {
  await page.getByTestId('rig-file-input').setInputFiles(path);
}

/** Load a v3 project from an in-memory file payload. */
export async function loadProjectPayload(
  page: Page,
  payload: FilePayload | readonly FilePayload[],
): Promise<void> {
  const file = Array.isArray(payload)
    ? (payload.find((entry) => /json$/i.test(entry.name)) ?? payload[0])
    : payload;
  if (file === undefined) throw new Error('loadProjectPayload needs a file');
  await page.getByTestId('rig-file-input').setInputFiles(file as FilePayload);
}

/** A layer row in the Layers panel. */
export function layerRow(page: Page, id: string) {
  return page.getByTestId(`layer-row-${id}`);
}

/** Select a layer through the Layers tab. */
export async function selectLayer(page: Page, id: string): Promise<void> {
  await showInspectorTab(page, 'layers');
  await page.getByTestId(`layer-select-${id}`).click();
}

/** Rename a layer through the Layers tab. */
export async function renameLayer(
  page: Page,
  id: string,
  name: string,
): Promise<void> {
  await showInspectorTab(page, 'layers');
  await page.getByTestId(`layer-rename-${id}`).click();
  const input = page.getByTestId(`layer-name-input-${id}`);
  await input.fill(name);
  await input.press('Enter');
  await expect(input).toHaveCount(0);
}

/** Add a layer from the Layers panel using an SVG file. */
export async function addLayerFile(page: Page, path: string): Promise<void> {
  await showInspectorTab(page, 'layers');
  const add = page.getByTestId('layer-add');
  if ((await add.count()) === 0) await page.getByTestId('layer-add-first').click();
  else await add.click();
  await page.getByTestId('file-input').setInputFiles(path);
  const dirty = page.getByTestId('dirty-dialog');
  if (await dirty.isVisible().catch(() => false)) {
    await page.getByTestId('dirty-discard').click();
  }
}

/** Toggle one layer's visibility. */
export async function setLayerVisible(
  page: Page,
  id: string,
  visible: boolean,
): Promise<void> {
  await showInspectorTab(page, 'layers');
  const toggle = page.getByTestId(`layer-visibility-${id}`);
  if ((await toggle.getAttribute('aria-pressed')) !== String(visible)) {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute('aria-pressed', String(visible));
}

/** Request layer deletion and confirm or cancel the dialog. */
export async function deleteLayer(
  page: Page,
  id: string,
  options: { confirm: boolean },
): Promise<void> {
  await showInspectorTab(page, 'layers');
  await page.getByTestId(`layer-delete-${id}`).click();
  await expect(page.getByTestId('delete-layer-dialog')).toBeVisible();
  await page
    .getByTestId(options.confirm ? 'delete-layer-confirm' : 'delete-layer-cancel')
    .click();
  await expect(page.getByTestId('delete-layer-dialog')).toHaveCount(0);
  if (options.confirm) {
    await expect(page.getByTestId(`layer-row-${id}`)).toHaveCount(0);
  }
}

/** Toggle hidden-UI mode with the `H` shortcut. */
export async function toggleHiddenUi(page: Page): Promise<void> {
  await page.keyboard.press('h');
}

/** Assert the chrome, pins, and mesh are hidden and the restore control exists. */
export async function expectHiddenUi(page: Page): Promise<void> {
  await expect(page.locator('.app')).toHaveAttribute('data-ui-hidden', 'true');
  await expect(page.getByTestId('ui-restore')).toBeVisible();
  await expect(page.getByTestId('hide-ui')).toHaveCount(0);
  await expect(page.getByTestId('mesh-overlay')).toHaveCount(0);
  await expect(page.getByTestId('pin-layer')).toHaveCount(0);
}

/** Assert the editor chrome is back and the floating restore control is gone. */
export async function expectVisibleUi(page: Page): Promise<void> {
  await expect(page.locator('.app')).not.toHaveAttribute('data-ui-hidden', 'true');
  await expect(page.getByTestId('ui-restore')).toHaveCount(0);
  await expect(page.getByTestId('hide-ui')).toBeVisible();
}
