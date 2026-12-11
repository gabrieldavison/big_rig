import { describe, expect, it } from 'vitest';

import type { RigProject } from '@big-rig/core';

import {
  applyFramePose,
  captureFramePose,
  frameFileName,
  framePoseChanges,
  ghostPoseFor,
  nextFrameId,
  propagatePinChanges,
  setFramePose,
  type AnimationFrame,
  type FramePose,
} from '../src/state/animation';
import { createEditorStore, projectFromState } from '../src/state/editorState';
import { artworkFor, importLayer } from './projectHelpers';

const SQUARE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M1 1 H9 V9 H1 Z"/></svg>';

function firstLayer(project: RigProject) {
  const layer = project.layers[0];
  if (layer === undefined) throw new Error('Expected the imported layer.');
  return layer;
}

function setupProject() {
  const store = createEditorStore();
  const layerId = importLayer(store, artworkFor(SQUARE_SVG));
  const pin = store.addPinAt(5, 5);
  if (pin === null) throw new Error('Expected a pin at (5, 5).');
  return { store, layerId, pinId: pin.id };
}

function frame(id: string, pose: AnimationFrame['pose'] = {}): AnimationFrame {
  return { id, pose };
}

describe('frameFileName', () => {
  it('zero-pads to at least three digits and grows with the frame count', () => {
    expect(frameFileName(0, 1)).toBe('frame-001.svg');
    expect(frameFileName(9, 10)).toBe('frame-010.svg');
    expect(frameFileName(0, 100)).toBe('frame-001.svg');
    expect(frameFileName(99, 100)).toBe('frame-100.svg');
    expect(frameFileName(0, 1000)).toBe('frame-0001.svg');
  });
});

describe('ghostPoseFor', () => {
  it('returns null when there is no previous frame', () => {
    expect(ghostPoseFor([], 0)).toBeNull();
    expect(ghostPoseFor([frame('frame-1', { layer: { pin: [1, 2] } })], 0)).toBeNull();
    expect(ghostPoseFor([], -1)).toBeNull();
  });

  it('returns the previous frame pose and null past the end', () => {
    const previous = frame('frame-1', { layer: { pin: [1, 2] } });
    const frames = [previous, frame('frame-2', { layer: { pin: [3, 4] } })];
    expect(ghostPoseFor(frames, 1)).toBe(previous.pose);
    expect(ghostPoseFor(frames, 5)).toBeNull();
  });
});

describe('nextFrameId', () => {
  it('starts at frame-1 and increments past existing ids', () => {
    expect(nextFrameId([])).toBe('frame-1');
    expect(nextFrameId([frame('frame-1'), frame('frame-2')])).toBe('frame-3');
  });

  it('stays monotonic after the highest frame is deleted', () => {
    expect(nextFrameId([frame('frame-2')])).toBe('frame-3');
  });
});

describe('session-backed poses', () => {
  it('captures the live position and round-trips it through the session', () => {
    const { store, layerId, pinId } = setupProject();
    expect(store.movePin(pinId, 6, 6)).toBe(true);
    const project = projectFromState(store.getState());
    const pose = captureFramePose(project);
    expect(pose[layerId]?.[pinId]).toEqual([6, 6]);

    setFramePose(project, pose);
    expect(captureFramePose(project)).toEqual(pose);
  });

  it('setFramePose updates positions without requiring a solve', () => {
    const { store, layerId, pinId } = setupProject();
    const project = projectFromState(store.getState());
    setFramePose(project, { [layerId]: { [pinId]: [8, 8] } });
    const pin = firstLayer(project).session.pins.find(
      (candidate) => candidate.id === pinId,
    );
    expect(pin?.position).toEqual({ x: 8, y: 8 });
  });

  it('applyFramePose converges and resetPose restores rest positions', () => {
    const { store, layerId, pinId } = setupProject();
    const project = projectFromState(store.getState());
    applyFramePose(project, { [layerId]: { [pinId]: [8, 8] } });
    const session = firstLayer(project).session;
    expect(session.getDeformationField().isIdentity).toBe(false);

    session.resetPose();
    const pin = session.pins.find((candidate) => candidate.id === pinId);
    expect(pin?.position).toEqual(pin?.rest);
  });
});

describe('framePoseChanges', () => {
  it('reports moves and new pins but not equal or removed pins', () => {
    const previous: FramePose = { layer: { a: [1, 2], b: [3, 4] } };
    const current: FramePose = {
      layer: { a: [1, 2], b: [5, 6], c: [7, 8] },
      other: { d: [9, 10] },
    };
    expect(framePoseChanges(previous, current)).toEqual([
      { layerId: 'layer', pinId: 'b', position: [5, 6] },
      { layerId: 'layer', pinId: 'c', position: [7, 8] },
      { layerId: 'other', pinId: 'd', position: [9, 10] },
    ]);
    expect(framePoseChanges(previous, previous)).toEqual([]);
  });
});

describe('propagatePinChanges', () => {
  it('rewrites only later frames and clones each written tuple', () => {
    const first = frame('frame-1', { layer: { a: [1, 1], b: [2, 2] } });
    const second = frame('frame-2', { layer: { a: [1, 1], b: [2, 2] } });
    const third = frame('frame-3', { layer: { a: [1, 1], b: [2, 2] } });
    const frames = [first, second, third];

    const result = propagatePinChanges(frames, 0, [
      { layerId: 'layer', pinId: 'a', position: [9, 9] },
    ]);
    expect(result).not.toBe(frames);
    expect(result[0]).toBe(first);
    expect(result[1]?.pose.layer?.a).toEqual([9, 9]);
    expect(result[1]?.pose.layer?.b).toEqual([2, 2]);
    expect(result[2]?.pose.layer?.a).toEqual([9, 9]);
    expect(result[1]?.pose.layer).not.toBe(second.pose.layer);
    expect(result[1]?.pose.layer?.a).not.toBe(result[2]?.pose.layer?.a);
    expect(second.pose.layer?.a).toEqual([1, 1]);
  });

  it('creates missing pins and returns the same array when in sync', () => {
    const frames = [
      frame('frame-1', { layer: { a: [1, 1] } }),
      frame('frame-2', { layer: { a: [1, 1] } }),
    ];
    const created = propagatePinChanges(frames, 0, [
      { layerId: 'layer', pinId: 'b', position: [3, 4] },
    ]);
    expect(created[1]?.pose.layer?.b).toEqual([3, 4]);

    expect(
      propagatePinChanges(frames, 0, [
        { layerId: 'layer', pinId: 'a', position: [1, 1] },
      ]),
    ).toBe(frames);
    expect(
      propagatePinChanges(frames, 1, [
        { layerId: 'layer', pinId: 'a', position: [5, 5] },
      ]),
    ).toBe(frames);
    expect(propagatePinChanges(frames, 0, [])).toBe(frames);
  });
});
