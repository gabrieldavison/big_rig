import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MESH_OPTIONS,
  MeshRebuildError,
  createSessionFromParsed,
  generateMesh,
  meshBounds,
  parseSvg,
  type MeshData,
  type Vec2,
} from '../../src/index';

const squareSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M0 0 H10 V10 H0 Z" fill="#000"/></svg>';

const smallSquareSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1">' +
  '<path d="M0 0 H1 V1 H0 Z" fill="#000"/></svg>';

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

/** Large two-triangle square used as a stand-in for an already-generated mesh. */
function largeSquareMesh(): MeshData {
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

describe('RigSession.rebuildMesh', () => {
  it('regenerates the mesh while preserving pin IDs, names, rest, pose, flags and strength', () => {
    const parsed = parseSvg(squareSvg);
    const session = createSessionFromParsed(parsed, {
      mesh: generateMesh(parsed, { targetEdgeLength: 1 }),
    });

    const first = session.addPin({ x: 5, y: 5, name: 'Center', strength: 0.6 });
    session.addPin({ x: 2, y: 2, fixed: true, name: 'Anchor' });
    session.setPinPosition(first.id, 6, 5.5);
    const beforePins = session.pins.map((pin) => ({ ...pin, rest: { ...pin.rest }, position: { ...pin.position } }));
    const beforeVertices = session.mesh.vertices.length;

    const result = session.rebuildMesh({ targetEdgeLength: 1.6 });

    expect(result.mesh).toBe(session.mesh);
    expect(session.mesh.vertices.length).not.toBe(beforeVertices);
    expect(session.pins).toHaveLength(2);
    expect(
      session.pins.map((pin) => ({
        id: pin.id,
        name: pin.name,
        rest: pin.rest,
        position: pin.position,
        fixed: pin.fixed,
        strength: pin.strength,
      })),
    ).toEqual(
      beforePins.map((pin) => ({
        id: pin.id,
        name: pin.name,
        rest: pin.rest,
        position: pin.position,
        fixed: pin.fixed,
        strength: pin.strength,
      })),
    );
    for (const pin of session.pins) {
      expect(pin.meshVertex).toBeGreaterThanOrEqual(0);
      expect(pin.meshVertex).toBeLessThan(session.mesh.vertices.length);
    }
    expect(session.warnings.some((warning) => warning.code === 'mesh-rebuild-aborted')).toBe(false);
  });

  it('aborts atomically when a pin cannot be reinserted and keeps the previous mesh and pins', () => {
    const parsed = parseSvg(smallSquareSvg);
    const customMesh = largeSquareMesh();
    const session = createSessionFromParsed(parsed, {
      mesh: customMesh,
      meshSource: parsed,
    });
    const pin = session.addPin({ x: 5, y: 5, name: 'Outside new silhouette' });
    const meshBefore = session.mesh;
    const pinsBefore = session.pins.map((candidate) => ({
      ...candidate,
      rest: { ...candidate.rest },
      position: { ...candidate.position },
    }));

    expect(() => session.rebuildMesh({ dilation: 0 })).toThrow(MeshRebuildError);

    expect(session.mesh).toBe(meshBefore);
    expect(
      session.pins.map((candidate) => ({
        ...candidate,
        rest: { ...candidate.rest },
        position: { ...candidate.position },
      })),
    ).toEqual(pinsBefore);
    expect(session.pins[0]?.id).toBe(pin.id);
    const aborted = session.warnings.find((warning) => warning.code === 'mesh-rebuild-aborted');
    expect(aborted).toBeDefined();
    expect(aborted?.message).toContain('previous mesh and pins were kept');
  });

  it('snapshots do not share mesh/pin arrays and restore the previous mesh exactly', () => {
    const parsed = parseSvg(squareSvg);
    const session = createSessionFromParsed(parsed, {
      mesh: generateMesh(parsed, { targetEdgeLength: 1 }),
    });
    session.addPin({ x: 5, y: 5, name: 'Snapshot pin' });
    const snapshot = session.snapshot();
    const vertexCount = snapshot.mesh.vertices.length;
    const pinRest = snapshot.pins[0]?.rest;

    session.rebuildMesh({ targetEdgeLength: 1.8 });
    expect(snapshot.mesh.vertices).toHaveLength(vertexCount);
    expect(snapshot.mesh).not.toBe(session.mesh);
    expect(snapshot.pins[0]?.rest).toBe(pinRest);
    expect(session.pins[0]?.rest).not.toBe(pinRest);

    session.restore(snapshot);
    expect(session.mesh.vertices).toHaveLength(vertexCount);
    expect(session.pins[0]?.name).toBe('Snapshot pin');
    expect(session.mesh).not.toBe(snapshot.mesh);
  });

  it('setSolverOptions merges partial settings and re-solves from rest', () => {    const parsed = parseSvg(squareSvg);
    const session = createSessionFromParsed(parsed, {
      mesh: generateMesh(parsed),
      solver: { maxIterations: 10 },
    });
    const pin = session.addPin({ x: 5, y: 5 });
    session.setPinPosition(pin.id, 6, 6);

    session.setSolverOptions({ influence: 'local' });
    expect(session.solver.influence).toBe('local');
    expect(session.solver.maxIterations).toBe(10);

    const field = session.solve();
    expect(field.positions).toHaveLength(session.mesh.vertices.length * 2);
    expect(field.isIdentity).toBe(false);
    expect(
      Array.from(field.positions).every((value) => Number.isFinite(value)),
    ).toBe(true);

    session.setSolverOptions({ maxIterations: 4 });
    expect(session.solver.influence).toBe('local');
    expect(session.solver.maxIterations).toBe(4);
  });
});
