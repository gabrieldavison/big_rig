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
}

export const initialAnimationState: AnimationState = {
  frames: [],
  activeIndex: -1,
  fps: 12,
  playing: false,
  loop: false,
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
