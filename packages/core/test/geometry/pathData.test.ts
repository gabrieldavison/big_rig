import { describe, expect, it } from 'vitest';

import {
  parsePathData,
  parseTransformList,
  pathBoundingBox,
  serializePathData,
  transformPath,
  type CubicSegment,
  type LineSegment,
  type QuadraticSegment,
} from '../../src/index';

function expectPoint(
  actual: { x: number; y: number } | undefined,
  expected: { x: number; y: number },
): void {
  expect(actual).toBeDefined();
  expect(actual?.x).toBeCloseTo(expected.x, 12);
  expect(actual?.y).toBeCloseTo(expected.y, 12);
}

describe('path data parsing', () => {
  it('preserves the original d string and parses absolute implicit line commands', () => {
    const d = 'M10 20 30 40 50 60';
    const path = parsePathData(d);

    expect(path.original).toBe(d);
    expect(path.subpaths).toHaveLength(1);
    expectPoint(path.subpaths[0]?.move.to, { x: 10, y: 20 });
    expect(path.subpaths[0]?.segments).toHaveLength(2);
    expectPoint((path.subpaths[0]?.segments[0] as LineSegment).to, { x: 30, y: 40 });
    expectPoint((path.subpaths[0]?.segments[1] as LineSegment).to, { x: 50, y: 60 });
    expect(path.subpaths[0]?.closed).toBe(false);
  });

  it('resolves relative moveto and implicit relative lineto', () => {
    const path = parsePathData('m10 20 30 40');
    expectPoint(path.subpaths[0]?.move.to, { x: 10, y: 20 });
    expect(path.subpaths[0]?.segments).toHaveLength(1);
    expectPoint((path.subpaths[0]?.segments[0] as LineSegment).to, { x: 40, y: 60 });
  });

  it('converts H and V to lines in absolute and relative forms', () => {
    const path = parsePathData('M0 0 h10 v20 H5 V5');
    expect(path.subpaths[0]?.segments).toHaveLength(4);
    expectPoint((path.subpaths[0]?.segments[0] as LineSegment).to, { x: 10, y: 0 });
    expectPoint((path.subpaths[0]?.segments[1] as LineSegment).to, { x: 10, y: 20 });
    expectPoint((path.subpaths[0]?.segments[2] as LineSegment).to, { x: 5, y: 20 });
    expectPoint((path.subpaths[0]?.segments[3] as LineSegment).to, { x: 5, y: 5 });
  });

  it('expands smooth cubic commands using reflection', () => {
    const path = parsePathData('M0 0 C0 10 10 10 10 0 S20 -10 20 0');
    expect(path.subpaths[0]?.segments).toHaveLength(2);

    const first = path.subpaths[0]?.segments[0] as CubicSegment;
    expectPoint(first.control1, { x: 0, y: 10 });
    expectPoint(first.control2, { x: 10, y: 10 });
    expectPoint(first.to, { x: 10, y: 0 });

    const smooth = path.subpaths[0]?.segments[1] as CubicSegment;
    expectPoint(smooth.control1, { x: 10, y: -10 });
    expectPoint(smooth.control2, { x: 20, y: -10 });
    expectPoint(smooth.to, { x: 20, y: 0 });
  });

  it('uses the current point when a smooth cubic has no preceding cubic', () => {
    const path = parsePathData('M5 5 S10 10 15 5');
    const smooth = path.subpaths[0]?.segments[0] as CubicSegment;
    expectPoint(smooth.control1, { x: 5, y: 5 });
    expectPoint(smooth.control2, { x: 10, y: 10 });
    expectPoint(smooth.to, { x: 15, y: 5 });
  });

  it('expands smooth quadratic commands using reflection', () => {
    const path = parsePathData('M0 0 Q5 10 10 0 T20 0');
    const first = path.subpaths[0]?.segments[0] as QuadraticSegment;
    expectPoint(first.control, { x: 5, y: 10 });
    expectPoint(first.to, { x: 10, y: 0 });

    const smooth = path.subpaths[0]?.segments[1] as QuadraticSegment;
    expectPoint(smooth.control, { x: 15, y: -10 });
    expectPoint(smooth.to, { x: 20, y: 0 });
  });

  it('uses the current point when a smooth quadratic has no preceding quadratic', () => {
    const path = parsePathData('M0 0 T10 10');
    const smooth = path.subpaths[0]?.segments[0] as QuadraticSegment;
    expectPoint(smooth.control, { x: 0, y: 0 });
    expectPoint(smooth.to, { x: 10, y: 10 });
  });

  it('converts arcs to cubics split at no more than 90 degrees', () => {
    const path = parsePathData('M0 0 A10 10 0 0 1 20 0');
    expect(path.subpaths[0]?.segments).toHaveLength(2);

    const first = path.subpaths[0]?.segments[0] as CubicSegment;
    const second = path.subpaths[0]?.segments[1] as CubicSegment;
    expect(first.type).toBe('C');
    expect(second.type).toBe('C');
    expectPoint(first.to, { x: 10, y: -10 });
    expectPoint(second.to, { x: 20, y: 0 });
    expect(pathBoundingBox(path).maxY).toBeCloseTo(0, 10);
    expect(pathBoundingBox(path).minY).toBeCloseTo(-10, 4);
  });

  it('preserves multiple subpaths and close state', () => {
    const path = parsePathData('M0 0 L10 0 L10 10 Z M20 20 L30 20 Z');
    expect(path.subpaths).toHaveLength(2);
    expect(path.subpaths[0]?.closed).toBe(true);
    expect(path.subpaths[0]?.segments).toHaveLength(2);
    expectPoint(path.subpaths[1]?.move.to, { x: 20, y: 20 });
    expect(path.subpaths[1]?.closed).toBe(true);
  });

  it('starts a new subpath at the initial point when drawing follows Z', () => {
    const path = parsePathData('M0 0 L10 0 Z L0 10');
    expect(path.subpaths).toHaveLength(2);
    expect(path.subpaths[0]?.closed).toBe(true);
    expect(path.subpaths[1]?.move.to).toEqual({ x: 0, y: 0 });
    expect(path.subpaths[1]?.closed).toBe(false);
    expectPoint((path.subpaths[1]?.segments[0] as LineSegment).to, { x: 0, y: 10 });
  });

  it('resolves relative cubic controls and endpoints', () => {
    const path = parsePathData('m10 10 c1 2 3 4 5 6');
    const curve = path.subpaths[0]?.segments[0] as CubicSegment;
    expectPoint(curve.control1, { x: 11, y: 12 });
    expectPoint(curve.control2, { x: 13, y: 14 });
    expectPoint(curve.to, { x: 15, y: 16 });
  });
});

describe('path serialization and bounds', () => {
  it('serializes only absolute M/L/C/Q/Z commands', () => {
    const path = parsePathData(
      'M0 0 h10 v10 s10 10 20 0 t10 0 q5 10 10 0 a5 5 0 0 1 10 0 z',
    );
    const serialized = serializePathData(path);

    expect(serialized).toMatch(/^M /);
    expect(serialized).not.toMatch(/[hvsqta]/);
    expect(serialized.endsWith('Z')).toBe(true);

    const reparsed = parsePathData(serialized);
    expect(reparsed.subpaths).toHaveLength(path.subpaths.length);
    expect(reparsed.subpaths[0]?.segments).toHaveLength(path.subpaths[0]?.segments.length ?? 0);
    expect(reparsed.subpaths[0]?.closed).toBe(true);
    expect(pathBoundingBox(reparsed)).toEqual(pathBoundingBox(path));
  });

  it('computes exact line, cubic, and quadratic bounds', () => {
    expect(pathBoundingBox(parsePathData('M0 0 L10 0 L10 10'))).toEqual({
      minX: 0,
      minY: 0,
      maxX: 10,
      maxY: 10,
    });

    expect(pathBoundingBox(parsePathData('M0 0 C0 10 10 10 10 0'))).toEqual({
      minX: 0,
      minY: 0,
      maxX: 10,
      maxY: 7.5,
    });

    expect(pathBoundingBox(parsePathData('M0 0 Q5 10 10 0'))).toEqual({
      minX: 0,
      minY: 0,
      maxX: 10,
      maxY: 5,
    });

    expect(pathBoundingBox(parsePathData(''))).toEqual({
      minX: 0,
      minY: 0,
      maxX: 0,
      maxY: 0,
    });
  });
});

describe('path transforms', () => {
  it('transforms all points while preserving structure and source provenance', () => {
    const original = 'M0 0 L10 0 C10 10 20 10 20 0 Q25 -5 30 0 Z';
    const path = parsePathData(original);
    const matrix = parseTransformList('translate(5 6) scale(2)');
    const transformed = transformPath(path, matrix);

    expect(transformed.original).toBe(original);
    expect(transformed.subpaths[0]?.closed).toBe(true);
    expect(transformed.subpaths[0]?.segments).toHaveLength(3);

    expectPoint(transformed.subpaths[0]?.move.to, { x: 5, y: 6 });
    expectPoint((transformed.subpaths[0]?.segments[0] as LineSegment).to, { x: 25, y: 6 });

    const cubic = transformed.subpaths[0]?.segments[1] as CubicSegment;
    expectPoint(cubic.control1, { x: 25, y: 26 });
    expectPoint(cubic.control2, { x: 45, y: 26 });
    expectPoint(cubic.to, { x: 45, y: 6 });

    const quadratic = transformed.subpaths[0]?.segments[2] as QuadraticSegment;
    expectPoint(quadratic.control, { x: 55, y: -4 });
    expectPoint(quadratic.to, { x: 65, y: 6 });

    expect(serializePathData(transformed)).toBe(
      'M 5 6 L 25 6 C 25 26 45 26 45 6 Q 55 -4 65 6 Z',
    );
  });
});
