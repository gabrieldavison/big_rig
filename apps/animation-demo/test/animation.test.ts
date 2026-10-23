import { describe, expect, it } from 'vitest';

import {
  createSessionFromParsed,
  generateMesh,
  parseSvg,
} from '@big-rig/core';

import { evaluateClip, type Clip } from '../src/animation';
import { buildClips } from '../src/clips';

const linearClip: Clip = {
  id: 'test',
  name: 'Test',
  description: '',
  duration: 1000,
  keyframes: [
    { time: 0, offsets: { 'pin-a': [0, 0] } },
    { time: 1000, ease: 'linear', offsets: { 'pin-a': [10, 20] } },
  ],
};

describe('evaluateClip', () => {
  it('interpolates a linear segment', () => {
    expect(evaluateClip(linearClip, 500)).toEqual({ 'pin-a': [5, 10] });
  });

  it('hits the destination keyframe exactly at its time', () => {
    expect(evaluateClip(linearClip, 1000)).toEqual({ 'pin-a': [10, 20] });
  });

  it('clamps time before the first keyframe and after the clip end', () => {
    expect(evaluateClip(linearClip, -500)).toEqual({ 'pin-a': [0, 0] });
    expect(evaluateClip(linearClip, 5000)).toEqual({ 'pin-a': [10, 20] });
  });

  it('interpolates a pin missing from one side from/to rest', () => {
    const clip: Clip = {
      id: 'missing',
      name: 'Missing',
      description: '',
      duration: 1000,
      keyframes: [
        { time: 0, offsets: { 'pin-a': [4, 4] } },
        { time: 1000, ease: 'linear', offsets: { 'pin-b': [8, 8] } },
      ],
    };

    expect(evaluateClip(clip, 500)).toEqual({
      'pin-a': [2, 2],
      'pin-b': [4, 4],
    });
  });

  it('is symmetric at the midpoint of an ease-in-out segment', () => {
    const clip: Clip = {
      ...linearClip,
      keyframes: [
        { time: 0, offsets: { 'pin-a': [0, 0] } },
        { time: 1000, ease: 'ease-in-out', offsets: { 'pin-a': [10, 20] } },
      ],
    };

    expect(evaluateClip(clip, 500)).toEqual({ 'pin-a': [5, 10] });
  });
});

describe('buildClips', () => {
  it('includes the saved rig pose as an offset keyframe', () => {
    const saved = { 'pin-3': [-5, 3.5] } as const;
    const clips = buildClips(saved);
    const savedClip = clips.find((clip) => clip.id === 'saved-pose');

    expect(savedClip).toBeDefined();
    if (savedClip === undefined) return;

    expect(evaluateClip(savedClip, 700)).toEqual({ 'pin-3': [-5, 3.5] });
  });

  it('returns every clip with a positive duration and ordered keyframes', () => {
    const clips = buildClips({});

    expect(clips.length).toBeGreaterThan(0);
    for (const clip of clips) {
      expect(clip.duration).toBeGreaterThan(0);
      for (let index = 1; index < clip.keyframes.length; index += 1) {
        const previous = clip.keyframes[index - 1];
        const current = clip.keyframes[index];
        expect(previous).toBeDefined();
        expect(current).toBeDefined();
        if (previous === undefined || current === undefined) continue;
        expect(current.time).toBeGreaterThanOrEqual(previous.time);
      }
    }
  });
});


describe('playback and scrubbing', () => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">' +
    '<path d="M1 1 H19 V19 H1 Z" fill="#000"/></svg>';

  function createAnimatedSession() {
    const parsed = parseSvg(svg);
    const mesh = generateMesh(parsed);
    const session = createSessionFromParsed(parsed, { mesh });
    const anchor = session.addPin({ x: 3, y: 3, fixed: true, name: 'anchor' });
    const hand = session.addPin({ x: 10, y: 10, name: 'hand' });
    return { session, anchor: anchor.id, hand: hand.id };
  }

  function moveTo(
    session: ReturnType<typeof createAnimatedSession>['session'],
    handId: string,
    timeMs: number,
  ): void {
    const fraction = timeMs / 1000;
    session.setPins({ [handId]: [10 + fraction * 4, 10 + fraction * 2] });
  }

  it('makes a paused/scrubbed frame at T equal a paused playback render at T', () => {
    const played = createAnimatedSession();
    moveTo(played.session, played.hand, 0);
    played.session.solve({ converge: true });

    // Continuous playback uses the bounded continuation on each frame.
    for (let time = 100; time <= 1000; time += 100) {
      moveTo(played.session, played.hand, time);
      played.session.solve();
    }

    // Pausing/seeking at T re-renders with the explicit full solve.
    moveTo(played.session, played.hand, 1000);
    const paused = played.session.solve({ converge: true });

    const scrubbed = createAnimatedSession();
    moveTo(scrubbed.session, scrubbed.hand, 1000);
    const seeked = scrubbed.session.solve({ converge: true });

    // Both solves reach the configured tolerance, but they start from different
    // poses (warm playback vs cold from rest), so compare up to that tolerance.
    const bbox = played.session.mesh.stats.bbox;
    const tolerance =
      played.session.solver.tolerance *
      Math.hypot(bbox.maxX - bbox.minX, bbox.maxY - bbox.minY);
    let maxDelta = 0;
    for (let index = 0; index < paused.positions.length; index += 2) {
      maxDelta = Math.max(
        maxDelta,
        Math.hypot(
          paused.positions[index]! - seeked.positions[index]!,
          paused.positions[index + 1]! - seeked.positions[index + 1]!,
        ),
      );
    }
    expect(maxDelta).toBeLessThanOrEqual(tolerance);
  });
});
