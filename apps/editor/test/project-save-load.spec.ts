import { expect, test } from '@playwright/test';

import {
  addPinAt,
  allPathData,
  captureConsoleErrors,
  dragPin,
  expectImported,
  filePayload,
  importFixture,
  loadProjectPayload,
  meshCenters,
  saveProject,
} from './editorHelpers';

test('saves a v3 project with embedded sources, reloads it, and reproduces the pose', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  await dragPin(page, 'pin-pin-1', 32, 18);
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');
  const posedPaths = await allPathData(page);

  const saved = await saveProject(page);
  expect(saved.fileName).toBe('ink-gesture.rig.json');
  expect(saved.json['version']).toBe(3);
  const layers = saved.json['layers'] as {
    source: { embeddedSvg: string; fileName: string };
    pins: unknown[];
  }[];
  expect(layers).toHaveLength(1);
  expect(layers[0]!.source.fileName).toBe('ink-gesture.svg');
  expect(layers[0]!.source.embeddedSvg.length).toBeGreaterThan(0);
  expect(layers[0]!.pins).toHaveLength(1);
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');
  await expect(page.getByTestId('status-message')).toContainText(
    /Saved ink-gesture\.rig\.json/,
  );

  await page.goto('/?bridge=off');
  await loadProjectPayload(
    page,
    filePayload('ink-gesture.rig.json', 'application/json', saved.text),
  );
  await expectImported(page);
  await expect(page.getByTestId('status-message')).toContainText(
    /Loaded ink-gesture\.rig\.json/,
  );
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');
  await expect(page.getByTestId('status-active-layer')).toHaveText('ink-gesture');
  await expect(page.getByTestId('status-layers')).toHaveText('1');
  expect(await allPathData(page)).toEqual(posedPaths);
  expect(consoleCapture.errors).toEqual([]);
});

test('invalid project JSON leaves the current project untouched', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  const pathsBefore = await allPathData(page);

  await loadProjectPayload(
    page,
    filePayload('invalid.rig.json', 'application/json', '{"format":"big-rig","version":1}'),
  );
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-discard').click();
  await expect(page.getByTestId('status-message')).toContainText(/Load failed/);
  await expect(page.getByTestId('status-active-layer')).toHaveText('ink-gesture');
  await expect(page.getByTestId('status-layers')).toHaveText('1');
  expect(await allPathData(page)).toEqual(pathsBefore);
  expect(consoleCapture.errors).toEqual([]);
});

test('the unsaved-changes prompt offers Save, Discard, and Cancel before loading a project', async ({
  page,
}) => {
  await importFixture(page);
  const [center] = await meshCenters(page, 1);
  if (center === undefined) throw new Error('Expected a mesh centre');
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');

  const saved = await saveProject(page);
  await dragPin(page, 'pin-pin-1', 10, 5);
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');

  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByTestId('load-rig').click();
  const chooser = await chooserPromise;
  await chooser.setFiles(
    filePayload('ink-gesture.rig.json', 'application/json', saved.text),
  );

  const dialog = page.getByTestId('dirty-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('dirty-save')).toBeEnabled();
  await expect(page.getByTestId('dirty-discard')).toBeEnabled();
  await expect(page.getByTestId('dirty-cancel')).toBeEnabled();

  await page.getByTestId('dirty-cancel').click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');

  const retryPromise = page.waitForEvent('filechooser');
  await page.getByTestId('load-rig').click();
  const retry = await retryPromise;
  await retry.setFiles(filePayload('ink-gesture.rig.json', 'application/json', saved.text));
  await expect(dialog).toBeVisible();
  await page.getByTestId('dirty-discard').click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');
});

test('loading a project resets history and keeps the loaded layer active', async ({ page }) => {
  await importFixture(page);
  const [center] = await meshCenters(page, 1);
  if (center === undefined) throw new Error('Expected a mesh centre');
  await addPinAt(page, center, { expectPin: 'pin-pin-1' });
  const saved = await saveProject(page);

  await page.goto('/?bridge=off');
  await loadProjectPayload(
    page,
    filePayload('ink-gesture.rig.json', 'application/json', saved.text),
  );
  await expectImported(page);
  await expect(page.getByTestId('undo-button')).toBeDisabled();
  await expect(page.getByTestId('redo-button')).toBeDisabled();
  await expect(page.getByTestId('status-active-layer')).toHaveText('ink-gesture');
});

