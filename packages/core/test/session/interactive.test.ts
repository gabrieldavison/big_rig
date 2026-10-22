/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MESH_OPTIONS,
  INTERACTIVE_CG_TOLERANCE,
  INTERACTIVE_REGION_CG_TOLERANCE,
  createSessionFromParsed,
  createSolver,
  generateMesh,
  meshBounds,
  parseSvg,
  prepareArap,
  resolveSolverOptions,
  solveArap,
  solveMls,
  stepArap,
  triangleSignedArea,
  type MeshData,
  type ParsedSvg,
  type Pin,
  type RigSession,
  type TriangleGrid,
  type Vec2,
} from '../../src/index';

function readFixture(): string {
  return readFileSync(
    new URL('../../../../fixtures/ink-gesture.svg', import.meta.url),
    'utf8',
  );
}

const syntheticSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M0 0 H10 V10 H0 Z" fill="#000"/></svg>';

function makeMesh(vertices: Vec2[], triangles: [number, number, number][]): MeshData {
  return {
    vertices,
    triangles,
    generator: {
      name: 'synthetic',
      version: 1,
      options: { ...DEFAULT_MESH_OPTIONS },
    },
    stats: {
      vertexCount: vertices.length,
      triangleCount: triangles.length,
      bbox: meshBounds(vertices),
      components: 1,
    },
    warnings: [],
  };
}

function gridMesh(columns: number, rows: number, spacing = 1): MeshData {
  const vertices: Vec2[] = [];
  const vertexIndex = (column: number, row: number): number => row * (columns + 1) + column;

  for (let row = 0; row <= rows; row += 1) {
    for (let column = 0; column <= columns; column += 1) {
      vertices.push({ x: column * spacing, y: row * spacing });
    }
  }

  const triangles: [number, number, number][] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const topLeft = vertexIndex(column, row);
      const topRight = vertexIndex(column + 1, row);
      const bottomLeft = vertexIndex(column, row + 1);
      const bottomRight = vertexIndex(column + 1, row + 1);
      triangles.push([topLeft, topRight, bottomRight]);
      triangles.push([topLeft, bottomRight, bottomLeft]);
    }
  }

  return makeMesh(vertices, triangles);
}

function restPositions(mesh: MeshData): Float64Array {
  const positions = new Float64Array(mesh.vertices.length * 2);
  for (let vertex = 0; vertex < mesh.vertices.length; vertex += 1) {
    const rest = mesh.vertices[vertex]!;
    positions[vertex * 2] = rest.x;
    positions[vertex * 2 + 1] = rest.y;
  }
  return positions;
}

function maxDelta(actual: ArrayLike<number>, expected: ArrayLike<number>): number {
  let maximum = 0;
  for (let index = 0; index < actual.length; index += 2) {
    maximum = Math.max(
      maximum,
      Math.hypot(actual[index]! - expected[index]!, actual[index + 1]! - expected[index + 1]!),
    );
  }
  return maximum;
}

interface SessionInternals {
  _prepared: unknown;
  _preparedKey: string | null;
  _lastPositions: Float64Array | null;
  _restGrid: { mesh: MeshData; grid: TriangleGrid } | null;
}

function internals(session: RigSession): SessionInternals {
  return session as unknown as SessionInternals;
}

function pinAt(
  mesh: MeshData,
  id: string,
  meshVertex: number,
  patch: { position?: Vec2; fixed?: boolean; strength?: number } = {},
): Pin {
  const rest = mesh.vertices[meshVertex];
  if (rest === undefined) throw new Error(`Missing mesh vertex ${meshVertex}.`);
  const position = patch.position ?? rest;
  return {
    id,
    name: id,
    rest: { x: rest.x, y: rest.y },
    position: { x: position.x, y: position.y },
    fixed: patch.fixed ?? false,
    strength: patch.strength ?? 1,
    meshVertex,
  };
}

function squareMesh(): MeshData {
  return makeMesh(
    [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ],
    [
      [0, 1, 2],
      [0, 2, 3],
    ],
  );
}

function largestTriangleCentroid(mesh: MeshData): Vec2 {
  let bestIndex = -1;
  let bestArea = 0;
  for (let index = 0; index < mesh.triangles.length; index += 1) {
    const triangle = mesh.triangles[index]!;
    const area = Math.abs(
      triangleSignedArea(
        mesh.vertices[triangle[0]]!,
        mesh.vertices[triangle[1]]!,
        mesh.vertices[triangle[2]]!,
      ),
    );
    if (area > bestArea) {
      bestArea = area;
      bestIndex = index;
    }
  }

  const triangle = mesh.triangles[bestIndex]!;
  const a = mesh.vertices[triangle[0]]!;
  const b = mesh.vertices[triangle[1]]!;
  const c = mesh.vertices[triangle[2]]!;
  return { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 };
}

const fixtureParsed: ParsedSvg = parseSvg(readFixture());
const fixtureMesh: MeshData = generateMesh(fixtureParsed);

interface FixturePoseSession {
  readonly session: RigSession;
  readonly handId: string;
  readonly legId: string;
}

/** Three-pin fixture pose matching the M2 review pose in the benchmark. */
function createFixturePoseSession(): FixturePoseSession {
  const session = createSessionFromParsed(fixtureParsed, {
    mesh: fixtureMesh,
    // Interactive routing/tolerance tests exercise the opt-in local region.
    solver: { type: 'arap', fallback: 'none', influence: 'local' },
  });
  session.addPin({ x: 38.359, y: 36.482, name: 'Torso', fixed: true });
  const hand = session.addPin({ x: 62.333, y: 4.333, name: 'Right Hand' });
  session.setPinPosition(hand.id, 57.333, 7.833);
  const leg = session.addPin({ x: 30.391, y: 55.758, name: 'Left Leg' });
  session.setPinPosition(leg.id, 27.891, 60.758);
  return { session, handId: hand.id, legId: leg.id };
}

function createGridSession(): RigSession {
  return createSessionFromParsed(parseSvg(syntheticSvg), {
    mesh: gridMesh(5, 5),
    // Prepared-cache tests below cover the local region path explicitly.
    solver: { type: 'arap', fallback: 'none', influence: 'local' },
  });
}

function expectFreshArap(session: RigSession): void {
  const field = session.solve();
  const expected = solveArap({
    restMesh: session.mesh,
    pins: session.pins,
    options: session.solver,
  });
  expect(Array.from(field.positions)).toEqual(Array.from(expected.positions));
}

function expectInvalidated(session: RigSession): void {
  const state = internals(session);
  expect(state._prepared).toBeNull();
  expect(state._preparedKey).toBeNull();
  expect(state._lastPositions).toBeNull();
}

describe('session commit determinism', () => {
  it('returns byte-identical fields and matches the registry path', () => {
    const { session } = createFixturePoseSession();
    const first = session.solve();
    const second = session.solve();

    expect(Array.from(second.positions)).toEqual(Array.from(first.positions));
    expect(second.isIdentity).toBe(false);

    const registryResult = createSolver('arap', session.solver).solveWithFallback({
      restMesh: session.mesh,
      pins: session.pins,
      options: session.solver,
    });
    expect(Array.from(first.positions)).toEqual(Array.from(registryResult.positions));
    expect(internals(session)._prepared).toBeNull();
    expect(internals(session)._lastPositions).not.toBeNull();
    expect(internals(session)._restGrid).not.toBeNull();
  });

  it('creates the prepared system only for interactive solves', () => {
    const { session } = createFixturePoseSession();
    session.solve();
    expect(internals(session)._prepared).toBeNull();
    expect(internals(session)._preparedKey).toBeNull();

    session.solve({ interactive: true });
    expect(internals(session)._prepared).not.toBeNull();
    expect(internals(session)._preparedKey).not.toBeNull();
  });
});

describe('interactive ARAP routing', () => {
  it('equals one prepared step with the interactive CG tolerance and previous pose', () => {
    const { session, handId } = createFixturePoseSession();
    const committed = session.solve();
    const previous = committed.positions;
    session.setPinPosition(handId, 55.333, 9.833);

    const prepared = prepareArap(session.mesh, session.pins, session.solver);
    const direct = stepArap(prepared, session.pins, session.solver, {
      previous,
      cgTolerance: prepared.region.active
        ? INTERACTIVE_REGION_CG_TOLERANCE
        : INTERACTIVE_CG_TOLERANCE,
    });
    const interactive = session.solve({ interactive: true });

    expect(direct.iterations).toBe(1);
    expect(Array.from(interactive.positions)).toEqual(Array.from(direct.positions));
    for (const value of interactive.positions) expect(Number.isFinite(value)).toBe(true);
    expect(maxDelta(interactive.positions, previous)).toBeGreaterThan(0);
  });

  it('uses the full rest solve for interactive requests when no pin is posed', () => {
    const { session } = createFixturePoseSession();
    const posed = session.solve();
    expect(posed.isIdentity).toBe(false);

    session.resetPose();
    const interactive = session.solve({ interactive: true });
    const full = session.solve();

    expect(interactive.isIdentity).toBe(true);
    expect(Array.from(interactive.positions)).toEqual(Array.from(restPositions(session.mesh)));
    expect(Array.from(interactive.positions)).toEqual(Array.from(full.positions));
  });

  it('warm-starts the first drag frame from the pose preserved by addPinAtCurrent', () => {
    const { session } = createFixturePoseSession();
    const before = session.solve();
    expect(before.isIdentity).toBe(false);

    const restTarget = largestTriangleCentroid(session.mesh);
    const posed = before.transformPoint(restTarget.x, restTarget.y);
    session.addPinAtCurrent(posed.x, posed.y);

    const preserved = session.getDeformationField();
    expect(preserved.isIdentity).toBe(false);
    const previous = Float64Array.from(preserved.positions);

    const interactive = session.solve({ interactive: true });
    for (const value of interactive.positions) expect(Number.isFinite(value)).toBe(true);

    const prepared = prepareArap(session.mesh, session.pins, session.solver);
    const direct = stepArap(prepared, session.pins, session.solver, {
      previous,
      cgTolerance: prepared.region.active
        ? INTERACTIVE_REGION_CG_TOLERANCE
        : INTERACTIVE_CG_TOLERANCE,
    });
    expect(direct.iterations).toBe(1);
    expect(Array.from(interactive.positions)).toEqual(Array.from(direct.positions));

    const delta = maxDelta(interactive.positions, previous);
    // The first frame after adding a pin continues the preserved pose rather
    // than restarting from rest; one ARAP step stays within this bound.
    expect(delta).toBeLessThan(0.1);

    // eslint-disable-next-line no-console
    console.log(
      'interactive after addPinAtCurrent:',
      `max delta ${delta.toExponential(3)}`,
      `vertices ${session.mesh.vertices.length}`,
    );
  });

  it('restarts the first interactive frame from rest after reset and re-pose', () => {
    const { session, handId, legId } = createFixturePoseSession();
    session.solve();
    session.solve({ interactive: true });
    expect(internals(session)._lastPositions).not.toBeNull();

    session.resetPose();
    expect(internals(session)._lastPositions).toBeNull();
    session.setPins({
      [handId]: [55.333, 9.833],
      [legId]: [26.391, 62.258],
    });

    const interactive = session.solve({ interactive: true });
    const prepared = prepareArap(session.mesh, session.pins, session.solver);
    const fromRest = stepArap(prepared, session.pins, session.solver, {
      cgTolerance: prepared.region.active
        ? INTERACTIVE_REGION_CG_TOLERANCE
        : INTERACTIVE_CG_TOLERANCE,
    });
    // A stale warm start used to differ by ~3.81 units here; the cleared start
    // makes the first re-posed frame byte-identical to a rest-started step.
    expect(Array.from(interactive.positions)).toEqual(Array.from(fromRest.positions));
    expect(maxDelta(interactive.positions, fromRest.positions)).toBe(0);
  });

  it('converges toward the full solve over repeated fixture drag steps', () => {
    const { session, handId, legId } = createFixturePoseSession();
    // Start the drag frames from rest at the review target; the region system is
    // shared with the commit, so warm-started frames and the commit converge to
    // the same pose rather than to a previous-target local basin.
    session.setPins({
      [handId]: [55.333, 9.833],
      [legId]: [26.391, 62.258],
    });

    const expected = solveArap({
      restMesh: session.mesh,
      pins: session.pins,
      options: session.solver,
    });

    const stepStart = performance.now();
    const first = session.solve({ interactive: true });
    const interactiveMs = performance.now() - stepStart;
    const firstDelta = maxDelta(first.positions, expected.positions);

    let interactive = first;
    // Match the default commit budget so the warm-started frames have the same
    // number of local/global iterations as the solve they are compared with.
    const steps = session.solver.maxIterations;
    for (let step = 1; step < steps; step += 1) {
      interactive = session.solve({ interactive: true });
      for (const value of interactive.positions) expect(Number.isFinite(value)).toBe(true);
    }
    const finalDelta = maxDelta(interactive.positions, expected.positions);

    const commitStart = performance.now();
    const committed = session.solve();
    const commitMs = performance.now() - commitStart;
    expect(Array.from(committed.positions)).toEqual(Array.from(expected.positions));

    // One interactive frame is a bounded approximation of the commit pose; the
    // repeated warm-started frames must move closer rather than drift away.
    expect(firstDelta).toBeLessThan(7);
    expect(finalDelta).toBeLessThan(firstDelta);
    expect(finalDelta).toBeLessThan(0.5);

    // eslint-disable-next-line no-console
    console.log(
      'interactive ARAP:',
      `step ${interactiveMs.toFixed(2)} ms`,
      `commit ${commitMs.toFixed(2)} ms`,
      `first delta ${firstDelta.toFixed(4)}`,
      `${steps}-step delta ${finalDelta.toFixed(4)}`,
    );
  });
});

describe('prepared-solver invalidation', () => {
  it('keeps prepared and warm state for position-only changes', () => {
    const session = createGridSession();
    session.addPin({ x: 1, y: 1, fixed: true });
    const movable = session.addPin({ x: 4, y: 4 });
    session.setPinPosition(movable.id, 4.4, 4.4);
    session.solve({ interactive: true });

    const prepared = internals(session)._prepared;
    const lastPositions = internals(session)._lastPositions;
    const restGrid = internals(session)._restGrid;
    expect(prepared).not.toBeNull();
    expect(lastPositions).not.toBeNull();
    expect(restGrid).not.toBeNull();

    session.setPinPosition(movable.id, 4.5, 4.5);
    expect(internals(session)._prepared).toBe(prepared);
    expect(internals(session)._lastPositions).toBe(lastPositions);
    expect(internals(session)._restGrid).toBe(restGrid);
    expectFreshArap(session);

    const afterPositionSolve = internals(session)._lastPositions;
    session.setPins({ [movable.id]: [4.75, 4.25] });
    expect(internals(session)._prepared).toBe(prepared);
    expect(internals(session)._lastPositions).toBe(afterPositionSolve);
    expect(internals(session)._restGrid).toBe(restGrid);
    expectFreshArap(session);

    const afterSetPinsSolve = internals(session)._lastPositions;
    session.resetPose();
    expect(internals(session)._prepared).toBe(prepared);
    // Reset clears the warm start immediately: no pin remains posed, so the old
    // solved positions must not seed the next drag frame.
    expect(internals(session)._lastPositions).toBeNull();
    expect(internals(session)._restGrid).toBe(restGrid);
    expect(session.getDeformationField().isIdentity).toBe(true);
    expect(Array.from(session.getDeformationField().positions)).toEqual(
      Array.from(restPositions(session.mesh)),
    );
    expect(afterSetPinsSolve).not.toBeNull();
  });

  it('invalidates for pin-set, strength, fixed, add/delete, solver, mesh, and restore changes', () => {
    const session = createGridSession();
    const fixed = session.addPin({ x: 1, y: 1, fixed: true });
    const movable = session.addPin({ x: 4, y: 4 });

    const primePrepared = (x: number, y: number): void => {
      session.setPinPosition(movable.id, x, y);
      session.solve({ interactive: true });
      expect(internals(session)._prepared).not.toBeNull();
    };

    primePrepared(4.5, 4.5);
    session.updatePin(fixed.id, { name: 'Renamed' });
    expectInvalidated(session);
    expectFreshArap(session);

    primePrepared(4.6, 4.4);
    session.updatePin(movable.id, { strength: 0.5 });
    expectInvalidated(session);
    expectFreshArap(session);

    primePrepared(4.7, 4.3);
    session.setPinFixed(movable.id, true);
    expectInvalidated(session);
    expectFreshArap(session);

    session.setPinFixed(movable.id, false);
    expectInvalidated(session);
    expectFreshArap(session);

    primePrepared(4.8, 4.2);
    const added = session.addPin({ x: 2, y: 3 });
    expectInvalidated(session);
    expect(internals(session)._restGrid).toBeNull();
    expectFreshArap(session);

    primePrepared(4.9, 4.1);
    session.deletePin(added.id);
    expectInvalidated(session);
    expectFreshArap(session);

    primePrepared(4.85, 4.15);
    session.setSolverOptions({ tolerance: 1e-5 });
    expectInvalidated(session);
    expectFreshArap(session);

    primePrepared(4.75, 4.25);
    const snapshot = session.snapshot();
    expect(internals(session)._prepared).not.toBeNull();
    session.restore(snapshot);
    expectInvalidated(session);
    expect(internals(session)._restGrid).toBeNull();
    expectFreshArap(session);

    primePrepared(4.65, 4.35);
    session.rebuildMesh({ targetEdgeLength: 2 });
    expectInvalidated(session);
    expect(internals(session)._restGrid).toBeNull();
    expectFreshArap(session);
  });
});

describe('MLS session routing', () => {
  it('keeps the registry path and never creates a prepared ARAP system', () => {
    const session = createSessionFromParsed(parseSvg(syntheticSvg), {
      mesh: gridMesh(4, 4),
      solver: { type: 'mls', fallback: 'none' },
    });
    const pin = session.addPin({ x: 1, y: 1 });
    session.setPinPosition(pin.id, 2, 2.5);

    const expected = solveMls({
      restMesh: session.mesh,
      pins: session.pins,
      options: session.solver,
    });
    const field = session.solve();
    expect(Array.from(field.positions)).toEqual(Array.from(expected.positions));
    expect(internals(session)._prepared).toBeNull();
    expect(internals(session)._preparedKey).toBeNull();

    const interactive = session.solve({ interactive: true });
    expect(Array.from(interactive.positions)).toEqual(Array.from(expected.positions));
    expect(internals(session)._prepared).toBeNull();
  });
});

describe('session fallback warnings', () => {
  it('falls back on commit and does not accumulate warnings on interactive steps', () => {
    const mesh = squareMesh();
    const pins = [
      pinAt(mesh, 'pin-1', 0, { fixed: true }),
      pinAt(mesh, 'pin-2', 1, { position: { x: 0, y: 10 } }),
      pinAt(mesh, 'pin-3', 2, { position: { x: 10, y: 0 } }),
      pinAt(mesh, 'pin-4', 3, { fixed: true }),
    ];
    const session = createSessionFromParsed(parseSvg(syntheticSvg), {
      mesh,
      pins,
      solver: { type: 'arap', fallback: 'mls', inversionPolicy: 'fallback' },
    });

    const interactive = session.solve({ interactive: true });
    expect(interactive.positions).toHaveLength(mesh.vertices.length * 2);
    expect(session.warnings.some((warning) => warning.code === 'solver-fallback-mls')).toBe(
      false,
    );

    const committed = session.solve();
    expect(session.warnings.some((warning) => warning.code === 'solver-fallback-mls')).toBe(
      true,
    );
    const expectedMls = solveMls({
      restMesh: session.mesh,
      pins: session.pins,
      options: session.solver,
    });
    expect(Array.from(committed.positions)).toEqual(Array.from(expectedMls.positions));

    const warningCount = session.warnings.length;
    for (let step = 0; step < 3; step += 1) session.solve({ interactive: true });
    expect(session.warnings).toHaveLength(warningCount);
  });

  it('keeps folded ARAP under the default warn policy and does not accumulate on drag frames', () => {
    const mesh = squareMesh();
    const pins = [
      pinAt(mesh, 'pin-1', 0, { fixed: true }),
      pinAt(mesh, 'pin-2', 1, { position: { x: 0, y: 10 } }),
      pinAt(mesh, 'pin-3', 2, { position: { x: 10, y: 0 } }),
      pinAt(mesh, 'pin-4', 3, { fixed: true }),
    ];
    const session = createSessionFromParsed(parseSvg(syntheticSvg), {
      mesh,
      pins,
      solver: { type: 'arap', fallback: 'mls' },
    });
    expect(session.solver.inversionPolicy).toBe('warn');

    const interactive = session.solve({ interactive: true });
    expect(interactive.positions).toHaveLength(mesh.vertices.length * 2);
    expect(session.warnings.some((warning) => warning.code === 'arap-inverted-triangles')).toBe(
      false,
    );

    const committed = session.solve();
    expect(session.solver.type).toBe('arap');
    expect(session.warnings.some((warning) => warning.code === 'arap-inverted-triangles')).toBe(
      true,
    );
    expect(session.warnings.some((warning) => warning.code === 'solver-fallback-mls')).toBe(
      false,
    );
    const expected = solveArap({
      restMesh: session.mesh,
      pins: session.pins,
      options: session.solver,
    });
    expect(expected.invertedTriangles.length).toBeGreaterThan(0);
    expect(Array.from(committed.positions)).toEqual(Array.from(expected.positions));

    const warningCount = session.warnings.length;
    for (let step = 0; step < 3; step += 1) session.solve({ interactive: true });
    expect(session.warnings).toHaveLength(warningCount);
  });

  it('keeps the finite inverted M2 review-pose ARAP result under default options', () => {
    const { session } = createFixturePoseSession();
    const defaultOptions = resolveSolverOptions({ type: 'arap', fallback: 'mls' });
    expect(defaultOptions.inversionPolicy).toBe('warn');
    expect(defaultOptions.influence).toBe('layer');
    const input = {
      restMesh: session.mesh,
      pins: session.pins,
      options: defaultOptions,
    };
    const rawArap = solveArap(input);
    // The default whole-layer review pose records 3 inverted triangles; the
    // opt-in local region reaches 8 on the same pose.
    expect(rawArap.invertedTriangles).toHaveLength(3);

    const result = createSolver('arap', defaultOptions).solveWithFallback(input);

    expect(result.warnings.some((warning) => warning.code === 'solver-fallback-mls')).toBe(
      false,
    );
    expect(
      result.warnings.some((warning) => warning.code === 'arap-inverted-triangles'),
    ).toBe(true);
    expect(Array.from(result.positions)).toEqual(Array.from(rawArap.positions));
  });
});
