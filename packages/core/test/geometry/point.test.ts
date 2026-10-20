import { describe, expect, it } from 'vitest';

import {
  add,
  approximatelyEqual,
  cross,
  distance,
  dot,
  length,
  lerp,
  rotate,
  scale,
  subtract,
} from '../../src/index';

describe('point and vector helpers', () => {
  it('adds, subtracts, and scales points', () => {
    expect(add({ x: 1, y: 2 }, { x: 3, y: 4 })).toEqual({ x: 4, y: 6 });
    expect(subtract({ x: 1, y: 2 }, { x: 3, y: 4 })).toEqual({ x: -2, y: -2 });
    expect(scale({ x: 1, y: -2 }, 3)).toEqual({ x: 3, y: -6 });
  });

  it('computes dot, cross, length, and distance', () => {
    expect(dot({ x: 1, y: 2 }, { x: 3, y: 4 })).toBe(11);
    expect(cross({ x: 1, y: 0 }, { x: 0, y: 1 })).toBe(1);
    expect(length({ x: 3, y: 4 })).toBe(5);
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });

  it('interpolates and rotates points', () => {
    expect(lerp({ x: 0, y: 0 }, { x: 10, y: 20 }, 0.25)).toEqual({ x: 2.5, y: 5 });

    const rotated = rotate({ x: 1, y: 0 }, Math.PI / 2);
    expect(rotated.x).toBeCloseTo(0, 12);
    expect(rotated.y).toBeCloseTo(1, 12);

    const aroundCenter = rotate({ x: 2, y: 0 }, Math.PI, { x: 1, y: 0 });
    expect(aroundCenter.x).toBeCloseTo(0, 12);
    expect(aroundCenter.y).toBeCloseTo(0, 12);
  });

  it('compares points with an epsilon', () => {
    expect(approximatelyEqual({ x: 1, y: 2 }, { x: 1 + 1e-10, y: 2 })).toBe(true);
    expect(approximatelyEqual({ x: 1, y: 2 }, { x: 1.1, y: 2 })).toBe(false);
    expect(approximatelyEqual({ x: 1, y: 2 }, { x: 1.1, y: 2 }, 0.2)).toBe(true);
  });
});
