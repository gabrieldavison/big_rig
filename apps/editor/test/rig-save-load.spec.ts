import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import {
  INK_GESTURE,
  addPinAt,
  allPathData,
  captureConsoleErrors,
  closeSaveOptions,
  detailsAttribute,
  detailsNumber,
  detailsText,
  dragPin,
  expectWarningsBadgeAbsent,
  filePayload,
  importFixture,
  loadRigFiles,
  maxTokenDelta,
  meshCenters,
  openSaveOptions,
  saveRig,
  setEmbedSource,
  showInspectorTab,
} from './editorHelpers';

/** A deliberately different (but valid) SVG used to prove hash-mismatch handling. */
const OTHER_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M0 0 H10 V10 H0 Z" fill="#000"/></svg>';

const INVALID_RIG = JSON.stringify({ format: 'big-rig', version: 1, source: {} });

/**
 * Load helper local to this spec: builds the paired/embedded rig payloads from a
 * rig document plus an optional SVG. Only these save/load tests need that
 * option-object shape, so it stays here and delegates the file input to the
 * shared `loadRigFiles`.
 */
async function loadSavedRig(
  page: Page,
  rigText: string,
  options: { svg?: { name: string; text: string } } = {},
): Promise<void> {
  const payloads = [filePayload('ink-gesture.rig.json', 'application/json', rigText)];
  if (options.svg !== undefined) {
    payloads.push(filePayload(options.svg.name, 'image/svg+xml', options.svg.text));
  }
  await loadRigFiles(page, payloads);
}

async function waitForLoad(page: Page): Promise<void> {
  await expect(page.getByTestId('status-message')).toContainText(/Loaded .*\.rig\.json/);
  expect(await detailsText(page, 'status-rig-file')).not.toBe('—');
}

test('saves a paired rig, reloads it, and reproduces the saved pose', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  expect(await detailsText(page, 'status-source-name')).toBe('ink-gesture.svg');
  expect(await detailsText(page, 'status-source-hash')).toMatch(/^[0-9a-f]{8}…$/);

  const [center] = await meshCenters(page, 1);
  expect(center).toBeDefined();
  if (center === undefined) return;
  await addPinAt(page, center);
  await expect(page.getByTestId('pin-pin-1')).toBeVisible();
  const original = await allPathData(page);
  // Keep the saved pose fold-free (~3.1 units) and let the default solver budget
  // and region tolerance floor converge it, so the reload assertion can expect
  // zero warnings without weakening it. Folding warnings have their own test.
  await showInspectorTab(page, 'document');
  await dragPin(page, 'pin-pin-1', 20, 10, { leadIn: true, steps: 4 });
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), original), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  expect(await detailsText(page, 'status-solve')).not.toBe('—');

  const savedPose = await allPathData(page);
  const vertices = await detailsNumber(page, 'status-vertices');
  const triangles = await detailsNumber(page, 'status-triangles');

  // Embed source lives in the save-options popover and defaults to paired.
  await openSaveOptions(page);
  await expect(page.getByTestId('embed-source')).not.toBeChecked();
  await expect(page.getByTestId('save-options-state')).toHaveText('Paired source');
  await closeSaveOptions(page);
  const saved = await saveRig(page);
  await expect(page.getByTestId('status-message')).toContainText('paired source');

  expect(saved.fileName).toBe('ink-gesture.rig.json');
  const document = saved.document as {
    format: string;
    version: number;
    source: { fileName: string; sha256: string; embeddedSvg: string | null };
    pins: unknown[];
    solver: {
      options: {
        maxIterations: number;
        tolerance: number;
        weights: string;
        influenceRadius: number | string;
        influence: string;
      };
    };
    mesh: {
      vertices: unknown[];
      triangles: unknown[];
      generator: { name: string; version: number; options: { cage?: string } };
    };
  };
  expect(document.format).toBe('big-rig');
  expect(document.version).toBe(2);
  expect(document.source.fileName).toBe('ink-gesture.svg');
  expect(document.source.sha256).toMatch(/^[0-9a-f]{64}$/);
  expect(document.source.embeddedSvg).toBeNull();
  expect(document.pins).toHaveLength(1);
  // A fresh import uses the new defaults: ARAP (the only solver) with the default
  // budget and whole-layer influence. The removed selection keys are not written.
  expect(document.solver.options.maxIterations).toBe(400);
  expect(document.solver.options.tolerance).toBe(1e-4);
  expect(document.solver.options.weights).toBe('uniform');
  expect(document.solver.options.influenceRadius).toBe('auto');
  expect(document.solver.options.influence).toBe('layer');
  expect(Object.keys(document.solver)).toEqual(['options']);
  expect(document.solver).not.toHaveProperty('type');
  expect(document.solver.options).not.toHaveProperty('type');
  expect(document.solver.options).not.toHaveProperty('fallback');
  expect(document.solver.options).not.toHaveProperty('inversionPolicy');
  expect(Object.keys(document.solver.options).sort()).toEqual([
    'influence',
    'influenceRadius',
    'maxIterations',
    'tolerance',
    'weights',
  ]);
  expect(document.mesh.generator.name).toBe('silhouette-cdt');
  expect(document.mesh.generator.version).toBe(2);
  expect(document.mesh.generator.options.cage).toBe('outer');
  expect(document.mesh.vertices).toHaveLength(vertices);
  expect(document.mesh.triangles).toHaveLength(triangles);

  // Saving clears the dirty flag and adds no undo entry.
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');
  await expect(page.getByTestId('undo-button')).toBeEnabled();
  expect(await detailsText(page, 'status-rig-file')).toContain('paired · hash match');

  // An edit after saving makes the document dirty and visibly different.
  await dragPin(page, 'pin-pin-1', -55, 12, { leadIn: true, steps: 4 });
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), savedPose), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');

  await loadSavedRig(page, saved.text, {
    svg: { name: 'ink-gesture.svg', text: readFileSync(INK_GESTURE, 'utf8') },
  });
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-discard').click();
  await waitForLoad(page);

  await expect(page.getByTestId('status-pins')).toHaveText('1');
  expect(await detailsText(page, 'status-selected-pin')).toBe('—');
  await expectWarningsBadgeAbsent(page);
  expect(await detailsNumber(page, 'details-warnings')).toBe(0);
  expect(await detailsText(page, 'status-rig-file')).toContain('paired · hash match');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');
  // The stored mesh is reused verbatim.
  expect(await detailsNumber(page, 'status-vertices')).toBe(vertices);
  expect(await detailsNumber(page, 'status-triangles')).toBe(triangles);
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
  await dragPin(page, 'pin-pin-1', 36, -14, { leadIn: true, steps: 4 });
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), original), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  const savedPose = await allPathData(page);

  await openSaveOptions(page);
  await page.getByTestId('embed-source').check();
  await expect(page.getByTestId('embed-source')).toBeChecked();
  await expect(page.getByTestId('save-options-state')).toHaveText('Embedded source');
  await closeSaveOptions(page);
  const saved = await saveRig(page);
  await expect(page.getByTestId('status-message')).toContainText('embedded source');
  const document = saved.document as {
    source: { embeddedSvg: string | null; sha256: string };
  };
  expect(document.source.embeddedSvg).not.toBeNull();
  expect(document.source.embeddedSvg).toContain('<svg');
  expect(document.source.embeddedSvg).toContain('<path');
  expect(document.source.sha256).toMatch(/^[0-9a-f]{64}$/);

  // The chosen mode survives the save and stays visible in the options.
  await openSaveOptions(page);
  await expect(page.getByTestId('embed-source')).toBeChecked();
  await expect(page.getByTestId('save-options-state')).toHaveText('Embedded source');
  await closeSaveOptions(page);

  await dragPin(page, 'pin-pin-1', 30, 18, { leadIn: true, steps: 4 });
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), savedPose), { timeout: 15_000 })
    .toBeGreaterThan(0.001);

  await loadSavedRig(page, saved.text);
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-discard').click();
  await waitForLoad(page);

  expect(await detailsText(page, 'status-rig-file')).toContain('embedded · hash match');
  expect(await detailsText(page, 'status-source-name')).toBe('ink-gesture.svg');
  await expect(page.getByTestId('error-banner')).toHaveCount(0);
  expect(maxTokenDelta(await allPathData(page), savedPose)).toBeLessThan(1e-9);
  expect(consoleCapture.errors).toEqual([]);
});

test('saves and reloads the ARAP whole-layer influence mode', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  await showInspectorTab(page, 'document');
  const solverAdvanced = page.getByTestId('solver-advanced');
  await solverAdvanced.locator('summary').click();
  const influence = page.getByTestId('inspector-solver-influence');
  // Whole layer is the default and the first option in the select.
  await expect(influence).toHaveValue('layer');
  await expect(influence.locator('option').first()).toHaveText('Whole layer');
  // Whole-layer ARAP is global, so the resolved radius is not the readout.
  expect(await detailsText(page, 'details-solver-influence')).toBe(
    'Whole layer (global)',
  );

  await influence.selectOption('local');
  await expect(influence).toHaveValue('local');
  await expect(page.getByTestId('status-message')).toContainText('Solver ARAP');
  expect(await detailsText(page, 'details-solver-influence')).toBe('12 units (auto)');

  await influence.selectOption('layer');
  await expect(influence).toHaveValue('layer');

  const saved = await saveRig(page);
  const document = saved.document as { solver: { options: { influence?: string } } };
  expect(document.solver.options.influence).toBe('layer');

  await loadSavedRig(page, saved.text, {
    svg: { name: 'ink-gesture.svg', text: readFileSync(INK_GESTURE, 'utf8') },
  });
  await waitForLoad(page);
  expect(await detailsText(page, 'details-solver-influence')).toBe(
    'Whole layer (global)',
  );
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');

  await showInspectorTab(page, 'document');
  if ((await solverAdvanced.getAttribute('open')) === null) {
    await solverAdvanced.locator('summary').click();
  }
  await expect(influence).toHaveValue('layer');
  await influence.selectOption('local');
  await expect(influence).toHaveValue('local');
  expect(await detailsText(page, 'details-solver-influence')).toBe('12 units (auto)');

  expect(consoleCapture.errors).toEqual([]);
});

test('the save caret opens options without downloading and Save Rig still saves once', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const downloads: string[] = [];
  page.on('download', (download) => downloads.push(download.suggestedFilename()));
  const statusBefore = (await page.getByTestId('status-message').textContent()) ?? '';

  const trigger = page.getByTestId('save-options-button');
  await expect(trigger).toHaveAttribute('aria-label', 'Save options');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(trigger).toHaveAttribute('aria-controls', 'save-options-popover');
  await expect(trigger).toBeEnabled();

  // The caret only opens options: opening it must never download.
  const unexpectedDownload = page.waitForEvent('download', { timeout: 1500 }).catch(() => null);
  await trigger.click();
  expect(await unexpectedDownload).toBeNull();
  const popover = page.getByTestId('save-options-popover');
  await expect(popover).toBeVisible();
  await expect(popover).toHaveAttribute('aria-label', 'Save options');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('status-message')).toHaveText(statusBefore);
  expect(downloads).toEqual([]);

  // Save Rig is still the direct action, even with the options open.
  const saved = await saveRig(page);
  expect(saved.fileName).toBe('ink-gesture.rig.json');
  expect(downloads).toEqual(['ink-gesture.rig.json']);
  await expect(page.getByTestId('status-message')).toContainText(
    /^Saved ink-gesture\.rig\.json \(.*, paired source\)\.$/,
  );
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');
  expect(consoleCapture.errors).toEqual([]);
});

test('Escape, outside click, and the caret close save options, restore focus, and never save', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const downloads: string[] = [];
  page.on('download', (download) => downloads.push(download.suggestedFilename()));
  const trigger = page.getByTestId('save-options-button');
  const popover = page.getByTestId('save-options-popover');

  // Escape closes and returns focus to the caret.
  await openSaveOptions(page);
  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();

  // An outside press closes and returns focus to the caret.
  await openSaveOptions(page);
  await page.getByTestId('status-message').click();
  await expect(popover).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();

  // The caret toggles the options closed.
  await openSaveOptions(page);
  await trigger.click();
  await expect(popover).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();

  // Closing options never saved anything.
  expect(downloads).toEqual([]);
  await expect(page.getByTestId('status-message')).toContainText('Imported ink-gesture.svg');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');

  // Options are local UI state only: a fresh page has them closed.
  await page.reload();
  await expect(popover).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await openSaveOptions(page);
  await expect(page.getByTestId('save-options-state')).toHaveText('Paired source');
  await closeSaveOptions(page);
  expect(consoleCapture.errors).toEqual([]);
});

test('toggling embed source in save options never dirties or saves the document', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const paths = await allPathData(page);
  const undoDisabledBefore = await page.getByTestId('undo-button').isDisabled();
  const downloads: string[] = [];
  page.on('download', (download) => downloads.push(download.suggestedFilename()));

  await openSaveOptions(page);
  await expect(page.getByTestId('embed-source')).not.toBeChecked();
  await expect(page.getByTestId('save-options-state')).toHaveText('Paired source');
  await closeSaveOptions(page);

  await setEmbedSource(page, true);
  await expect(page.getByTestId('embed-source')).toBeChecked();
  await setEmbedSource(page, false);
  await expect(page.getByTestId('embed-source')).not.toBeChecked();
  await setEmbedSource(page, true);
  await closeSaveOptions(page);

  // Changing the save mode is not a document edit: no dirty flag, no history,
  // no download, and identical artwork.
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');
  await expect(page.getByTestId('header-dirty')).toHaveText('Clean');
  expect(await page.getByTestId('undo-button').isDisabled()).toBe(undoDisabledBefore);
  expect(await allPathData(page)).toEqual(paths);
  expect(downloads).toEqual([]);
  await expect(page.getByTestId('status-message')).toContainText('Imported ink-gesture.svg');

  // The chosen mode is only consumed by Save Rig.
  const saved = await saveRig(page);
  const document = saved.document as { source: { embeddedSvg: string | null } };
  expect(document.source.embeddedSvg).not.toBeNull();
  await expect(page.getByTestId('status-message')).toContainText('embedded source');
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
  await dragPin(page, 'pin-pin-1', 40, 16, { leadIn: true, steps: 4 });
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
  await dragPin(page, 'pin-pin-1', -30, 8, { leadIn: true, steps: 4 });
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), savedPose), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  const currentPose = await allPathData(page);

  await loadSavedRig(page, saved.text, { svg: { name: 'other.svg', text: OTHER_SVG } });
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
  await showInspectorTab(page, 'document');
  await expect(page.getByTestId('warning-list')).not.toContainText('rig-source-mismatch');
  expect(await detailsAttribute(page, 'status-rig-file', 'data-hash-status')).toBe('match');

  // The document is still dirty, so the prompt appears again; confirm this time.
  await loadSavedRig(page, saved.text, { svg: { name: 'other.svg', text: OTHER_SVG } });
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-discard').click();
  await expect(page.getByTestId('mismatch-dialog')).toBeVisible();
  await page.getByTestId('mismatch-confirm').click();
  await waitForLoad(page);

  expect(await detailsAttribute(page, 'status-rig-file', 'data-hash-status')).toBe('mismatch');
  expect(await detailsText(page, 'status-rig-file')).toContain('mismatch');
  await showInspectorTab(page, 'document');
  await expect(page.getByTestId('warning-list')).toContainText('rig-source-mismatch');
  expect(await detailsText(page, 'status-source-name')).toBe('other.svg');
  // The rig's stored pin position is restored even though the artwork differs.
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await showInspectorTab(page, 'pins');
  await page.getByTestId('pin-pin-1').click();
  const [pinX, pinY] = savedPinPosition ?? [0, 0];
  const format = (value: number): string => Number(value.toFixed(3)).toString();
  await expect(page.getByTestId('inspector-pin-x')).toHaveValue(format(pinX));
  await expect(page.getByTestId('inspector-pin-y')).toHaveValue(format(pinY));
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
  await dragPin(page, 'pin-pin-1', 32, 18, { leadIn: true, steps: 4 });
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), original), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  const currentPose = await allPathData(page);
  const vertices = await detailsNumber(page, 'status-vertices');

  await page.getByTestId('rig-file-input').setInputFiles(
    filePayload('broken.rig.json', 'application/json', INVALID_RIG),
  );
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-discard').click();

  const banner = page.getByTestId('error-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Load failed');
  await expect(page.getByTestId('status-message')).toContainText('Load failed');
  await showInspectorTab(page, 'document');
  await expect(page.getByTestId('warning-list')).toContainText('rig-load-failed');

  // The old document and its unsaved edits are still live.
  expect(maxTokenDelta(await allPathData(page), currentPose)).toBeLessThan(1e-9);
  expect(await detailsNumber(page, 'status-vertices')).toBe(vertices);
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
      JSON.stringify({ format: 'big-rig', version: 3 }),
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
  await loadSavedRig(page, savedRigText, {
    svg: { name: 'ink-gesture.svg', text: readFileSync(INK_GESTURE, 'utf8') },
  });
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-discard').click();
  await waitForLoad(page);
  await expect(page.getByTestId('status-pins')).toHaveText('1');
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'false');

  // Load while dirty: Cancel keeps the loaded document (no silent discard).
  await dragPin(page, 'pin-pin-1', 20, 10, { leadIn: true, steps: 4 });
  await expect(page.getByTestId('status-dirty')).toHaveAttribute('data-dirty', 'true');
  const posedPaths = await allPathData(page);
  await loadSavedRig(page, savedRigText, {
    svg: { name: 'ink-gesture.svg', text: readFileSync(INK_GESTURE, 'utf8') },
  });
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-cancel').click();
  await expect(page.getByTestId('dirty-dialog')).toHaveCount(0);
  expect(maxTokenDelta(await allPathData(page), posedPaths)).toBeLessThan(1e-9);
  expect(await detailsText(page, 'status-rig-file')).toContain('paired · hash match');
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
  await dragPin(page, 'pin-pin-1', 38, 16, { leadIn: true, steps: 4 });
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
  await loadSavedRig(page, saved.text, {
    svg: { name: 'ink-gesture.svg', text: readFileSync(INK_GESTURE, 'utf8') },
  });
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-discard').click();
  await waitForLoad(page);
  await expect(page.getByTestId('undo-button')).toBeDisabled();
  await expect(page.getByTestId('redo-button')).toBeDisabled();
  expect(maxTokenDelta(await allPathData(page), savedPose)).toBeLessThan(1e-9);

  // New edits branch from the loaded document only.
  await dragPin(page, 'pin-pin-1', -24, 10, { leadIn: true, steps: 4 });
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), savedPose), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  const editedPose = await allPathData(page);
  await page.getByTestId('undo-button').click();
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), savedPose), { timeout: 15_000 })
    .toBeLessThan(1e-6);
  expect(await detailsText(page, 'status-rig-file')).toContain('ink-gesture.rig.json');
  await page.getByTestId('redo-button').click();
  await expect
    .poll(async () => maxTokenDelta(await allPathData(page), editedPose), { timeout: 15_000 })
    .toBeLessThan(1e-6);

  expect(consoleCapture.errors).toEqual([]);
});
