/// <reference types="node" />

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  createSessionFromParsed,
  DEFAULT_MESH_OPTIONS,
  DEFAULT_SOLVER_OPTIONS,
  generateMesh,
  insertMeshVertex,
  meshBounds,
  parseSvg,
  PIN_POINT_EPSILON,
  PinInsertionError,
  resolveSolverOptions,
  serializeProject,
  triangleSignedArea,
  validateMesh,
  type MeshData,
  type ParsedSvg,
  type Pin,
  type Vec2,
} from '../../src/index';
import { singleLayerProject } from '../rig/helpers.js';

function readFixture(): string {
  return readFileSync(
    new URL('../../../../fixtures/ink-gesture.svg', import.meta.url),
    'utf8',
  );
}

const syntheticSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M0 0 H10 V10 H0 Z" fill="#000"/></svg>';

/** A synthetic two-triangle square so split counts are exact. */
function syntheticMesh(): MeshData {
  const vertices: Vec2[] = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];
  const triangles: [number, number, number][] = [
    [0, 1, 2],
    [0, 2, 3],
  ];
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

function largestTrianglePoint(mesh: MeshData): Vec2 {
  let bestIndex = -1;
  let bestArea = 0;
  for (let index = 0; index < mesh.triangles.length; index += 1) {
    const triangle = mesh.triangles[index];
    if (triangle === undefined) continue;
    const a = mesh.vertices[triangle[0]];
    const b = mesh.vertices[triangle[1]];
    const c = mesh.vertices[triangle[2]];
    if (a === undefined || b === undefined || c === undefined) continue;
    const area = Math.abs(triangleSignedArea(a, b, c));
    if (area > bestArea) {
      bestArea = area;
      bestIndex = index;
    }
  }

  const triangle = mesh.triangles[bestIndex];
  if (triangle === undefined) throw new Error('Fixture mesh has no triangles.');
  const a = mesh.vertices[triangle[0]]!;
  const b = mesh.vertices[triangle[1]]!;
  const c = mesh.vertices[triangle[2]]!;
  return {
    x: (a.x + b.x + c.x) / 3,
    y: (a.y + b.y + c.y) / 3,
  };
}

interface SharedEdge {
  a: number;
  b: number;
  midpoint: Vec2;
}

/** Find a shared interior edge whose adjacent triangles are not degenerate. */
function firstSharedEdge(mesh: MeshData): SharedEdge | null {
  interface EdgeRecord {
    a: number;
    b: number;
    triangles: number[];
  }

  const edges = new Map<string, EdgeRecord>();
  for (let triangleIndex = 0; triangleIndex < mesh.triangles.length; triangleIndex += 1) {
    const triangle = mesh.triangles[triangleIndex];
    if (triangle === undefined) continue;
    for (let edgeIndex = 0; edgeIndex < 3; edgeIndex += 1) {
      const a = triangle[edgeIndex];
      const b = triangle[(edgeIndex + 1) % 3];
      if (a === undefined || b === undefined) continue;
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const existing = edges.get(key);
      if (existing !== undefined) existing.triangles.push(triangleIndex);
      else edges.set(key, { a, b, triangles: [triangleIndex] });
    }
  }

  for (const record of edges.values()) {
    if (record.triangles.length !== 2) continue;
    const start = mesh.vertices[record.a];
    const end = mesh.vertices[record.b];
    if (start === undefined || end === undefined) continue;
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (length < 0.01) continue;

    let usable = true;
    for (const triangleIndex of record.triangles) {
      const triangle = mesh.triangles[triangleIndex];
      if (triangle === undefined) {
        usable = false;
        break;
      }
      const a = mesh.vertices[triangle[0]];
      const b = mesh.vertices[triangle[1]];
      const c = mesh.vertices[triangle[2]];
      if (a === undefined || b === undefined || c === undefined) {
        usable = false;
        break;
      }
      if (Math.abs(triangleSignedArea(a, b, c)) < 1e-4) {
        usable = false;
        break;
      }
    }
    if (!usable) continue;

    return {
      a: record.a,
      b: record.b,
      midpoint: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
    };
  }

  return null;
}

function expectValidMesh(mesh: MeshData): void {
  const validation = validateMesh(mesh.vertices, mesh.triangles);
  expect(validation.issues).toEqual([]);
  expect(validation.valid).toBe(true);
}

const fixtureParsed: ParsedSvg = parseSvg(readFixture());
const fixtureMesh: MeshData = generateMesh(fixtureParsed);

describe('insertMeshVertex', () => {
  it('splits an interior triangle into three and appends one vertex', () => {
    const base = syntheticMesh();
    const point = { x: 7, y: 3 };
    const insertion = insertMeshVertex(base, point);

    expect(insertion.location).toBe('triangle');
    expect(insertion.meshVertex).toBe(base.vertices.length);
    expect(insertion.position).toEqual(point);
    expect(insertion.mesh.vertices[insertion.meshVertex]).toEqual(point);
    expect(insertion.mesh.triangles).toHaveLength(base.triangles.length + 2);
    expect(insertion.mesh.stats.triangleCount).toBe(insertion.mesh.triangles.length);
    expect(insertion.mesh.stats.vertexCount).toBe(insertion.mesh.vertices.length);
    expect(base.triangles).toHaveLength(2);
    expect(base.vertices).toHaveLength(4);
    expectValidMesh(insertion.mesh);
  });

  it('splits both triangles adjacent to a shared edge safely', () => {
    const base = syntheticMesh();
    const insertion = insertMeshVertex(base, { x: 5, y: 5 });

    expect(insertion.location).toBe('edge');
    expect(insertion.mesh.vertices).toHaveLength(base.vertices.length + 1);
    expect(insertion.mesh.triangles).toHaveLength(base.triangles.length + 2);
    expect(insertion.mesh.triangles.every((triangle) => triangle.includes(insertion.meshVertex))).toBe(
      true,
    );
    expectValidMesh(insertion.mesh);
  });

  it('reuses an existing vertex within epsilon', () => {
    const base = syntheticMesh();
    const exact = insertMeshVertex(base, { x: 0, y: 0 });
    expect(exact.location).toBe('vertex');
    expect(exact.meshVertex).toBe(0);
    expect(exact.position).toEqual({ x: 0, y: 0 });
    expect(exact.mesh.vertices).toHaveLength(base.vertices.length);
    expect(exact.mesh.triangles).toHaveLength(base.triangles.length);

    const withinEpsilon = insertMeshVertex(base, {
      x: PIN_POINT_EPSILON / 2,
      y: PIN_POINT_EPSILON / 3,
    });
    expect(withinEpsilon.location).toBe('vertex');
    expect(withinEpsilon.meshVertex).toBe(0);
    expect(withinEpsilon.position).toEqual({ x: 0, y: 0 });
    expect(withinEpsilon.mesh.vertices).toHaveLength(base.vertices.length);
  });

  it('splits fixture triangles, shared edges, and reuses fixture vertices', () => {
    const interiorPoint = largestTrianglePoint(fixtureMesh);
    const triangleInsertion = insertMeshVertex(fixtureMesh, interiorPoint);
    expect(triangleInsertion.location).toBe('triangle');
    expect(triangleInsertion.mesh.triangles).toHaveLength(fixtureMesh.triangles.length + 2);
    expect(triangleInsertion.mesh.vertices).toHaveLength(fixtureMesh.vertices.length + 1);
    expectValidMesh(triangleInsertion.mesh);

    const sharedEdge = firstSharedEdge(fixtureMesh);
    expect(sharedEdge).not.toBeNull();
    if (sharedEdge === null) return;
    const edgeInsertion = insertMeshVertex(fixtureMesh, sharedEdge.midpoint);
    expect(edgeInsertion.location).toBe('edge');
    expect(edgeInsertion.mesh.triangles).toHaveLength(fixtureMesh.triangles.length + 2);
    expect(edgeInsertion.mesh.vertices).toHaveLength(fixtureMesh.vertices.length + 1);
    expectValidMesh(edgeInsertion.mesh);

    const vertexInsertion = insertMeshVertex(fixtureMesh, fixtureMesh.vertices[0]!);
    expect(vertexInsertion.location).toBe('vertex');
    expect(vertexInsertion.meshVertex).toBe(0);
    expect(vertexInsertion.mesh.vertices).toHaveLength(fixtureMesh.vertices.length);
    expect(vertexInsertion.mesh.triangles).toHaveLength(fixtureMesh.triangles.length);

    // The shared fixture mesh itself is never mutated by any insertion.
    expect(fixtureMesh.vertices).toHaveLength(fixtureMesh.stats.vertexCount);
    expect(fixtureMesh.triangles).toHaveLength(fixtureMesh.stats.triangleCount);
  });

  it('rejects points outside the mesh without mutating the input', () => {
    const base = syntheticMesh();
    const beforeVertices = JSON.stringify(base.vertices);
    const beforeTriangles = JSON.stringify(base.triangles);

    expect(() => insertMeshVertex(base, { x: 20, y: 20 })).toThrow(PinInsertionError);
    try {
      insertMeshVertex(base, { x: -1, y: -1 });
    } catch (error) {
      expect(error).toBeInstanceOf(PinInsertionError);
      expect((error as PinInsertionError).code).toBe('outside-mesh');
    }

    expect(JSON.stringify(base.vertices)).toBe(beforeVertices);
    expect(JSON.stringify(base.triangles)).toBe(beforeTriangles);
  });
});

describe('pin IDs and solver options', () => {
  it('assigns deterministic IDs across sessions and keeps loaded IDs', () => {
    const point = largestTrianglePoint(fixtureMesh);
    const first = createSessionFromParsed(fixtureParsed, { mesh: fixtureMesh });
    const second = createSessionFromParsed(fixtureParsed, { mesh: fixtureMesh });

    const firstPin = first.addPin({ x: point.x, y: point.y });
    const secondPin = second.addPin({ x: point.x, y: point.y });
    expect(firstPin.id).toBe('pin-1');
    expect(secondPin.id).toBe('pin-1');

    const firstPin2 = first.addPin({ x: point.x, y: point.y });
    const secondPin2 = second.addPin({ x: point.x, y: point.y });
    expect(firstPin2.id).toBe('pin-2');
    expect(secondPin2.id).toBe('pin-2');
    // Re-adding at the inserted vertex reuses it, so the mesh is unchanged.
    expect(first.mesh.triangles).toHaveLength(second.mesh.triangles.length);

    const loadedPin: Pin = {
      id: 'pin-7',
      name: 'Loaded',
      rest: { x: point.x, y: point.y },
      position: { x: point.x, y: point.y },
      fixed: false,
      strength: 1,
      meshVertex: 0,
    };
    const loaded = createSessionFromParsed(fixtureParsed, {
      mesh: fixtureMesh,
      pins: [loadedPin],
    });
    expect(loaded.pins[0]!.id).toBe('pin-7');
    const next = loaded.addPin({ x: point.x, y: point.y });
    expect(next.id).toBe('pin-8');

    first.deletePin(firstPin.id);
    expect(first.pins.map((pin) => pin.id)).toEqual(['pin-2']);
    const afterDelete = first.addPin({ x: point.x, y: point.y });
    expect(afterDelete.id).toBe('pin-3');
  });

  it('defines the current solver option shape once with plan defaults', () => {
    expect(DEFAULT_SOLVER_OPTIONS).toEqual({
      maxIterations: 400,
      tolerance: 1e-4,
      weights: 'uniform',
      influenceRadius: 'auto',
      influence: 'layer',
    });
    expect(resolveSolverOptions()).toEqual({ ...DEFAULT_SOLVER_OPTIONS });
    expect(resolveSolverOptions({ influence: 'local' })).toEqual({
      ...DEFAULT_SOLVER_OPTIONS,
      influence: 'local',
    });
    expect(resolveSolverOptions({ influence: 'local', maxIterations: 4 })).toEqual({
      ...DEFAULT_SOLVER_OPTIONS,
      influence: 'local',
      maxIterations: 4,
    });

    const session = createSessionFromParsed(syntheticSvgSession().parsed, {
      mesh: syntheticMesh(),
      solver: { influence: 'local', tolerance: 1e-4 },
    });
    expect(session.solver).toEqual({
      ...DEFAULT_SOLVER_OPTIONS,
      influence: 'local',
      tolerance: 1e-4,
    });
  });
});

function syntheticSvgSession(): { parsed: ParsedSvg } {
  return { parsed: parseSvg(syntheticSvg) };
}

describe('pin operations', () => {
  it('adds, renames, updates strength, moves, locks, resets, and deletes', () => {
    const session = createSessionFromParsed(syntheticSvgSession().parsed, {
      mesh: syntheticMesh(),
    });
    const pin = session.addPin({ x: 7, y: 3, name: 'Hand', strength: 0.5 });

    expect(pin.id).toBe('pin-1');
    expect(pin.name).toBe('Hand');
    expect(pin.fixed).toBe(false);
    expect(pin.strength).toBe(0.5);
    expect(pin.rest).toEqual({ x: 7, y: 3 });
    expect(pin.position).toEqual(pin.rest);
    expect(session.mesh.vertices[pin.meshVertex]).toEqual(pin.rest);
    expect(session.mesh.triangles).toHaveLength(4);

    session.updatePin(pin.id, { name: 'Wrist', strength: 0.8 });
    expect(session.pins[0]).toMatchObject({
      id: 'pin-1',
      name: 'Wrist',
      strength: 0.8,
    });

    session.setPinPosition(pin.id, 8, 4);
    expect(session.pins[0]!.position).toEqual({ x: 8, y: 4 });

    session.setPinFixed(pin.id, true);
    expect(session.pins[0]!.fixed).toBe(true);
    expect(session.pins[0]!.position).toEqual(session.pins[0]!.rest);

    const warningCount = session.warnings.length;
    session.setPinPosition(pin.id, 1, 1);
    expect(session.pins[0]!.position).toEqual(session.pins[0]!.rest);
    expect(session.warnings).toHaveLength(warningCount + 1);
    expect(session.warnings.at(-1)?.code).toBe('pin-fixed');

    session.setPinFixed(pin.id, false);
    session.setPinPosition(pin.id, 9, 2);
    expect(session.pins[0]!.position).toEqual({ x: 9, y: 2 });

    session.resetPose();
    expect(session.pins[0]!.position).toEqual(session.pins[0]!.rest);

    session.deletePin(pin.id);
    expect(session.pins).toHaveLength(0);
    expectValidMesh(session.mesh);
  });

  it('applies setPins to movable pins and warns for fixed/unknown IDs', () => {
    const session = createSessionFromParsed(syntheticSvgSession().parsed, {
      mesh: syntheticMesh(),
    });
    const movable = session.addPin({ x: 7, y: 3 });
    const fixed = session.addPin({ x: 2, y: 2, fixed: true });
    const warningCount = session.warnings.length;

    session.setPins({
      [movable.id]: [4, 5],
      [fixed.id]: [6, 6],
      unknown: [1, 1],
    });

    expect(session.pins[0]!.position).toEqual({ x: 4, y: 5 });
    expect(session.pins[1]!.position).toEqual(session.pins[1]!.rest);
    expect(session.pins[1]!.fixed).toBe(true);
    expect(session.warnings).toHaveLength(warningCount + 2);
    expect(session.warnings.map((warning) => warning.code)).toEqual([
      'pin-fixed',
      'pin-not-found',
    ]);
  });

  it('keeps mesh indices valid when a pin is deleted', () => {
    const point = largestTrianglePoint(fixtureMesh);
    const session = createSessionFromParsed(fixtureParsed, { mesh: fixtureMesh });
    const beforeTriangles = session.mesh.triangles.length;

    const pin = session.addPin({ x: point.x, y: point.y });
    expect(session.mesh.triangles).toHaveLength(beforeTriangles + 2);
    const meshVertex = pin.meshVertex;

    session.deletePin(pin.id);
    expect(session.pins).toHaveLength(0);
    expect(session.mesh.triangles).toHaveLength(beforeTriangles + 2);
    expectValidMesh(session.mesh);

    for (const [a, b, c] of session.mesh.triangles) {
      expect(a).toBeLessThan(session.mesh.vertices.length);
      expect(b).toBeLessThan(session.mesh.vertices.length);
      expect(c).toBeLessThan(session.mesh.vertices.length);
    }

    // The inserted vertex remains unused; adding at the same point reuses it.
    const reinserted = session.addPin({ x: point.x, y: point.y });
    expect(reinserted.meshVertex).toBe(meshVertex);
    expect(session.mesh.triangles).toHaveLength(beforeTriangles + 2);
    expectValidMesh(session.mesh);
  });

  it('rejects outside-mesh insertion with a warning and no mesh corruption', () => {
    const session = createSessionFromParsed(fixtureParsed, { mesh: fixtureMesh });
    const before = session.snapshot();

    expect(() => session.addPin({ x: -100, y: -100 })).toThrow(PinInsertionError);

    expect(session.mesh).toEqual(before.mesh);
    expect(session.pins).toEqual([]);
    expect(session.warnings.some((warning) => warning.code === 'pin-outside-mesh')).toBe(true);
    expect(session.snapshot().mesh).toEqual(before.mesh);
    expectValidMesh(session.mesh);
  });
});

describe('snapshots', () => {
  it('clones/freezes deeply and restores mesh, pins, options, poses, and warnings exactly', () => {
    const point = largestTrianglePoint(fixtureMesh);
    const session = createSessionFromParsed(fixtureParsed, {
      mesh: fixtureMesh,
      source: { fileName: 'ink-gesture.svg' },
      solver: { maxIterations: 4 },
      poses: [{ id: 'pose-1', name: 'Pose', positions: {} }],
    });
    const pin = session.addPin({ x: point.x, y: point.y, name: 'Hand' });
    session.setPinPosition(pin.id, point.x + 1, point.y + 1);

    const snapshot = session.snapshot();
    const meshJson = JSON.stringify(snapshot.mesh);
    const pinsJson = JSON.stringify(snapshot.pins);

    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.mesh)).toBe(true);
    expect(Object.isFrozen(snapshot.mesh.vertices)).toBe(true);
    expect(Object.isFrozen(snapshot.mesh.vertices[0])).toBe(true);
    expect(Object.isFrozen(snapshot.pins)).toBe(true);
    expect(Object.isFrozen(snapshot.pins[0])).toBe(true);
    expect(snapshot.source.fileName).toBe('ink-gesture.svg');
    expect(snapshot.source.viewBox).toEqual([
      fixtureParsed.viewBox!.x,
      fixtureParsed.viewBox!.y,
      fixtureParsed.viewBox!.width,
      fixtureParsed.viewBox!.height,
    ]);
    expect(snapshot.solver).toEqual({
      ...DEFAULT_SOLVER_OPTIONS,
      maxIterations: 4,
    });
    expect(snapshot.poses).toEqual([{ id: 'pose-1', name: 'Pose', positions: {} }]);

    session.addPin({ x: point.x, y: point.y });
    session.resetPose();
    session.deletePin(pin.id);

    // Editing the live session cannot mutate an earlier snapshot's mesh/pins.
    expect(JSON.stringify(snapshot.mesh)).toBe(meshJson);
    expect(JSON.stringify(snapshot.pins)).toBe(pinsJson);

    session.restore(snapshot);
    expect(session.mesh).toEqual(snapshot.mesh);
    expect(session.pins).toEqual(snapshot.pins);
    expect(session.source).toEqual(snapshot.source);
    expect(session.solver).toEqual(snapshot.solver);
    expect(session.poses).toEqual(snapshot.poses);
    expect(session.warnings).toEqual(snapshot.warnings);
    expect(session.snapshot()).toEqual(snapshot);
    expectValidMesh(session.mesh);
  });

  it('restores a previous pose from a snapshot after edits', () => {
    const session = createSessionFromParsed(syntheticSvgSession().parsed, {
      mesh: syntheticMesh(),
    });
    const pin = session.addPin({ x: 7, y: 3 });
    session.setPinPosition(pin.id, 8, 4);
    const posed = session.snapshot();

    session.resetPose();
    expect(session.pins[0]!.position).toEqual(session.pins[0]!.rest);
    session.restore(posed);
    expect(session.pins[0]!.position).toEqual({ x: 8, y: 4 });
  });
});

describe('session project serialization', () => {
  it('serializes through the project serializer', async () => {
    const session = createSessionFromParsed(syntheticSvgSession().parsed, {
      source: { fileName: 'synthetic.svg' },
      mesh: syntheticMesh(),
    });

    const document = await serializeProject(
      singleLayerProject(session, { fileName: 'synthetic.svg' }),
      { createdAt: '2026-10-20T00:00:00.000Z' },
    );

    expect(document.format).toBe('big-rig');
    expect(document.version).toBe(3);
    expect(document.layers[0]!.source.fileName).toBe('synthetic.svg');
    expect(document.layers[0]!.source.embeddedSvg.length).toBeGreaterThan(0);
    expect(document.layers[0]!.mesh.triangles).toHaveLength(2);
  });
});
