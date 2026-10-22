import { describe, expect, it } from 'vitest';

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
