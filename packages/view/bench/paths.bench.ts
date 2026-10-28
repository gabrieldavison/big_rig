/// <reference types="node" />

import { readFileSync } from 'node:fs';

import { test } from 'vitest';

import {
  createDeformationField,
  generateMesh,
  loadProject,
  parseSvg,
  type DeformationField,
  type MeshData,
} from '@big-rig/core';

import { deformedPathData } from '../src/paths.js';
import { CURVE_TOLERANCE, PREVIEW_CURVE_TOLERANCE } from '../src/tolerance.js';

/**
 * Pure paint benchmarks for `deformedPathData`.
 *
 * All setup (rig loading, solves, mesh generation, field construction) happens
 * here at module scope, outside the measured callbacks. There is no DOM in this
 * file, so the numbers isolate path reconstruction rather than mounting or
 * attribute writes.
 */

const fixtureDir = new URL('../../../fixtures/', import.meta.url);
const inkRig = readFileSync(new URL('ink-gesture.rig.json', fixtureDir), 'utf8');
const sketchSvg = readFileSync(new URL('sketch.svg', fixtureDir), 'utf8');

function restPositions(mesh: MeshData): Float64Array {
  const positions = new Float64Array(mesh.vertices.length * 2);
  mesh.vertices.forEach((vertex, index) => {
    positions[index * 2] = vertex.x;
    positions[index * 2 + 1] = vertex.y;
  });
  return positions;
}

function translatedField(mesh: MeshData, dx: number): DeformationField {
  const positions = restPositions(mesh);
  for (let index = 0; index < positions.length; index += 2) {
    positions[index] = (positions[index] ?? 0) + dx;
  }
  return createDeformationField(mesh, positions);
}

const inkProject = await loadProject({ rig: inkRig });
const inkSession = inkProject.layers[0]?.session;
if (inkSession === undefined) {
  throw new Error('The ink-gesture project must contain at least one layer.');
}
const inkPosedField = inkSession.solve();
const inkIdentityField = createDeformationField(
  inkSession.mesh,
  restPositions(inkSession.mesh),
);

const sketchParsed = parseSvg(sketchSvg);
const sketchMesh = generateMesh(sketchParsed);
const sketchPosedField = translatedField(sketchMesh, 1);

test('view paint: ink posed at export tolerance', async ({ bench }) => {
  await bench('deformedPathData(ink, posed, tolerance 0.01; 8 paths)', () => {
    deformedPathData(inkSession.parsed, inkPosedField, {
      tolerance: CURVE_TOLERANCE,
    });
  }).run({ iterations: 20, time: 0, warmup: false });
});

test('view paint: ink posed at preview tolerance', async ({ bench }) => {
  await bench('deformedPathData(ink, posed, tolerance 0.05; 8 paths)', () => {
    deformedPathData(inkSession.parsed, inkPosedField, {
      tolerance: PREVIEW_CURVE_TOLERANCE,
    });
  }).run({ iterations: 20, time: 0, warmup: false });
});

test('view paint: identity fast path', async ({ bench }) => {
  await bench('deformedPathData(ink, identity; 8 paths)', () => {
    deformedPathData(inkSession.parsed, inkIdentityField);
  }).run({ iterations: 100, time: 0, warmup: false });
});

test('view paint: sketch posed at export tolerance', async ({ bench }) => {
  await bench('deformedPathData(sketch, posed, tolerance 0.01; 214 paths)', () => {
    deformedPathData(sketchParsed, sketchPosedField, {
      tolerance: CURVE_TOLERANCE,
    });
  }).run({ iterations: 10, time: 0, warmup: false });
});
