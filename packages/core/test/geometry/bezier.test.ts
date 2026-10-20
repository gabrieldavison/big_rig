import { describe, expect, it } from 'vitest';

import {
  arcToCubic,
  cubicBoundingBox,
  cubicFlatness,
  derivativeCubic,
  derivativeQuadratic,
  evaluateCubic,
  evaluateQuadratic,
  quadraticBoundingBox,
  quadraticFlatness,
  splitCubic,
  splitQuadratic,
  type CubicBezier,
  type QuadraticBezier,
} from '../../src/index';

const arch: CubicBezier = {
  p0: { x: 0, y: 0 },
  p1: { x: 0, y: 10 },
  p2: { x: 10, y: 10 },
  p3: { x: 10, y: 0 },
};

describe('Bézier helpers', () => {
  it('evaluates cubic and quadratic points', () => {
    expect(evaluateCubic(arch, 0)).toEqual({ x: 0, y: 0 });
    expect(evaluateCubic(arch, 1)).toEqual({ x: 10, y: 0 });

    const midpoint = evaluateCubic(arch, 0.5);
    expect(midpoint.x).toBeCloseTo(5, 12);
    expect(midpoint.y).toBeCloseTo(7.5, 12);

    const quadratic: QuadraticBezier = {
      p0: { x: 0, y: 0 },
      p1: { x: 5, y: 10 },
      p2: { x: 10, y: 0 },
    };
    const quadraticMidpoint = evaluateQuadratic(quadratic, 0.5);
    expect(quadraticMidpoint.x).toBeCloseTo(5, 12);
    expect(quadraticMidpoint.y).toBeCloseTo(5, 12);
  });

  it('evaluates derivatives', () => {
    const start = derivativeCubic(arch, 0);
    expect(start.x).toBeCloseTo(0, 12);
    expect(start.y).toBeCloseTo(30, 12);

    const end = derivativeCubic(arch, 1);
    expect(end.x).toBeCloseTo(0, 12);
    expect(end.y).toBeCloseTo(-30, 12);

    const quadratic: QuadraticBezier = {
      p0: { x: 0, y: 0 },
      p1: { x: 5, y: 10 },
      p2: { x: 10, y: 0 },
    };
    expect(derivativeQuadratic(quadratic, 0)).toEqual({ x: 10, y: 20 });
    expect(derivativeQuadratic(quadratic, 1)).toEqual({ x: 10, y: -20 });
  });

  it('splits curves without changing their endpoints', () => {
    const [left, right] = splitCubic(arch, 0.5);
    expect(left.p0).toEqual(arch.p0);
    expect(right.p3).toEqual(arch.p3);
    expect(left.p3.x).toBeCloseTo(5, 12);
    expect(left.p3.y).toBeCloseTo(7.5, 12);
    expect(right.p0).toEqual(left.p3);
    expect(evaluateCubic(left, 1)).toEqual(evaluateCubic(right, 0));

    const quadratic: QuadraticBezier = {
      p0: { x: 0, y: 0 },
      p1: { x: 5, y: 10 },
      p2: { x: 10, y: 0 },
    };
    const [quadLeft, quadRight] = splitQuadratic(quadratic, 0.25);
    expect(quadLeft.p0).toEqual(quadratic.p0);
    expect(quadRight.p2).toEqual(quadratic.p2);
    expect(quadRight.p0).toEqual(quadLeft.p2);
  });

  it('computes tight curve bounds from derivative extrema', () => {
    expect(cubicBoundingBox(arch)).toEqual({
      minX: 0,
      minY: 0,
      maxX: 10,
      maxY: 7.5,
    });

    const quadratic: QuadraticBezier = {
      p0: { x: 0, y: 0 },
      p1: { x: 5, y: 10 },
      p2: { x: 10, y: 0 },
    };
    expect(quadraticBoundingBox(quadratic)).toEqual({
      minX: 0,
      minY: 0,
      maxX: 10,
      maxY: 5,
    });
  });

  it('estimates flatness conservatively', () => {
    const straight: CubicBezier = {
      p0: { x: 0, y: 0 },
      p1: { x: 1, y: 0 },
      p2: { x: 2, y: 0 },
      p3: { x: 3, y: 0 },
    };
    expect(cubicFlatness(straight)).toBe(0);
    expect(cubicFlatness(arch)).toBeGreaterThan(0);

    const straightQuadratic: QuadraticBezier = {
      p0: { x: 0, y: 0 },
      p1: { x: 5, y: 0 },
      p2: { x: 10, y: 0 },
    };
    expect(quadraticFlatness(straightQuadratic)).toBe(0);
  });

  it('converts a semicircular arc to two 90-degree cubics', () => {
    const curves = arcToCubic(
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      10,
      10,
      0,
      false,
      true,
    );

    expect(curves).toHaveLength(2);
    expect(curves[0]?.p0).toEqual({ x: 0, y: 0 });
    expect(curves[0]?.p3.x).toBeCloseTo(10, 10);
    expect(curves[0]?.p3.y).toBeCloseTo(-10, 10);
    expect(curves[1]?.p3).toEqual({ x: 20, y: 0 });

    // The midpoint of each cubic should lie on the circle centered at (10, 0).
    for (const curve of curves) {
      const midpoint = evaluateCubic(curve, 0.5);
      expect(Math.hypot(midpoint.x - 10, midpoint.y)).toBeCloseTo(10, 5);
    }
  });

  it('splits large arcs into segments of at most 90 degrees', () => {
    const largeArc = arcToCubic(
      { x: 10, y: 0 },
      { x: 0, y: 10 },
      10,
      10,
      0,
      true,
      true,
    );
    expect(largeArc).toHaveLength(3);
    expect(largeArc[0]?.p0).toEqual({ x: 10, y: 0 });
    expect(largeArc[largeArc.length - 1]?.p3).toEqual({ x: 0, y: 10 });

    const smallArc = arcToCubic(
      { x: 10, y: 0 },
      { x: 0, y: 10 },
      10,
      10,
      0,
      false,
      true,
    );
    expect(smallArc).toHaveLength(1);
  });

  it('handles degenerate arcs without NaN', () => {
    expect(
      arcToCubic({ x: 0, y: 0 }, { x: 0, y: 0 }, 10, 10, 0, false, true),
    ).toEqual([]);

    const lineArc = arcToCubic(
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      0,
      5,
      0,
      false,
      true,
    );
    expect(lineArc).toHaveLength(1);
    expect(lineArc[0]?.p3).toEqual({ x: 10, y: 0 });
    for (const point of Object.values(lineArc[0] ?? {})) {
      expect(Number.isFinite(point.x)).toBe(true);
      expect(Number.isFinite(point.y)).toBe(true);
    }
  });
});
