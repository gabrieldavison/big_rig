import { describe, expect, it } from 'vitest';

import {
  createMask,
  DEFAULT_RASTER_RESOLUTION,
  MAX_RASTER_RESOLUTION,
  normalizeResolution,
} from '../../src/index';

describe('createMask', () => {
  it('maps the longest side to the default 2048 pixel resolution', () => {
    const mask = createMask({ minX: 0, minY: 0, maxX: 10, maxY: 20 });

    expect(DEFAULT_RASTER_RESOLUTION).toBe(2048);
    expect(mask.height).toBe(2048);
    expect(mask.width).toBe(1024);
    expect(mask.pixelSize).toBeCloseTo(20 / 2048, 12);
    expect(mask.origin).toEqual({ x: 0, y: 0, width: 10, height: 20 });
    expect(mask.data).toHaveLength(1024 * 2048);
    expect(mask.data.every((value) => value === 0)).toBe(true);
  });

  it('uses the requested longest-side resolution and keeps aspect ratio', () => {
    const mask = createMask({ minX: -4, minY: 2, maxX: 6, maxY: 7 }, 100);

    expect(mask.width).toBe(100);
    expect(mask.height).toBe(50);
    expect(mask.origin).toEqual({ x: -4, y: 2, width: 10, height: 5 });
    expect(mask.pixelSize).toBeCloseTo(0.1, 12);
  });

  it('caps oversized resolutions at 4096 and clamps invalid small values', () => {
    expect(MAX_RASTER_RESOLUTION).toBe(4096);
    expect(normalizeResolution(10000)).toBe(4096);
    expect(normalizeResolution(0)).toBe(1);
    expect(normalizeResolution(-10)).toBe(1);
    expect(normalizeResolution(Number.NaN)).toBe(DEFAULT_RASTER_RESOLUTION);

    const capped = createMask({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, 10000);
    expect(capped.width).toBe(4096);
    expect(capped.height).toBe(4096);
  });

  it('preserves negative viewBox origins', () => {
    const mask = createMask({ minX: -20, minY: -30, maxX: -10, maxY: -10 }, 100);

    expect(mask.origin).toEqual({
      x: -20,
      y: -30,
      width: 10,
      height: 20,
    });
    expect(mask.width).toBe(50);
    expect(mask.height).toBe(100);
    expect(mask.pixelSize).toBeCloseTo(0.2, 12);
  });

  it('handles empty, degenerate, and non-finite bounds without NaN', () => {
    const empty = createMask({ minX: 3, minY: 4, maxX: 3, maxY: 4 });
    expect(empty).toMatchObject({
      width: 1,
      height: 1,
      pixelSize: 1,
      origin: { x: 3, y: 4, width: 0, height: 0 },
    });
    expect(empty.data).toEqual(new Uint8Array([0]));

    const flat = createMask({ minX: 0, minY: 5, maxX: 10, maxY: 5 }, 100);
    expect(flat.width).toBe(100);
    expect(flat.height).toBe(1);
    expect(Number.isFinite(flat.pixelSize)).toBe(true);

    const invalid = createMask({
      minX: Number.NaN,
      minY: Number.NEGATIVE_INFINITY,
      maxX: Number.NaN,
      maxY: Number.POSITIVE_INFINITY,
    });
    expect(invalid.width).toBe(1);
    expect(invalid.height).toBe(1);
    expect(invalid.origin).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    expect(Number.isFinite(invalid.pixelSize)).toBe(true);
  });
});
