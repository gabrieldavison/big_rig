import type { PathElementRecord } from '@big-rig/core';
import { describe, expect, it } from 'vitest';

import { pairPathIndexes } from '../src/pairing.js';

// Pairing reads only `originalPathData`; a minimal record keeps the test focused
// on the queue/document-order algorithm without parsing an SVG.
function record(originalPathData: string): PathElementRecord {
  return { originalPathData } as PathElementRecord;
}

describe('pairPathIndexes', () => {
  it('pairs exact document order', () => {
    expect(pairPathIndexes(['A', 'B', 'C'], [record('A'), record('B'), record('C')])).toEqual([
      0, 1, 2,
    ]);
  });

  it('resolves duplicate d values in queue order', () => {
    expect(pairPathIndexes(['X', 'X'], [record('X'), record('X')])).toEqual([0, 1]);
    expect(pairPathIndexes(['X'], [record('X'), record('X')])).toEqual([0, null]);
  });

  it('ignores unmatched mounted entries', () => {
    expect(pairPathIndexes(['Z', 'A'], [record('A')])).toEqual([1]);
    expect(pairPathIndexes(['D', 'E', 'A'], [record('A')])).toEqual([2]);
  });

  it('returns null for a record with no mounted value without shifting later entries', () => {
    expect(pairPathIndexes(['A', 'C'], [record('A'), record('B'), record('C')])).toEqual([
      0, null, 1,
    ]);
  });

  it('returns an empty array when there is nothing to pair', () => {
    expect(pairPathIndexes([], [])).toEqual([]);
    expect(pairPathIndexes(['A'], [])).toEqual([]);
    // The result stays aligned with records: a record with nothing mounted is null.
    expect(pairPathIndexes([], [record('A')])).toEqual([null]);
  });

  it('skips empty string mounted entries and never matches an empty record', () => {
    expect(pairPathIndexes(['', 'A'], [record('A')])).toEqual([1]);
    expect(pairPathIndexes(['', ''], [record('')])).toEqual([null]);
  });

  it('pairs definition-path records like any other record', () => {
    const clipPathChild = {
      originalPathData: 'M0 0 H10 V10 H0 Z',
      element: { localName: 'path', parentNode: { localName: 'clipPath' } },
    } as unknown as PathElementRecord;

    // Container skipping is `deformedPathData`'s job, not this function's.
    expect(pairPathIndexes([clipPathChild.originalPathData], [clipPathChild])).toEqual([0]);
  });
});
