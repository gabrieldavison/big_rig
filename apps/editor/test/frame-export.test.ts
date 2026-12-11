import { describe, expect, it } from 'vitest';

import { parseSvg, type RigProject } from '@big-rig/core';
import { strToU8, unzipSync, zipSync } from 'fflate';

import {
  buildFrameEntries,
  type AnimationFrame,
} from '../src/state/animation';
import {
  createEditorStore,
  projectFromState,
  type EditorStore,
} from '../src/state/editorState';
import { artworkFor, importLayer } from './projectHelpers';

const SQUARE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M1 1 H9 V9 H1 Z"/></svg>';

function firstLayer(project: RigProject) {
  const layer = project.layers[0];
  if (layer === undefined) throw new Error('Expected the imported layer.');
  return layer;
}

/** Live pin positions in layer order, for the restore assertion. */
function pinPositions(project: RigProject): [number, number][] {
  return firstLayer(project).session.pins.map((pin) => [
    pin.position.x,
    pin.position.y,
  ]);
}

function readyStore(): { store: EditorStore; pinId: string } {
  const store = createEditorStore();
  importLayer(store, artworkFor(SQUARE_SVG));
  const pin = store.addPinAt(5, 5);
  if (pin === null) throw new Error('Expected a pin at (5, 5).');
  store.flushPreview();
  return { store, pinId: pin.id };
}

function movePin(store: EditorStore, pinId: string, x: number, y: number): void {
  expect(store.movePin(pinId, x, y)).toBe(true);
  store.flushPreview();
}

/** Two frames: pin at (6, 6) then (7, 7), leaving (7, 7) live. */
function storeWithTwoFrames(): { store: EditorStore; pinId: string } {
  const { store, pinId } = readyStore();
  movePin(store, pinId, 6, 6);
  store.animationAddFrame();
  movePin(store, pinId, 7, 7);
  store.animationAddFrame();
  return { store, pinId };
}

function repeatFrames(
  frames: readonly AnimationFrame[],
  count: number,
): AnimationFrame[] {
  return Array.from(
    { length: count },
    (_, index) => frames[index % frames.length] as AnimationFrame,
  );
}

describe('buildFrameEntries', () => {
  it('serializes each frame with a numbered name and restores the live pose', () => {
    const { store } = storeWithTwoFrames();
    const state = store.getState();
    const project = projectFromState(state);
    const before = pinPositions(project);

    const entries = buildFrameEntries(project, state.animation.frames);

    expect(entries.map((entry) => entry.name)).toEqual([
      'frame-001.svg',
      'frame-002.svg',
    ]);
    for (const entry of entries) {
      expect(entry.svg.startsWith('<svg')).toBe(true);
      expect(() => parseSvg(entry.svg)).not.toThrow();
    }
    expect(pinPositions(project)).toEqual(before);
  });

  it('pads frame names to the frame count (N = 1, 5, 100)', () => {
    const { store } = storeWithTwoFrames();
    const state = store.getState();
    const frames = state.animation.frames;

    for (const count of [1, 5]) {
      const project = projectFromState(state);
      const names = buildFrameEntries(project, repeatFrames(frames, count)).map(
        (entry) => entry.name,
      );
      expect(names[0]).toBe('frame-001.svg');
      expect(names[names.length - 1]).toBe(`frame-${String(count).padStart(3, '0')}.svg`);
    }

    // Empty poses keep the 100-frame solve cheap.
    const emptyFrames: AnimationFrame[] = Array.from({ length: 100 }, (_, index) => ({
      id: `frame-${index + 1}`,
      pose: {},
    }));
    const project = projectFromState(state);
    const names = buildFrameEntries(project, emptyFrames).map((entry) => entry.name);
    expect(names[0]).toBe('frame-001.svg');
    expect(names[names.length - 1]).toBe('frame-100.svg');
  });

  it('round-trips the entries through fflate as a ZIP', () => {
    const { store } = storeWithTwoFrames();
    const state = store.getState();
    const project = projectFromState(state);
    const entries = buildFrameEntries(project, state.animation.frames);

    const zipBytes = zipSync(
      Object.fromEntries(entries.map((entry) => [entry.name, strToU8(entry.svg)])),
    );
    const unzipped = unzipSync(zipBytes);

    expect(Object.keys(unzipped)).toEqual(entries.map((entry) => entry.name));
    expect(Object.values(unzipped).map((bytes) => new TextDecoder().decode(bytes))).toEqual(
      entries.map((entry) => entry.svg),
    );
  });
});
