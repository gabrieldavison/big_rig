/// <reference types="node" />

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MESH_OPTIONS,
  PIN_POINT_EPSILON,
  POINT_LOCATION_BARYCENTRIC_EPSILON,
  createDeformationField,
  createSessionFromParsed,
  createTriangleGrid,
  generateMesh,
  locateTriangle,
  meshBounds,
  nearestTrianglePoint,
  parseSvg,
  triangleBarycentric,
  triangleSignedArea,
  validateMesh,
  type MeshData,
  type ParsedSvg,
  type Pin,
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

/** Two-triangle unit square (0,0)–(10,10) sharing the diagonal 0–2. */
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

/** Regular grid mesh with positive-area triangles (y down). */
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

function translatedPositions(mesh: MeshData, dx: number, dy: number): Float64Array {
  const positions = restPositions(mesh);
  for (let index = 0; index < positions.length; index += 2) {
    positions[index] = positions[index]! + dx;
    positions[index + 1] = positions[index + 1]! + dy;
  }
  return positions;
}

function transform(field: ReturnType<typeof createDeformationField>, points: readonly Vec2[]): Vec2[] {
  return points.map((point) => field.transformPoint(point.x, point.y));
}

function batchedOf(points: readonly Vec2[]): Float64Array {
  const values = new Float64Array(points.length * 2);
  points.forEach((point, index) => {
    values[index * 2] = point.x;
    values[index * 2 + 1] = point.y;
  });
  return values;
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

interface SharedEdgeSide {
  triangle: readonly [number, number, number];
  /** Barycentric weights of the edge midpoint in that triangle. */
  barycentric: readonly [number, number, number];
}

/** Find a shared interior edge and the edge-midpoint barycentrics in both triangles. */
function sharedEdgeSides(mesh: MeshData): { midpoint: Vec2; sides: SharedEdgeSide[] } | null {
  const edges = new Map<string, { a: number; b: number; triangles: number[] }>();
  for (let triangleIndex = 0; triangleIndex < mesh.triangles.length; triangleIndex += 1) {
    const triangle = mesh.triangles[triangleIndex]!;
    for (let edgeIndex = 0; edgeIndex < 3; edgeIndex += 1) {
      const a = triangle[edgeIndex]!;
      const b = triangle[(edgeIndex + 1) % 3]!;
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const existing = edges.get(key);
      if (existing === undefined) edges.set(key, { a, b, triangles: [triangleIndex] });
      else existing.triangles.push(triangleIndex);
    }
  }

  for (const record of edges.values()) {
    if (record.triangles.length !== 2) continue;
    const start = mesh.vertices[record.a]!;
    const end = mesh.vertices[record.b]!;
    if (Math.hypot(end.x - start.x, end.y - start.y) < 0.01) continue;

    const sides: SharedEdgeSide[] = [];
    for (const triangleIndex of record.triangles) {
      const triangle = mesh.triangles[triangleIndex]!;
      const a = mesh.vertices[triangle[0]]!;
      const b = mesh.vertices[triangle[1]]!;
      const c = mesh.vertices[triangle[2]]!;
      if (Math.abs(triangleSignedArea(a, b, c)) < 1e-4) {
        sides.length = 0;
        break;
      }
      const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
      const barycentric = triangleBarycentric(midpoint, a, b, c);
      if (barycentric === null) {
        sides.length = 0;
        break;
      }
      sides.push({ triangle, barycentric });
    }
    if (sides.length !== 2) continue;

    return {
      midpoint: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
      sides,
    };
  }

  return null;
}

/** Brute-force closest surface distance for the nearest-triangle ring search. */
function bruteForceNearestDistance(mesh: MeshData, point: Vec2): number {
  // Inside a triangle the closest surface point is the point itself.
  if (locateTriangle(point, mesh) !== null) return 0;

  let best = Number.POSITIVE_INFINITY;
  for (const triangle of mesh.triangles) {
    const vertices = [triangle[0], triangle[1], triangle[2]] as const;
    for (let edgeIndex = 0; edgeIndex < 3; edgeIndex += 1) {
      const start = mesh.vertices[vertices[edgeIndex]!]!;
      const end = mesh.vertices[vertices[(edgeIndex + 1) % 3]!]!;
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const lengthSquared = dx * dx + dy * dy;
      let t = 0;
      if (lengthSquared > 0) {
        t = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
      }
      best = Math.min(best, Math.hypot(point.x - (start.x + dx * t), point.y - (start.y + dy * t)));
    }
  }
  return best;
}

function assertValidMesh(mesh: MeshData): void {
  const validation = validateMesh(mesh.vertices, mesh.triangles);
  expect(validation.issues).toEqual([]);
}

const fixtureParsed: ParsedSvg = parseSvg(readFixture());
const fixtureMesh: MeshData = generateMesh(fixtureParsed);

function sessionFrom(mesh: MeshData, options: { solver?: { type: 'arap' | 'mls' } } = {}) {
  return createSessionFromParsed(parseSvg(syntheticSvg), {
    mesh,
    ...(options.solver === undefined ? {} : { solver: options.solver }),
  });
}

describe('deformation field rest grid option', () => {
  it('produces the same fields with an explicit rest grid and with the default grid', () => {
    const mesh = gridMesh(4, 3);
    const positions = restPositions(mesh);
    for (let index = 0; index < positions.length; index += 2) {
      positions[index] = positions[index]! + Math.sin(index) * 0.5;
      positions[index + 1] = positions[index + 1]! + Math.cos(index) * 0.5;
    }

    const defaultField = createDeformationField(mesh, positions);
    const gridField = createDeformationField(mesh, positions, {
      restGrid: createTriangleGrid(mesh),
    });
    const probes: Vec2[] = [
      { x: 0.5, y: 0.5 },
      { x: 2.25, y: 1.75 },
      { x: 3.5, y: 2.5 },
      { x: -1, y: -1 },
      { x: 6, y: 5 },
    ];

    expect(gridField.isIdentity).toBe(defaultField.isIdentity);
    expect(transform(gridField, probes)).toEqual(transform(defaultField, probes));
    for (const probe of probes) {
      const posed = gridField.transformPoint(probe.x, probe.y);
      expect(gridField.inverseTransformPoint(posed.x, posed.y)).toEqual(
        defaultField.inverseTransformPoint(posed.x, posed.y),
      );
    }
  });
});

describe('deformation field identity and rigid motion', () => {
  it('is an exact identity field for identity positions', () => {
    const mesh = gridMesh(3, 3);
    const field = createDeformationField(mesh, restPositions(mesh));

    expect(field.isIdentity).toBe(true);
    expect(field.restMesh).toBe(mesh);
    expect(field.positions).toHaveLength(mesh.vertices.length * 2);
    expect(field.outside).toBe('nearest');

    for (const point of [
      { x: 0, y: 0 },
      { x: 1.5, y: 2.25 },
      { x: 3, y: 3 },
      { x: -4.5, y: 9.75 },
    ]) {
      expect(field.transformPoint(point.x, point.y)).toEqual(point);
    }

    const input = new Float64Array([0.25, 0.5, -3.5, 4.25]);
    const output = field.transformPoints(input);
    expect(output).not.toBe(input);
    expect(Array.from(output)).toEqual(Array.from(input));
    expect(field.inverseTransformPoint(0.25, 4.75)).toEqual({ x: 0.25, y: 4.75 });
  });

  it('treats identity as a bit-for-bit check, not an epsilon', () => {
    const mesh = squareMesh();
    const positions = restPositions(mesh);
    expect(createDeformationField(mesh, positions).isIdentity).toBe(true);

    // +0 keeps the value identical; subnormal drift does not.
    const positiveZero = restPositions(mesh);
    positiveZero[0] = positiveZero[0]! + 0;
    expect(createDeformationField(mesh, positiveZero).isIdentity).toBe(true);

    const drifted = restPositions(mesh);
    drifted[0] = drifted[0]! + 1e-15;
    expect(createDeformationField(mesh, drifted).isIdentity).toBe(false);
  });

  it('translates points exactly under a rigid translation', () => {
    const mesh = gridMesh(4, 4);
    const field = createDeformationField(mesh, translatedPositions(mesh, 2, -3));

    expect(field.isIdentity).toBe(false);

    const points = [
      { x: 0, y: 0 },
      { x: 1.5, y: 0.25 },
      { x: 2.75, y: 3.125 },
      { x: 4, y: 4 },
    ];
    const mapped = transform(field, points);
    let worst = 0;
    points.forEach((point, index) => {
      worst = Math.max(worst, Math.hypot(mapped[index]!.x - (point.x + 2), mapped[index]!.y - (point.y - 3)));
    });
    expect(worst).toBeLessThan(1e-12);
  });
});

describe('point location', () => {
  it('locates interior points, edges, and vertices deterministically', () => {
    const mesh = squareMesh();
    expect(locateTriangle({ x: 7, y: 3 }, mesh)?.triangleIndex).toBe(0);
    expect(locateTriangle({ x: 2, y: 8 }, mesh)?.triangleIndex).toBe(1);

    const onSharedEdge = locateTriangle({ x: 5, y: 5 }, mesh);
    expect(onSharedEdge).not.toBeNull();
    // Exactly one weight is zero on the shared diagonal.
    const zeroWeights = onSharedEdge!.barycentric.filter(
      (weight) => Math.abs(weight) <= POINT_LOCATION_BARYCENTRIC_EPSILON,
    );
    expect(zeroWeights).toHaveLength(1);

    // Points on the mesh boundary are inside; vertices resolve to one corner.
    expect(locateTriangle({ x: 0, y: 5 }, mesh)).not.toBeNull();
    const corner = locateTriangle({ x: 10, y: 10 }, mesh)?.barycentric ?? [];
    expect(corner.filter((weight) => weight === 1)).toHaveLength(1);
    expect(corner.filter((weight) => weight === 0)).toHaveLength(2);

    // Points outside the mesh surface return null, whatever the distance.
    expect(locateTriangle({ x: -1e-9, y: 5 }, mesh)).toBeNull();
    expect(locateTriangle({ x: 5, y: 10 + 1e-9 }, mesh)).toBeNull();
    expect(locateTriangle({ x: 20, y: 20 }, mesh)).toBeNull();

    // Repeat calls agree (deterministic, no hidden state).
    expect(locateTriangle({ x: 5, y: 5 }, mesh)).toEqual(onSharedEdge);
  });

  it('builds a deterministic grid and reports the closest surface point', () => {
    const first = createTriangleGrid(fixtureMesh);
    const second = createTriangleGrid(fixtureMesh);
    expect(first.columns).toBe(second.columns);
    expect(first.rows).toBe(second.rows);
    expect(first.cellSize).toBe(second.cellSize);
    expect(Array.from(first.cellStart)).toEqual(Array.from(second.cellStart));
    expect(Array.from(first.cellTriangles)).toEqual(Array.from(second.cellTriangles));

    const interior = largestTriangleCentroid(fixtureMesh);
    const nearest = nearestTrianglePoint(interior, fixtureMesh);
    expect(nearest).not.toBeNull();
    expect(Number.isFinite(nearest!.distance)).toBe(true);
    expect(nearest!.distance).toBeLessThan(1e-9);
    expect(nearest!.insideTriangle).toBe(true);
    expect(Math.hypot(
      nearest!.closestPoint.x - interior.x,
      nearest!.closestPoint.y - interior.y,
    )).toBeLessThan(1e-9);

    // Ring search must match an exhaustive edge scan for far-away points.
    const probes: Vec2[] = [];
    for (let index = 0; index < 120; index += 1) {
      const angle = (index / 120) * Math.PI * 2;
      const radius = 5 + (index % 7) * 12;
      probes.push({ x: 40 + Math.cos(angle) * radius, y: 40 + Math.sin(angle) * radius });
    }
    let worst = 0;
    for (const probe of probes) {
      const nearestProbe = nearestTrianglePoint(probe, fixtureMesh);
      expect(nearestProbe).not.toBeNull();
      const expected = bruteForceNearestDistance(fixtureMesh, probe);
      worst = Math.max(worst, Math.abs(nearestProbe!.distance - expected));
    }
    expect(worst).toBeLessThan(1e-9);
  });
});

describe('deformation field mapping', () => {
  it('maps points consistently across a shared edge', () => {
    const mesh = squareMesh();
    // Deliberately non-rigid: move one corner so the two triangles differ.
    const positions = restPositions(mesh);
    positions[2] = positions[2]! + 3;
    positions[3] = positions[3]! - 2;
    const field = createDeformationField(mesh, positions);

    const shared = sharedEdgeSides(mesh);
    expect(shared).not.toBeNull();
    if (shared === null) return;

    const fromBothSides = shared.sides.map((side) => {
      const [wa, wb, wc] = side.barycentric;
      const a = side.triangle[0];
      const b = side.triangle[1];
      const c = side.triangle[2];
      return {
        x:
          wa * positions[a * 2]! +
          wb * positions[b * 2]! +
          wc * positions[c * 2]!,
        y:
          wa * positions[a * 2 + 1]! +
          wb * positions[b * 2 + 1]! +
          wc * positions[c * 2 + 1]!,
      };
    });
    expect(Math.hypot(fromBothSides[0]!.x - fromBothSides[1]!.x, fromBothSides[0]!.y - fromBothSides[1]!.y))
      .toBeLessThan(1e-12);

    const mapped = field.transformPoint(shared.midpoint.x, shared.midpoint.y);
    expect(Math.hypot(mapped.x - fromBothSides[0]!.x, mapped.y - fromBothSides[0]!.y))
      .toBeLessThan(1e-12);

    // Points just either side of the edge stay just as close after mapping.
    const offset = 1e-7;
    const left = field.transformPoint(shared.midpoint.x - offset, shared.midpoint.y + offset);
    const right = field.transformPoint(shared.midpoint.x + offset, shared.midpoint.y - offset);
    expect(Math.hypot(left.x - right.x, left.y - right.y)).toBeLessThan(1e-5);
  });

  it('maps consistency of the fixture mesh across every sampled shared edge', () => {
    const positions = restPositions(fixtureMesh);
    for (let index = 0; index < positions.length; index += 2) {
      positions[index] = positions[index]! + 0.5;
      positions[index + 1] = positions[index + 1]! - 0.25;
    }
    const field = createDeformationField(fixtureMesh, positions);

    const samples = [
      { x: 31.4, y: 18.9 },
      { x: 44.2, y: 61.5 },
      { x: 20.0, y: 40.0 },
    ];
    let located = 0;
    for (const sample of samples) {
      const location = locateTriangle(sample, fixtureMesh);
      if (location === null) continue;
      located += 1;
      const [wa, wb, wc] = location.barycentric;
      const triangle = fixtureMesh.triangles[location.triangleIndex]!;
      const expected = {
        x:
          wa * positions[triangle[0] * 2]! +
          wb * positions[triangle[1] * 2]! +
          wc * positions[triangle[2] * 2]!,
        y:
          wa * positions[triangle[0] * 2 + 1]! +
          wb * positions[triangle[1] * 2 + 1]! +
          wc * positions[triangle[2] * 2 + 1]!,
      };
      const mapped = field.transformPoint(sample.x, sample.y);
      expect(Math.hypot(mapped.x - expected.x, mapped.y - expected.y)).toBeLessThan(1e-12);
    }
    expect(located).toBeGreaterThan(0);
  });

  it('matches batched transformation to repeated scalar transformation', () => {
    const mesh = gridMesh(3, 3, 2);
    const positions = restPositions(mesh);
    positions[4] = positions[4]! + 1.25;
    positions[5] = positions[5]! - 0.75;
    const field = createDeformationField(mesh, positions);

    const points: Vec2[] = [
      { x: 0.5, y: 0.5 },
      { x: 3.25, y: 1.75 },
      { x: 5.5, y: 4.5 },
      { x: 6, y: 6 },
      { x: -2.5, y: 3.5 },
      { x: 9.5, y: -4.25 },
    ];
    const batched = field.transformPoints(batchedOf(points));
    const repeated = transform(field, points);
    expect(Array.from(batched)).toEqual(repeated.flatMap((point) => [point.x, point.y]));

    const input = batchedOf(points);
    const before = Array.from(input);
    field.transformPoints(input);
    expect(Array.from(input)).toEqual(before);
    expect(() => field.transformPoints(new Float64Array([1, 2, 3]))).toThrow(RangeError);
  });

  it('uses the documented nearest fallback outside the mesh with finite output', () => {
    const mesh = squareMesh();
    const field = createDeformationField(mesh, translatedPositions(mesh, 2, 3));

    // Closest rest surface point of (15, 5) is the edge midpoint (10, 5).
    expect(field.transformPoint(15, 5)).toEqual({ x: 12, y: 8 });
    expect(field.transformPoint(-100, 100)).toEqual({ x: 2, y: 13 });

    // Continuous across the boundary: outside and boundary points stay close.
    const boundary = field.transformPoint(10, 5);
    const justOutside = field.transformPoint(10 + 1e-7, 5);
    expect(Math.hypot(boundary.x - justOutside.x, boundary.y - justOutside.y)).toBeLessThan(1e-6);

    // The 'mls' fallback is still finite and, without pins, is the identity.
    const mlsField = createDeformationField(mesh, translatedPositions(mesh, 2, 3), {
      outside: 'mls',
    });
    expect(mlsField.outside).toBe('mls');
    expect(mlsField.transformPoint(15, 5)).toEqual({ x: 15, y: 5 });
  });

  it('evaluates the MLS outside fallback from pins, finitely on the fixture', () => {
    const pin: Pin = {
      id: 'pin-1',
      name: 'Pin 1',
      rest: { x: 40, y: 40 },
      position: { x: 44, y: 37 },
      fixed: false,
      strength: 1,
      meshVertex: 0,
    };
    const field = createDeformationField(fixtureMesh, restPositions(fixtureMesh), {
      outside: 'mls',
      mlsPins: [pin],
    });

    // Rest positions are the exact identity, so the documented identity fast path
    // wins even for points outside the mesh.
    expect(field.isIdentity).toBe(true);
    expect(field.transformPoint(-20, -20)).toEqual({ x: -20, y: -20 });

    const moved = createDeformationField(fixtureMesh, translatedPositions(fixtureMesh, 3, -1), {
      outside: 'mls',
      mlsPins: [pin],
    });
    expect(moved.isIdentity).toBe(false);
    const probes: Vec2[] = [
      { x: -20, y: -20 },
      { x: 120, y: 40 },
      { x: 40, y: 140 },
      { x: 1e4, y: -1e4 },
    ];
    for (const probe of probes) {
      const mapped = moved.transformPoint(probe.x, probe.y);
      expect(Number.isFinite(mapped.x)).toBe(true);
      expect(Number.isFinite(mapped.y)).toBe(true);
    }
    // The MLS fallback is not the nearest-point clamp.
    expect(moved.transformPoint(-20, -20)).not.toEqual({ x: -20, y: -20 });
  });

  it('round-trips interior points through the inverse mapping', () => {
    const session = sessionFrom(fixtureMesh, { solver: { type: 'mls' } });
    const anchor = session.addPin(largestTriangleCentroid(fixtureMesh));
    session.setPinPosition(anchor.id, anchor.position.x + 2, anchor.position.y + 1);
    const field = session.solve();
    expect(field.isIdentity).toBe(false);

    const probes: Vec2[] = [];
    for (let row = 0; row < 12; row += 1) {
      for (let column = 0; column < 8; column += 1) {
        const probe = {
          x: 18 + column * 4.5,
          y: 10 + row * 5.5,
        };
        if (locateTriangle(probe, session.mesh) !== null) probes.push(probe);
      }
    }
    expect(probes.length).toBeGreaterThan(20);

    let worst = 0;
    for (const probe of probes) {
      const posed = field.transformPoint(probe.x, probe.y);
      const back = field.inverseTransformPoint(posed.x, posed.y);
      expect(back).not.toBeNull();
      worst = Math.max(worst, Math.hypot(back!.x - probe.x, back!.y - probe.y));
    }
    expect(worst).toBeLessThan(1e-9);

    // Posed points outside the deformed mesh are not extrapolated.
    expect(field.inverseTransformPoint(-500, -500)).toBeNull();
  });

  it('validates positions length and outside options', () => {
    const mesh = squareMesh();
    expect(() => createDeformationField(mesh, new Float64Array(4))).toThrow(RangeError);
    expect(
      () =>
        createDeformationField(mesh, restPositions(mesh), {
          outside: 'bogus' as unknown as 'nearest',
        }),
    ).toThrow(RangeError);
  });
});

describe('session deformation field', () => {
  it('solves from rest with the configured solver and caches the field', () => {
    const session = sessionFrom(gridMesh(4, 4));
    expect(session.isIdentity).toBe(true);

    const pin = session.addPin({ x: 2, y: 2 });
    session.setPinPosition(pin.id, 3.5, 2.5);

    const field = session.solve();
    expect(field.isIdentity).toBe(false);
    expect(session.getDeformationField()).toBe(field);

    const pinVertex = session.pins[0]!.meshVertex;
    const mapped = field.transformPoint(session.pins[0]!.rest.x, session.pins[0]!.rest.y);
    expect(Math.abs(mapped.x - session.pins[0]!.position.x)).toBeLessThan(1e-6);
    expect(Math.abs(mapped.y - session.pins[0]!.position.y)).toBeLessThan(1e-6);
    expect(field.positions[pinVertex * 2]).toBeCloseTo(session.pins[0]!.position.x, 9);

    // Editing a pin invalidates the cached field but never mutates the old one.
    const before = Float64Array.from(field.positions);
    session.setPinPosition(pin.id, 1, 3.25);
    const next = session.getDeformationField();
    expect(next).not.toBe(field);
    expect(Array.from(field.positions)).toEqual(Array.from(before));

    // Re-solving twice from the same state is byte-identical (no accumulation).
    const first = Array.from(session.solve().positions);
    const second = Array.from(session.solve().positions);
    expect(second).toEqual(first);

    session.resetPose();
    expect(session.isIdentity).toBe(true);
  });

  it('uses the MLS solver when configured', () => {
    const session = sessionFrom(squareMesh(), { solver: { type: 'mls' } });
    const pin = session.addPin({ x: 5, y: 5 });
    session.setPinPosition(pin.id, 7, 4);
    const field = session.solve();

    const mapped = field.transformPoint(pin.rest.x, pin.rest.y);
    expect(Math.hypot(mapped.x - 7, mapped.y - 4)).toBeLessThan(1e-9);
  });

  it('adds a pin at a posed click without jumping the pose', () => {
    const session = sessionFrom(fixtureMesh, { solver: { type: 'mls' } });
    const anchor = session.addPin(largestTriangleCentroid(fixtureMesh));
    session.setPinPosition(anchor.id, anchor.position.x + 3, anchor.position.y - 2);

    const before = session.solve();
    expect(before.isIdentity).toBe(false);

    // Click exactly where a rest-space point is currently drawn.
    const restTarget = largestTriangleCentroid(session.mesh);
    const posed = before.transformPoint(restTarget.x, restTarget.y);

    const inserted = session.addPinAtCurrent(posed.x, posed.y);
    expect(session.pins).toHaveLength(2);
    expect(inserted.meshVertex).toBeGreaterThanOrEqual(0);
    expect(session.mesh.vertices[inserted.meshVertex]).toEqual(inserted.rest);
    expect(Math.hypot(inserted.rest.x - restTarget.x, inserted.rest.y - restTarget.y))
      .toBeLessThan(PIN_POINT_EPSILON);
    expect(Math.hypot(inserted.position.x - posed.x, inserted.position.y - posed.y))
      .toBeLessThan(1e-9);
    assertValidMesh(session.mesh);

    // The field after insertion is the *same* mapping: no pose jump.
    const after = session.getDeformationField();
    expect(Array.from(after.positions.slice(0, before.positions.length))).toEqual(
      Array.from(before.positions),
    );
    expect(after.transformPoint(restTarget.x, restTarget.y).x).toBeCloseTo(posed.x, 12);
    expect(after.transformPoint(restTarget.x, restTarget.y).y).toBeCloseTo(posed.y, 12);

    // A later explicit solve keeps the pose close (measured, not exact: adding a
    // vertex changes the MLS constraint set slightly).
    const resolved = session.solve();
    let jump = 0;
    for (let index = 0; index < before.positions.length; index += 2) {
      jump = Math.max(
        jump,
        Math.hypot(
          resolved.positions[index]! - before.positions[index]!,
          resolved.positions[index + 1]! - before.positions[index + 1]!,
        ),
      );
    }
    expect(jump).toBeLessThan(0.05);
    expect(resolved.isIdentity).toBe(false);
  });

  it('returns an exact identity field after reset for the default ARAP solver', () => {
    const session = sessionFrom(fixtureMesh);
    expect(session.solver.type).toBe('arap');
    const anchor = session.addPin(largestTriangleCentroid(fixtureMesh));
    session.setPinPosition(anchor.id, anchor.position.x + 3, anchor.position.y - 2);
    session.solve();

    session.resetPose();
    const field = session.getDeformationField();
    expect(field.isIdentity).toBe(true);
    expect(Array.from(field.positions)).toEqual(
      Array.from(restPositions(session.mesh)),
    );
  });

  it('adds a pin at a posed click for the default MLS solver too', () => {
    const session = sessionFrom(fixtureMesh);
    const anchor = session.addPin(largestTriangleCentroid(fixtureMesh));
    session.setPinPosition(anchor.id, anchor.position.x + 3, anchor.position.y - 2);

    const before = session.solve();
    const restTarget = largestTriangleCentroid(session.mesh);
    const posed = before.transformPoint(restTarget.x, restTarget.y);

    const inserted = session.addPinAtCurrent(posed.x, posed.y);
    expect(Math.hypot(inserted.rest.x - restTarget.x, inserted.rest.y - restTarget.y))
      .toBeLessThan(PIN_POINT_EPSILON);

    const after = session.getDeformationField();
    let immediateJump = 0;
    for (let index = 0; index < before.positions.length; index += 2) {
      immediateJump = Math.max(
        immediateJump,
        Math.hypot(
          after.positions[index]! - before.positions[index]!,
          after.positions[index + 1]! - before.positions[index + 1]!,
        ),
      );
    }
    expect(immediateJump).toBe(0);

    const resolved = session.solve();
    let reSolveShift = 0;
    for (let index = 0; index < before.positions.length; index += 2) {
      reSolveShift = Math.max(
        reSolveShift,
        Math.hypot(
          resolved.positions[index]! - before.positions[index]!,
          resolved.positions[index + 1]! - before.positions[index + 1]!,
        ),
      );
    }
    expect(reSolveShift).toBeLessThan(0.01);

    // The inserted hard pin is honored exactly by the re-solve.
    const mapped = resolved.transformPoint(inserted.rest.x, inserted.rest.y);
    expect(Math.hypot(mapped.x - inserted.position.x, mapped.y - inserted.position.y))
      .toBeLessThan(1e-6);
  });

  it('rejects posed clicks outside the deformed mesh with a warning', () => {
    const session = sessionFrom(squareMesh(), { solver: { type: 'mls' } });
    const pin = session.addPin({ x: 5, y: 5 });
    session.setPinPosition(pin.id, 6, 6);

    const warningCount = session.warnings.length;
    expect(() => session.addPinAtCurrent(-50, 50)).toThrow(/outside the posed mesh/);
    expect(session.pins).toHaveLength(1);
    expect(session.warnings).toHaveLength(warningCount + 1);
    expect(session.warnings.at(-1)?.code).toBe('pin-outside-posed-mesh');
  });
});

describe('determinism', () => {
  it('produces identical fields and results for identical input', () => {
    const mesh = fixtureMesh;
    const positions = restPositions(mesh);
    for (let index = 0; index < positions.length; index += 2) {
      positions[index] = positions[index]! + Math.sin(index) * 0.5;
      positions[index + 1] = positions[index + 1]! + Math.cos(index) * 0.5;
    }

    const first = createDeformationField(mesh, positions);
    const second = createDeformationField(mesh, positions);
    expect(first.isIdentity).toBe(second.isIdentity);

    const probes: Vec2[] = [
      { x: 20, y: 20 },
      { x: 35, y: 45 },
      { x: 50, y: 30 },
      { x: -10, y: 50 },
      { x: 70, y: 100 },
    ];
    const batched = batchedOf(probes);
    expect(Array.from(first.transformPoints(batched))).toEqual(
      Array.from(second.transformPoints(batched)),
    );

    for (const probe of probes) {
      const posed = first.transformPoint(probe.x, probe.y);
      const backA = first.inverseTransformPoint(posed.x, posed.y);
      const backB = second.inverseTransformPoint(posed.x, posed.y);
      expect(backA).toEqual(backB);
    }

    // Repeated evaluation never mutates the field's own positions.
    const snapshot = Float64Array.from(first.positions);
    first.transformPoints(batched);
    expect(Array.from(first.positions)).toEqual(Array.from(snapshot));
  });

  it('produces identical session fields across sessions', () => {
    const build = () => {
      const session = sessionFrom(fixtureMesh, { solver: { type: 'mls' } });
      const pin = session.addPin(largestTriangleCentroid(fixtureMesh));
      session.setPinPosition(pin.id, pin.position.x - 1.5, pin.position.y + 2.25);
      return { positions: Array.from(session.solve().positions), warnings: session.warnings.map((w) => w.code) };
    };

    const first = build();
    const second = build();
    expect(second.positions).toEqual(first.positions);
    expect(second.warnings).toEqual(first.warnings);
  });
});
