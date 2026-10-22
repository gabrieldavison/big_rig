/// <reference types="node" />

import { readFileSync } from 'node:fs';

import { test } from 'vitest';

import { generateMesh, parseSvg } from '../src/index';

const fixtureText = readFileSync(
  new URL('../../../fixtures/ink-gesture.svg', import.meta.url),
  'utf8',
);
const fixture = parseSvg(fixtureText);

test('mesh generation benchmark', async ({ bench }) => {
  // Five samples are enough to catch order-of-magnitude regressions while
  // keeping `npm run bench` quick; `time: 0` uses the iteration cap only.
  await bench('generateMesh(ink-gesture, outer cage default)', () => {
    generateMesh(fixture);
  }).run({ iterations: 5, time: 0, warmup: false });

  await bench('generateMesh(ink-gesture, ink cage)', () => {
    generateMesh(fixture, { cage: 'ink' });
  }).run({ iterations: 5, time: 0, warmup: false });
});
