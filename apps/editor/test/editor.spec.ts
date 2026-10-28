import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import {
  activeArtworkRoot,
  INK_GESTURE,
  addPinAt,
  captureConsoleErrors,
  closeDetails,
  detailsNumber,
  dragPin,
  expectImported,
  expectWarningsBadgeAbsent,
  fixturePath,
  importFile,
  importFixture,
  openDetails,
  showInspectorTab,
  warningBadgeCount,
} from './editorHelpers';

test('imports ink-gesture.svg through the file input and renders artwork with a mesh', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await page.goto('/?bridge=off');

  await expect(page.getByTestId('artboard-empty')).toContainText('No artwork loaded');
  await expect(page.getByTestId('status-message')).toHaveText(/Ready/);

  await importFile(page, INK_GESTURE);
  await expectImported(page);

  const artwork = activeArtworkRoot(page);
  await expect(artwork).toBeVisible();
  await expect(artwork.locator('path')).toHaveCount(8);
  // The canvas is infinite: there is deliberately no page/background rectangle.
  await expect(page.getByTestId('artboard-page')).toHaveCount(0);

  const vertices = await detailsNumber(page, 'status-vertices');
  const triangles = await detailsNumber(page, 'status-triangles');
  expect(vertices).toBeGreaterThan(0);
  expect(triangles).toBeGreaterThan(0);
  expect(triangles).toBeGreaterThan(vertices);

  await showInspectorTab(page, 'document');
  await expect(page.getByTestId('artwork-path-count')).toHaveText('8');
  // A fresh import uses the core defaults: the outer cage at 3.0-unit density.
  await expect(page.getByTestId('mesh-cage')).toHaveText('Outer silhouette');
  await expect(page.getByTestId('mesh-dilation')).toHaveText('0.5 units');
  await expect(page.getByTestId('mesh-density')).toHaveText('3.0 units');
  await expectWarningsBadgeAbsent(page);
  expect(await detailsNumber(page, 'details-warnings')).toBe(0);
  await expect(page.getByTestId('import-timing')).toHaveCount(0);
  await expect(page.getByText('History covers pin add/delete')).toHaveCount(0);

  // The mesh must follow the drawing itself, not a page rectangle: at the
  // defaults it is the dilated ink silhouette. Compare the mesh screen box to
  // the union of the mounted path boxes as a coarse shape-following check.
  const inkBox = await page.evaluate(() => {
    const paths = Array.from(
      document.querySelectorAll('[data-testid^="artwork-root-"][data-active="true"] path'),
    );
    let left = Number.POSITIVE_INFINITY;
    let top = Number.POSITIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    for (const path of paths) {
      const rect = path.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      left = Math.min(left, rect.left);
      top = Math.min(top, rect.top);
      right = Math.max(right, rect.right);
      bottom = Math.max(bottom, rect.bottom);
    }
    if (!Number.isFinite(left)) return null;
    return { width: right - left, height: bottom - top };
  });
  const meshBox = await page.getByTestId('mesh-wireframe').boundingBox();
  expect(inkBox).not.toBeNull();
  expect(meshBox).not.toBeNull();
  if (inkBox !== null && meshBox !== null) {
    // The dilated silhouette covers the ink and stays close to it.
    expect(meshBox.width).toBeGreaterThan(inkBox.width * 0.9);
    expect(meshBox.height).toBeGreaterThan(inkBox.height * 0.9);
    expect(meshBox.width).toBeLessThanOrEqual(inkBox.width + 12);
    expect(meshBox.height).toBeLessThanOrEqual(inkBox.height + 12);
  }

  await page.screenshot({ path: 'test-results/task-07-ink-gesture.png', fullPage: true });
  expect(consoleCapture.errors).toEqual([]);
});

test('deformed artwork is not clipped to the original source viewport', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);

  const artwork = activeArtworkRoot(page);
  await expect(artwork).toHaveAttribute('overflow', 'visible');
  const originalRootBox = await artwork.boundingBox();
  expect(originalRootBox).not.toBeNull();
  if (originalRootBox === null) return;
  expect(
    await artwork.evaluate((element) => getComputedStyle(element).overflow),
  ).toBe('visible');

  // Add a pin at the rightmost point of the drawing, then pull it outward so the
  // warp leaves the source viewBox. The geometry must extend past the nested SVG
  // viewport instead of being clipped at the old page edge.
  const rightPoint = await artwork.locator('path').evaluateAll((elements) => {
    let best = { x: Number.NEGATIVE_INFINITY, y: 0 };
    for (const element of elements) {
      const path = element as SVGPathElement;
      const matrix = path.getScreenCTM();
      if (matrix === null) continue;
      const length = path.getTotalLength();
      if (!Number.isFinite(length) || length <= 0) continue;
      for (let sample = 0; sample <= 200; sample += 1) {
        const point = path.getPointAtLength((length * sample) / 200);
        const screen = point.matrixTransform(matrix);
        if (screen.x > best.x) best = { x: screen.x, y: screen.y };
      }
    }
    return best;
  });
  expect(Number.isFinite(rightPoint.x)).toBe(true);
  await addPinAt(page, rightPoint, { expectPin: 'pin-pin-1' });
  await dragPin(page, 'pin-pin-1', 220, 0);

  // `getBoundingClientRect()` is itself clipped to the nested SVG viewport, so
  // combine the unclipped `getBBox()` with the screen CTM to measure geometry.
  const pathRight = await artwork.locator('path').evaluateAll((elements) =>
    elements.reduce((right, element) => {
      const path = element as SVGPathElement;
      const matrix = path.getScreenCTM();
      if (matrix === null) return right;
      const box = path.getBBox();
      const corners = [
        [box.x, box.y],
        [box.x + box.width, box.y],
        [box.x, box.y + box.height],
        [box.x + box.width, box.y + box.height],
      ] as const;
      for (const [x, y] of corners) {
        const screen = new DOMPoint(x, y).matrixTransform(matrix);
        right = Math.max(right, screen.x);
      }
      return right;
    }, Number.NEGATIVE_INFINITY),
  );
  expect(pathRight).toBeGreaterThan(originalRootBox.x + originalRootBox.width + 1);

  expect(consoleCapture.errors).toEqual([]);
});

test('a successful import selects the Pins tab even when Document was active', async ({
  page,
}) => {
  await importFixture(page);
  await showInspectorTab(page, 'document');

  await importFile(page, INK_GESTURE);
  await expect(page.getByTestId('dirty-dialog')).toBeVisible();
  await page.getByTestId('dirty-discard').click();
  await expectImported(page);

  await expect(page.getByTestId('pins-tab')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('pins-panel')).toBeVisible();
  await expect(page.getByTestId('document-panel')).toBeHidden();
});

test('empty state offers working Add first layer and Load Project actions plus a drop hint', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await page.goto('/?bridge=off');

  const empty = page.getByTestId('artboard-empty');
  await expect(empty).toContainText('No artwork loaded');
  await expect(empty).toContainText('or drop an .svg file anywhere');
  await expect(page.getByTestId('empty-open-svg')).toHaveText('Add first layer…');
  await expect(page.getByTestId('empty-load-rig')).toHaveText('Load Project…');

  // Load Rig opens the existing (multiple) rig input.
  const rigChooserPromise = page.waitForEvent('filechooser');
  await page.getByTestId('empty-load-rig').click();
  const rigChooser = await rigChooserPromise;
  expect(await rigChooser.element().getAttribute('data-testid')).toBe('rig-file-input');
  expect(rigChooser.isMultiple()).toBe(false);
  await rigChooser.setFiles([]);

  // Open SVG opens the existing SVG input and imports normally.
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByTestId('empty-open-svg').click();
  const chooser = await chooserPromise;
  expect(await chooser.element().getAttribute('data-testid')).toBe('file-input');
  await chooser.setFiles(INK_GESTURE);
  await expectImported(page);
  await expect(page.getByTestId('artboard-empty')).toHaveCount(0);

  expect(consoleCapture.errors).toEqual([]);
});

test('import shows the loading state and disables file commands until meshing completes', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await page.goto('/?bridge=off');

  interface LoadingSnapshot {
    canvasMessage: string;
    canvasRole: string | null;
    statusMessage: string;
    statusBusy: boolean;
    importDisabled: boolean;
    loadDisabled: boolean;
  }

  await page.evaluate(() => {
    const loadingWindow = window as Window & { __loadingSnapshot?: Promise<LoadingSnapshot> };
    loadingWindow.__loadingSnapshot = new Promise((resolve) => {
      const capture = (): void => {
        const loading = document.querySelector('[data-testid="import-loading"]');
        if (
          loading === null ||
          document.querySelector('[data-testid="status-busy"]') === null
        ) {
          return;
        }
        observer.disconnect();
        const control = (id: string): HTMLButtonElement | null =>
          document.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
        resolve({
          canvasMessage: loading.textContent ?? '',
          canvasRole: loading.getAttribute('role'),
          statusMessage:
            document.querySelector('[data-testid="status-message"]')?.textContent ?? '',
          statusBusy: document.querySelector('[data-testid="status-busy"]') !== null,
          importDisabled: control('import-button')?.disabled ?? false,
          loadDisabled: control('load-rig')?.disabled ?? false,
        });
      };
      const observer = new MutationObserver(capture);
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-busy'],
      });
      capture();
    });
  });

  await page.getByTestId('file-input').setInputFiles(INK_GESTURE);
  const observed = await page.evaluate(() =>
    (window as Window & { __loadingSnapshot?: Promise<LoadingSnapshot> }).__loadingSnapshot,
  );
  expect(observed).toBeDefined();
  if (observed === undefined) return;

  expect(observed.canvasMessage).toContain('Importing and meshing');
  expect(observed.canvasRole).toBe('status');
  expect(observed.statusMessage).toContain('Importing ink-gesture.svg');
  expect(observed.statusBusy).toBe(true);
  expect(observed.importDisabled).toBe(true);
  expect(observed.loadDisabled).toBe(true);

  await expectImported(page);
  await expect(page.getByTestId('status-busy')).toHaveCount(0);
  await expect(page.getByTestId('import-button')).toBeEnabled();
  await expect(page.getByTestId('load-rig')).toBeEnabled();

  expect(consoleCapture.errors).toEqual([]);
});

test('mesh rebuild shows a busy status and disables document controls until it finishes', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await importFixture(page);
  await showInspectorTab(page, 'document');

  interface BusySnapshot {
    statusMessage: string;
    inspectorBusy: string | null;
    inspectorNotice: string;
    importDisabled: boolean;
    loadDisabled: boolean;
    saveDisabled: boolean;
    exportDisabled: boolean;
    densityDisabled: boolean;
  }

  await page.getByTestId('inspector-mesh-density').fill('1.6');
  // Install the witness before Enter starts the synchronous mesh rebuild, then
  // read it back after the key press so a one-frame busy state cannot be missed.
  await page.evaluate(() => {
    const busyWindow = window as Window & { __busySnapshot?: Promise<BusySnapshot> };
    busyWindow.__busySnapshot = new Promise((resolve) => {
      const capture = (): void => {
        if (document.querySelector('[data-testid="status-busy"]') === null) return;
        observer.disconnect();
        const control = (id: string): HTMLButtonElement | null =>
          document.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
        resolve({
          statusMessage:
            document.querySelector('[data-testid="status-message"]')?.textContent ?? '',
          inspectorBusy:
            document.querySelector('.panel--inspector')?.getAttribute('aria-busy') ?? null,
          inspectorNotice:
            document.querySelector('[data-testid="inspector-busy"]')?.textContent ?? '',
          importDisabled: control('import-button')?.disabled ?? false,
          loadDisabled: control('load-rig')?.disabled ?? false,
          saveDisabled: control('save-rig')?.disabled ?? false,
          exportDisabled: control('export-svg')?.disabled ?? false,
          densityDisabled: control('inspector-mesh-density')?.disabled ?? false,
        });
      };
      const observer = new MutationObserver(capture);
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-busy'],
      });
      capture();
    });
  });

  await page.keyboard.press('Enter');
  const observed = await page.evaluate(() =>
    (window as Window & { __busySnapshot?: Promise<BusySnapshot> }).__busySnapshot,
  );
  expect(observed).toBeDefined();
  if (observed === undefined) return;

  expect(observed.statusMessage).toContain('Rebuilding mesh');
  expect(observed.inspectorBusy).toBe('true');
  expect(observed.inspectorNotice).toContain('Rebuilding mesh');
  expect(observed.importDisabled).toBe(true);
  expect(observed.loadDisabled).toBe(true);
  expect(observed.saveDisabled).toBe(true);
  expect(observed.exportDisabled).toBe(true);
  expect(observed.densityDisabled).toBe(true);

  await expect(page.getByTestId('status-busy')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId('inspector-busy')).toHaveCount(0);
  await expect(page.getByTestId('mesh-density')).toHaveText('1.6 units');
  await expect(page.getByTestId('import-button')).toBeEnabled();
  await expect(page.getByTestId('load-rig')).toBeEnabled();
  await expect(page.getByTestId('save-rig')).toBeEnabled();
  await expect(page.getByTestId('export-svg')).toBeEnabled();
  await expect(page.getByTestId('inspector-mesh-density')).toBeEnabled();

  expect(consoleCapture.errors).toEqual([]);
});

test('canvas toolbar mesh button and M shortcut hide and show the wireframe without dirtying', async ({
  page,
}) => {
  await page.goto('/?bridge=off');
  await importFile(page, INK_GESTURE);
  await expectImported(page);

  const overlay = page.getByTestId('mesh-overlay');
  const button = page.getByTestId('mesh-visibility');
  const dirty = page.getByTestId('status-dirty');

  await expect(button).toHaveAccessibleName('Mesh overlay');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(overlay).toBeVisible();
  await expect(dirty).toHaveAttribute('data-dirty', 'true');

  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(overlay).toHaveCount(0);
  await expect(dirty).toHaveAttribute('data-dirty', 'true');

  // The rest of the floating toolbar keeps working while the mesh is hidden.
  await expect(button).toBeEnabled();
  await expect(page.getByTestId('fit-view')).toBeEnabled();
  await page.getByTestId('zoom-100').click();
  await expect(page.getByTestId('status-zoom')).toHaveText('100%');

  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(overlay).toBeVisible();
  await expect(dirty).toHaveAttribute('data-dirty', 'true');

  // Click the artboard canvas (not a form control) before using the shortcut.
  await page.getByTestId('artboard-surface').click({ position: { x: 8, y: 8 } });
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await page.keyboard.press('m');
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(overlay).toHaveCount(0);
  await page.keyboard.press('m');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(overlay).toBeVisible();
  await expect(dirty).toHaveAttribute('data-dirty', 'true');
});

test('advanced mesh and solver disclosures start collapsed and open on demand', async ({
  page,
}) => {
  await page.goto('/?bridge=off');
  await importFile(page, INK_GESTURE);
  await expectImported(page);
  await showInspectorTab(page, 'document');

  const meshAdvanced = page.getByTestId('mesh-advanced');
  const solverAdvanced = page.getByTestId('solver-advanced');
  await expect(meshAdvanced).not.toHaveAttribute('open', '');
  await expect(solverAdvanced).not.toHaveAttribute('open', '');
  await expect(page.getByTestId('inspector-mesh-simplify')).toBeHidden();
  await expect(page.getByTestId('inspector-solver-influence')).toBeHidden();

  await meshAdvanced.locator('summary').click();
  await expect(meshAdvanced).toHaveAttribute('open', '');
  await expect(page.getByTestId('inspector-mesh-simplify')).toBeVisible();
  await expect(page.getByTestId('inspector-mesh-raster')).toBeVisible();

  await solverAdvanced.locator('summary').click();
  await expect(solverAdvanced).toHaveAttribute('open', '');
  await expect(page.getByTestId('inspector-solver-influence')).toBeVisible();
  await expect(page.getByTestId('inspector-solver-iterations')).toBeVisible();
});

test('scroll pan, pinch zoom, and fit-to-view keep viewBox coordinates authoritative', async ({ page }) => {
  const consoleCapture = captureConsoleErrors(page);
  await page.goto('/?bridge=off');
  await importFile(page, INK_GESTURE);
  await expectImported(page);

  const statusZoom = page.getByTestId('status-zoom');
  const initialZoom = await statusZoom.textContent();
  const surface = page.getByTestId('artboard-surface');
  const artwork = activeArtworkRoot(page);

  // A plain two-finger scroll pans instead of zooming: a downward wheel delta
  // moves the artwork up, following the fingers.
  await surface.hover({ position: { x: 320, y: 260 } });
  const beforeScrollY = await artwork.boundingBox();
  expect(beforeScrollY).not.toBeNull();
  await page.mouse.wheel(0, 120);
  if (beforeScrollY !== null) {
    await expect
      .poll(async () => {
        const box = await artwork.boundingBox();
        return box === null ? Number.POSITIVE_INFINITY : box.y;
      })
      .toBeLessThan(beforeScrollY.y - 20);
  }
  await expect(statusZoom).toHaveText(initialZoom ?? '');

  // Horizontal wheel delta pans too, with no zoom change.
  const beforeScrollX = await artwork.boundingBox();
  expect(beforeScrollX).not.toBeNull();
  await page.mouse.wheel(120, 0);
  if (beforeScrollX !== null) {
    await expect
      .poll(async () => {
        const box = await artwork.boundingBox();
        return box === null ? Number.POSITIVE_INFINITY : box.x;
      })
      .toBeLessThan(beforeScrollX.x - 20);
  }
  await expect(statusZoom).toHaveText(initialZoom ?? '');

  // Ctrl/Cmd+wheel is the zoom gesture (browsers report trackpad pinch as
  // ctrl+wheel). Zoom around the pointer changes the reported zoom level.
  await surface.hover({ position: { x: 320, y: 260 } });
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -420);
  await page.keyboard.up('Control');
  await expect.poll(async () => statusZoom.textContent()).not.toBe(initialZoom);

  await page.getByTestId('zoom-100').click();
  await expect(statusZoom).toHaveText('100%');

  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  await expect
    .poll(async () => statusZoom.textContent())
    .toBe(initialZoom);

  // Panning is a gesture: hold Space and drag, with no pan tool. The Fit button
  // above left focus on a toolbar control; with the pointer over the artboard,
  // Space must still pan rather than re-activate that button.
  const beforePan = await artwork.boundingBox();
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BUTTON');
  const surfaceBox = await surface.boundingBox();
  expect(surfaceBox).not.toBeNull();
  if (surfaceBox !== null) {
    const startX = surfaceBox.x + surfaceBox.width / 2;
    const startY = surfaceBox.y + surfaceBox.height / 2;
    await page.mouse.move(startX, startY);
    await page.keyboard.down('Space');
    await page.mouse.down();
    await page.mouse.move(startX + 90, startY + 45, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Space');
  }

  const afterPan = await artwork.boundingBox();
  expect(beforePan).not.toBeNull();
  expect(afterPan).not.toBeNull();
  if (beforePan !== null && afterPan !== null) {
    expect(Math.abs(afterPan.x - beforePan.x)).toBeGreaterThan(20);
    expect(Math.abs(afterPan.y - beforePan.y)).toBeGreaterThan(10);
  }

  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  if (beforePan !== null) {
    await expect
      .poll(async () => {
        const box = await artwork.boundingBox();
        return box === null ? Number.POSITIVE_INFINITY : Math.abs(box.x - beforePan.x);
      })
      .toBeLessThan(1);
    await expect
      .poll(async () => {
        const box = await artwork.boundingBox();
        return box === null ? Number.POSITIVE_INFINITY : Math.abs(box.y - beforePan.y);
      })
      .toBeLessThan(1);
  }

  // Right-drag pans too; the artboard context menu stays suppressed.
  const beforeRightPan = await artwork.boundingBox();
  expect(beforeRightPan).not.toBeNull();
  if (surfaceBox !== null) {
    const startX = surfaceBox.x + surfaceBox.width / 2;
    const startY = surfaceBox.y + surfaceBox.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(startX - 70, startY - 40, { steps: 5 });
    await page.mouse.up({ button: 'right' });
  }
  const afterRightPan = await artwork.boundingBox();
  expect(afterRightPan).not.toBeNull();
  if (beforeRightPan !== null && afterRightPan !== null) {
    expect(Math.abs(afterRightPan.x - beforeRightPan.x)).toBeGreaterThan(20);
    expect(Math.abs(afterRightPan.y - beforeRightPan.y)).toBeGreaterThan(10);
  }

  // The context menu is cancelled on the artboard so right-drag panning is
  // never interrupted.
  const contextMenuSuppressed = await surface.evaluate((element) => {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(contextMenuSuppressed).toBe(true);

  // Middle-drag pans as well.
  const beforeMiddlePan = await artwork.boundingBox();
  expect(beforeMiddlePan).not.toBeNull();
  if (surfaceBox !== null) {
    const startX = surfaceBox.x + surfaceBox.width / 2;
    const startY = surfaceBox.y + surfaceBox.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(startX + 60, startY + 30, { steps: 5 });
    await page.mouse.up({ button: 'middle' });
  }
  const afterMiddlePan = await artwork.boundingBox();
  expect(afterMiddlePan).not.toBeNull();
  if (beforeMiddlePan !== null && afterMiddlePan !== null) {
    expect(Math.abs(afterMiddlePan.x - beforeMiddlePan.x)).toBeGreaterThan(15);
    expect(Math.abs(afterMiddlePan.y - beforeMiddlePan.y)).toBeGreaterThan(8);
  }

  expect(consoleCapture.errors).toEqual([]);
});

test('the canvas is infinite: no page rectangle and panning has no boundary', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await page.goto('/?bridge=off');
  await importFile(page, INK_GESTURE);
  await expectImported(page);

  // The page rectangle used to bound the drawing; it is deliberately gone.
  await expect(page.getByTestId('artboard-page')).toHaveCount(0);

  const surface = page.getByTestId('artboard-surface');
  const surfaceBox = await surface.boundingBox();
  expect(surfaceBox).not.toBeNull();
  if (surfaceBox === null) return;

  const before = await activeArtworkRoot(page).boundingBox();
  expect(before).not.toBeNull();

  // Pan past the fitted artwork bounds: nothing clips it to a page region.
  // Click the artboard first so no focused control consumes Space.
  await surface.click({ position: { x: 24, y: 24 } });
  const startX = surfaceBox.x + surfaceBox.width / 2;
  const startY = surfaceBox.y + surfaceBox.height / 2;
  await page.keyboard.down('Space');
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 320, startY + 180, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Space');

  const after = await activeArtworkRoot(page).boundingBox();
  expect(after).not.toBeNull();
  if (before !== null && after !== null) {
    expect(after.x - before.x).toBeGreaterThan(200);
    expect(after.y - before.y).toBeGreaterThan(100);
  }
  await expect(page.getByTestId('artboard-page')).toHaveCount(0);
  await expect(activeArtworkRoot(page)).toBeVisible();
  expect(consoleCapture.errors).toEqual([]);
});

test('unsupported content imports with inspectable, dismissible warnings', async ({ page }) => {
  await page.goto('/?bridge=off');
  await importFile(page, fixturePath('unsupported-content.svg'));
  await expectImported(page);

  await showInspectorTab(page, 'document');
  const warnings = page.getByTestId('warning-list');
  await expect(warnings).toContainText('Unsupported SVG <text> content');
  await expect(warnings).toContainText('filter');
  await expect(warnings).toHaveAttribute('tabindex', '-1');
  await expect(warnings).not.toBeFocused();
  await expect(page.getByTestId('status-warnings')).toHaveText(/^Warnings: [1-9]\d*$/);

  const warningCount = await warningBadgeCount(page);
  expect(await detailsNumber(page, 'details-warnings')).toBe(warningCount);
  await page.getByRole('button', { name: /Dismiss warning: Unsupported SVG <text>/ }).click();
  await expect(warnings).not.toContainText('Unsupported SVG <text> content');
  await expect(page.getByTestId('status-warnings')).toHaveText(
    `Warnings: ${warningCount - 1}`,
  );

  // Warnings are non-blocking: the artwork and mesh remain usable.
  await expect(activeArtworkRoot(page)).toBeVisible();
  await expect(page.getByTestId('mesh-overlay')).toBeVisible();
});

test('missing viewBox derives a recorded working space without mutating the source', async ({
  page,
}) => {
  await page.goto('/?bridge=off');
  await importFile(page, fixturePath('missing-viewbox.svg'));
  await expectImported(page);

  await showInspectorTab(page, 'document');
  await expect(page.getByTestId('viewbox-decision')).toHaveText(
    'Derived from numeric width/height (source unchanged)',
  );
  await expect(page.getByTestId('viewbox-decision-note')).toContainText(
    'source SVG was not modified',
  );
  await expect(page.getByTestId('warning-list')).toContainText('derived-viewbox');
  await expect(activeArtworkRoot(page)).toHaveAttribute(
    'viewBox',
    '0 0 40 30',
  );

  await page.goto('/?bridge=off');
  await importFile(page, fixturePath('missing-viewbox-path-bounds.svg'));
  await expectImported(page);
  await showInspectorTab(page, 'document');
  await expect(page.getByTestId('viewbox-decision')).toHaveText(
    'Derived from filled path bounds (source unchanged)',
  );
  await expect(page.getByTestId('viewbox-decision-note')).toContainText('1% padding');
});

test('malformed SVG fails gracefully and the editor can recover', async ({ page }) => {
  await page.goto('/?bridge=off');
  await importFile(page, fixturePath('malformed.svg'));

  const errorPanel = page.getByTestId('import-error');
  await expect(errorPanel).toBeVisible();
  await expect(errorPanel).toContainText('Import failed');
  await expect(errorPanel).toContainText(/Invalid SVG XML|well-formed|Invalid/i);
  await expect(page.getByTestId('status-message')).toHaveText('Import failed');
  await expect(page.getByTestId('error-banner')).toBeVisible();
  await expect(page.getByTestId('error-banner')).toContainText(/Invalid SVG XML|well-formed|Invalid/i);
  await expect(activeArtworkRoot(page)).toHaveCount(0);

  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByTestId('error-open-svg').click();
  const chooser = await chooserPromise;
  await chooser.setFiles(INK_GESTURE);
  await expectImported(page);
  await expect(page.getByTestId('status-message')).toHaveText(/Imported ink-gesture\./);
});

test('unsafe SVG is sanitized without executing scripts or loading external URLs', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  const externalRequests: string[] = [];
  let dialogSeen = false;

  page.on('request', (request) => {
    if (/example\.invalid|tracker\.png/.test(request.url())) externalRequests.push(request.url());
  });
  await page.route('https://example.invalid/**', async (route) => {
    externalRequests.push(route.request().url());
    await route.abort();
  });
  page.on('dialog', async (dialog) => {
    dialogSeen = true;
    await dialog.dismiss();
  });

  await page.goto('/?bridge=off');
  await importFile(page, fixturePath('unsafe.svg'));
  await expectImported(page);

  await showInspectorTab(page, 'document');
  const warnings = page.getByTestId('warning-list');
  await expect(warnings).toContainText('Removed <script>');
  await expect(warnings).toContainText('external reference');
  await expect(warnings).toContainText('Removed event-handler');

  const pwned = await page.evaluate(
    () => (window as unknown as { __bigRigPwned?: boolean }).__bigRigPwned,
  );
  expect(pwned).toBeUndefined();
  expect(dialogSeen).toBe(false);
  expect(externalRequests).toEqual([]);
  await expect(activeArtworkRoot(page).locator('script')).toHaveCount(0);
  await expect(activeArtworkRoot(page).locator('image[href]')).toHaveCount(0);
  await expect(activeArtworkRoot(page).locator('[onload]')).toHaveCount(0);
  expect(consoleCapture.errors).toEqual([]);
});

test('window-wide drag and drop imports an SVG', async ({ page }) => {
  await page.goto('/?bridge=off');
  const source = readFileSync(INK_GESTURE, 'utf8');

  const dataTransfer = await page.evaluateHandle((text) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([text], 'ink-gesture.svg', { type: 'image/svg+xml' }));
    return transfer;
  }, source);

  await page.dispatchEvent('body', 'drop', { dataTransfer });
  await expectImported(page);
  await expect(page.getByTestId('artwork-file-name')).toHaveText('ink-gesture.svg');
  await dataTransfer.dispose();
});

test('document-first shell keeps commands disabled until a document is loaded', async ({
  page,
}) => {
  const consoleCapture = captureConsoleErrors(page);
  await page.goto('/?bridge=off');

  await expect(page.getByTestId('header-document-name')).toHaveText('Untitled project');
  await expect(page.getByTestId('header-dirty')).toHaveText('Clean');
  await openDetails(page);
  await expect(page.getByTestId('core-version')).toHaveText(/^core \d+\.\d+\.\d+$/);
  await expect(page.getByTestId('details-warnings')).toHaveText('0');
  await closeDetails(page);
  await expect(page.locator('.title-bar')).toHaveCount(0);
  await expect(page.locator('.toolbar')).toHaveCount(0);
  await expect(page.getByRole('main', { name: 'Artboard' })).toBeVisible();
  await expect(page.getByTestId('help-button')).toBeEnabled();
  await expect(page.getByTestId('import-button')).toBeEnabled();

  // Saving needs a document; loading is available from an empty editor.
  await expect(page.getByRole('button', { name: 'Save Project' })).toBeDisabled();
  await expect(page.getByTestId('load-rig')).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Export SVG' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled();
  await expect(page.getByTestId('reset-pose')).toBeDisabled();
  await expect(page.getByTestId('fit-view')).toBeDisabled();
  await expect(page.getByTestId('zoom-100')).toBeDisabled();

  await importFile(page, INK_GESTURE);
  await expectImported(page);
  await expect(page.getByTestId('header-document-name')).toHaveText('ink-gesture.rig.json');
  await expect(page.getByTestId('reset-pose')).toBeEnabled();
  await expect(page.getByTestId('fit-view')).toBeEnabled();
  await expect(page.getByTestId('zoom-100')).toBeEnabled();
  await expect(page.getByTestId('export-svg')).toBeEnabled();
  await expect(page.getByTestId('save-rig')).toBeEnabled();
  const meshButton = page.getByTestId('mesh-visibility');
  await expect(meshButton).toHaveAttribute('aria-pressed', 'true');
  await meshButton.click();
  await expect(meshButton).toHaveAttribute('aria-pressed', 'false');
  await meshButton.click();
  await expect(meshButton).toHaveAttribute('aria-pressed', 'true');
  await showInspectorTab(page, 'pins');
  await expect(page.getByTestId('pins-panel')).toBeVisible();

  expect(consoleCapture.errors).toEqual([]);
});
