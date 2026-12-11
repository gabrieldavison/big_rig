import { describe, expect, it, vi } from 'vitest';

import {
  createEditorStore,
  type EditorStore,
} from '../src/state/editorState';
import { artworkFor, importLayer } from './projectHelpers';

const SQUARE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M1 1 H9 V9 H1 Z"/></svg>';

function readyStore(): { store: EditorStore; layerId: string; pinId: string } {
  const store = createEditorStore();
  const layerId = importLayer(store, artworkFor(SQUARE_SVG));
  const pin = store.addPinAt(5, 5);
  if (pin === null) throw new Error('Expected a pin at (5, 5).');
  store.flushPreview();
  return { store, layerId, pinId: pin.id };
}

function movePin(store: EditorStore, pinId: string, x: number, y: number): void {
  expect(store.movePin(pinId, x, y)).toBe(true);
  store.flushPreview();
}

function pinPosition(store: EditorStore, pinId: string): [number, number] {
  const layer = store.getState().layers.find((candidate) => candidate.rig !== null);
  const pin = layer?.rig?.session.pins.find((candidate) => candidate.id === pinId);
  if (pin === undefined) throw new Error(`Expected pin ${pinId}.`);
  return [pin.position.x, pin.position.y];
}

function framePose(
  store: EditorStore,
  layerId: string,
  pinId: string,
  index: number,
): [number, number] | undefined {
  return store.getState().animation.frames[index]?.pose[layerId]?.[pinId];
}

describe('animationAddFrame', () => {
  it('captures the live pose and appends distinct frames after the active one', () => {
    const { store, layerId, pinId } = readyStore();

    movePin(store, pinId, 6, 6);
    store.animationAddFrame();
    expect(store.getState().animation.frames).toHaveLength(1);
    expect(store.getState().animation.activeIndex).toBe(0);
    expect(framePose(store, layerId, pinId, 0)).toEqual([6, 6]);

    movePin(store, pinId, 7, 7);
    store.animationAddFrame();
    expect(store.getState().animation.frames).toHaveLength(2);
    expect(store.getState().animation.activeIndex).toBe(1);
    expect(framePose(store, layerId, pinId, 0)).toEqual([6, 6]);
    expect(framePose(store, layerId, pinId, 1)).toEqual([7, 7]);
  });
});

describe('animationSelectFrame', () => {
  it('re-applies frames and captures the outgoing pose when switching', () => {
    const { store, layerId, pinId } = readyStore();

    movePin(store, pinId, 6, 6);
    store.animationAddFrame();
    movePin(store, pinId, 7, 7);
    store.animationAddFrame();

    store.animationSelectFrame(0);
    expect(store.getState().animation.activeIndex).toBe(0);
    expect(pinPosition(store, pinId)).toEqual([6, 6]);

    movePin(store, pinId, 8, 8);
    store.animationSelectFrame(1);
    expect(pinPosition(store, pinId)).toEqual([7, 7]);
    expect(framePose(store, layerId, pinId, 0)).toEqual([8, 8]);

    store.animationSelectFrame(0);
    expect(pinPosition(store, pinId)).toEqual([8, 8]);
    expect(framePose(store, layerId, pinId, 1)).toEqual([7, 7]);
  });

  it('does not grow undo history but marks the project dirty', () => {
    const { store, pinId } = readyStore();
    movePin(store, pinId, 6, 6);
    store.animationAddFrame();

    const before = store.getState();
    store.animationSelectFrame(0);
    expect(store.getState().canUndo).toBe(before.canUndo);
    expect(store.getState().dirty).toBe(true);

    const derived = createEditorStore({
      ...store.getState(),
      dirty: false,
      canUndo: false,
      canRedo: false,
    });
    derived.animationSelectFrame(0);
    expect(derived.getState().dirty).toBe(true);
    expect(derived.getState().canUndo).toBe(false);
  });
});

describe('animationDuplicateFrame', () => {
  it('inserts a deep-copied frame after the active one and selects it', () => {
    const { store, layerId, pinId } = readyStore();
    movePin(store, pinId, 6, 6);
    store.animationAddFrame();

    store.animationDuplicateFrame();
    const frames = store.getState().animation.frames;
    expect(frames).toHaveLength(2);
    expect(store.getState().animation.activeIndex).toBe(1);
    expect(frames[1]?.pose).toEqual(frames[0]?.pose);
    expect(frames[1]?.pose).not.toBe(frames[0]?.pose);
    expect(frames[1]?.pose[layerId]).not.toBe(frames[0]?.pose[layerId]);
    expect(framePose(store, layerId, pinId, 1)).toEqual([6, 6]);
  });
});

describe('animationDeleteFrame', () => {
  it('repairs the active index across middle, active, and last deletions', () => {
    const { store } = readyStore();
    store.animationAddFrame();
    store.animationAddFrame();
    store.animationAddFrame();
    expect(store.getState().animation.activeIndex).toBe(2);

    store.animationDeleteFrame(1);
    expect(store.getState().animation.frames.map((frame) => frame.id)).toEqual([
      'frame-1',
      'frame-3',
    ]);
    expect(store.getState().animation.activeIndex).toBe(1);

    store.animationDeleteFrame(1);
    expect(store.getState().animation.frames.map((frame) => frame.id)).toEqual([
      'frame-1',
    ]);
    expect(store.getState().animation.activeIndex).toBe(0);

    store.animationDeleteFrame(0);
    expect(store.getState().animation.frames).toHaveLength(0);
    expect(store.getState().animation.activeIndex).toBe(-1);
  });

  it('keeps the active index when deleting a frame after it', () => {
    const { store } = readyStore();
    store.animationAddFrame();
    store.animationAddFrame();
    store.animationAddFrame();
    store.animationSelectFrame(0);

    store.animationDeleteFrame(1);
    expect(store.getState().animation.activeIndex).toBe(0);
    expect(store.getState().animation.frames.map((frame) => frame.id)).toEqual([
      'frame-1',
      'frame-3',
    ]);
  });
});

describe('animationStep', () => {
  it('clamps at both ends of the timeline', () => {
    const { store } = readyStore();
    store.animationAddFrame();
    store.animationAddFrame();
    expect(store.getState().animation.activeIndex).toBe(1);

    store.animationStep(1);
    expect(store.getState().animation.activeIndex).toBe(1);
    store.animationStep(-1);
    expect(store.getState().animation.activeIndex).toBe(0);
    store.animationStep(-1);
    expect(store.getState().animation.activeIndex).toBe(0);
  });
});

describe('animationSetFps', () => {
  it('clamps the rate to 1–60 and ignores non-finite input', () => {
    const { store } = readyStore();
    store.animationSetFps(0);
    expect(store.getState().animation.fps).toBe(1);
    store.animationSetFps(100);
    expect(store.getState().animation.fps).toBe(60);
    store.animationSetFps(24);
    expect(store.getState().animation.fps).toBe(24);
    store.animationSetFps(Number.NaN);
    expect(store.getState().animation.fps).toBe(24);
    store.animationSetFps(Number.POSITIVE_INFINITY);
    expect(store.getState().animation.fps).toBe(24);
  });
});

describe('animationSetLoop', () => {
  it('defaults to false and updates only the loop flag', () => {
    const { store, pinId } = readyStore();
    expect(store.getState().animation.loop).toBe(false);

    movePin(store, pinId, 6, 6);
    store.animationAddFrame();
    movePin(store, pinId, 7, 7);
    store.animationAddFrame();
    store.animationSelectFrame(0);
    const before = store.getState().animation;

    store.animationSetLoop(true);
    let after = store.getState().animation;
    expect(after.loop).toBe(true);
    expect(after.frames).toBe(before.frames);
    expect(after.activeIndex).toBe(before.activeIndex);
    expect(after.fps).toBe(before.fps);

    store.animationSetLoop(false);
    after = store.getState().animation;
    expect(after.loop).toBe(false);
    expect(after.frames).toBe(before.frames);
    expect(after.activeIndex).toBe(before.activeIndex);
    expect(after.fps).toBe(before.fps);
  });
});

describe('looping playback', () => {
  it('wraps to frame 0 and keeps playing until paused', () => {
    const { store } = readyStore();
    store.animationAddFrame();
    store.animationAddFrame();
    store.animationSetLoop(true);
    store.animationSelectFrame(0);

    const fps = store.getState().animation.fps;
    const tickMs = 1000 / fps + 1;

    vi.useFakeTimers();
    try {
      store.animationTogglePlay();
      expect(store.getState().animation.playing).toBe(true);

      vi.advanceTimersByTime(tickMs);
      expect(store.getState().animation.activeIndex).toBe(1);
      expect(store.getState().animation.playing).toBe(true);

      vi.advanceTimersByTime(tickMs);
      expect(store.getState().animation.activeIndex).toBe(0);
      expect(store.getState().animation.playing).toBe(true);

      store.animationPause();
      expect(store.getState().animation.playing).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('animationGhostPose', () => {
  it('returns the previous frame pose and null at the start or when empty', () => {
    const { store, layerId, pinId } = readyStore();
    expect(store.animationGhostPose()).toBeNull();

    movePin(store, pinId, 6, 6);
    store.animationAddFrame();
    expect(store.animationGhostPose()).toBeNull();

    movePin(store, pinId, 7, 7);
    store.animationAddFrame();
    expect(store.getState().animation.activeIndex).toBe(1);
    expect(store.animationGhostPose()).toEqual({
      [layerId]: { [pinId]: [6, 6] },
    });

    store.animationSelectFrame(0);
    expect(store.animationGhostPose()).toBeNull();
  });
});
