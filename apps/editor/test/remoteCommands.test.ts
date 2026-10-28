import { describe, expect, it } from 'vitest';

import type { RemoteBatch } from '../src/bridge/protocol';
import {
  createEditorStore,
  type EditorState,
  type EditorStore,
} from '../src/state/editorState';
import { artworkFor, importLayer } from './projectHelpers';

const SQUARE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M1 1 H9 V9 H1 Z" fill="#000"/></svg>';
const WIDE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10">' +
  '<path d="M1 1 H19 V9 H1 Z" fill="#000"/></svg>';

function storeWithLayers(count = 1): EditorStore {
  const store = createEditorStore();
  importLayer(store, artworkFor(SQUARE_SVG, 'square.svg'));
  if (count > 1) importLayer(store, artworkFor(WIDE_SVG, 'wide.svg'));
  return store;
}

function layerRig(store: EditorStore, layerId: string) {
  const layer = store.getState().layers.find((entry) => entry.id === layerId);
  if (layer?.rig === undefined || layer.rig === null) {
    throw new Error(`Expected ready layer ${layerId}`);
  }
  return layer.rig;
}

function addPin(
  store: EditorStore,
  layerId: string,
  name: string,
  x = 5,
  y = 5,
) {
  store.selectLayer(layerId);
  const pin = store.addPinAt(x, y);
  if (pin === null) throw new Error('Expected a pin');
  expect(store.renamePin(pin.id, name)).toEqual({ status: 'ok' });
  return layerRig(store, layerId).session.pinByName(name)!;
}

function batch(seq: number, commands: RemoteBatch['commands'], converge?: boolean): RemoteBatch {
  return { seq, commands, ...(converge === undefined ? {} : { converge }) };
}

function positionOf(store: EditorStore, layerId: string, name: string) {
  return layerRig(store, layerId).session.pinByName(name)!.position;
}

describe('remote command resolution', () => {
  it('1. translates from current position and applies drift-free setOffset', () => {
    const store = storeWithLayers();
    addPin(store, 'layer-1', 'Hand', 4, 4);

    const first = store.applyRemoteBatch(
      batch(1, [
        {
          op: 'translate',
          layer: 'layer-1',
          pins: ['Hand'],
          by: { dx: 2, dy: 3 },
        },
      ]),
    );
    expect(first.ok).toBe(true);
    expect(first.results[0]?.moved).toEqual([
      { layer: 'layer-1', pin: 'Hand', x: 6, y: 7 },
    ]);
    expect(positionOf(store, 'layer-1', 'Hand')).toEqual({ x: 6, y: 7 });

    const offset = { op: 'setOffset' as const, layer: 'square', pins: ['Hand'], offset: { dx: 1, dy: -1 } };
    store.applyRemoteBatch(batch(2, [offset]));
    store.applyRemoteBatch(batch(3, [offset]));
    const rest = layerRig(store, 'layer-1').session.pinByName('Hand')!.rest;
    expect(positionOf(store, 'layer-1', 'Hand')).toEqual({
      x: rest.x + 1,
      y: rest.y - 1,
    });
  });

  it('2. group targets skip fixed members and report them', () => {
    const store = storeWithLayers();
    const hand = addPin(store, 'layer-1', 'Hand', 4, 4);
    const anchor = addPin(store, 'layer-1', 'Anchor', 6, 5);
    store.selectLayer('layer-1');
    store.setPinFixed(anchor.id, true);
    store.selectPins([hand.id, anchor.id]);
    store.createGroup('Hands');

    const result = store.applyRemoteBatch(
      batch(1, [
        {
          op: 'translate',
          layer: 'layer-1',
          groups: ['Hands'],
          by: { dx: 1, dy: 1 },
        },
      ]),
    );
    expect(result.results[0]?.moved.map((entry) => entry.pin)).toEqual(['Hand']);
    expect(result.results[0]?.skipped).toEqual([{ pin: 'Anchor', reason: 'fixed' }]);
    expect(positionOf(store, 'layer-1', 'Hand')).toEqual({ x: 5, y: 5 });
    expect(positionOf(store, 'layer-1', 'Anchor')).toEqual({ x: 6, y: 5 });
  });

  it('3. unknown pins/groups/layers stay per-command while other commands apply', () => {
    const store = storeWithLayers();
    addPin(store, 'layer-1', 'Hand', 4, 4);

    const result = store.applyRemoteBatch(
      batch(1, [
        { op: 'translate', layer: 'missing', pins: ['Hand'], by: { dx: 1, dy: 0 } },
        { op: 'translate', layer: 'layer-1', pins: ['Ghost'], by: { dx: 1, dy: 0 } },
        { op: 'translate', layer: 'layer-1', groups: ['Ghosts'], by: { dx: 1, dy: 0 } },
        {
          op: 'translate',
          layer: 'layer-1',
          pins: ['Hand'],
          by: { dx: 2, dy: 0 },
        },
      ]),
    );

    expect(result.results[0]?.error?.code).toBe('unknown-layer');
    expect(result.results[1]?.skipped).toEqual([{ pin: 'Ghost', reason: 'unknown-pin' }]);
    expect(result.results[2]?.skipped).toEqual([{ pin: 'Ghosts', reason: 'unknown-group' }]);
    expect(result.results[3]?.moved[0]?.x).toBe(6);
    expect(positionOf(store, 'layer-1', 'Hand')).toEqual({ x: 6, y: 4 });
  });

  it('4. resolves omitted/id/name layers and reports ambiguous names', () => {
    const store = storeWithLayers(2);
    addPin(store, 'layer-1', 'One', 4, 4);
    addPin(store, 'layer-2', 'Two', 10, 5);
    store.selectLayer('layer-2');

    const omitted = store.applyRemoteBatch(
      batch(1, [{ op: 'translate', pins: ['Two'], by: { dx: 1, dy: 0 } }]),
    );
    expect(omitted.results[0]?.layer).toBe('layer-2');
    const byId = store.applyRemoteBatch(
      batch(2, [
        { op: 'translate', layer: 'layer-1', pins: ['One'], by: { dx: 1, dy: 0 } },
      ]),
    );
    expect(byId.results[0]?.moved[0]?.layer).toBe('layer-1');
    const byName = store.applyRemoteBatch(
      batch(3, [
        { op: 'translate', layer: 'wide', pins: ['Two'], by: { dx: 1, dy: 0 } },
      ]),
    );
    expect(byName.results[0]?.moved[0]?.layer).toBe('layer-2');

    const state = store.getState();
    const duplicate: EditorState = {
      ...state,
      layers: state.layers.map((layer, index) =>
        index === 1 ? { ...layer, name: 'square' } : layer,
      ),
    };
    const ambiguousStore = createEditorStore(duplicate);
    const ambiguous = ambiguousStore.applyRemoteBatch(
      batch(4, [
        { op: 'translate', layer: 'square', pins: ['One'], by: { dx: 1, dy: 0 } },
      ]),
    );
    expect(ambiguous.results[0]?.error?.code).toBe('ambiguous-layer');
  });

  it('5. selectLayer changes the batch target and commits at the end', () => {
    const store = storeWithLayers(2);
    addPin(store, 'layer-1', 'One', 4, 4);
    addPin(store, 'layer-2', 'Two', 10, 5);
    store.selectLayer('layer-1');

    const result = store.applyRemoteBatch(
      batch(1, [
        { op: 'selectLayer', layer: 'wide' },
        { op: 'translate', pins: ['Two'], by: { dx: 2, dy: 1 } },
      ]),
    );
    expect(result.ok).toBe(true);
    expect(store.getState().activeLayerId).toBe('layer-2');
    expect(result.results[0]?.layer).toBe('layer-2');
    expect(positionOf(store, 'layer-2', 'Two')).toEqual({ x: 12, y: 6 });
  });

  it('6. reset clears earlier pending moves and a later command overrides it', () => {
    const store = storeWithLayers();
    addPin(store, 'layer-1', 'Hand', 4, 4);
    store.applyRemoteBatch(
      batch(1, [
        { op: 'translate', layer: 'layer-1', pins: ['Hand'], by: { dx: 3, dy: 3 } },
      ]),
    );
    expect(positionOf(store, 'layer-1', 'Hand')).toEqual({ x: 7, y: 7 });

    store.applyRemoteBatch(
      batch(2, [
        { op: 'translate', layer: 'layer-1', pins: ['Hand'], by: { dx: 5, dy: 5 } },
        { op: 'reset', layer: 'layer-1' },
        { op: 'translate', layer: 'layer-1', pins: ['Hand'], by: { dx: 1, dy: 2 } },
      ]),
    );
    expect(positionOf(store, 'layer-1', 'Hand')).toEqual({ x: 5, y: 6 });

    store.applyRemoteBatch(batch(3, [{ op: 'reset', layer: 'layer-1' }]));
    expect(positionOf(store, 'layer-1', 'Hand')).toEqual({ x: 4, y: 4 });
  });

  it('7. changes two layers with one solve each and one state commit', () => {
    const store = storeWithLayers(2);
    addPin(store, 'layer-1', 'One', 4, 4);
    addPin(store, 'layer-2', 'Two', 10, 5);
    const calls: { interactive?: boolean; converge?: boolean }[] = [];
    for (const layerId of ['layer-1', 'layer-2']) {
      const session = layerRig(store, layerId).session;
      const original = session.solve.bind(session);
      session.solve = (options) => {
        calls.push({ interactive: options?.interactive, converge: options?.converge });
        return original(options);
      };
    }
    let commits = 0;
    store.subscribe(() => {
      commits += 1;
    });

    const result = store.applyRemoteBatch(
      batch(1, [
        { op: 'translate', layer: 'layer-1', pins: ['One'], by: { dx: 1, dy: 0 } },
        { op: 'translate', layer: 'layer-2', pins: ['Two'], by: { dx: 2, dy: 0 } },
      ]),
    );
    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls.every((call) => call.interactive === true)).toBe(true);
    expect(commits).toBe(1);
  });

  it('8. uses interactive by default and converge when requested', () => {
    const store = storeWithLayers();
    addPin(store, 'layer-1', 'Hand', 4, 4);
    const session = layerRig(store, 'layer-1').session;
    const calls: { interactive?: boolean; converge?: boolean }[] = [];
    const original = session.solve.bind(session);
    session.solve = (options) => {
      calls.push({ interactive: options?.interactive, converge: options?.converge });
      return original(options);
    };

    store.applyRemoteBatch(
      batch(1, [
        { op: 'translate', layer: 'layer-1', pins: ['Hand'], by: { dx: 1, dy: 0 } },
      ]),
    );
    store.applyRemoteBatch(
      batch(
        2,
        [{ op: 'translate', layer: 'layer-1', pins: ['Hand'], by: { dx: 1, dy: 0 } }],
        true,
      ),
    );
    expect(calls).toEqual([
      { interactive: true, converge: undefined },
      { interactive: undefined, converge: true },
    ]);
  });

  it('9. remote batches never push history or set dirty', () => {
    const store = storeWithLayers();
    addPin(store, 'layer-1', 'Hand', 4, 4);
    const before = store.getState();
    const result = store.applyRemoteBatch(
      batch(1, [
        { op: 'translate', layer: 'layer-1', pins: ['Hand'], by: { dx: 1, dy: 0 } },
      ]),
    );
    expect(result.ok).toBe(true);
    expect(store.getState().canUndo).toBe(before.canUndo);
    expect(store.getState().canRedo).toBe(before.canRedo);
    expect(store.getState().dirty).toBe(before.dirty);
  });

  it('10. returns busy during a local transaction without changing state', () => {
    const store = storeWithLayers();
    const pin = addPin(store, 'layer-1', 'Hand', 4, 4);
    store.beginPinDrag(pin.id);
    const before = store.getState();
    const result = store.applyRemoteBatch(
      batch(1, [
        { op: 'translate', layer: 'layer-1', pins: ['Hand'], by: { dx: 3, dy: 0 } },
      ]),
    );
    expect(result).toMatchObject({ ok: false, error: { code: 'busy' } });
    expect(store.getState().layers).toBe(before.layers);
    expect(store.getState().activeLayerId).toBe(before.activeLayerId);
    store.cancelPinDrag();
  });

  it('11. results carry final positions matching the session', () => {
    const store = storeWithLayers();
    addPin(store, 'layer-1', 'Hand', 4, 4);
    const result = store.applyRemoteBatch(
      batch(1, [
        { op: 'translate', layer: 'layer-1', pins: ['Hand'], by: { dx: -2, dy: 6 } },
      ]),
    );
    const moved = result.results[0]!.moved[0]!;
    expect({ x: moved.x, y: moved.y }).toEqual(positionOf(store, 'layer-1', 'Hand'));
  });

  it('12. reports project, artboard, layer, pin, and group state', () => {
    const store = storeWithLayers(2);
    const hand = addPin(store, 'layer-1', 'Hand', 4, 4);
    store.selectLayer('layer-1');
    store.selectPins([hand.id]);
    store.createGroup('Hands');
    store.selectLayer('layer-2');
    const state = store.remoteState();

    expect(state.project.fileName).toBe('square.rig.json');
    expect(state.artboard.viewBox).toEqual([0, 0, 10, 10]);
    expect(state.activeLayer).toBe('layer-2');
    expect(state.layers.map((layer) => layer.id)).toEqual(['layer-1', 'layer-2']);
    const first = state.layers[0]!;
    expect(first.name).toBe('square');
    expect(first.pins[0]).toMatchObject({
      name: 'Hand',
      rest: { x: 4, y: 4 },
      position: { x: 4, y: 4 },
      fixed: false,
    });
    expect(first.groups).toEqual([
      { id: 'group-1', name: 'Hands', pins: ['Hand'] },
    ]);
    expect(typeof first.posed).toBe('boolean');
    expect(typeof state.warnings).toBe('number');
  });
});
