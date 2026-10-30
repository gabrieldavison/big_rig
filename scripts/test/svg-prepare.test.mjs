import { describe, expect, it } from 'vitest';

import { collectStats, cullSubpaths, optimizeSvg } from '../svg-prepare.mjs';

function countSubpaths(d) {
  return [...d.matchAll(/\bM/g)].length;
}

const TWO_CONTOURS =
  'M0 0 L10 0 L10 10 L0 10 Z M20 20 L20.2 20 L20.2 20.2 Z';

describe('cullSubpaths', () => {
  it('removes a sub-pixel speck but keeps the large contour in the same d', () => {
    const result = cullSubpaths(TWO_CONTOURS, 1);

    expect(result.kept).toBe(1);
    expect(result.culled).toBe(1);
    expect(countSubpaths(result.d)).toBe(1);
    expect(result.d).toContain('10');
    expect(result.d).not.toContain('20.2');
  });

  it('reports a path as fully culled when every subpath is under threshold', () => {
    const d = 'M1 1 L1.4 1 L1.4 1.4 Z M5 5 L5.3 5 L5.3 5.3 Z';
    const result = cullSubpaths(d, 1);

    expect(result).toMatchObject({ kept: 0, culled: 2 });
    expect(result.d).toBe('');
  });

  it('drops the path element when no contour survives', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      '<path d="M1 1 h0.2 v0.2 h-0.2 Z"/></svg>';
    const result = optimizeSvg(svg, { minIsland: 1, precision: 1 });

    expect(result.culled).toBe(1);
    expect(result.data).not.toMatch(/<path\b/);
  });

  it('disables culling for minIsland 0 or negative', () => {
    const d = 'M1 1 L1.2 1 L1.2 1.2 Z';

    expect(cullSubpaths(d, 0)).toEqual({ d, kept: 1, culled: 0 });
    expect(cullSubpaths(d, { minIsland: 0 })).toEqual({ d, kept: 1, culled: 0 });
    expect(cullSubpaths(d, -5)).toEqual({ d, kept: 1, culled: 0 });
  });
});

describe('optimizeSvg', () => {
  it('keeps a subpath that only clears the threshold after a transform', () => {
    // 0.5 raw units inside scale(10) renders as 5 viewBox units.
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
      '<g transform="scale(10)"><path d="M0 0 L0.5 0 L0.5 0.5 Z"/></g></svg>';
    const result = optimizeSvg(svg, { minIsland: 1, precision: 1 });

    expect(result.culled).toBe(0);
    expect(result.data).toContain('viewBox="0 0 100 100"');
  });

  it('measures subpath bounds through a supplied CTM', () => {
    const d = 'M0 0 L0.5 0 L0.5 0.5 Z';

    expect(cullSubpaths(d, 1)).toMatchObject({ kept: 0, culled: 1 });
    expect(cullSubpaths(d, 1, null, [10, 0, 0, 10, 0, 0])).toMatchObject({
      kept: 1,
      culled: 0,
    });
  });

  it('applies the requested precision and preserves viewBox', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      '<path d="M0.123456 0.654321 L9.87654 9.12345"/></svg>';
    const { data } = optimizeSvg(svg, { precision: 1, minIsland: 0 });

    expect(data).toContain('viewBox="0 0 10 10"');
    const decimals = [...data.matchAll(/\d*\.(\d+)/g)].map((match) => match[1].length);
    expect(decimals.length).toBeGreaterThan(0);
    expect(Math.max(...decimals)).toBeLessThanOrEqual(1);
  });
});

describe('collectStats', () => {
  it('counts paths, subpaths, and anchors on a small fixture', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      '<path d="M0 0 L10 0 L10 10 Z"/>' +
      '<path d="M1 1 h2 v2 z"/></svg>';

    expect(collectStats(svg)).toEqual({
      paths: 2,
      subpaths: 2,
      commands: 8,
      anchors: 6,
    });
  });
});
