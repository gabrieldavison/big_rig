/// <reference types="node" />

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  flattenPath,
  parsePathData,
  pathBoundingBox,
  serializePathData,
  type Bounds,
  type NormalizedPath,
} from '../../src/index';

function readFixture(): string {
  return readFileSync(
    new URL('../../../../fixtures/ink-gesture.svg', import.meta.url),
    'utf8',
  );
}

function extractPathData(svg: string): string[] {
  const paths: string[] = [];
  const pattern = /<path\b[^>]*\bd\s*=\s*"([^"]*)"/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(svg)) !== null) {
    paths.push(match[1] as string);
  }

  return paths;
}

function unionBounds(paths: NormalizedPath[]): Bounds {
  const boxes = paths.map(pathBoundingBox);
  return {
    minX: Math.min(...boxes.map((box) => box.minX)),
    minY: Math.min(...boxes.map((box) => box.minY)),
    maxX: Math.max(...boxes.map((box) => box.maxX)),
    maxY: Math.max(...boxes.map((box) => box.maxY)),
  };
}

describe('ink-gesture fixture', () => {
  const dStrings = extractPathData(readFixture());
  const paths = dStrings.map(parsePathData);

  it('parses all 8 paths and 112 subpaths without throwing', () => {
    expect(dStrings).toHaveLength(8);
    expect(paths).toHaveLength(8);
    expect(paths.reduce((count, path) => count + path.subpaths.length, 0)).toBe(112);
  });

  it('preserves every source d string and uses only normalized commands', () => {
    expect(paths.map((path) => path.original)).toEqual(dStrings);

    for (const path of paths) {
      for (const subpath of path.subpaths) {
        expect(subpath.move.type).toBe('M');
        for (const segment of subpath.segments) {
          expect(['L', 'C', 'Q']).toContain(segment.type);
        }
      }
    }
  });

  it('matches the investigated drawing bounds', () => {
    const bounds = unionBounds(paths);

    expect(bounds.minX).toBeCloseTo(13.92, 1);
    expect(bounds.minY).toBeCloseTo(1.07, 1);
    expect(bounds.maxX).toBeCloseTo(65.99, 1);
    expect(bounds.maxY).toBeCloseTo(78.83, 1);
  });

  it('flattens the artwork to approximately 4k deterministic points', () => {
    const flattened = paths.map((path) => flattenPath(path, 0.002));
    const pointCount = flattened.reduce(
      (count, polygons) =>
        count + polygons.reduce((subtotal, polygon) => subtotal + polygon.length, 0),
      0,
    );

    expect(pointCount).toBeGreaterThan(3500);
    expect(pointCount).toBeLessThan(4500);

    const repeated = paths.map((path) => flattenPath(path, 0.002));
    expect(repeated).toEqual(flattened);
  });

  it('round-trips normalized serialization without changing bounds', () => {
    for (const path of paths) {
      const reparsed = parsePathData(serializePathData(path));
      expect(reparsed.subpaths).toHaveLength(path.subpaths.length);
      expect(pathBoundingBox(reparsed)).toEqual(pathBoundingBox(path));
    }
  });
});
