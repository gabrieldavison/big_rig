import { describe, expect, it } from 'vitest';

import {
  analyzeComponents,
  inkCoverage,
  sampleAt,
} from './helpers';
import {
  rasterizePaths,
  type RasterPath,
} from '../../src/index';
import type { Vec2 } from '../../src/index';

function polygon(points: readonly (readonly [number, number])[]): Vec2[] {
  return points.map(([x, y]) => ({ x, y }));
}

function rectangle(x0: number, y0: number, x1: number, y1: number): Vec2[] {
  return polygon([
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ]);
}

function path(
  polygons: readonly (readonly Vec2[])[],
  fillRule: RasterPath['fillRule'] = 'nonzero',
): RasterPath {
  return { polygons, fillRule };
}

const UNIT_BOUNDS = { minX: 0, minY: 0, maxX: 10, maxY: 10 };

describe('rasterizePaths rectangle sampling', () => {
  it('fills exactly the pixel centers inside a rectangle', () => {
    const bounds = { minX: 0, minY: 0, maxX: 10, maxY: 5 };
    const mask = rasterizePaths([path([rectangle(0, 0, 10, 5)])], {
      bounds,
      resolution: 100,
    });

    expect(mask.width).toBe(100);
    expect(mask.height).toBe(50);
    expect(inkCoverage(mask)).toBe(1);
    expect(mask.data.reduce((sum, value) => sum + value, 0)).toBe(5000);
    expect(sampleAt(mask, 5, 2.5)).toBe(true);
    expect(sampleAt(mask, 10.5, 2.5)).toBe(false);
  });

  it('implicitly closes an open subpath polygon', () => {
    const triangle = polygon([
      [0, 0],
      [10, 0],
      [5, 10],
    ]);
    const mask = rasterizePaths([path([triangle])], { bounds: UNIT_BOUNDS, resolution: 100 });

    expect(inkCoverage(mask)).toBeGreaterThan(0.45);
    expect(inkCoverage(mask)).toBeLessThan(0.55);
    expect(sampleAt(mask, 5, 2)).toBe(true);
    expect(sampleAt(mask, 1, 9)).toBe(false);
  });
});

describe('rasterizePaths fill rules and winding', () => {
  const outer = rectangle(0, 0, 10, 10);
  // Opposite winding from the outer rectangle, so nonzero sees a hole.
  const oppositeHole = polygon([
    [3, 3],
    [3, 7],
    [7, 7],
    [7, 3],
    [3, 3],
  ]);
  // Same winding as the outer rectangle.
  const sameWindingHole = polygon([
    [3, 3],
    [7, 3],
    [7, 7],
    [3, 7],
    [3, 3],
  ]);

  it('preserves a hole with nonzero when the inner subpath winds oppositely', () => {
    const mask = rasterizePaths([path([outer, oppositeHole], 'nonzero')], {
      bounds: UNIT_BOUNDS,
      resolution: 100,
    });

    expect(inkCoverage(mask)).toBeCloseTo(0.84, 2);
    expect(sampleAt(mask, 5, 5)).toBe(false);
    expect(sampleAt(mask, 1.5, 1.5)).toBe(true);
    expect(analyzeComponents(mask).count).toBe(1);
  });

  it('preserves a hole with evenodd regardless of inner winding', () => {
    const opposite = rasterizePaths([path([outer, oppositeHole], 'evenodd')], {
      bounds: UNIT_BOUNDS,
      resolution: 100,
    });
    const same = rasterizePaths([path([outer, sameWindingHole], 'evenodd')], {
      bounds: UNIT_BOUNDS,
      resolution: 100,
    });

    expect(inkCoverage(opposite)).toBeCloseTo(0.84, 2);
    expect(inkCoverage(same)).toBeCloseTo(0.84, 2);
    expect(sampleAt(opposite, 5, 5)).toBe(false);
    expect(sampleAt(same, 5, 5)).toBe(false);
  });

  it('fills a same-winding nested subpath under nonzero', () => {
    const mask = rasterizePaths([path([outer, sameWindingHole], 'nonzero')], {
      bounds: UNIT_BOUNDS,
      resolution: 100,
    });

    expect(inkCoverage(mask)).toBe(1);
    expect(sampleAt(mask, 5, 5)).toBe(true);
  });

  it('keeps two disjoint rectangles as two components', () => {
    const mask = rasterizePaths(
      [path([rectangle(1, 2, 3, 8), rectangle(7, 2, 9, 8)])],
      { bounds: UNIT_BOUNDS, resolution: 100 },
    );
    const components = analyzeComponents(mask);

    expect(inkCoverage(mask)).toBeCloseTo(0.24, 6);
    expect(components.count).toBe(2);
    expect(components.sizes.sort((a, b) => a - b)).toEqual([1200, 1200]);
  });

  it('does not double-fill a shared edge or shared vertices', () => {
    const left = rectangle(0, 0, 5, 10);
    const right = rectangle(5, 0, 10, 10);

    for (const fillRule of ['nonzero', 'evenodd'] as const) {
      const mask = rasterizePaths([path([left, right], fillRule)], {
        bounds: UNIT_BOUNDS,
        resolution: 100,
      });

      expect(inkCoverage(mask)).toBe(1);
      expect(mask.data.every((value) => value === 1)).toBe(true);
      expect(sampleAt(mask, 5, 5)).toBe(true);
    }
  });

  it('unions multiple path elements even when their windings oppose', () => {
    const clockwise = rectangle(0, 0, 6, 10);
    const counterClockwise = polygon([
      [4, 0],
      [4, 10],
      [10, 10],
      [10, 0],
      [4, 0],
    ]);
    const mask = rasterizePaths(
      [path([clockwise], 'nonzero'), path([counterClockwise], 'evenodd')],
      { bounds: UNIT_BOUNDS, resolution: 100 },
    );

    expect(inkCoverage(mask)).toBe(1);
    expect(analyzeComponents(mask).count).toBe(1);
  });
});

describe('rasterizePaths coordinate mapping', () => {
  it('maps negative-origin bounds and derives them from paths', () => {
    const bounds = { minX: -5, minY: -4, maxX: 5, maxY: 6 };
    const ink = rectangle(-5, -4, -2, -1);
    const mask = rasterizePaths([path([ink])], { bounds, resolution: 100 });

    expect(mask.origin).toEqual({ x: -5, y: -4, width: 10, height: 10 });
    expect(mask.width).toBe(100);
    expect(mask.height).toBe(100);
    expect(inkCoverage(mask)).toBeCloseTo(0.09, 6);
    expect(sampleAt(mask, -3.5, -2.5)).toBe(true);
    expect(sampleAt(mask, 0, 0)).toBe(false);

    const derived = rasterizePaths([path([ink])], { resolution: 100 });
    expect(derived.origin.x).toBe(-5);
    expect(derived.origin.y).toBe(-4);
    expect(inkCoverage(derived)).toBe(1);
  });

  it('applies a path CTM before rasterizing', () => {
    const mask = rasterizePaths(
      [
        {
          polygons: [rectangle(0, 0, 2, 2)],
          fillRule: 'nonzero',
          ctm: { a: 2, b: 0, c: 0, d: 3, e: 1, f: 4 },
        },
      ],
      { resolution: 100 },
    );

    expect(mask.origin).toEqual({ x: 1, y: 4, width: 4, height: 6 });
    expect(inkCoverage(mask)).toBe(1);
    expect(sampleAt(mask, 2, 5)).toBe(true);
  });
});

describe('rasterizePaths empty and degenerate input', () => {
  it('returns a finite empty mask for no paths', () => {
    const mask = rasterizePaths([]);

    expect(mask).toMatchObject({
      width: 1,
      height: 1,
      pixelSize: 1,
      origin: { x: 0, y: 0, width: 0, height: 0 },
    });
    expect([...mask.data]).toEqual([0]);
  });

  it('ignores empty, single-point, horizontal-only, and non-finite paths', () => {
    const mask = rasterizePaths(
      [
        path([[]]),
        path([[{ x: 0, y: 0 }]]),
        path([polygon([[0, 0], [10, 0]])]),
        path([polygon([[Number.NaN, 0], [10, 10], [0, 10]])]),
      ],
      { bounds: UNIT_BOUNDS, resolution: 100 },
    );

    expect(mask.data.every((value) => value === 0)).toBe(true);
    expect(Number.isFinite(mask.pixelSize)).toBe(true);
    expect(mask.data.some((value) => Number.isNaN(value))).toBe(false);
  });
});
