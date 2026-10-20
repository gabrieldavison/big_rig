/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

import { describe, expect, it } from 'vitest';

import {
  analyzeComponents,
  boundsFromViewBox,
  inkCoverage,
  sameMaskData,
} from './helpers';
import {
  dilateMask,
  dilationInPixels,
  parseSvg,
  rasterizePaths,
  rasterPathFromRecord,
} from '../../src/index';

function readFixture(): string {
  return readFileSync(
    new URL('../../../../fixtures/ink-gesture.svg', import.meta.url),
    'utf8',
  );
}

const parsed = parseSvg(readFixture());
const viewBox = parsed.viewBox;
if (viewBox === null) throw new Error('Fixture must have a valid viewBox.');

const rasterPaths = parsed.paths.map((record) => rasterPathFromRecord(record, 0.002));
const fixtureBounds = boundsFromViewBox(viewBox);

const rasterStart = performance.now();
const mask = rasterizePaths(rasterPaths, { bounds: fixtureBounds });
const rasterMilliseconds = performance.now() - rasterStart;
const coverage = inkCoverage(mask);
const rawComponents = analyzeComponents(mask);

const dilationRadiusPx = dilationInPixels(0.5, mask);
const dilationStart = performance.now();
const dilated = dilateMask(mask, dilationRadiusPx);
const dilationMilliseconds = performance.now() - dilationStart;
const dilatedCoverage = inkCoverage(dilated);
const dilatedComponents = analyzeComponents(dilated);

describe('ink-gesture fixture rasterization', () => {
  it('rasterizes at the default 2048 longest-side resolution', () => {
    expect(mask.height).toBe(2048);
    expect(mask.width).toBeGreaterThan(1000);
    expect(mask.width).toBeLessThan(2048);
    expect(mask.data).toHaveLength(mask.width * mask.height);
  });

  it('has the investigated ~10-11% ink coverage', () => {
    expect(coverage).toBeGreaterThan(0.09);
    expect(coverage).toBeLessThan(0.12);
    expect(Number.isNaN(coverage)).toBe(false);
  });

  it('has many raw disconnected components', () => {
    expect(rawComponents.count).toBeGreaterThan(20);
    expect(rawComponents.totalInk).toBeGreaterThan(0);
  });

  it('joins into one dominant component after the default 0.5-unit dilation', () => {
    expect(dilationRadiusPx).toBeCloseTo(0.5 / mask.pixelSize, 10);
    expect(dilatedCoverage).toBeGreaterThan(coverage);
    expect(dilatedComponents.count).toBeLessThanOrEqual(3);
    expect(dilatedComponents.largestFraction).toBeGreaterThan(0.99);
  });

  it('is deterministic for identical input', () => {
    const repeated = rasterizePaths(rasterPaths, { bounds: fixtureBounds });
    expect(sameMaskData(repeated, mask)).toBe(true);
    const repeatedDilation = dilateMask(mask, dilationRadiusPx);
    expect(sameMaskData(repeatedDilation, dilated)).toBe(true);
  });

  it('stays within a practical raster time budget', () => {
    expect(rasterMilliseconds).toBeLessThan(20000);
    expect(dilationMilliseconds).toBeLessThan(20000);
  });
});
