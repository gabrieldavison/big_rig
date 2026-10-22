import type { RigSession } from '@big-rig/core';
import { describe, expect, it } from 'vitest';

import { mountRig } from '../src/index.js';

const INVALID_TOLERANCE_MESSAGE =
  'tolerance must be a finite number greater than 0.';

// Mount itself needs a browser DOM. These tests only exercise the parts that
// run before any DOM access, which keeps the barrel importable in Node.
function invalidMount(tolerance: number): () => unknown {
  return () =>
    mountRig({
      session: {} as RigSession,
      container: {} as Element,
      tolerance,
    });
}

describe('mountRig validation', () => {
  it('is importable from the package barrel in Node', () => {
    expect(typeof mountRig).toBe('function');
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects an invalid tolerance (%s) before touching the DOM',
    (tolerance) => {
      expect(invalidMount(tolerance)).toThrowError(
        new RangeError(INVALID_TOLERANCE_MESSAGE),
      );
    },
  );
});
