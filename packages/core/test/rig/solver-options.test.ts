import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SOLVER_OPTIONS,
  resolveSolverOptions,
  type SolverOptions,
} from '../../src/index';

const REMOVED_KEYS = ['type', 'fallback', 'inversionPolicy'] as const;

describe('solver options', () => {
  it('resolves the documented defaults with no removed keys', () => {
    const resolved = resolveSolverOptions();

    expect(resolved).toEqual(DEFAULT_SOLVER_OPTIONS);
    expect(resolved).toEqual({
      maxIterations: 400,
      tolerance: 1e-4,
      weights: 'uniform',
      influenceRadius: 'auto',
      influence: 'layer',
    });
    for (const key of REMOVED_KEYS) {
      expect(key in resolved).toBe(false);
      expect(key in DEFAULT_SOLVER_OPTIONS).toBe(false);
    }
  });

  it('merges partial overrides and keeps field types', () => {
    const resolved = resolveSolverOptions({
      maxIterations: 12,
      tolerance: 2e-4,
      influenceRadius: 7.5,
      influence: 'local',
    });

    expect(resolved).toEqual({
      maxIterations: 12,
      tolerance: 2e-4,
      weights: 'uniform',
      influenceRadius: 7.5,
      influence: 'local',
    });
    expect(typeof resolved.influenceRadius).toBe('number');
    expect(resolved.influence).toBe('local');
  });

  it.each<[string, Partial<SolverOptions>, RegExp]>([
    ['maxIterations', { maxIterations: 0 }, /maxIterations/],
    ['tolerance', { tolerance: 0 }, /tolerance/],
    ['weights', { weights: 'distance' as 'uniform' }, /weights/],
    ['influenceRadius', { influenceRadius: 0 }, /influenceRadius/],
    ['influence', { influence: 'global' as 'layer' }, /influence/],
  ])('throws a RangeError naming the invalid %s', (_field, options, message) => {
    expect(() => resolveSolverOptions(options)).toThrow(RangeError);
    expect(() => resolveSolverOptions(options)).toThrow(message);
  });
});
