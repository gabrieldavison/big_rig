import { exportProjectSVG } from '@big-rig/core';
import type { RigProject, SessionSnapshot } from '@big-rig/core';
import { deformedPathData, PREVIEW_CURVE_TOLERANCE } from '@big-rig/view';

import type { EditorState } from './editorState';

/** Per-frame, per-layer pin positions in layer-local viewBox units. */
export type FramePose = Record<string, Record<string, [number, number]>>;

/** One whole-scene pose snapshot. */
export interface AnimationFrame {
  id: string;
  pose: FramePose;
}

/** Session-only animation timeline state. */
export interface AnimationState {
  frames: AnimationFrame[];
  /** Index into `frames`; -1 when the timeline is empty. */
  activeIndex: number;
  /** Playback frames per second. */
  fps: number;
  playing: boolean;
  /** Wrap playback from the last frame back to the first. */
  loop: boolean;
  /**
   * Write a moved pin's absolute position into every later frame (session-only,
   * on by default). The active frame itself is captured on frame switch.
   */
  propagateEdits: boolean;
}

export const initialAnimationState: AnimationState = {
  frames: [],
  activeIndex: -1,
  fps: 12,
  playing: false,
  loop: false,
  propagateEdits: true,
};

/** Snapshot every layer's pin positions, keyed by layer id then pin id. */
export function captureFramePose(project: RigProject): FramePose {
  const pose: FramePose = {};
  for (const layer of project.layers) {
    const pins: Record<string, [number, number]> = {};
    for (const pin of layer.session.pins) {
      pins[pin.id] = [pin.position.x, pin.position.y];
    }
    pose[layer.id] = pins;
  }
  return pose;
}

/** Set every layer's pin positions from `pose` without solving. */
export function setFramePose(project: RigProject, pose: FramePose): void {
  for (const layer of project.layers) {
    layer.session.resetPose();
    layer.session.setPins(pose[layer.id] ?? {});
  }
}

/**
 * Whether a stored frame pose still matches the live project pose.
 *
 * Compares layer/pin keys and coordinates without allocating, including extra
 * keys in either direction. Used to keep the frame list reference stable while
 * playback re-applies an unchanged pose.
 */
export function framePoseMatchesProject(
  project: RigProject,
  pose: FramePose,
): boolean {
  if (Object.keys(pose).length !== project.layers.length) return false;
  for (const layer of project.layers) {
    const pins = pose[layer.id];
    if (pins === undefined) return false;
    if (Object.keys(pins).length !== layer.session.pins.length) return false;
    for (const pin of layer.session.pins) {
      const position = pins[pin.id];
      if (position === undefined) return false;
      if (position[0] !== pin.position.x || position[1] !== pin.position.y) {
        return false;
      }
    }
  }
  return true;
}

/** One pin whose live position should be written into later frames. */
export interface PinPoseChange {
  layerId: string;
  pinId: string;
  position: [number, number];
}

/**
 * Pins in `current` whose position is new or different from `previous`.
 *
 * Only layers/pins present in `current` are considered; removed pins do not
 * produce a change. Returned positions are fresh tuples.
 */
export function framePoseChanges(
  previous: FramePose,
  current: FramePose,
): PinPoseChange[] {
  const changes: PinPoseChange[] = [];
  for (const [layerId, pins] of Object.entries(current)) {
    const previousPins = previous[layerId];
    for (const [pinId, position] of Object.entries(pins)) {
      const before = previousPins?.[pinId];
      if (
        before !== undefined &&
        before[0] === position[0] &&
        before[1] === position[1]
      ) {
        continue;
      }
      changes.push({ layerId, pinId, position: [position[0], position[1]] });
    }
  }
  return changes;
}

function clonePose(pose: FramePose): FramePose {
  const copy: FramePose = {};
  for (const [layerId, pins] of Object.entries(pose)) {
    const layerPins: Record<string, [number, number]> = {};
    for (const [pinId, position] of Object.entries(pins)) {
      layerPins[pinId] = [position[0], position[1]];
    }
    copy[layerId] = layerPins;
  }
  return copy;
}

/**
 * Overwrite `changes` in every frame with index greater than `fromIndex`.
 *
 * Returns a new array only when something changed, else the same array. Never
 * mutates the inputs: each written pose is copied and each written tuple is a
 * fresh array, so frames never share position arrays.
 */
export function propagatePinChanges(
  frames: readonly AnimationFrame[],
  fromIndex: number,
  changes: readonly PinPoseChange[],
): AnimationFrame[] {
  if (changes.length === 0) return frames as AnimationFrame[];
  let result: AnimationFrame[] | null = null;
  for (let index = fromIndex + 1; index < frames.length; index += 1) {
    const frame = frames[index];
    if (frame === undefined) continue;
    let pose: FramePose | null = null;
    for (const change of changes) {
      const current =
        pose?.[change.layerId]?.[change.pinId] ??
        frame.pose[change.layerId]?.[change.pinId];
      if (
        current !== undefined &&
        current[0] === change.position[0] &&
        current[1] === change.position[1]
      ) {
        continue;
      }
      if (pose === null) pose = clonePose(frame.pose);
      const layerPins = pose[change.layerId] ?? (pose[change.layerId] = {});
      layerPins[change.pinId] = [change.position[0], change.position[1]];
    }
    if (pose === null) continue;
    if (result === null) result = frames.slice();
    result[index] = { ...frame, pose };
  }
  return result ?? (frames as AnimationFrame[]);
}

/** Set and fully converge every layer to `pose` (deterministic frame apply). */
export function applyFramePose(project: RigProject, pose: FramePose): void {
  setFramePose(project, pose);
  for (const layer of project.layers) {
    layer.session.solve({ converge: true });
  }
}

const FRAME_ID_PATTERN = /^frame-(\d+)$/;

/** Next monotonic frame id; deleted ids are never reused. */
export function nextFrameId(frames: readonly AnimationFrame[]): string {
  let max = 0;
  for (const frame of frames) {
    const match = FRAME_ID_PATTERN.exec(frame.id);
    const digits = match?.[1];
    if (digits === undefined) continue;
    const value = Number.parseInt(digits, 10);
    if (Number.isFinite(value) && value > max) max = value;
  }
  return `frame-${max + 1}`;
}

/** Zero-padded frame file name for export. */
export function frameFileName(index: number, count: number): string {
  const width = Math.max(3, String(count).length);
  return `frame-${String(index + 1).padStart(width, '0')}.svg`;
}

/** One exported frame: its ZIP entry name and serialized SVG payload. */
export interface FrameEntry {
  name: string;
  svg: string;
}

/**
 * Serialize every frame through the standard WYSIWYG export pipeline, then
 * restore the live session pose. Read-only: history, dirty state and the
 * active pose are unchanged on return (and on a mid-loop throw).
 */
export function buildFrameEntries(
  project: RigProject,
  frames: readonly AnimationFrame[],
): FrameEntry[] {
  const snapshots = new Map<string, SessionSnapshot>();
  for (const layer of project.layers) {
    snapshots.set(layer.id, layer.session.snapshot());
  }

  const entries: FrameEntry[] = [];
  try {
    for (const [index, frame] of frames.entries()) {
      applyFramePose(project, frame.pose);
      entries.push({
        name: frameFileName(index, frames.length),
        svg: exportProjectSVG(project).svg,
      });
    }
  } finally {
    for (const layer of project.layers) {
      const snapshot = snapshots.get(layer.id);
      if (snapshot !== undefined) layer.session.restore(snapshot);
    }
  }

  return entries;
}

/** Pose to show as an onion-skin ghost: the frame before the active one. */
export function ghostPoseFor(
  frames: readonly AnimationFrame[],
  activeIndex: number,
): FramePose | null {
  return frames[activeIndex - 1]?.pose ?? null;
}

/**
 * Compute the ghost's per-layer preview paths without disturbing the live
 * session: each layer is snapshotted, posed and fully solved, then restored.
 */
export function computeGhostPreviewPaths(
  state: EditorState,
  ghostPose: FramePose,
): Record<string, (string | null)[]> {
  const result: Record<string, (string | null)[]> = {};
  for (const layer of state.layers) {
    if (layer.rig === null || layer.artwork === null) continue;
    const session = layer.rig.session;
    const snapshot = session.snapshot();
    try {
      session.resetPose();
      session.setPins(ghostPose[layer.id] ?? {});
      const field = session.solve({ converge: true });
      result[layer.id] = deformedPathData(layer.rig.parsed, field, {
        tolerance: PREVIEW_CURVE_TOLERANCE,
      });
    } finally {
      session.restore(snapshot);
    }
  }
  return result;
}
