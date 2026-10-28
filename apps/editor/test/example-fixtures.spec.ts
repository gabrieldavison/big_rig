import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import {
  activeArtworkRoot,
  INK_GESTURE,
  INK_GESTURE_POSED,
  INK_GESTURE_RIG,
  allPathData,
  captureConsoleErrors,
  detailsNumber,
  detailsText,
  filePayload,
  loadProjectPayload,
  maxTokenDelta,
  showInspectorTab,
} from './editorHelpers';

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

function filePayloadFromPath(name: string, mimeType: string, path: string) {
  return filePayload(name, mimeType, readFileSync(path));
}

async function loadExampleRig(page: Page): Promise<void> {
  await page.goto('/?bridge=off');
  await loadProjectPayload(page, [
    filePayloadFromPath('ink-gesture.rig.json', 'application/json', INK_GESTURE_RIG),
    filePayloadFromPath('ink-gesture.svg', 'image/svg+xml', INK_GESTURE),
  ]);
  await expect(page.getByTestId('status-message')).toContainText(
    /Loaded ink-gesture\.rig\.json/,
  );
  await expect(activeArtworkRoot(page)).toBeVisible();
  expect(await detailsText(page, 'status-rig-file')).toContain('hash match');
}

function committedPathData(): string[] {
  const svg = readFileSync(INK_GESTURE_POSED, 'utf8');
  return Array.from(svg.matchAll(/<path\b[^>]*\sd="([^"]*)"/g), (match) => match[1] ?? '');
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

test('the editor loads the committed example rig and reproduces its pose', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);

  await loadExampleRig(page);

  expect(await detailsText(page, 'status-source-name')).toBe('ink-gesture.svg');
  expect(await detailsText(page, 'status-source-hash')).toMatch(/^68e26c4a…$/);
  await expect(page.getByTestId('status-pins')).toHaveText('6');
  // The committed rig's pins fold the ARAP pose, so the load-time solve reports
  // one coalesced inverted-triangles warning instead of a clean pose.
  await expect(page.getByTestId('status-warnings')).toBeVisible();
  expect(await detailsNumber(page, 'details-warnings')).toBe(1);
  await expect(page.getByTestId('warning-list')).toContainText('arap-inverted-triangles');
  await expect(page.getByTestId('status-solver-type')).toHaveText('ARAP');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');
  expect(await detailsNumber(page, 'status-vertices')).toBe(1377);
  expect(await detailsNumber(page, 'status-triangles')).toBe(2154);

  // The committed v3 project stores its original provenance: the ink cage at 1.0-unit
  // density, and loading it reuses the stored mesh (no rebuild).
  await showInspectorTab(page, 'document');
  await expect(page.getByTestId('mesh-cage')).toHaveText('Ink with holes');
  await expect(page.getByTestId('inspector-mesh-cage')).toHaveValue('ink');
  await expect(page.getByTestId('mesh-density')).toHaveText('1.0 units');
  await expect(page.getByTestId('inspector-mesh-build-time')).toHaveText('—');
  await showInspectorTab(page, 'pins');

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
  expect(download.suggestedFilename()).toBe('ink-gesture-posed.svg');
  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  if (downloadPath !== null) {
    expect(readFileSync(downloadPath, 'utf8')).toBe(readFileSync(INK_GESTURE_POSED, 'utf8'));
  }

  expect(consoleCapture.errors).toEqual([]);
});
