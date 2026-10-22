/**
 * Authored clips for the `ink-gesture` fixture.
 *
 * Pin IDs come from `fixtures/ink-gesture.rig.json`:
 *   pin-3 Right Hand, pin-4 Left Hand, pin-5 Left Leg, pin-6 Right Foot.
 *
 * Every offset is relative to that pin's rest position, so the clips remain
 * valid if the rest pose is re-authored. The `saved` offsets are passed in from
 * the rig's stored pose, demonstrating how a saved static pose can become a
 * keyframe.
 */

import type { Clip, PinOffset } from './animation';

const RIGHT_HAND = 'pin-3';
const LEFT_HAND = 'pin-4';
const LEFT_LEG = 'pin-5';
const RIGHT_FOOT = 'pin-6';

/** Build the demo's clip list, including a clip derived from the saved rig pose. */
export function buildClips(saved: Readonly<Record<string, PinOffset>>): readonly Clip[] {
  return [
    {
      id: 'wave',
      name: 'Wave',
      description:
        'A one-armed wave. Offset keyframes on the right-hand pin are eased and looped by the demo clock.',
      duration: 2400,
      keyframes: [
        { time: 0, offsets: {} },
        {
          time: 600,
          ease: 'ease-out',
          offsets: { [RIGHT_HAND]: [-7, -5], [LEFT_HAND]: [1, 0] },
        },
        {
          time: 1100,
          ease: 'ease-in-out',
          offsets: { [RIGHT_HAND]: [3, -11], [LEFT_HAND]: [0, 0], [LEFT_LEG]: [0, 1] },
        },
        {
          time: 1600,
          ease: 'ease-in-out',
          offsets: { [RIGHT_HAND]: [-5, 1], [LEFT_LEG]: [0, 0] },
        },
        {
          time: 2000,
          ease: 'ease-in-out',
          offsets: { [RIGHT_HAND]: [4, -6] },
        },
        { time: 2400, ease: 'ease-in-out', offsets: {} },
      ],
    },
    {
      id: 'stride',
      name: 'Stride',
      description:
        'Opposing hand and foot offsets make the drawing feel like it is walking in place. First and last keyframes match for a seamless loop.',
      duration: 2000,
      keyframes: [
        {
          time: 0,
          offsets: {
            [LEFT_HAND]: [7, -2],
            [RIGHT_HAND]: [-5, 2],
            [LEFT_LEG]: [-3, 3],
            [RIGHT_FOOT]: [4, -2],
          },
        },
        {
          time: 500,
          ease: 'ease-in-out',
          offsets: {
            [LEFT_HAND]: [4, 1],
            [RIGHT_HAND]: [-2, -2],
            [LEFT_LEG]: [1, -1],
            [RIGHT_FOOT]: [1, 2],
          },
        },
        {
          time: 1000,
          ease: 'ease-in-out',
          offsets: {
            [LEFT_HAND]: [-4, 2],
            [RIGHT_HAND]: [6, -2],
            [LEFT_LEG]: [2, -2],
            [RIGHT_FOOT]: [-3, 4],
          },
        },
        {
          time: 1500,
          ease: 'ease-in-out',
          offsets: {
            [LEFT_HAND]: [-2, -1],
            [RIGHT_HAND]: [2, 1],
            [LEFT_LEG]: [0, 2],
            [RIGHT_FOOT]: [1, 0],
          },
        },
        {
          time: 2000,
          ease: 'ease-in-out',
          offsets: {
            [LEFT_HAND]: [7, -2],
            [RIGHT_HAND]: [-5, 2],
            [LEFT_LEG]: [-3, 3],
            [RIGHT_FOOT]: [4, -2],
          },
        },
      ],
    },
    {
      id: 'breathe',
      name: 'Breathe',
      description:
        'Small, slow offsets in opposite directions. The mesh solve makes the whole drawing follow rather than moving isolated points.',
      duration: 3200,
      keyframes: [
        { time: 0, offsets: {} },
        {
          time: 800,
          ease: 'ease-out',
          offsets: {
            [LEFT_HAND]: [0, -3],
            [RIGHT_HAND]: [0, -3],
            [LEFT_LEG]: [0, 1],
            [RIGHT_FOOT]: [0, 1],
          },
        },
        {
          time: 1600,
          ease: 'ease-in-out',
          offsets: {
            [LEFT_HAND]: [2, -1],
            [RIGHT_HAND]: [-2, -1],
            [LEFT_LEG]: [1, -1],
            [RIGHT_FOOT]: [-1, -1],
          },
        },
        {
          time: 2400,
          ease: 'ease-in-out',
          offsets: {
            [LEFT_HAND]: [-1, 2],
            [RIGHT_HAND]: [1, 2],
            [LEFT_LEG]: [-1, 1],
            [RIGHT_FOOT]: [1, 1],
          },
        },
        { time: 3200, ease: 'ease-in-out', offsets: {} },
      ],
    },
    {
      id: 'saved-pose',
      name: 'Saved pose',
      description:
        'The pose stored in ink-gesture.rig.json becomes a keyframe. The demo reads the saved positions, resets the session to rest, then eases into and out of the saved offsets.',
      duration: 2400,
      keyframes: [
        { time: 0, offsets: {} },
        { time: 700, ease: 'ease-out', offsets: saved },
        { time: 1500, ease: 'ease-in-out', offsets: saved },
        { time: 2400, ease: 'ease-in-out', offsets: {} },
      ],
    },
  ];
}
