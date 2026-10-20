import { describe, expect, it } from 'vitest';

import {
  createMask,
  DEFAULT_DILATION_VIEWBOX_UNITS,
  dilateMask,
  dilationInPixels,
  distanceTransform,
  rasterizePaths,
  type RasterMask,
} from '../../src/index';

function maskWithCenterPixel(): RasterMask {
  const mask = createMask({ minX: 0, minY: 0, maxX: 5, maxY: 5 }, 5);
  mask.data[2 * mask.width + 2] = 1;
  return mask;
}

function countInk(mask: RasterMask): number {
  let count = 0;
  for (const value of mask.data) {
    if (value === 1) count += 1;
  }
  return count;
}

describe('distanceTransform', () => {
  it('uses orthogonal 1 and diagonal sqrt(2) chamfer costs', () => {
    const mask = maskWithCenterPixel();
    const distance = distanceTransform(mask);

    expect(distance[2 * mask.width + 2]).toBe(0);
    expect(distance[2 * mask.width + 1]).toBe(1);
    expect(distance[1 * mask.width + 2]).toBe(1);
    expect(distance[1 * mask.width + 1]).toBeCloseTo(Math.SQRT2, 6);
    expect(distance.every((value) => !Number.isNaN(value))).toBe(true);
  });

  it('is deterministic for identical input', () => {
    const mask = maskWithCenterPixel();
    expect(distanceTransform(mask)).toEqual(distanceTransform(mask));
  });
});

describe('dilation conversion', () => {
  it('converts viewBox units to pixels using the mask pixel size', () => {
    const mask = createMask({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, 100);

    expect(DEFAULT_DILATION_VIEWBOX_UNITS).toBe(0.5);
    expect(mask.pixelSize).toBeCloseTo(0.1, 12);
    expect(dilationInPixels(0.5, mask)).toBeCloseTo(5, 12);
    expect(dilationInPixels(0, mask)).toBe(0);
    expect(dilationInPixels(undefined, mask)).toBeCloseTo(5, 12);
    expect(() => dilationInPixels(-0.1, mask)).toThrow(RangeError);
    expect(() => dilationInPixels(Number.NaN, mask)).toThrow(RangeError);
  });
});

describe('dilateMask', () => {
  it('returns an independent copy at radius 0', () => {
    const source = maskWithCenterPixel();
    const result = dilateMask(source, 0);

    expect(result).not.toBe(source);
    expect(result.origin).not.toBe(source.origin);
    expect(result.data).toEqual(source.data);
    result.data[0] = 1;
    expect(source.data[0]).toBe(0);
  });

  it('expands a single pixel by the chamfer neighborhood', () => {
    const source = maskWithCenterPixel();

    const onePixel = dilateMask(source, 1);
    expect(countInk(onePixel)).toBe(5);
    expect(onePixel.data[1 * onePixel.width + 2]).toBe(1);
    expect(onePixel.data[1 * onePixel.width + 1]).toBe(0);

    const diagonal = dilateMask(source, 1.5);
    expect(countInk(diagonal)).toBe(9);
    expect(diagonal.data[1 * diagonal.width + 1]).toBe(1);
  });

  it('dilates a rasterized rectangle without NaNs and rejects bad radii', () => {
    const source = rasterizePaths(
      [
        {
          polygons: [
            [
              { x: 1, y: 1 },
              { x: 3, y: 1 },
              { x: 3, y: 3 },
              { x: 1, y: 3 },
              { x: 1, y: 1 },
            ],
          ],
          fillRule: 'nonzero',
        },
      ],
      { bounds: { minX: 0, minY: 0, maxX: 10, maxY: 10 }, resolution: 100 },
    );

    const dilated = dilateMask(source, dilationInPixels(0.5, source));
    expect(countInk(dilated)).toBeGreaterThan(countInk(source));
    expect(dilated.data.every((value) => value === 0 || value === 1)).toBe(true);
    expect(dilateMask(source, 2)).toEqual(dilateMask(source, 2));
    expect(() => dilateMask(source, -1)).toThrow(RangeError);
    expect(() => dilateMask(source, Number.NaN)).toThrow(RangeError);
  });
});
