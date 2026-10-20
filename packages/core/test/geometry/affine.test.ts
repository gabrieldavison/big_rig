import { describe, expect, it } from 'vitest';

import {
  applyToPoint,
  applyToVector,
  determinant,
  identity,
  invert,
  multiply,
  parseTransformList,
  type AffineMatrix,
} from '../../src/index';

function expectMatrixClose(actual: AffineMatrix, expected: AffineMatrix): void {
  expect(actual.a).toBeCloseTo(expected.a, 12);
  expect(actual.b).toBeCloseTo(expected.b, 12);
  expect(actual.c).toBeCloseTo(expected.c, 12);
  expect(actual.d).toBeCloseTo(expected.d, 12);
  expect(actual.e).toBeCloseTo(expected.e, 10);
  expect(actual.f).toBeCloseTo(expected.f, 10);
}

describe('affine transforms', () => {
  it('applies points and vectors with SVG column-vector semantics', () => {
    const translate = { a: 1, b: 0, c: 0, d: 1, e: 10, f: 20 };
    expect(applyToPoint(translate, { x: 1, y: 2 })).toEqual({ x: 11, y: 22 });
    expect(applyToVector(translate, { x: 1, y: 2 })).toEqual({ x: 1, y: 2 });
  });

  it('multiplies as first * second (second is applied first)', () => {
    const translate = parseTransformList('translate(10 20)');
    const scale = parseTransformList('scale(2)');
    const composed = multiply(translate, scale);

    expect(applyToPoint(composed, { x: 1, y: 1 })).toEqual({ x: 12, y: 22 });
    expect(applyToPoint(multiply(scale, translate), { x: 1, y: 1 })).toEqual({
      x: 22,
      y: 42,
    });
  });

  it('computes determinant and inverse', () => {
    const matrix = parseTransformList('translate(10 20) scale(2 3) rotate(20)');
    expect(determinant(matrix)).toBeCloseTo(6, 12);

    const inverse = invert(matrix);
    expectMatrixClose(multiply(matrix, inverse), identity);
    expectMatrixClose(multiply(inverse, matrix), identity);

    const point = { x: 3, y: -4 };
    const roundTrip = applyToPoint(inverse, applyToPoint(matrix, point));
    expect(roundTrip.x).toBeCloseTo(point.x, 12);
    expect(roundTrip.y).toBeCloseTo(point.y, 12);

    expect(() => invert({ a: 1, b: 2, c: 2, d: 4, e: 0, f: 0 })).toThrow(/singular/);
  });

  it('parses single transform functions', () => {
    expectMatrixClose(parseTransformList('translate(10)'), {
      a: 1,
      b: 0,
      c: 0,
      d: 1,
      e: 10,
      f: 0,
    });
    expectMatrixClose(parseTransformList('scale(2 3)'), {
      a: 2,
      b: 0,
      c: 0,
      d: 3,
      e: 0,
      f: 0,
    });
    expectMatrixClose(parseTransformList('scale(2)'), {
      a: 2,
      b: 0,
      c: 0,
      d: 2,
      e: 0,
      f: 0,
    });
    expectMatrixClose(parseTransformList('skewX(20)'), {
      a: 1,
      b: 0,
      c: Math.tan((20 * Math.PI) / 180),
      d: 1,
      e: 0,
      f: 0,
    });
    expectMatrixClose(parseTransformList('skewY(20)'), {
      a: 1,
      b: Math.tan((20 * Math.PI) / 180),
      c: 0,
      d: 1,
      e: 0,
      f: 0,
    });
    expectMatrixClose(parseTransformList('matrix(1 2 3 4 5 6)'), {
      a: 1,
      b: 2,
      c: 3,
      d: 4,
      e: 5,
      f: 6,
    });
  });

  it('parses rotate with an optional center', () => {
    const rotation = parseTransformList('rotate(30)');
    expectMatrixClose(rotation, {
      a: 0.8660254037844387,
      b: 0.49999999999999994,
      c: -0.49999999999999994,
      d: 0.8660254037844387,
      e: 0,
      f: 0,
    });

    // Values recorded from Chromium 156 SVGElement.getCTM().
    expectMatrixClose(parseTransformList('rotate(30 10 20)'), {
      a: 0.8660254037844387,
      b: 0.49999999999999994,
      c: -0.49999999999999994,
      d: 0.8660254037844387,
      e: 11.339745962155611,
      f: -2.3205080756887746,
    });
  });

  it('composes transform lists left-to-right, matching Chromium getCTM', () => {
    // Convention verified empirically against Chromium 156 SVGElement.getCTM():
    // the rightmost function is applied to a point first.
    expect(applyToPoint(parseTransformList('translate(10 20) scale(2)'), { x: 1, y: 1 })).toEqual({
      x: 12,
      y: 22,
    });
    expect(applyToPoint(parseTransformList('scale(2) translate(10 20)'), { x: 1, y: 1 })).toEqual({
      x: 22,
      y: 42,
    });

    // Recorded from Chromium 156 getCTM() for the same list.
    expectMatrixClose(
      parseTransformList('translate(10,20) scale(2,3) rotate(30 5,6) skewX(10)'),
      {
        a: 1.7320508075688774,
        b: 1.4999999999999998,
        c: -0.6945927106677212,
        d: 2.8625666824160136,
        e: 17.33974596215561,
        f: 14.911542731880104,
      },
    );
    expectMatrixClose(parseTransformList('matrix(1 2 3 4 5 6) matrix(7 8 9 10 11 12)'), {
      a: 31,
      b: 46,
      c: 39,
      d: 58,
      e: 52,
      f: 76,
    });
  });

  it('accepts commas, whitespace, exponent notation, and adjacent numbers', () => {
    expectMatrixClose(parseTransformList(' translate( 10-20 ) '), {
      a: 1,
      b: 0,
      c: 0,
      d: 1,
      e: 10,
      f: -20,
    });
    expectMatrixClose(parseTransformList('scale(1e2, 2.5e-1)'), {
      a: 100,
      b: 0,
      c: 0,
      d: 0.25,
      e: 0,
      f: 0,
    });
    expect(parseTransformList('')).toEqual(identity);
    expect(parseTransformList('  ')).toEqual(identity);
  });

  it('rejects malformed or unsupported transform lists', () => {
    expect(() => parseTransformList('translate()')).toThrow(/expects/);
    expect(() => parseTransformList('translate(1 2 3)')).toThrow(/expects/);
    expect(() => parseTransformList('matrix(1 2 3)')).toThrow(/expects/);
    expect(() => parseTransformList('rotate(10 20)')).toThrow(/expects/);
    expect(() => parseTransformList('skewX(10 20)')).toThrow(/expects/);
    expect(() => parseTransformList('perspective(10)')).toThrow(/Unsupported/);
    expect(() => parseTransformList('translate(10) garbage')).toThrow(/Invalid/);
    expect(() => parseTransformList('translate(10) scale')).toThrow(/Invalid/);
    expect(() => parseTransformList('translate(1e)')).toThrow(/Invalid/);
  });
});
