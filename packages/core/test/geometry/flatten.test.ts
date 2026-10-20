import { describe, expect, it } from 'vitest';

import {
  evaluateCubic,
  flattenPath,
  flattenSubPath,
  parsePathData,
  type CubicBezier,
  type Vec2,
} from '../../src/index';

function distanceToSegment(point: Vec2, start: Vec2, end: Vec2): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared === 0) {
    return Math.hypot(point.x - start.x, point.y - start.y);
  }

  const t = Math.max(
    0,
    Math.min(
      1,
      ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared,
    ),
  );
  return Math.hypot(point.x - (start.x + dx * t), point.y - (start.y + dy * t));
}

function distanceToPolyline(point: Vec2, polyline: Vec2[]): number {
  let best = Infinity;

  for (let i = 1; i < polyline.length; i += 1) {
    const start = polyline[i - 1] as Vec2;
    const end = polyline[i] as Vec2;
    best = Math.min(best, distanceToSegment(point, start, end));
  }

  return best;
}

const arch: CubicBezier = {
  p0: { x: 0, y: 0 },
  p1: { x: 0, y: 10 },
  p2: { x: 10, y: 10 },
  p3: { x: 10, y: 0 },
};

describe('adaptive flattening', () => {
  it('flattens lines with their endpoints', () => {
    const path = parsePathData('M0 0 L10 0');
    expect(flattenSubPath(path.subpaths[0]!, 0.1)).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ]);
    expect(flattenPath(path, 0.1)).toEqual([
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
    ]);
  });

  it('explicitly closes closed subpaths by repeating the first point', () => {
    const path = parsePathData('M0 0 L10 0 L10 10 Z');
    const polygons = flattenPath(path, 0.1);

    expect(polygons).toHaveLength(1);
    expect(polygons[0]).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 0 },
    ]);
  });

  it('does not append an extra point when a closed subpath already ends at its start', () => {
    const path = parsePathData('M0 0 C0 10 10 10 10 0 Q5 -10 0 0 Z');
    const polygon = flattenPath(path, 0.01)[0]!;
    const first = polygon[0]!;
    const last = polygon[polygon.length - 1]!;

    expect(first).toEqual({ x: 0, y: 0 });
    expect(last.x).toBeCloseTo(0, 10);
    expect(last.y).toBeCloseTo(0, 10);
    // The natural endpoint supplies the duplicate; no third closure point is added.
    expect(polygon.filter((point) => point.x === 0 && point.y === 0)).toHaveLength(2);
  });

  it('keeps every sampled curve point within the requested tolerance', () => {
    for (const tolerance of [0.2, 0.05, 0.01]) {
      const path = parsePathData('M0 0 C0 10 10 10 10 0');
      const polyline = flattenPath(path, tolerance)[0]!;

      for (let i = 0; i <= 500; i += 1) {
        const point = evaluateCubic(arch, i / 500);
        expect(distanceToPolyline(point, polyline)).toBeLessThanOrEqual(tolerance + 1e-9);
      }
    }
  });

  it('is deterministic and gets denser as tolerance decreases', () => {
    const path = parsePathData('M0 0 C0 10 10 10 10 0 Q12 8 15 0');

    const first = flattenPath(path, 0.02);
    const second = flattenPath(path, 0.02);
    expect(second).toEqual(first);

    const coarse = flattenPath(path, 0.2)[0]!;
    const fine = flattenPath(path, 0.002)[0]!;
    expect(fine.length).toBeGreaterThan(coarse.length);
    expect(distanceToPolyline(evaluateCubic(arch, 0.37), fine)).toBeLessThanOrEqual(0.002 + 1e-9);
  });

  it('rejects non-positive or non-finite tolerances', () => {
    const path = parsePathData('M0 0 L1 1');
    expect(() => flattenPath(path, 0)).toThrow(RangeError);
    expect(() => flattenPath(path, -0.1)).toThrow(RangeError);
    expect(() => flattenPath(path, Number.NaN)).toThrow(RangeError);
    expect(() => flattenPath(path, Infinity)).toThrow(RangeError);
  });
});
