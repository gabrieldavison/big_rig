import { beforeEach, describe, expect, it, vi } from 'vitest';

import { serializeProject } from '@big-rig/core';

import {
  createEditorStore,
  defaultProjectFileName,
  exportedSvgFileName,
  projectFromState,
  type EditorState,
  type RigEditorState,
} from '../src/state/editorState';
import { artworkFor, importLayer } from './projectHelpers';

const downloads = vi.hoisted(() => ({
  project: vi.fn((..._args: unknown[]) => 128),
  svg: vi.fn((..._args: unknown[]) => 256),
}));

vi.mock('../src/import/importSvg', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/import/importSvg')>();
  return {
    ...actual,
    purifyCanonicalSvg: (canonicalSource: string) => canonicalSource,
  };
});

vi.mock('../src/export/downloadProject', () => ({
  downloadProjectText: (...args: unknown[]) => downloads.project(...args),
}));

vi.mock('../src/export/downloadSvg', () => ({
  downloadSvgText: (...args: unknown[]) => downloads.svg(...args),
}));

const SQUARE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M1 1 H9 V9 H1 Z" fill="#000"/></svg>';
const WIDE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10">' +
  '<path d="M1 1 H19 V9 H1 Z" fill="#000"/></svg>';
const TALL_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 20">' +
  '<path d="M1 1 H9 V19 H1 Z" fill="#000"/></svg>';

function twoLayerStore() {
  const store = createEditorStore();
  importLayer(store, artworkFor(SQUARE_SVG, 'square.svg'));
  importLayer(store, artworkFor(WIDE_SVG, 'wide.svg'));
  return store;
}

beforeEach(() => {
  downloads.project.mockClear();
  downloads.svg.mockClear();
});

describe('layer imports and placement', () => {
  it('creates the first layer, artboard, placement, and project name', () => {
    const store = createEditorStore();
    importLayer(store, artworkFor(SQUARE_SVG, 'square.svg'), 'square.svg');

    const state = store.getState();
    expect(state.layers).toHaveLength(1);
    expect(state.layers[0]!.id).toBe('layer-1');
    expect(state.layers[0]!.name).toBe('square');
    expect(state.layers[0]!.phase).toBe('ready');
    expect(state.layers[0]!.placement).toEqual({ x: 0, y: 0, scale: 1 });
    expect(state.artboard).toEqual({ x: 0, y: 0, width: 10, height: 10 });
    expect(state.activeLayerId).toBe('layer-1');
    expect(state.dirty).toBe(true);
    expect(state.projectFileName).toBe('square.rig.json');
    expect(state.viewport.fitted).toBe(true);
  });

  it('contain-fits a second layer inside the first artboard', () => {
    const store = twoLayerStore();
    const state = store.getState();

    expect(state.layers.map((layer) => layer.id)).toEqual(['layer-1', 'layer-2']);
    expect(state.layers[1]!.name).toBe('wide');
    expect(state.layers[1]!.placement).toEqual({ x: 0, y: 2.5, scale: 0.5 });
    expect(state.activeLayerId).toBe('layer-2');
    expect(state.artboard).toEqual({ x: 0, y: 0, width: 10, height: 10 });
  });

  it('keeps existing layers while a new layer is loading', () => {
    const store = createEditorStore();
    importLayer(store, artworkFor(SQUARE_SVG, 'square.svg'));
    store.addPinAt(5, 5);
    expect(store.getState().canUndo).toBe(true);

    const id = store.beginLayerImport('next.svg');
    expect(id).toBe('layer-2');
    const loading = store.getState();
    expect(loading.layers).toHaveLength(2);
    expect(loading.layers[1]!.phase).toBe('loading');
    expect(loading.activeLayerId).toBe('layer-2');
    expect(loading.canUndo).toBe(true);

    expect(store.beginLayerImport('another.svg')).toBeNull();
    expect(store.getState().layers).toHaveLength(2);

    store.completeLayerImport('missing-layer', artworkFor(WIDE_SVG, 'wide.svg'), []);
    expect(store.getState().layers).toHaveLength(2);
  });

  it('marks only the failed layer as an error', () => {
    const store = createEditorStore();
    const first = importLayer(store, artworkFor(SQUARE_SVG, 'square.svg'));
    const firstRig = store.getState().layers[0]!.rig;
    const second = store.beginLayerImport('broken.svg');
    if (second === null) throw new Error('expected a layer id');

    store.failLayerImport(second, 'The SVG could not be parsed.');

    const state = store.getState();
    expect(state.layers[0]!.id).toBe(first);
    expect(state.layers[0]!.rig).toBe(firstRig);
    expect(state.layers[1]!.phase).toBe('error');
    expect(state.layers[1]!.errorMessage).toBe('The SVG could not be parsed.');
    expect(state.errorMessage).toBe('The SVG could not be parsed.');
  });

  it('scopes pin actions to the active layer', () => {
    const store = twoLayerStore();
    const firstBefore = store.getState().layers[0]!.rig!.session.snapshot();

    const pin = store.addPinAt(5, 5);
    expect(pin).not.toBeNull();

    expect(store.getState().layers[0]!.rig!.session.snapshot()).toEqual(firstBefore);
    expect(store.getState().layers[1]!.rig!.session.pins).toHaveLength(1);
  });
});

describe('layer history and structural actions', () => {
  it('undo activates the layer an entry belongs to', () => {
    const store = twoLayerStore();
    store.selectLayer('layer-1');
    store.addPinAt(5, 5);
    store.selectLayer('layer-2');
    store.addPinAt(5, 5);

    store.undo();
    expect(store.getState().activeLayerId).toBe('layer-2');
    store.undo();
    expect(store.getState().activeLayerId).toBe('layer-1');
    expect(store.getState().statusMessage).toMatch(/layer “square”/);
    expect(store.getState().layers[0]!.rig!.session.pins).toHaveLength(0);
  });

  it('clears history and marks dirty for structural changes, with validation', () => {
    const store = twoLayerStore();
    store.addPinAt(5, 5);
    expect(store.getState().canUndo).toBe(true);

    expect(store.renameLayer(store.getState().layers[0]!.id, '  ').status).toBe(
      'invalid',
    );
    expect(store.renameLayer(store.getState().layers[0]!.id, 'wide').status).toBe(
      'conflict',
    );
    expect(store.renameLayer(store.getState().layers[0]!.id, 'body').status).toBe(
      'ok',
    );
    expect(store.getState().layers[0]!.name).toBe('body');
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().dirty).toBe(true);

    const firstId = store.getState().layers[0]!.id;
    const secondId = store.getState().layers[1]!.id;
    store.setLayerVisible(secondId, false);
    expect(store.getState().layers[1]!.visible).toBe(false);

    const before = store.getState().layers[0]!.placement;
    store.setLayerPlacement(firstId, { scale: 0 });
    expect(store.getState().layers[0]!.placement).toEqual(before);
    store.setLayerPlacement(firstId, { x: 3, scale: 0.5 });
    expect(store.getState().layers[0]!.placement).toEqual({
      x: 3,
      y: before.y,
      scale: 0.5,
    });

    store.moveLayer(firstId, 'up');
    expect(store.getState().layers.map((layer) => layer.id)).toEqual([
      secondId,
      firstId,
    ]);
    store.moveLayer(firstId, 'up');
    expect(store.getState().layers.map((layer) => layer.id)).toEqual([
      secondId,
      firstId,
    ]);
  });

  it('removes a middle layer to its previous neighbour and removes the last to empty', () => {
    const store = createEditorStore();
    importLayer(store, artworkFor(SQUARE_SVG, 'square.svg'));
    importLayer(store, artworkFor(WIDE_SVG, 'wide.svg'));
    importLayer(store, artworkFor(TALL_SVG, 'tall.svg'));
    expect(store.getState().layers.map((layer) => layer.id)).toEqual([
      'layer-1',
      'layer-2',
      'layer-3',
    ]);

    store.removeLayer('layer-2');
    expect(store.getState().layers.map((layer) => layer.id)).toEqual([
      'layer-1',
      'layer-3',
    ]);
    expect(store.getState().activeLayerId).toBe('layer-1');

    store.removeLayer('layer-1');
    store.removeLayer('layer-3');
    expect(store.getState().layers).toEqual([]);
    expect(store.getState().activeLayerId).toBeNull();
    expect(store.getState().dirty).toBe(true);
  });

  it('cancels an open drag when switching layers without adding history', () => {
    const store = twoLayerStore();
    store.selectLayer('layer-1');
    const pin = store.addPinAt(5, 5);
    if (pin === null) throw new Error('expected a pin');
    store.beginPinDrag(pin.id);
    store.movePins({ [pin.id]: [7, 6] });
    expect(store.getState().layers[0]!.rig!.session.pins[0]!.position).toEqual({
      x: 7,
      y: 6,
    });

    store.selectLayer('layer-2');
    expect(store.getState().activeLayerId).toBe('layer-2');
    expect(store.getState().layers[0]!.rig!.session.pins[0]!.position).toEqual(
      pin.rest,
    );

    store.selectLayer('layer-1');
    store.undo();
    expect(store.getState().layers[0]!.rig!.session.pins).toHaveLength(0);
  });
});

describe('project persistence', () => {
  it('builds a core project from ready layers and rejects a loading layer', () => {
    const store = twoLayerStore();
    const project = projectFromState(store.getState());

    expect(project.artboard).toEqual({ x: 0, y: 0, width: 10, height: 10 });
    expect(project.layers.map((layer) => layer.id)).toEqual(['layer-1', 'layer-2']);
    expect(project.layers.map((layer) => layer.name)).toEqual(['square', 'wide']);
    expect(project.layers.map((layer) => layer.fileName)).toEqual([
      'square.svg',
      'wide.svg',
    ]);
    expect(project.layers[1]!.viewBox).toEqual({
      x: 0,
      y: 0,
      width: 20,
      height: 10,
    });
    expect(project.layers[0]!.session).toBe(
      store.getState().layers[0]!.rig!.session,
    );

    store.beginLayerImport('loading.svg');
    expect(() => projectFromState(store.getState())).toThrow(/loading/);
  });

  it('serializes every layer source and preserves order', async () => {
    const store = twoLayerStore();
    const document = await serializeProject(projectFromState(store.getState()), {
      createdAt: '2026-10-20T00:00:00.000Z',
    });

    expect(document.version).toBe(3);
    expect(document.layers.map((layer) => layer.id)).toEqual(['layer-1', 'layer-2']);
    expect(
      document.layers.every((layer) => layer.source.embeddedSvg.length > 0),
    ).toBe(true);
  });

  it('loads a serialized project and leaves the previous project on malformed input', async () => {
    const source = twoLayerStore();
    const document = await serializeProject(projectFromState(source.getState()), {
      createdAt: '2026-10-20T00:00:00.000Z',
    });

    const store = createEditorStore();
    const outcome = await store.loadProject({
      fileName: 'two-layers.rig.json',
      text: JSON.stringify(document),
    });
    expect(outcome).toBe('loaded');

    const state = store.getState();
    expect(state.layers.map((layer) => layer.id)).toEqual(['layer-1', 'layer-2']);
    expect(state.artboard).toEqual({ x: 0, y: 0, width: 10, height: 10 });
    expect(state.projectFileName).toBe('two-layers.rig.json');
    expect(state.activeLayerId).toBe('layer-1');
    expect(state.dirty).toBe(false);
    expect(state.canUndo).toBe(false);
    expect(state.canRedo).toBe(false);

    const before = store.getState();
    const outcomeBad = await store.loadProject({
      fileName: 'bad.rig.json',
      text: '{not json',
    });
    expect(outcomeBad).toBe('failed');
    const after = store.getState();
    expect(after.layers).toBe(before.layers);
    expect(after.artboard).toBe(before.artboard);
    expect(after.projectFileName).toBe(before.projectFileName);
    expect(after.statusMessage).toMatch(/Load failed/);
  });

  it('chooses project and export file names from the documented fallbacks', () => {
    const empty = createEditorStore().getState();
    expect(defaultProjectFileName(empty)).toBe('untitled.rig.json');
    expect(exportedSvgFileName(empty)).toBe('artwork-posed.svg');

    const imported = createEditorStore();
    importLayer(imported, artworkFor(SQUARE_SVG, 'square.svg'));
    expect(defaultProjectFileName(imported.getState())).toBe('square.rig.json');
    expect(exportedSvgFileName(imported.getState())).toBe('square-posed.svg');

    const saved: EditorState = {
      ...imported.getState(),
      projectFileName: 'saved.rig.json',
    };
    expect(defaultProjectFileName(saved)).toBe('saved.rig.json');
    expect(exportedSvgFileName(saved)).toBe('saved-posed.svg');
  });

  it('saves and exports the whole project through the download boundary', async () => {
    const store = twoLayerStore();
    expect(await store.saveProject()).toBe(true);
    expect(downloads.project).toHaveBeenCalledTimes(1);

    const saved = store.getState();
    expect(saved.dirty).toBe(false);
    expect(saved.projectFileName).toBe('square.rig.json');
    expect(saved.rigFile).toEqual({
      fileName: 'square.rig.json',
      hashStatus: 'match',
    });

    store.exportSvg();
    expect(downloads.svg).toHaveBeenCalledTimes(1);
    expect(store.getState().statusMessage).toMatch(/Exported square-posed.svg/);
  });

  it('refuses save and export while a layer is loading', async () => {
    const store = createEditorStore();
    importLayer(store, artworkFor(SQUARE_SVG, 'square.svg'));
    store.beginLayerImport('pending.svg');

    expect(await store.saveProject()).toBe(false);
    expect(downloads.project).not.toHaveBeenCalled();
    expect(store.getState().statusMessage).toMatch(/pending/);

    store.exportSvg();
    expect(downloads.svg).not.toHaveBeenCalled();
    expect(store.getState().statusMessage).toMatch(/pending/);
  });
});

describe('layer-scoped warnings', () => {
  it('merges identical warnings across layers into one dismissable entry', () => {
    const store = twoLayerStore();
    const state = store.getState();
    const warning = {
      code: 'test-warning',
      message: 'Shared warning',
      severity: 'warning' as const,
    };
    const layers = state.layers.map((layer) => ({
      ...layer,
      rig: {
        ...(layer.rig as RigEditorState),
        warnings: [warning],
      },
    }));
    const warningStore = createEditorStore({ ...state, layers });
    const firstId = layers[0]!.id;

    warningStore.setLayerVisible(firstId, false);
    const warnings = warningStore.getState().warnings;
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.message).toBe('Shared warning');

    warningStore.dismissWarning(warnings[0]!.id);
    expect(warningStore.getState().warnings).toEqual([]);
  });
});
