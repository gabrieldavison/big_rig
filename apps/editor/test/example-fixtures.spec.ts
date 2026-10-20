import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

const FIXTURE_DIR = fileURLToPath(new URL('../../../fixtures/', import.meta.url));
const SVG_PATH = `${FIXTURE_DIR}/ink-gesture.svg`;
const RIG_PATH = `${FIXTURE_DIR}/ink-gesture.rig.json`;
const POSED_PATH = `${FIXTURE_DIR}/ink-gesture.posed.svg`;

const EXPECTED_PINS = [
  {
    id: 'pin-1',
    label: 'Torso (fixed)',
    fixed: 'true',
    x: 38.359,
    y: 36.482,
  },
  {
    id: 'pin-2',
    label: 'Chest (fixed)',
    fixed: 'true',
    x: 34.5,
    y: 31.5,
  },
  {
    id: 'pin-3',
    label: 'Right Hand (movable)',
    fixed: 'false',
    x: 57.333,
    y: 7.833,
  },
  {
    id: 'pin-4',
    label: 'Left Hand (movable)',
    fixed: 'false',
    x: 26,
    y: 3,
  },
  {
    id: 'pin-5',
    label: 'Left Leg (movable)',
    fixed: 'false',
    x: 27.891,
    y: 60.758,
  },
  {
    id: 'pin-6',
    label: 'Right Foot (movable)',
    fixed: 'false',
    x: 38,
    y: 66,
  },
] as const;

interface PinElement {
  id: string | null;
  label: string | null;
  fixed: string | null;
  x: number;
  y: number;
}

function filePayload(name: string, mimeType: string, path: string) {
  return { name, mimeType, buffer: readFileSync(path) };
}

async function loadExampleRig(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByTestId('rig-file-input').setInputFiles([
    filePayload('ink-gesture.rig.json', 'application/json', RIG_PATH),
    filePayload('ink-gesture.svg', 'image/svg+xml', SVG_PATH),
  ]);
  await expect(page.getByTestId('status-message')).toContainText(
    /Loaded ink-gesture\.rig\.json/,
  );
  await expect(page.getByTestId('artwork-root')).toBeVisible();
  await expect(page.getByTestId('status-rig-file')).toContainText('paired · hash match');
}

async function allPathData(page: Page): Promise<string[]> {
  return page
    .getByTestId('artwork-root')
    .locator('path')
    .evaluateAll((paths) => paths.map((path) => path.getAttribute('d') ?? ''));
}

function committedPathData(): string[] {
  const svg = readFileSync(POSED_PATH, 'utf8');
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

async function pinElements(page: Page): Promise<PinElement[]> {
  return page.locator('[data-testid^="pin-pin-"]').evaluateAll((groups) =>
    groups.map((group) => {
      const values = (group.getAttribute('transform') ?? '').match(
        /-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi,
      );
      const tokens = (values ?? []).map(Number);
      return {
        id: group.getAttribute('data-pin-id'),
        label: group.getAttribute('aria-label'),
        fixed: group.getAttribute('data-pin-fixed'),
        x: tokens[0] ?? Number.NaN,
        y: tokens[1] ?? Number.NaN,
      };
    }),
  );
}

function statusNumber(page: Page, testId: string): Promise<number> {
  return page
    .getByTestId(testId)
    .textContent()
    .then((text) => Number((text ?? '').replace(/,/g, '')));
}

test('the editor loads the committed example rig and reproduces its pose', async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));

  await loadExampleRig(page);

  await expect(page.getByTestId('status-source-name')).toHaveText('ink-gesture.svg');
  await expect(page.getByTestId('status-source-hash')).toHaveText(/^68e26c4a…$/);
  await expect(page.getByTestId('status-pins')).toHaveText('6');
  await expect(page.getByTestId('status-warnings')).toHaveText('0');
  await expect(page.getByTestId('status-solver-type')).toHaveText('MLS');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');
  expect(await statusNumber(page, 'status-vertices')).toBe(1377);
  expect(await statusNumber(page, 'status-triangles')).toBe(2154);

  const pins = await pinElements(page);
  expect(pins).toHaveLength(6);
  for (const [index, expected] of EXPECTED_PINS.entries()) {
    const pin = pins[index];
    expect(pin?.id).toBe(expected.id);
    expect(pin?.label).toBe(expected.label);
    expect(pin?.fixed).toBe(expected.fixed);
    expect(pin?.x ?? Number.NaN).toBeCloseTo(expected.x, 9);
    expect(pin?.y ?? Number.NaN).toBeCloseTo(expected.y, 9);
  }
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  await expect(page.getByTestId('pin-pin-6')).toBeVisible();

  // The editor preview writes the solved pose onto the mounted paths; it must
  // match the committed export geometry (same mesh, pins, solver, and tolerance).
  const editorPaths = await allPathData(page);
  const exportedPaths = committedPathData();
  expect(editorPaths).toHaveLength(8);
  expect(exportedPaths).toHaveLength(8);
  expect(maxTokenDelta(editorPaths, exportedPaths)).toBeLessThan(1e-9);

  // The editor's own Export SVG path is byte-identical to the committed posed
  // fixture, proving the saved rig + source reproduce the exact same geometry.
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('export-svg').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('ink-gesture-deformed.svg');
  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  if (downloadPath !== null) {
    expect(readFileSync(downloadPath, 'utf8')).toBe(readFileSync(POSED_PATH, 'utf8'));
  }

  expect(consoleErrors).toEqual([]);
});
