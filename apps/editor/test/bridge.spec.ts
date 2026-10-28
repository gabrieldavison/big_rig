import { expect, test, type Page } from '@playwright/test';

import {
  BRIDGE_TEST_URL,
  INK_GESTURE_RIG,
  allPathData,
  expectBridgeConnected,
  expectHiddenUi,
  expectImported,
  expectVisibleUi,
  loadProjectFile,
  openEditor,
} from './editorHelpers';

interface RemotePin {
  name: string;
  rest: { x: number; y: number };
  position: { x: number; y: number };
  fixed: boolean;
}

interface RemoteLayer {
  id: string;
  name: string;
  pins: RemotePin[];
  groups: { name: string; pins: string[] }[];
}

interface RemoteSnapshot {
  project: { fileName: string | null; dirty: boolean };
  activeLayer: string | null;
  layers: RemoteLayer[];
}

async function bridgeJson(
  path: string,
  init?: RequestInit,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`${BRIDGE_TEST_URL}${path}`, init);
  const text = await response.text();
  return {
    status: response.status,
    body: text === '' ? {} : (JSON.parse(text) as Record<string, unknown>),
  };
}

async function state(): Promise<RemoteSnapshot> {
  const response = await bridgeJson('/state');
  expect(response.status).toBe(200);
  return response.body as unknown as RemoteSnapshot;
}

async function command(
  commands: Record<string, unknown>[],
  wait = true,
): Promise<{ status: number; body: Record<string, unknown> }> {
  return bridgeJson('/commands', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ wait, commands }),
  });
}

function layerOf(snapshot: RemoteSnapshot): RemoteLayer {
  const layer = snapshot.layers.find((entry) => entry.name === 'ink-gesture');
  if (layer === undefined) throw new Error('Expected the ink-gesture layer');
  return layer;
}

function pinOf(layer: RemoteLayer, name: string): RemotePin {
  const pin = layer.pins.find((entry) => entry.name === name);
  if (pin === undefined) throw new Error(`Expected pin ${name}`);
  return pin;
}

function movedOf(body: Record<string, unknown>): Record<string, unknown> {
  const results = body['results'] as { moved?: Record<string, unknown>[] }[];
  return results?.[0]?.moved?.[0] ?? {};
}

async function domPinPosition(page: Page, id: string): Promise<{ x: number; y: number }> {
  const transform = await page.getByTestId(`pin-${id}`).getAttribute('transform');
  const values = (transform ?? '').match(/-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi);
  const tokens = (values ?? []).map(Number);
  return { x: tokens[0] ?? Number.NaN, y: tokens[1] ?? Number.NaN };
}

test('bridge moves pins without touching history or dirty state', async ({ page }) => {
  await openEditor(page);
  await loadProjectFile(page, INK_GESTURE_RIG);
  await expectImported(page);
  await expectBridgeConnected(page);

  await expect
    .poll(async () => (await state()).project.fileName)
    .toBe('ink-gesture.rig.json');
  const initial = await state();
  const initialLayer = layerOf(initial);
  expect(initial.project.dirty).toBe(false);
  expect(initialLayer.id).toBe('layer-1');
  expect(initialLayer.pins.map((pin) => pin.name)).toEqual([
    'Torso',
    'Chest',
    'Right Hand',
    'Left Hand',
    'Left Leg',
    'Right Foot',
  ]);
  expect(initialLayer.groups.map((group) => group.name)).toEqual(['Hands', 'Lower Body']);

  const dirtyBefore = (await page.getByTestId('header-dirty').textContent()) ?? '';
  await expect(page.getByTestId('undo-button')).toBeDisabled();
  const rightHand = pinOf(initialLayer, 'Right Hand');
  const beforeTransform = await domPinPosition(page, 'pin-3');

  const translated = await command([
    {
      op: 'translate',
      layer: 'ink-gesture',
      pins: ['Right Hand'],
      by: { dx: 4, dy: -2 },
    },
  ]);
  expect(translated.status).toBe(200);
  expect(translated.body['ok']).toBe(true);
  const moved = movedOf(translated.body);
  expect(moved).toMatchObject({
    pin: 'Right Hand',
    x: rightHand.position.x + 4,
    y: rightHand.position.y - 2,
  });

  await expect
    .poll(async () => {
      const pin = pinOf(layerOf(await state()), 'Right Hand');
      return { x: pin.position.x, y: pin.position.y };
    })
    .toEqual({
      x: rightHand.position.x + 4,
      y: rightHand.position.y - 2,
    });
  await expect
    .poll(async () => {
      const position = await domPinPosition(page, 'pin-3');
      return {
        x: Number(position.x.toFixed(6)),
        y: Number(position.y.toFixed(6)),
      };
    })
    .toEqual({
      x: Number((beforeTransform.x + 4).toFixed(6)),
      y: Number((beforeTransform.y - 2).toFixed(6)),
    });

  expect(await page.getByTestId('header-dirty').textContent()).toBe(dirtyBefore);
  await expect(page.getByTestId('undo-button')).toBeDisabled();

  const torsoBefore = pinOf(layerOf(await state()), 'Torso');
  const fixed = await command([
    {
      op: 'translate',
      layer: 'ink-gesture',
      pins: ['Torso'],
      by: { dx: 3, dy: 3 },
    },
  ]);
  const fixedResult = (fixed.body['results'] as Record<string, unknown>[])[0]!;
  expect(fixedResult['skipped']).toEqual([{ pin: 'Torso', reason: 'fixed' }]);
  await expect
    .poll(async () => pinOf(layerOf(await state()), 'Torso').position)
    .toEqual(torsoBefore.position);

  const missing = await command([
    { op: 'translate', layer: 'missing', pins: ['Right Hand'], by: { dx: 1, dy: 0 } },
  ]);
  const missingResult = (missing.body['results'] as Record<string, unknown>[])[0]!;
  expect(missingResult['error']).toMatchObject({ code: 'unknown-layer' });

  const beforeWaitFalse = pinOf(layerOf(await state()), 'Right Hand').position;
  const asyncResponse = await command(
    [
      {
        op: 'translate',
        layer: 'ink-gesture',
        pins: ['Right Hand'],
        by: { dx: 1, dy: 0 },
      },
    ],
    false,
  );
  expect(asyncResponse.status).toBe(202);
  expect(asyncResponse.body['ok']).toBe(true);
  await expect
    .poll(async () => pinOf(layerOf(await state()), 'Right Hand').position)
    .toEqual({ x: beforeWaitFalse.x + 1, y: beforeWaitFalse.y });

  const rest = pinOf(layerOf(await state()), 'Right Hand').rest;
  const offset = { dx: 5, dy: 5 };
  const firstOffset = await command([
    { op: 'setOffset', layer: 'ink-gesture', pins: ['Right Hand'], offset },
  ]);
  const secondOffset = await command([
    { op: 'setOffset', layer: 'ink-gesture', pins: ['Right Hand'], offset },
  ]);
  expect(movedOf(firstOffset.body)).toMatchObject({
    x: rest.x + offset.dx,
    y: rest.y + offset.dy,
  });
  expect(movedOf(secondOffset.body)).toMatchObject({
    x: rest.x + offset.dx,
    y: rest.y + offset.dy,
  });

  const pathsBeforeHidden = await allPathData(page);
  await page.keyboard.press('h');
  await expectHiddenUi(page);
  const hiddenMove = await command([
    {
      op: 'translate',
      layer: 'ink-gesture',
      pins: ['Right Hand'],
      by: { dx: 2, dy: 2 },
    },
  ]);
  expect(hiddenMove.body['ok']).toBe(true);
  await expect
    .poll(async () => (await allPathData(page)).some((d, index) => d !== pathsBeforeHidden[index]))
    .toBe(true);
  await expectHiddenUi(page);
  await page.keyboard.press('h');
  await expectVisibleUi(page);
});
