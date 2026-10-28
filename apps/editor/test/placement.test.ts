import { describe, expect, it } from 'vitest';

import {
  fitPlacement,
  placementIsValid,
  placementTransform,
  pointToArtboard,
  pointToLayer,
} from '../src/state/placement';

describe('fitPlacement', () => {
  it('returns identity for equal viewBoxes', () => {
    expect(
      fitPlacement(
        { x: 0, y: 0, width: 100, height: 100 },
        { x: 0, y: 0, width: 100, height: 100 },
      ),
    ).toEqual({ x: 0, y: 0, scale: 1 });
  });

  it('contain-fits and centers wider and taller layers', () => {
    expect(
      fitPlacement(
        { x: 0, y: 0, width: 100, height: 100 },
        { x: 0, y: 0, width: 200, height: 100 },
      ),
    ).toEqual({ x: 0, y: 25, scale: 0.5 });
    expect(
      fitPlacement(
        { x: 0, y: 0, width: 100, height: 100 },
        { x: 0, y: 0, width: 100, height: 200 },
      ),
    ).toEqual({ x: 25, y: 0, scale: 0.5 });
  });

  it('never scales above 1', () => {
    expect(
      fitPlacement(
        { x: 0, y: 0, width: 100, height: 100 },
        { x: 0, y: 0, width: 50, height: 50 },
      ),
    ).toEqual({ x: 25, y: 25, scale: 1 });
  });

  it('accounts for non-zero viewBox origins', () => {
    expect(
      fitPlacement(
        { x: 0, y: 0, width: 100, height: 100 },
        { x: 10, y: 20, width: 200, height: 100 },
      ),
    ).toEqual({ x: -5, y: 15, scale: 0.5 });
  });
});

describe('placement point mapping', () => {
  it('round-trips layer and artboard points', () => {
    const placement = { x: 12, y: -4, scale: 0.75 };
    const local = { x: 8, y: 20 };
    const artboard = pointToArtboard(placement, local);
    expect(pointToLayer(placement, artboard)).toEqual(local);
  });
});

describe('placement validation and serialization', () => {
  it('rejects non-positive or non-finite values', () => {
    expect(placementIsValid({ x: 0, y: 0, scale: 1 })).toBe(true);
    expect(placementIsValid({ x: 0, y: 0, scale: 0 })).toBe(false);
    expect(placementIsValid({ x: 0, y: 0, scale: -1 })).toBe(false);
    expect(placementIsValid({ x: Number.NaN, y: 0, scale: 1 })).toBe(false);
    expect(
      placementIsValid({ x: 0, y: Number.POSITIVE_INFINITY, scale: 1 }),
    ).toBe(false);
    expect(placementIsValid({ x: 0, y: 0, scale: Number.NaN })).toBe(false);
  });

  it('serializes the placement transform', () => {
    expect(placementTransform({ x: 20, y: 40, scale: 0.5 })).toBe(
      'translate(20 40) scale(0.5)',
    );
  });
});
