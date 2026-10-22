import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  createSessionFromParsed,
  generateMesh,
  loadRig,
  parseSvg,
  serializeRig,
  type MeshOptions,
} from '@big-rig/core';

import { resolveWorkingViewBox } from '../src/import/viewBox';
import {
  createEditorStore,
  type EditorStore,
  type ImportedArtwork,
  type RigEditorState,
} from '../src/state/editorState';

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
function recordSolveModes(store: EditorStore): { interactive: (boolean | undefined)[] } {
  const session = rigOf(store).session;
  const record: { interactive: (boolean | undefined)[] } = { interactive: [] };
  const original = session.solve.bind(session);
  session.solve = (options) => {
    record.interactive.push(options?.interactive);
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

    // Pointer-up ends the transaction and re-solves non-interactively, so the
    // committed pose is the fully converged one.
    store.endPinDrag();
    expect(solveModes.interactive).toEqual([true, true, false]);
    expect(rigOf(store).posed).toBe(true);

    // A non-drag edit (an arrow nudge) is also a full solve.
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
    // frame changes the solver input (pin strengths), so each frame must solve
    // fully; a single warm-started step would land far from the converged pose.
    store.beginPinStrengthEdit(pin.id);
    store.setPinStrength(pin.id, 0.8);
    store.flushPreview();
    store.setPinStrength(pin.id, 0.35);
    store.flushPreview();
    store.endPinStrengthEdit();
    expect(solveModes.interactive).toEqual([false, false, false]);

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
  it('loads the committed v1 rig as the ink cage and saves a new rig as outer', async () => {
    const svgText = readFileSync(FIXTURE_SVG, 'utf8');
    const rigText = readFileSync(FIXTURE_RIG, 'utf8');

    const loaded = await loadRig({ svg: svgText, rig: rigText });
    expect(loaded.mesh.generator.options.cage).toBe('ink');
    expect(loaded.mesh.generator.options.targetEdgeLength).toBe(1);
    expect(loaded.solver.type).toBe('mls');

    // A default import (generateMesh with no options) records the outer cage and
    // ARAP, and that is exactly what Save Rig writes out.
    const parsed = parseSvg(svgText);
    const imported = createSessionFromParsed(parsed, { mesh: generateMesh(parsed) });
    expect(imported.mesh.generator.options.cage).toBe('outer');
    expect(imported.solver.type).toBe('arap');

    const saved = await serializeRig(imported, { fileName: 'ink-gesture.svg' });
    expect(saved.mesh.generator.options.cage).toBe('outer');
    expect(saved.solver.type).toBe('arap');
    expect(saved.version).toBe(1);

    // A stored rig without a `cage` field (an old rig) resolves to ink on load.
    const legacy = JSON.parse(rigText) as {
      mesh: { generator: { options: Record<string, unknown> } };
    };
    delete legacy.mesh.generator.options['cage'];
    const reloaded = await loadRig({ svg: svgText, rig: legacy });
    expect(reloaded.mesh.generator.options.cage).toBe('ink');
  });
});
