/// <reference types="node" />

import { readFileSync } from 'node:fs';

import { test } from 'vitest';

import { generateMesh, parseSvg } from '../src/index';
// Synthetic 2427 × 3501 probe (four rectangles) shared with the mesh tests;
// see `packages/core/test/mesh/meshTestDocuments.ts`.
import { LARGE_VIEWBOX_SVG } from '../test/mesh/meshTestDocuments.js';

const fixtureText = readFileSync(
  new URL('../../../fixtures/ink-gesture.svg', import.meta.url),
  'utf8',
);
const fixture = parseSvg(fixtureText);

const largeFixture = parseSvg(LARGE_VIEWBOX_SVG);

test('mesh generation benchmark', async ({ bench }) => {
  // Five samples are enough to catch order-of-magnitude regressions while
  // keeping `npm run bench` quick; `time: 0` uses the iteration cap only.
  await bench('generateMesh(ink-gesture, outer cage default)', () => {
    generateMesh(fixture);
  }).run({ iterations: 5, time: 0, warmup: false });

  await bench('generateMesh(ink-gesture, ink cage)', () => {
    generateMesh(fixture, { cage: 'ink' });
  }).run({ iterations: 5, time: 0, warmup: false });

  // Large-viewBox document with no explicit density options: exercises the
  // scale-aware calibration path plus the 12,000-vertex guard.
  await bench('generateMesh(large viewBox, calibrated defaults)', () => {
    generateMesh(largeFixture);
  }).run({ iterations: 3, time: 0, warmup: false });
});
