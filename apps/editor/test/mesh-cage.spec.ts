import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import {
  INK_GESTURE,
  INK_GESTURE_RIG,
  addPinAt,
  allPathData,
  captureConsoleErrors,
  dragPin,
  filePayload,
  importFixture,
  loadProjectPayload,
  maxTokenDelta,
  meshCenters,
  readPins,
  showInspectorTab,
  waitForPose,
} from './editorHelpers';

/**
 * Generator counts measured on the committed fixture with no pins. The cage
 * control re-applies each mode's own density default, so switching modes also
 * switches the density: outer 3.0 units / 357·455, ink 1.0 units / 1371·2142
 * (the legacy output). Each inserted pin adds one vertex and two triangles.
 */
const OUTER_VERTICES = 357;
const OUTER_TRIANGLES = 455;
const INK_VERTICES = 1371;
const INK_TRIANGLES = 2142;

interface MeshCounts {
  vertices: number;
  triangles: number;
}

/** Read the Document tab's live mesh counts (no Details popover needed). */
async function meshCounts(page: Page): Promise<MeshCounts> {
  const read = async (testId: string): Promise<number> =>
    Number(((await page.getByTestId(testId).textContent()) ?? '').replace(/,/g, ''));
  return {
    vertices: await read('inspector-vertices'),
    triangles: await read('inspector-triangles'),
  };
}

/** Pin insertion subdivides one triangle, so counts grow by 1 vertex / 2 triangles. */
function withPins(counts: MeshCounts, pins: number): MeshCounts {
  return {
    vertices: counts.vertices + pins,
    triangles: counts.triangles + pins * 2,
  };
}

const OUTER_DEFAULT: MeshCounts = { vertices: OUTER_VERTICES, triangles: OUTER_TRIANGLES };
const INK_DEFAULT: MeshCounts = { vertices: INK_VERTICES, triangles: INK_TRIANGLES };

test('the cage select rebuilds the mesh, preserves pins, and is one undo entry', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  await showInspectorTab(page, 'document');

  const cageSelect = page.getByTestId('inspector-mesh-cage');
  const cageReadout = page.getByTestId('mesh-cage');

  // A fresh import inherits the core defaults: the outer silhouette cage at the
  // 3.0-unit outer density, not the legacy 1.0-unit ink cage.
  await expect(cageReadout).toHaveText('Outer silhouette');
  await expect(cageSelect).toHaveValue('outer');
  await expect(cageSelect.locator('option')).toHaveCount(2);
  await expect(page.getByTestId('mesh-cage-hint')).toContainText('rebuilds the mesh');
  await expect(page.getByTestId('mesh-density')).toHaveText('3.0 units');
  expect(await meshCounts(page)).toEqual(OUTER_DEFAULT);

  const restPaths = await allPathData(page);

  // Two pins, one of them posed, so a cage switch must preserve real positions
  // (not merely the pin count).
  const [first, second] = await meshCenters(page, 2);
  expect(first).toBeDefined();
  expect(second).toBeDefined();
  if (first === undefined || second === undefined) return;
  await addPinAt(page, first, { expectPin: 'pin-pin-1' });
  await addPinAt(page, second, { expectPin: 'pin-pin-2' });
  await dragPin(page, 'pin-pin-2', 24, 12, { leadIn: true, steps: 3 });
  await waitForPose(page, restPaths);
  await expect(page.getByTestId('status-pins')).toHaveText('2');

  // Adding pins activates the Pins tab; the cage control lives in Document.
  await showInspectorTab(page, 'document');

  const posedPins = await readPins(page);
  expect(posedPins.map((pin) => pin.id)).toEqual(['pin-1', 'pin-2']);
  const outerWithPins = await meshCounts(page);
  expect(outerWithPins).toEqual(withPins(OUTER_DEFAULT, 2));

  // Switch to the ink cage: it rebuilds through updateMeshOptions → rebuildMesh
  // and re-applies the ink density default (1.0 units).
  await cageSelect.selectOption('ink');
  await expect(cageReadout).toHaveText('Ink with holes');
  await expect(page.getByTestId('mesh-density')).toHaveText('1.0 units');
  await expect
    .poll(async () => (await meshCounts(page)).vertices, { timeout: 30_000 })
    .toBeGreaterThan(outerWithPins.vertices);
  const inkWithPins = await meshCounts(page);
  expect(inkWithPins).toEqual(withPins(INK_DEFAULT, 2));
  await expect(page.getByTestId('status-busy')).toHaveCount(0);
  await expect(page.getByTestId('inspector-mesh-cage')).toBeEnabled();

  // Every pin survives the rebuild with the same identity and position, and the
  // pose is re-solved rather than dropped.
  await expect(page.getByTestId('status-pins')).toHaveText('2');
  expect(await readPins(page)).toEqual(posedPins);
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), restPaths), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  await expect(page.getByTestId('warning-list')).not.toContainText('mesh-rebuild-aborted');

  // Switching back restores the outer cage, the 3.0-unit density, and exactly the
  // earlier counts.
  await cageSelect.selectOption('outer');
  await expect(cageReadout).toHaveText('Outer silhouette');
  await expect(page.getByTestId('mesh-density')).toHaveText('3.0 units');
  await expect
    .poll(async () => (await meshCounts(page)).vertices, { timeout: 30_000 })
    .toBe(outerWithPins.vertices);
  expect(await meshCounts(page)).toEqual(outerWithPins);
  expect(await readPins(page)).toEqual(posedPins);

  // Each cage switch is exactly one history entry: undo once per switch, then the
  // drag, then each pin add. A second hidden entry per switch would break this.
  await page.getByTestId('undo-button').click();
  await expect(cageReadout).toHaveText('Ink with holes');
  await expect(page.getByTestId('mesh-density')).toHaveText('1.0 units');
  expect(await meshCounts(page)).toEqual(inkWithPins);
  expect(await readPins(page)).toEqual(posedPins);

  await page.getByTestId('undo-button').click();
  await expect(cageReadout).toHaveText('Outer silhouette');
  await expect(page.getByTestId('mesh-density')).toHaveText('3.0 units');
  expect(await readPins(page)).toEqual(posedPins);
  expect(await meshCounts(page)).toEqual(outerWithPins);

  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('status-pins')).toHaveText('2');
  // The drag undo puts pin 2 back at rest; it is selected again as before.
  expect(await readPins(page)).not.toEqual(posedPins);

  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('status-pins')).toHaveText('0');
  await expect(page.getByTestId('undo-button')).toBeDisabled();
  await expect(page.getByTestId('redo-button')).toBeEnabled();

  // Redo walks the same five entries forward again: two pins, the drag, two cages.
  await page.getByTestId('redo-button').click();
  await page.getByTestId('redo-button').click();
  await page.getByTestId('redo-button').click();
  await expect(page.getByTestId('status-pins')).toHaveText('2');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');
  await page.getByTestId('redo-button').click();
  await expect(cageReadout).toHaveText('Ink with holes');
  expect(await readPins(page)).toEqual(posedPins);
  expect(await meshCounts(page)).toEqual(inkWithPins);

  // The reopened ink cage is the legacy fine mesh; with a posed pin ARAP may report
  // collapse (that is core solver behaviour, not a rebuild failure). The rebuild
  // itself must never abort, and the pins stay put.
  await expect(page.getByTestId('warning-list')).not.toContainText('mesh-rebuild-aborted');
  await expect(page.getByTestId('status-pins')).toHaveText('2');

  expect(consoleCapture.errors).toEqual([]);
});

test('switching the loaded ink rig to the outer cage re-applies the outer density', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await page.goto('/?bridge=off');
  await loadProjectPayload(page, [
    filePayload('ink-gesture.rig.json', 'application/json', readFileSync(INK_GESTURE_RIG)),
    filePayload('ink-gesture.svg', 'image/svg+xml', readFileSync(INK_GESTURE)),
  ]);
  await expect(page.getByTestId('status-message')).toContainText(/Loaded .*\.rig\.json/);
  await showInspectorTab(page, 'document');

  // The committed rig keeps its 1.0-unit ink cage and its six stored pins.
  await expect(page.getByTestId('mesh-cage')).toHaveText('Ink with holes');
  await expect(page.getByTestId('mesh-density')).toHaveText('1.0 units');
  expect(await meshCounts(page)).toEqual({ vertices: 1377, triangles: 2154 });
  const loadedPins = await readPins(page);
  expect(loadedPins).toHaveLength(6);

  // Switching to Outer silhouette re-defaults the density to 3.0 units instead of
  // reusing the stored ink density (which would build a ~4× denser cage).
  await page.getByTestId('inspector-mesh-cage').selectOption('outer');
  await expect(page.getByTestId('mesh-cage')).toHaveText('Outer silhouette');
  await expect(page.getByTestId('mesh-density')).toHaveText('3.0 units');
  await expect
    .poll(async () => (await meshCounts(page)).vertices, { timeout: 30_000 })
    .toBe(withPins(OUTER_DEFAULT, 6).vertices);
  expect(await meshCounts(page)).toEqual(withPins(OUTER_DEFAULT, 6));
  await expect(page.getByTestId('status-busy')).toHaveCount(0);
  await expect(page.getByTestId('warning-list')).not.toContainText('mesh-rebuild-aborted');

  // All six pins survive with their stored (posed) positions.
  await expect(page.getByTestId('status-pins')).toHaveText('6');
  expect(await readPins(page)).toEqual(loadedPins);

  // One undo entry restores the ink cage and its 1.0-unit density and mesh.
  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('mesh-cage')).toHaveText('Ink with holes');
  await expect(page.getByTestId('mesh-density')).toHaveText('1.0 units');
  expect(await meshCounts(page)).toEqual({ vertices: 1377, triangles: 2154 });
  expect(await readPins(page)).toEqual(loadedPins);
  await expect(page.getByTestId('undo-button')).toBeDisabled();

  expect(consoleCapture.errors).toEqual([]);
});
