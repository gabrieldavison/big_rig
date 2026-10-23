import { readFileSync } from 'node:fs';

import { describe, expect, it, vi } from 'vitest';

import {
  createSessionFromParsed,
  generateMesh,
  loadRig,
  meshBounds,
  parseSvg,
  serializeRig,
  type MeshData,
  type MeshOptions,
  type Vec2,
} from '@big-rig/core';

import { resolveWorkingViewBox } from '../src/import/viewBox';
import {
  createEditorStore,
  type EditorStore,
  type ImportedArtwork,
  type RigEditorState,
} from '../src/state/editorState';

// Editor store tests run in Node. The rig-load path normally applies the
// browser-only DOMPurify boundary; stub that one step so `store.loadRig` can be
// exercised against the committed fixture without a DOM.
vi.mock('../src/import/importSvg', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/import/importSvg')>();
  return {
    ...actual,
    purifyCanonicalSvg: (canonicalSource: string) => canonicalSource,
  };
});

const FIXTURE_DIR = new URL('../../../fixtures/', import.meta.url);
const FIXTURE_SVG = new URL('ink-gesture.svg', FIXTURE_DIR);
const FIXTURE_RIG = new URL('ink-gesture.rig.json', FIXTURE_DIR);

const SQUARE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M1 1 H9 V9 H1 Z" fill="#000"/></svg>';

/** Minimal imported artwork for the store's `completeImport` path. */
function artworkFor(svg: string): ImportedArtwork {
  const parsed = parseSvg(svg);
  const decision = resolveWorkingViewBox(parsed);
  const meshSource = { ...parsed, viewBox: decision.workingViewBox };
  return {
    fileName: 'square.svg',
    canonicalSource: parsed.svgText,
    sourceHash: null,
    domSafeSource: parsed.svgText,
    parsed,
    pathOrdinals: parsed.paths.map((_, index) => index),
    workingViewBox: decision.workingViewBox,
    preserveAspectRatio: 'xMidYMid meet',
    viewBoxDecision: decision,
    pathCount: parsed.paths.length,
    mesh: generateMesh(meshSource),
    meshSource,
    timings: { sanitizeMs: 0, parseMs: 0, meshMs: 0, purifyMs: 0, totalMs: 0 },
  };
}

/**
 * A fan mesh whose hub touches every leaf makes reverse Cuthill–McKee order the
 * reduced ARAP system badly enough to exceed the solver's band-memory budget.
 */
function fanArtwork(leafCount: number): ImportedArtwork {
  const artwork = artworkFor(SQUARE_SVG);
  const vertices: Vec2[] = [{ x: 5, y: 5 }];
  for (let leaf = 1; leaf <= leafCount; leaf += 1) {
    const angle = (leaf / leafCount) * Math.PI * 2;
    vertices.push({ x: 5 + 4 * Math.cos(angle), y: 5 + 4 * Math.sin(angle) });
  }
  const triangles: [number, number, number][] = [];
  for (let leaf = 1; leaf < leafCount; leaf += 1) {
    triangles.push([0, leaf, leaf + 1]);
  }
  const mesh: MeshData = {
    ...artwork.mesh,
    vertices,
    triangles,
    stats: {
      vertexCount: vertices.length,
      triangleCount: triangles.length,
      bbox: meshBounds(vertices),
      components: 1,
    },
    warnings: [],
  };
  return { ...artwork, mesh };
}

function importedStore(): EditorStore {
  const store = createEditorStore();
  store.completeImport(artworkFor(SQUARE_SVG), []);
  return store;
}

function rigOf(store: EditorStore): RigEditorState {
  const rig = store.getState().rig;
  if (rig === null) throw new Error('Expected an imported document.');
  return rig;
}

/** Record the `interactive` flag of every `session.solve` call. */
function recordSolveModes(store: EditorStore): {
  interactive: (boolean | undefined)[];
  converge: (boolean | undefined)[];
} {
  const session = rigOf(store).session;
  const record: {
    interactive: (boolean | undefined)[];
    converge: (boolean | undefined)[];
  } = { interactive: [], converge: [] };
  const original = session.solve.bind(session);
  session.solve = (options) => {
    record.interactive.push(options?.interactive);
    record.converge.push(options?.converge);
    return original(options ?? {});
  };
  return record;
}

function recordMeshRebuilds(store: EditorStore): MeshOptions[] {
  const session = rigOf(store).session;
  const calls: MeshOptions[] = [];
  const original = session.rebuildMesh.bind(session);
  session.rebuildMesh = (options) => {
    calls.push(options ?? {});
    return original(options ?? {});
  };
  return calls;
}

describe('editor drag routing', () => {
  it('solves drag frames with `interactive: true` and pointer-up with the full solve', () => {
    const store = importedStore();
    const pin = store.addPinAt(5, 5);
    expect(pin).not.toBeNull();
    if (pin === null) return;

    const solveModes = recordSolveModes(store);

    store.beginPinDrag(pin.id);
    store.movePins({ [pin.id]: [6, 5.5] });
    store.flushPreview();
    expect(solveModes.interactive).toEqual([true]);

    store.movePins({ [pin.id]: [7, 6] });
    store.flushPreview();
    expect(solveModes.interactive).toEqual([true, true]);
    expect(rigOf(store).field).not.toBeNull();
    expect(rigOf(store).posed).toBe(true);

    // Pointer-up ends the transaction and re-solves non-interactively: with the
    // drag's warm start that is the bounded continuation commit.
    store.endPinDrag();
    expect(solveModes.interactive).toEqual([true, true, false]);
    expect(rigOf(store).posed).toBe(true);

    // A non-drag edit (an arrow nudge) is also a non-interactive commit.
    store.nudgeSelectedPin(0.5, 0);
    store.flushPreview();
    expect(solveModes.interactive).toEqual([true, true, false, false]);
  });

  it('cancelling a drag restores the pose without keeping the interactive frame', () => {
    const store = importedStore();
    const pin = store.addPinAt(5, 5);
    expect(pin).not.toBeNull();
    if (pin === null) return;

    const solveModes = recordSolveModes(store);
    store.beginPinDrag(pin.id);
    store.movePins({ [pin.id]: [7, 6] });
    store.flushPreview();
    expect(solveModes.interactive).toEqual([true]);

    // The cancel path restores the drag-start snapshot; the pins are back at rest,
    // so the pose is cleared instead of re-solving from the interactive frame.
    store.cancelPinDrag();
    expect(solveModes.interactive).toEqual([true]);
    expect(rigOf(store).posed).toBe(false);
    expect(rigOf(store).field).toBeNull();
    expect(rigOf(store).session.pins[0]?.position).toEqual(pin.rest);
  });

  it('keeps strength-edit transactions on the full solve while a pose drag stays interactive', () => {
    const store = importedStore();
    const pin = store.addPinAt(5, 5);
    expect(pin).not.toBeNull();
    if (pin === null) return;

    // Pose the pin outside any transaction: a plain full solve.
    store.movePins({ [pin.id]: [6, 5.5] });
    store.flushPreview();
    expect(rigOf(store).posed).toBe(true);

    const solveModes = recordSolveModes(store);

    // The strength slider opens a transaction for history coalescing only. Every
    // frame changes the solver input (pin strengths), so it requests full
    // convergence while keeping the current pose as a warm start.
    store.beginPinStrengthEdit(pin.id);
    store.setPinStrength(pin.id, 0.8);
    store.flushPreview();
    store.setPinStrength(pin.id, 0.35);
    store.flushPreview();
    store.endPinStrengthEdit();
    expect(solveModes.interactive).toEqual([undefined, undefined, undefined]);
    expect(solveModes.converge).toEqual([true, true, true]);

    // The whole slider interaction is still one history entry.
    expect(rigOf(store).session.pins[0]?.strength).toBeCloseTo(0.35, 10);
    store.undo();
    expect(rigOf(store).session.pins[0]?.strength).toBe(1);
    expect(store.getState().canUndo).toBe(true);

    // A pose drag on the same document still takes the interactive path.
    solveModes.interactive.length = 0;
    store.beginPinDrag(pin.id);
    store.movePins({ [pin.id]: [6.5, 6] });
    store.flushPreview();
    store.endPinDrag();
    expect(solveModes.interactive).toEqual([true, false]);
  });
});

describe('editor preview path policy', () => {
  // Document order: the clipPath definition path first, the rendered square second.
  const DEFINITION_PATHS_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
    '<defs><clipPath id="c"><path d="M2 2 H4 V4 H2 Z"/></clipPath></defs>' +
    '<path d="M1 1 H9 V9 H1 Z" fill="#000"/></svg>';

  it('leaves definition paths at rest and only deforms rendered artwork', () => {
    const store = createEditorStore();
    store.completeImport(artworkFor(DEFINITION_PATHS_SVG), []);
    const imported = rigOf(store);
    expect(imported.pathRecords).toHaveLength(2);
    expect(imported.pathRecords[0]?.originalPathData).toBe('M2 2 H4 V4 H2 Z');
    expect(imported.pathRecords[1]?.originalPathData).toBe('M1 1 H9 V9 H1 Z');

    const pin = store.addPinAt(5, 5);
    expect(pin).not.toBeNull();
    if (pin === null) return;

    store.beginPinDrag(pin.id);
    store.movePins({ [pin.id]: [7, 6] });
    store.flushPreview();

    const previewed = rigOf(store).previewPaths;
    // A `clipPath` descendant is a definition, not rendered artwork: preview and
    // export agree that it keeps its source geometry.
    expect(previewed[0]).toBeNull();
    expect(previewed[1]).not.toBeNull();
    expect(previewed[1]).not.toBe(imported.pathRecords[1]?.originalPathData);

    store.endPinDrag();
    expect(rigOf(store).posed).toBe(true);
    expect(rigOf(store).previewPaths[0]).toBeNull();

    store.resetPose();
    const reset = rigOf(store);
    expect(reset.posed).toBe(false);
    expect(reset.previewPaths.every((path) => path === null)).toBe(true);
  });
});

describe('editor cage control', () => {
  it('rebuilds through updateMeshOptions, keeps pins, and is one undo entry', async () => {
    const store = importedStore();
    const pin = store.addPinAt(5, 5);
    expect(pin).not.toBeNull();
    if (pin === null) return;

    const rig = rigOf(store);
    expect(rig.session.mesh.generator.options.cage).toBe('outer');
    const outerVertexCount = rig.session.mesh.vertices.length;
    const pinRestBefore = { ...rig.session.pins[0]?.rest };

    const rebuilds = recordMeshRebuilds(store);
    await store.updateMeshOptions({ cage: 'ink', targetEdgeLength: 1 });

    // The cage control also re-applies the mode's density default, because the
    // stored resolved targetEdgeLength would otherwise leak into the rebuild.
    expect(rebuilds).toEqual([{ cage: 'ink', targetEdgeLength: 1 }]);
    const rebuilt = rigOf(store);
    expect(rebuilt.session.mesh.generator.options.cage).toBe('ink');
    expect(rebuilt.session.mesh.generator.options.targetEdgeLength).toBe(1);
    expect(rebuilt.session.pins).toHaveLength(1);
    expect(rebuilt.session.pins[0]?.id).toBe(pin.id);
    expect(rebuilt.session.pins[0]?.rest).toEqual(pinRestBefore);
    expect(rebuilt.session.mesh.vertices.length).toBeGreaterThanOrEqual(outerVertexCount);

    // One undo entry restores the outer cage, its density, and the pin.
    store.undo();
    const restored = rigOf(store);
    expect(restored.session.mesh.generator.options.cage).toBe('outer');
    expect(restored.session.mesh.generator.options.targetEdgeLength).toBe(3);
    expect(restored.session.mesh.vertices).toEqual(rig.session.mesh.vertices);
    expect(restored.session.pins).toHaveLength(1);
    expect(restored.session.pins[0]?.id).toBe(pin.id);

    // A second undo removes the pin, proving the cage change added exactly one.
    store.undo();
    expect(rigOf(store).session.pins).toHaveLength(0);
    expect(store.getState().canUndo).toBe(false);
  });

  it('ignores a cage change that matches the current mode', async () => {
    const store = importedStore();
    const rebuilds = recordMeshRebuilds(store);
    await store.updateMeshOptions({ cage: 'outer', targetEdgeLength: 3 });
    expect(rebuilds).toEqual([]);
    expect(store.getState().canUndo).toBe(false);
  });
});

/**
 * The editor neither writes nor migrates rigs itself: it imports with the core
 * defaults and saves `session.serializeRig()`. These assertions cover the cage
 * provenance the editor therefore stores and the old-rig defaulting it inherits.
 */
describe('rig cage provenance', () => {
  it('loads the committed v2 rig as the ink cage and saves a new rig as outer', async () => {
    const svgText = readFileSync(FIXTURE_SVG, 'utf8');
    const rigText = readFileSync(FIXTURE_RIG, 'utf8');

    const loaded = await loadRig({ svg: svgText, rig: rigText });
    expect(loaded.mesh.generator.options.cage).toBe('ink');
    expect(loaded.mesh.generator.options.targetEdgeLength).toBe(1);

    // A default import (generateMesh with no options) records the outer cage and
    // ARAP, and that is exactly what Save Rig writes out.
    const parsed = parseSvg(svgText);
    const imported = createSessionFromParsed(parsed, { mesh: generateMesh(parsed) });
    expect(imported.mesh.generator.options.cage).toBe('outer');

    const saved = await serializeRig(imported, { fileName: 'ink-gesture.svg' });
    expect(saved.mesh.generator.options.cage).toBe('outer');
    expect(saved.version).toBe(2);

    // A stored rig without a `cage` field (an old rig) resolves to ink on load.
    const legacy = JSON.parse(rigText) as {
      mesh: { generator: { options: Record<string, unknown> } };
    };
    delete legacy.mesh.generator.options['cage'];
    const reloaded = await loadRig({ svg: svgText, rig: legacy });
    expect(reloaded.mesh.generator.options.cage).toBe('ink');
  });
});

describe('solver failure surfacing', () => {
  it('reports a too-dense mesh as solver-failed and keeps the editor usable', () => {
    const store = createEditorStore();
    store.completeImport(fanArtwork(1500), []);
    // Pin a leaf, not the hub: eliminating the hub would turn the reduced graph
    // into a path with a tiny bandwidth and hide the over-budget case.
    const leaf = rigOf(store).session.mesh.vertices[1]!;
    const pin = store.addPinAt(leaf.x, leaf.y);
    expect(pin).not.toBeNull();
    if (pin === null) return;

    expect(() => {
      store.beginPinDrag(pin.id);
      store.movePins({ [pin.id]: [5.5, 5] });
      store.flushPreview();
    }).not.toThrow();

    const state = store.getState();
    expect(state.rig).not.toBeNull();
    const failure = state.warnings.find((warning) => warning.code === 'solver-failed');
    expect(failure).toBeDefined();
    expect(failure?.message).toMatch(/memory budget/i);
    expect(failure?.message).toMatch(/coarser Target edge length/i);

    // The document is still editable after the rejected solve: a further drag
    // frame reports the same failure instead of throwing out of the handler.
    expect(() => {
      store.movePins({ [pin.id]: [6, 5] });
      store.flushPreview();
      store.endPinDrag();
    }).not.toThrow();
    expect(store.getState().rig).not.toBeNull();
  });
});


function addPin(store: EditorStore, x: number, y: number) {
  const pin = store.addPinAt(x, y);
  expect(pin).not.toBeNull();
  if (pin === null) throw new Error('Expected a pin to be added.');
  return pin;
}

describe('group commands', () => {
  it('creates a group from the selection and undoes it as one step', () => {
    const store = importedStore();
    const first = addPin(store, 5, 5);
    const second = addPin(store, 3, 3);
    store.selectPins([first.id, second.id]);

    const group = store.createGroup('Hands');
    expect(group).not.toBeNull();
    expect(group!.id).toBe('group-1');
    expect(group!.pinIds).toEqual([first.id, second.id]);
    expect(rigOf(store).session.getGroup('Hands')).toEqual(group);
    expect(store.getState().dirty).toBe(true);
    expect(store.getState().statusMessage).toBe('Created group “Hands”.');

    store.undo();
    expect(rigOf(store).session.getGroup('Hands')).toBeUndefined();
    expect(rigOf(store).session.pins).toHaveLength(2);
  });

  it('returns null with an empty selection and leaves history and dirty unchanged', () => {
    const store = importedStore();
    expect(store.createGroup('Hands')).toBeNull();
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().dirty).toBe(false);
  });

  it('rejects a duplicate group name without pushing history', () => {
    const store = importedStore();
    const first = addPin(store, 5, 5);
    const second = addPin(store, 3, 3);
    store.selectPins([first.id, second.id]);
    expect(store.createGroup('Hands')).not.toBeNull();
    const dirtyBefore = store.getState().dirty;

    expect(store.createGroup('Hands')).toBeNull();
    expect(rigOf(store).session.groups).toHaveLength(1);
    expect(store.getState().dirty).toBe(dirtyBefore);

    // If the failed create had pushed history, this undo would restore the
    // already-created group instead of removing it.
    store.undo();
    expect(rigOf(store).session.getGroup('Hands')).toBeUndefined();
  });

  it('loads the task-05 fixture groups and keeps group selection clean', async () => {
    const store = createEditorStore();
    const outcome = await store.loadRig({
      rig: {
        fileName: 'ink-gesture.rig.json',
        text: readFileSync(FIXTURE_RIG, 'utf8'),
      },
      svg: {
        fileName: 'ink-gesture.svg',
        text: readFileSync(FIXTURE_SVG, 'utf8'),
      },
    });

    expect(outcome).toBe('loaded');
    const state = store.getState();
    expect(state.dirty).toBe(false);
    expect(state.canUndo).toBe(false);
    expect(rigOf(store).session.groups.map((group) => group.name)).toEqual([
      'Hands',
      'Lower Body',
    ]);

    const hands = rigOf(store).session.getGroup('Hands')!;
    store.selectPins(hands.pinIds);
    expect(rigOf(store).selectedPinIds).toEqual(hands.pinIds);
    expect(rigOf(store).selectedPinId).toBe(hands.pinIds[hands.pinIds.length - 1]);

    store.selectPins([]);
    expect(rigOf(store).selectedPinIds).toEqual([]);
    expect(store.getState().dirty).toBe(false);
    expect(store.getState().canUndo).toBe(false);
  });

  it('adds selected non-members, ignores repeat adds, and undoes membership', () => {
    const store = importedStore();
    const first = addPin(store, 5, 5);
    const second = addPin(store, 3, 3);
    const third = addPin(store, 6, 4);
    store.selectPins([first.id, second.id]);
    store.createGroup('Hands');

    store.selectPins([third.id]);
    store.addSelectedToGroup('Hands');
    expect(rigOf(store).session.getGroup('Hands')!.pinIds).toEqual([
      first.id,
      second.id,
      third.id,
    ]);
    expect(store.getState().dirty).toBe(true);
    expect(store.getState().statusMessage).toBe('Added 1 pin to “Hands”.');

    // Re-adding the same selected member is a no-op with no history entry.
    store.addSelectedToGroup('Hands');
    store.undo();
    expect(rigOf(store).session.getGroup('Hands')!.pinIds).toEqual([
      first.id,
      second.id,
    ]);
  });

  it('removes selected members and ignores non-member selections', () => {
    const store = importedStore();
    const first = addPin(store, 5, 5);
    const second = addPin(store, 3, 3);
    const third = addPin(store, 6, 4);
    store.selectPins([first.id, second.id]);
    store.createGroup('Hands');

    store.selectPins([second.id]);
    store.removeSelectedFromGroup('Hands');
    expect(rigOf(store).session.getGroup('Hands')!.pinIds).toEqual([first.id]);
    store.undo();
    expect(rigOf(store).session.getGroup('Hands')!.pinIds).toEqual([
      first.id,
      second.id,
    ]);

    // A non-member selection is a no-op; the next undo removes the group rather
    // than restoring a phantom membership entry.
    store.selectPins([third.id]);
    store.removeSelectedFromGroup('Hands');
    expect(rigOf(store).session.getGroup('Hands')!.pinIds).toEqual([
      first.id,
      second.id,
    ]);
    store.undo();
    expect(rigOf(store).session.getGroup('Hands')).toBeUndefined();
  });

  it('renames a group and undoes the rename', () => {
    const store = importedStore();
    const pin = addPin(store, 5, 5);
    store.selectPins([pin.id]);
    store.createGroup('Hands');

    expect(store.renameGroup('Hands', '  Feet  ')).toEqual({ status: 'ok' });
    expect(rigOf(store).session.getGroup('Feet')).toBeDefined();
    expect(rigOf(store).session.getGroup('Hands')).toBeUndefined();

    store.undo();
    expect(rigOf(store).session.getGroup('Hands')).toBeDefined();
  });

  it('rejects group rename conflicts without history or dirty changes', () => {
    const store = importedStore();
    const first = addPin(store, 5, 5);
    const second = addPin(store, 3, 3);
    store.selectPins([first.id]);
    store.createGroup('Hands');
    store.selectPins([second.id]);
    store.createGroup('Feet');
    const dirtyBefore = store.getState().dirty;

    const result = store.renameGroup('Hands', 'Feet');
    expect(result.status).toBe('conflict');
    expect(rigOf(store).session.getGroup('Hands')).toBeDefined();
    expect(rigOf(store).session.getGroup('Feet')).toBeDefined();
    expect(store.getState().dirty).toBe(dirtyBefore);

    // Undo removes the previous successful group creation, not the failed rename.
    store.undo();
    expect(rigOf(store).session.getGroup('Feet')).toBeUndefined();
    expect(rigOf(store).session.getGroup('Hands')).toBeDefined();

    expect(store.renameGroup('Hands', '   ')).toEqual({
      status: 'invalid',
      message: 'A group name cannot be empty.',
    });
  });

  it('returns typed pin rename results and keeps failures history-free', () => {
    const store = importedStore();
    const first = addPin(store, 5, 5);
    const second = addPin(store, 3, 3);

    expect(store.renamePin(first.id, '  Wrist ')).toEqual({ status: 'ok' });
    expect(rigOf(store).session.pinByName('Wrist')).toBeDefined();
    expect(store.getState().dirty).toBe(true);

    const dirtyBefore = store.getState().dirty;
    const conflict = store.renamePin(first.id, second.name);
    expect(conflict.status).toBe('conflict');
    expect(rigOf(store).session.pinByName('Wrist')).toBeDefined();
    expect(rigOf(store).session.pinByName(second.name)).toBeDefined();
    expect(store.getState().dirty).toBe(dirtyBefore);

    // The failed rename pushed no entry: undo reverses the successful rename.
    store.undo();
    expect(rigOf(store).session.pinByName('Pin 1')).toBeDefined();

    expect(store.renamePin(second.id, '   ')).toEqual({
      status: 'invalid',
      message: 'A pin name cannot be empty.',
    });
  });

  it('deletes a group only and keeps pins, selection, and undoability', () => {
    const store = importedStore();
    const first = addPin(store, 5, 5);
    const second = addPin(store, 3, 3);
    store.selectPins([first.id, second.id]);
    store.createGroup('Hands');
    const selectionBefore = rigOf(store).selectedPinIds;

    const result = store.deleteGroup('Hands', false);
    expect(result).toMatchObject({
      name: 'Hands',
      memberCount: 2,
      deletedPins: false,
      revision: rigOf(store).revision,
    });
    expect(rigOf(store).session.groups).toEqual([]);
    expect(rigOf(store).session.pins).toHaveLength(2);
    expect(rigOf(store).selectedPinIds).toEqual(selectionBefore);
    expect(store.getState().dirty).toBe(true);

    store.undo();
    expect(rigOf(store).session.getGroup('Hands')).toBeDefined();
    expect(rigOf(store).session.pins).toHaveLength(2);
  });

  it('destructively deletes shared members, cleans selection, and undoes in one step', () => {
    const store = importedStore();
    const first = addPin(store, 5, 5);
    const second = addPin(store, 3, 3);
    const third = addPin(store, 6, 4);
    store.selectPins([first.id, second.id]);
    store.createGroup('Hands');
    store.selectPins([second.id, third.id]);
    store.createGroup('Right Side');
    store.selectPins([first.id, second.id, third.id]);

    const result = store.deleteGroup('Hands', true);
    expect(result).toMatchObject({
      name: 'Hands',
      memberCount: 2,
      deletedPins: true,
      revision: rigOf(store).revision,
    });
    expect(rigOf(store).session.pins.map((pin) => pin.id)).toEqual([third.id]);
    expect(rigOf(store).session.getGroup('Hands')).toBeUndefined();
    expect(rigOf(store).session.getGroup('Right Side')!.pinIds).toEqual([third.id]);
    expect(rigOf(store).selectedPinIds).toEqual([third.id]);
    expect(rigOf(store).selectedPinId).toBe(third.id);
    expect(store.deleteGroup('Hands', false)).toBeNull();

    store.undo();
    expect(rigOf(store).session.pins).toHaveLength(3);
    expect(rigOf(store).session.getGroup('Hands')).toBeDefined();
    expect(rigOf(store).session.getGroup('Right Side')!.pinIds).toEqual([
      second.id,
      third.id,
    ]);
    expect(rigOf(store).selectedPinIds).toEqual([first.id, second.id, third.id]);
  });

  it('removes a deleted pin from every group in one undoable step', () => {
    const store = importedStore();
    const first = addPin(store, 5, 5);
    const second = addPin(store, 3, 3);
    store.selectPins([first.id]);
    store.createGroup('Hands');
    store.selectPins([first.id, second.id]);
    store.createGroup('All');

    expect(store.deletePin(first.id)).not.toBeNull();
    expect(rigOf(store).session.getGroup('Hands')).toBeDefined();
    expect(rigOf(store).session.getGroup('Hands')!.pinIds).toEqual([]);
    expect(rigOf(store).session.getGroup('All')!.pinIds).toEqual([second.id]);

    store.undo();
    expect(rigOf(store).session.pins).toHaveLength(2);
    expect(rigOf(store).session.getGroup('Hands')!.pinIds).toEqual([first.id]);
    expect(rigOf(store).session.getGroup('All')!.pinIds).toEqual([first.id, second.id]);
  });
});
