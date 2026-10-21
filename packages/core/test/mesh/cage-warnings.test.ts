import { describe, expect, it, vi } from 'vitest';

/**
 * Inject one hole that lies outside its outer loop so the legacy ink path's
 * validation branch is exercised. Raster contour extraction never produces
 * such a hole, but the generator must still warn and skip it rather than fail.
 */
vi.mock('../../src/mesh/classify.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/mesh/classify.js')>();
  return {
    ...actual,
    groupContours: (...args: Parameters<typeof actual.groupContours>) => {
      const groups = actual.groupContours(...args);
      return groups.map((group, index) =>
        index === 0
          ? {
              ...group,
              holes: [
                ...group.holes,
                {
                  points: [
                    { x: 100, y: 100 },
                    { x: 101, y: 100 },
                    { x: 100, y: 101 },
                  ],
                  signedArea: -0.5,
                  orientation: 'ccw' as const,
                  closed: true,
                },
              ],
            }
          : group,
      );
    },
  };
});

import { generateMesh, parseSvg } from '../../src/index';

const rectangleSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 8">' +
  '<path d="M1 1 H9 V7 H1 Z" fill="#000"/></svg>';
const options = {
  rasterResolution: 128,
  dilation: 0,
  simplifyTolerance: 0,
  targetEdgeLength: 1,
  minHoleArea: 0,
};

describe('cage warnings', () => {
  it('reports invalid holes only in ink mode', () => {
    const outer = generateMesh(parseSvg(rectangleSvg), { ...options, cage: 'outer' });
    const ink = generateMesh(parseSvg(rectangleSvg), { ...options, cage: 'ink' });

    expect(outer.warnings.some((warning) => warning.code === 'mesh-invalid-hole')).toBe(false);
    expect(ink.warnings.some((warning) => warning.code === 'mesh-invalid-hole')).toBe(true);
    expect(outer.triangles.length).toBe(ink.triangles.length);
  });
});
