/**
 * Solver failure contract `assertFiniteSolveResult` / `SolveError` (feature 006).
 *
 * A non-finite pose is a hard, typed failure rather than a warning: the guard is
 * dependency-free so it can be exercised here without fabricating a numeric
 * blow-up in the ARAP solve.
 */

import { describe, expect, it } from 'vitest';

import { assertFiniteSolveResult, SolveError } from '../../src/index';

/** Run `run` and return the `SolveError` it must throw. */
function captureSolveError(run: () => void): SolveError {
  try {
    run();
  } catch (error) {
    if (error instanceof SolveError) return error;
    throw error;
  }
  throw new Error('expected assertFiniteSolveResult to throw SolveError');
}

describe('assertFiniteSolveResult', () => {
  it('returns a finite array unchanged and by reference', () => {
    const positions = new Float64Array([
      0,
      -0,
      1.5,
      -2.25,
      Number.MIN_VALUE,
      -Number.MIN_VALUE,
    ]);

    const returned = assertFiniteSolveResult(positions);

    expect(returned).toBe(positions);
    expect(Array.from(returned)).toEqual(Array.from(positions));
    expect(returned.length).toBe(6);
    expect(returned[3]).toBe(-2.25);
    expect(Object.is(returned[1], -0)).toBe(true);
  });

  it('accepts an empty array', () => {
    const positions = new Float64Array(0);
    expect(assertFiniteSolveResult(positions)).toBe(positions);
  });

  it('throws for NaN anywhere in the array', () => {
    const positions = new Float64Array([0, 0, 1, 1, Number.NaN, 2]);

    const error = captureSolveError(() => assertFiniteSolveResult(positions, 'arap'));

    expect(error.code).toBe('non-finite-solve');
    expect(error.solver).toBe('arap');
    expect(error.vertexCount).toBe(3);
    expect(error.name).toBe('SolveError');
  });

  it('throws for Infinity and -Infinity anywhere in the array', () => {
    const positive = new Float64Array([Number.POSITIVE_INFINITY, 0]);
    const negative = new Float64Array([0, Number.NEGATIVE_INFINITY]);

    expect(() => assertFiniteSolveResult(positive)).toThrow(SolveError);
    expect(() => assertFiniteSolveResult(negative)).toThrow(SolveError);
    expect(captureSolveError(() => assertFiniteSolveResult(positive)).vertexCount).toBe(1);
    expect(captureSolveError(() => assertFiniteSolveResult(negative)).vertexCount).toBe(1);
  });

  it('throws RangeError for an odd-length array (not x, y pairs)', () => {
    const positions = new Float64Array([0, 0, 1]);

    expect(() => assertFiniteSolveResult(positions)).toThrow(RangeError);
    expect(() => assertFiniteSolveResult(positions)).toThrow(/x, y pairs/);
    expect(() => assertFiniteSolveResult(positions)).toThrow(/received 3/);
  });

  it('reports vertexCount as positions.length / 2', () => {
    const error = captureSolveError(() =>
      assertFiniteSolveResult(new Float64Array([0, 1, 2, 3, Number.NaN, 5])),
    );
    expect(error.vertexCount).toBe(3);
    expect(error.message).toMatch(/ARAP/);
    expect(error.message).toMatch(/non-finite/);
  });

  it('is a SolveError and an Error with the documented shape', () => {
    const positions = new Float64Array([Number.NaN, 0]);
    const error = captureSolveError(() => assertFiniteSolveResult(positions, 'arap'));

    expect(error).toBeInstanceOf(SolveError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('SolveError');
    expect(error.code).toBe('non-finite-solve');
    expect(error.solver).toBe('arap');
    expect(error.vertexCount).toBe(1);
  });
});

describe('SolveError linear-system failures', () => {
  it('carries the not-positive-definite code with a meaningful vertex/system size', () => {
    const error = new SolveError('The ARAP linear system is not positive definite.', {
      code: 'linear-system-not-positive-definite',
      solver: 'arap',
      vertexCount: 10,
      systemSize: 20,
    });
    expect(error.code).toBe('linear-system-not-positive-definite');
    expect(error.solver).toBe('arap');
    expect(error.vertexCount).toBe(10);
    expect(error.systemSize).toBe(20);
    expect(error.name).toBe('SolveError');
  });

  it('carries the too-large code and leaves systemSize optional for finite failures', () => {
    const tooLarge = new SolveError('Rebuild at a coarser Target edge length.', {
      code: 'linear-system-too-large',
      solver: 'arap',
      vertexCount: 10,
      systemSize: 20,
    });
    expect(tooLarge.code).toBe('linear-system-too-large');
    expect(tooLarge.systemSize).toBe(20);

    const finite = new SolveError('Non-finite pose.', { solver: 'arap', vertexCount: 3 });
    expect(finite.code).toBe('non-finite-solve');
    expect(finite.systemSize).toBeUndefined();
  });
});
