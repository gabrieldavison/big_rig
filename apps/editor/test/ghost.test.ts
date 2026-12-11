import { describe, expect, it } from 'vitest';

import { computeGhostPreviewPaths } from '../src/state/animation';
import { createEditorStore } from '../src/state/editorState';
import { artworkFor, importLayer } from './projectHelpers';

const SQUARE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M1 1 H9 V9 H1 Z"/></svg>';

describe('computeGhostPreviewPaths', () => {
  it('returns per-layer paths without mutating the live pose, previews, or field', () => {
    const store = createEditorStore();
    const layerId = importLayer(store, artworkFor(SQUARE_SVG));
    const pin = store.addPinAt(5, 5);
    if (pin === null) throw new Error('Expected a pin at (5, 5).');

    expect(store.movePin(pin.id, 6, 6)).toBe(true);
    store.flushPreview();
    store.animationAddFrame();

    expect(store.movePin(pin.id, 7, 7)).toBe(true);
    store.flushPreview();
    store.animationAddFrame();

    const state = store.getState();
    const ghost = store.animationGhostPose();
    if (ghost === null) throw new Error('Expected a ghost for the second frame.');

    const layer = state.layers[0];
    if (layer === undefined || layer.rig === null || layer.artwork === null) {
      throw new Error('Expected a ready layer.');
    }
    const positionsBefore = layer.rig.session.pins.map((candidate) => ({
      id: candidate.id,
      x: candidate.position.x,
      y: candidate.position.y,
    }));
    const previewsBefore = layer.rig.previewPaths;
    const fieldBefore = layer.rig.field;

    const paths = computeGhostPreviewPaths(state, ghost);

    expect(Object.keys(paths)).toEqual([layerId]);
    expect(paths[layerId]).toHaveLength(layer.artwork.parsed.paths.length);
    const ghostPath = paths[layerId]?.[0];
    expect(typeof ghostPath).toBe('string');
    expect(ghostPath).not.toBe(layer.artwork.parsed.paths[0]?.originalPathData);

    const positionsAfter = layer.rig.session.pins.map((candidate) => ({
      id: candidate.id,
      x: candidate.position.x,
      y: candidate.position.y,
    }));
    expect(positionsAfter).toEqual(positionsBefore);
    expect(layer.rig.previewPaths).toBe(previewsBefore);
    expect(layer.rig.field).toBe(fieldBefore);
  });
});
