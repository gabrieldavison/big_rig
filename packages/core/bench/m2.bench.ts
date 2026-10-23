/// <reference types="node" />

import { readFileSync } from 'node:fs';

import { test } from 'vitest';

import {
  arapSolver,
  computePreviewPathData,
  createDeformationField,
  createSessionFromParsed,
  parseSvg,
  prepareArap,
  resolveSolverOptions,
  stepArap,
  type Pin,
  type SolverOptions,
} from '../src/index';

/**
 * Milestone 2 benchmarks on the reference artwork.
 *
 * The pose is the reproducible M2 review pose:
 *   - torso fixed at (38.359, 36.482)
 *   - right hand movable at (62.333, 4.333), posed at (57.333, 7.833)
 *   - left leg movable at (30.391, 55.758), posed at (27.891, 60.758)
 *
 * The points are triangle centroids so a pin is not inserted within a few
 * thousandths of an existing vertex (which would create a sliver at the pin).
 * The left-leg pin deliberately sits next to the small disconnected marks in
 * the fixture; this is the pose that exercises ARAP's inversion handling.
 * Every benchmark is deterministic and time-boxed by Vitest's default bench
 * budget, so `npm run bench` stays comfortably below a minute.
 *
 * Convergence note: the solver tolerance is relative to the rest-mesh bbox
 * diagonal (default `1e-4`, cap 400 passes). The review pose converges in 81
 * passes, so the full-convergence benchmark is a real convergence measurement,
 * not an iteration-cap artifact. The bounded commit stays at its fixed two
 * continuation steps and therefore still reports `converged: false` by design.
 */

const fixtureText = readFileSync(
  new URL('../../../fixtures/ink-gesture.svg', import.meta.url),
  'utf8',
);
const fixture = parseSvg(fixtureText);

interface PinDefinition {
  readonly x: number;
  readonly y: number;
  readonly name: string;
  readonly fixed?: boolean;
  readonly posed?: readonly [number, number];
}

const REVIEW_PINS: readonly PinDefinition[] = [
  { x: 38.359, y: 36.482, name: 'Torso', fixed: true },
  { x: 62.333, y: 4.333, name: 'Right Hand', posed: [57.333, 7.833] },
  { x: 30.391, y: 55.758, name: 'Left Leg', posed: [27.891, 60.758] },
];

interface PosedSession {
  readonly session: ReturnType<typeof createSessionFromParsed>;
  readonly pins: readonly Pin[];
  readonly movableIds: readonly string[];
}

function createPosedSession(solver: SolverOptions): PosedSession {
  const session = createSessionFromParsed(fixture, { solver });
  const movableIds: string[] = [];

  for (const definition of REVIEW_PINS) {
    const pin = session.addPin({
      x: definition.x,
      y: definition.y,
      name: definition.name,
      fixed: definition.fixed ?? false,
    });
    if (definition.posed !== undefined) {
      session.setPinPosition(pin.id, definition.posed[0], definition.posed[1]);
      movableIds.push(pin.id);
    }
  }

  return { session, pins: session.pins, movableIds };
}

const rawArapPosed = createPosedSession({ influence: 'local' });
const defaultPosed = createPosedSession({});
const commitPosed = createPosedSession({ influence: 'local' });
const dragPosed = createPosedSession({ influence: 'local' });

const arapOptions = resolveSolverOptions({ influence: 'local' });
const preparedArap = prepareArap(
  rawArapPosed.session.mesh,
  rawArapPosed.pins,
  arapOptions,
);
const warmArapResult = arapSolver.solve({
  restMesh: rawArapPosed.session.mesh,
  pins: rawArapPosed.pins,
  options: arapOptions,
});

function vertexPairs(
  mesh: { readonly vertices: readonly { readonly x: number; readonly y: number }[] },
): Float64Array {
  const points = new Float64Array(mesh.vertices.length * 2);
  for (let index = 0; index < mesh.vertices.length; index += 1) {
    const vertex = mesh.vertices[index]!;
    points[index * 2] = vertex.x;
    points[index * 2 + 1] = vertex.y;
  }
  return points;
}

const arapRestPoints = vertexPairs(rawArapPosed.session.mesh);

const previewField = createDeformationField(
  rawArapPosed.session.mesh,
  warmArapResult.positions,
);

const originalPathData = fixture.paths.map((record) => record.originalPathData);
const posedPositions: Record<string, readonly [number, number]> = {};
for (const definition of REVIEW_PINS) {
  if (definition.posed === undefined) continue;
  const pin = defaultPosed.pins.find((candidate) => candidate.name === definition.name);
  if (pin !== undefined) posedPositions[pin.id] = definition.posed;
}

function resetDriftCheck(): void {
  // Three repeated pose/reset cycles per iteration: the reset preview must be
  // byte-identical to the source after every cycle (no accumulated drift).
  for (let cycle = 0; cycle < 3; cycle += 1) {
    defaultPosed.session.setPins(posedPositions);
    defaultPosed.session.solve();
    defaultPosed.session.resetPose();
    const resetField = defaultPosed.session.getDeformationField();
    for (let index = 0; index < fixture.paths.length; index += 1) {
      const preview = computePreviewPathData(fixture.paths[index]!, resetField);
      if (preview !== originalPathData[index]) {
        throw new Error(`Reset drift detected on path ${index} in cycle ${cycle}.`);
      }
    }
  }
}

test('M2 ARAP prepare', async ({ bench }) => {
  await bench('ARAP region prepare (edges, band, freezing, reduced matrix)', () => {
    const prepared = prepareArap(
      rawArapPosed.session.mesh,
      rawArapPosed.pins,
      arapOptions,
    );
    if (prepared.freeVertices.length === 0) {
      throw new Error('Prepared ARAP system has no free vertices.');
    }
    if (!prepared.region.active || prepared.region.frozenVertexCount === 0) {
      throw new Error('Prepared ARAP system did not apply the influence region.');
    }
  }).run({ iterations: 10, time: 0, warmup: false });
});

test('M2 ARAP prepared step', async ({ bench }) => {
  await bench('ARAP one warm-started region restricted local/global step', () => {
    const result = stepArap(preparedArap, rawArapPosed.pins, arapOptions, {
      previous: warmArapResult.positions,
    });
    if (result.positions.length !== arapRestPoints.length) {
      throw new Error('Prepared step returned the wrong number of coordinates.');
    }
  }).run({ iterations: 20, time: 0, warmup: false });
});

test('M2 ARAP commit and full-convergence evaluation', async ({ bench }) => {
  const movable = commitPosed.movableIds[0]!;
  const base = commitPosed.pins.find((pin) => pin.id === movable)!.position;
  let toggle = false;
  // Prime a warm start so the measured commit is the bounded continuation, not
  // the first cold-from-rest full convergence (the P0 rule). The default
  // relative tolerance and 400-pass cap let this prime solve actually converge;
  // full convergence may start from the current pose because it still reaches
  // that tolerance, so determinism is preserved for a fixed edit sequence.
  commitPosed.session.solve({ converge: true });

  await bench('ARAP region-restricted commit (bounded continuation) + field build', () => {
    // Move the pin a hair between iterations: a repeated solve with no change is
    // intentionally cached, so alternating targets measures a real commit.
    toggle = !toggle;
    commitPosed.session.setPinPosition(
      movable,
      base.x + (toggle ? 0.002 : 0),
      base.y,
    );
    const result = commitPosed.session.solve();
    if (result.positions.length !== arapRestPoints.length) {
      throw new Error('Commit solve returned the wrong number of coordinates.');
    }
  }).run({ iterations: 20, time: 0, warmup: false });

  await bench('ARAP region-restricted full-convergence solve + field build (export path)', () => {
    const result = commitPosed.session.solve({ converge: true });
    if (result.positions.length !== arapRestPoints.length) {
      throw new Error('Full solve returned the wrong number of coordinates.');
    }
  }).run({ iterations: 5, time: 0, warmup: false });
});

test('M2 ARAP full solve and field evaluation', async ({ bench }) => {
  await bench('ARAP full solve + field build + transform vertices', () => {
    const result = arapSolver.solve({
      restMesh: rawArapPosed.session.mesh,
      pins: rawArapPosed.pins,
      options: arapOptions,
    });
    const field = createDeformationField(rawArapPosed.session.mesh, result.positions);
    const mapped = field.transformPoints(arapRestPoints);
    if (mapped.length !== arapRestPoints.length) {
      throw new Error('Field evaluation returned the wrong number of coordinates.');
    }
  }).run({ iterations: 5, time: 0, warmup: false });
});

test('M2 drag frame (interactive step + preview)', async ({ bench }) => {
  await bench('ARAP drag frame: one interactive step + 8-path preview', () => {
    const field = dragPosed.session.solve({ interactive: true });
    if (field.positions.length !== arapRestPoints.length) {
      throw new Error('Drag frame returned the wrong number of coordinates.');
    }
    for (const record of fixture.paths) {
      computePreviewPathData(record, field, { curveTolerance: 0.05 });
    }
  }).run({ iterations: 10, time: 0, warmup: false });
});

test('M2 preview path regeneration', async ({ bench }) => {
  await bench('preview d for all 8 paths (tolerance 0.02)', () => {
    for (const record of fixture.paths) {
      computePreviewPathData(record, previewField);
    }
  }).run({ iterations: 20, time: 0, warmup: false });
});

test('M2 repeated pose/reset drift check', async ({ bench }) => {
  await bench('default ARAP: 3 pose + solve + reset cycles', () => {
    resetDriftCheck();
  }).run({ iterations: 3, time: 0, warmup: false });
});
