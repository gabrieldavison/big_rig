/**
 * Animation primitives for the demo.
 *
 * The core engine deliberately has no timeline. This module is the app-level
 * layer: keyframes store pin offsets relative to each pin's immutable rest
 * position, and `evaluateClip` interpolates them for a given time.
 *
 * Offsets are in source-SVG viewBox user units (`y` down), the same coordinate
 * space the rig and `RigSession` use.
 */

/** A two-dimensional offset from a pin's rest position, in viewBox units. */
export type PinOffset = readonly [number, number];

/** Easing applied to the segment that arrives at a keyframe. */
export type Easing = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out';

/** One authored moment in a clip. */
export interface ClipKeyframe {
  /** Time in milliseconds from the start of the clip. */
  readonly time: number;
  /** Easing for the span from the previous keyframe to this one. */
  readonly ease?: Easing;
  /**
   * Pin offsets at this moment. Pins not listed are at their rest position for
   * this keyframe, which also lets a clip return a pin to rest deliberately.
   */
  readonly offsets: Readonly<Record<string, PinOffset>>;
}

/** A looping or one-shot animation clip. */
export interface Clip {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** Duration in milliseconds. */
  readonly duration: number;
  readonly keyframes: readonly ClipKeyframe[];
}

const ZERO: PinOffset = [0, 0];

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function easeValue(t: number, easing: Easing): number {
  switch (easing) {
    case 'linear':
      return t;
    case 'ease-in':
      return t * t;
    case 'ease-out':
      return 1 - (1 - t) * (1 - t);
    case 'ease-in-out':
      return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
  }
}

/**
 * Evaluate a clip at `timeMs` and return every animated pin's offset.
 *
 * The returned object is a fresh record. Pins that appear in only one side of a
 * segment are interpolated from/to zero, so a keyframe that omits a pin resets
 * that pin to rest.
 */
export function evaluateClip(clip: Clip, timeMs: number): Record<string, PinOffset> {
  const keys = clip.keyframes;
  const first = keys[0];
  if (first === undefined) return {};
  if (keys.length === 1) return { ...first.offsets };

  const time = Math.min(Math.max(timeMs, 0), clip.duration);

  let index = 0;
  while (index < keys.length - 1) {
    const next = keys[index + 1];
    if (next === undefined || time <= next.time) break;
    index += 1;
  }

  const from = keys[index];
  if (from === undefined) return {};
  const to = keys[Math.min(index + 1, keys.length - 1)] ?? from;

  if (to === from) return { ...from.offsets };

  const span = to.time - from.time;
  const raw = span <= 0 ? 1 : clamp01((time - from.time) / span);
  const eased = easeValue(raw, to.ease ?? 'ease-in-out');

  const pinIds = new Set<string>([
    ...Object.keys(from.offsets),
    ...Object.keys(to.offsets),
  ]);

  const result: Record<string, PinOffset> = {};
  for (const pinId of pinIds) {
    const start = from.offsets[pinId] ?? ZERO;
    const end = to.offsets[pinId] ?? ZERO;
    result[pinId] = [
      start[0] + (end[0] - start[0]) * eased,
      start[1] + (end[1] - start[1]) * eased,
    ];
  }

  return result;
}
