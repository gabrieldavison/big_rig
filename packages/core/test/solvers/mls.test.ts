/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MESH_OPTIONS,
  DEFAULT_SOLVER_OPTIONS,
  MLS_FALLOFF_EPSILON,
  generateMesh,
  meshBounds,
  mlsFalloffWeight,
  mlsSolver,
  parseSvg,
  rotate,
  solveMls,
  type MeshData,
  type Pin,
  type Vec2,
} from '../../src/index';

function readFixture(): string {
  return readFileSync(
    new URL('../../../../fixtures/ink-gesture.svg', import.meta.url),
    'utf8',
  );
}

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

/** Grid with `columns * rows` cells and positive-area triangles (y down). */
function gridMesh(columns: number, rows: number, spacing = 1): MeshData {
  const vertices: Vec2[] = [];
  const vertexIndex = (column: number, row: number): number =>
    row * (columns + 1) + column;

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

function restPositions(mesh: MeshData): Float64Array {
  const positions = new Float64Array(mesh.vertices.length * 2);
  for (let index = 0; index < mesh.vertices.length; index += 1) {
    positions[index * 2] = mesh.vertices[index]!.x;
    positions[index * 2 + 1] = mesh.vertices[index]!.y;
  }
  return positions;
}

function maxCoordinateError(actual: Float64Array, expected: Float64Array): number {
  if (actual.length !== expected.length) throw new Error('Position arrays differ in length.');
  let maximum = 0;
  for (let index = 0; index < actual.length; index += 1) {
    const error = Math.abs(actual[index]! - expected[index]!);
    if (error > maximum) maximum = error;
  }
  return maximum;
}

function allFinite(positions: Float64Array): boolean {
  for (const value of positions) {
    if (!Number.isFinite(value)) return false;
  }
  return true;
}

function nearestVertex(mesh: MeshData, point: Vec2): number {
  let bestIndex = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < mesh.vertices.length; index += 1) {
    const vertex = mesh.vertices[index]!;
    const distance = (vertex.x - point.x) ** 2 + (vertex.y - point.y) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  }
  return bestIndex;
}

function options(patch: Partial<typeof DEFAULT_SOLVER_OPTIONS> = {}) {
  return { ...DEFAULT_SOLVER_OPTIONS, ...patch };
}

const fixtureMesh = generateMesh(parseSvg(readFixture()));

describe('rigid MLS identity and rigid motion', () => {
  it('returns the rest pose when there are no pins', () => {
    const mesh = gridMesh(4, 3);
    const result = solveMls({
      restMesh: mesh,
      pins: [],
      options: options({ type: 'mls' }),
    });

    expect(result.positions).toHaveLength(mesh.vertices.length * 2);
    expect(maxCoordinateError(result.positions, restPositions(mesh))).toBe(0);
    expect(result.iterations).toBe(0);
    expect(result.converged).toBe(true);
    expect(result.invertedTriangles).toEqual([]);
    expect(result.warnings).toEqual([]);

    const viaObject = mlsSolver.solve({
      restMesh: mesh,
      pins: [],
      options: options({ type: 'mls' }),
    });
    expect(Array.from(viaObject.positions)).toEqual(Array.from(result.positions));
  });

  it('returns the exact rest pose when every contributing pin is at rest', () => {
    const mesh = fixtureMesh;
    const pins = [
      pinAt(mesh, 'pin-1', 0, { fixed: true }),
      pinAt(mesh, 'pin-2', Math.floor(mesh.vertices.length / 2)),
      pinAt(mesh, 'pin-3', mesh.vertices.length - 1, { strength: 0.5 }),
    ];
    const result = solveMls({
      restMesh: mesh,
      pins,
      options: options({ type: 'mls' }),
    });

    expect(maxCoordinateError(result.positions, restPositions(mesh))).toBe(0);
    expect(result.converged).toBe(true);
    expect(result.invertedTriangles).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('treats fixed pins as current = rest even if they carry another position', () => {
    const mesh = gridMesh(4, 3);
    const pins = [
      pinAt(mesh, 'pin-1', 0, {
        fixed: true,
        position: { x: 50, y: -20 },
      }),
      pinAt(mesh, 'pin-2', mesh.vertices.length - 1, {
        fixed: true,
        position: { x: -10, y: 30 },
      }),
    ];
    const result = solveMls({
      restMesh: mesh,
      pins,
      options: options({ type: 'mls' }),
    });

    expect(maxCoordinateError(result.positions, restPositions(mesh))).toBeLessThan(1e-12);
    expect(result.invertedTriangles).toEqual([]);
  });

  it('rigidly translates the whole mesh when every pin moves by the same vector', () => {
    const mesh = gridMesh(4, 3);
    const translation = { x: 3.25, y: -1.75 };
    const last = mesh.vertices.length - 1;
    const pins = [
      pinAt(mesh, 'pin-1', 0, {
        position: { x: translation.x, y: translation.y },
      }),
      pinAt(mesh, 'pin-2', 4, {
        position: { x: 4 + translation.x, y: translation.y },
      }),
      pinAt(mesh, 'pin-3', last - 4, {
        position: { x: translation.x, y: 3 + translation.y },
      }),
      pinAt(mesh, 'pin-4', last, {
        position: { x: 4 + translation.x, y: 3 + translation.y },
      }),
    ];
    const result = solveMls({
      restMesh: mesh,
      pins,
      options: options({ type: 'mls' }),
    });

    const expected = restPositions(mesh);
    for (let index = 0; index < expected.length; index += 2) {
      expected[index] = expected[index]! + translation.x;
      expected[index + 1] = expected[index + 1]! + translation.y;
    }

    expect(maxCoordinateError(result.positions, expected)).toBeLessThan(1e-9);
    expect(result.invertedTriangles).toEqual([]);
  });

  it('reproduces a pure rotation from two pins within tolerance', () => {
    const mesh = gridMesh(5, 4);
    const last = mesh.vertices.length - 1;
    const angle = 0.7;
    const center = { x: 2, y: 1.5 };
    const firstRest = mesh.vertices[0]!;
    const secondRest = mesh.vertices[last]!;
    const firstTarget = rotate(firstRest, angle, center);
    const secondTarget = rotate(secondRest, angle, center);
    const pins = [
      pinAt(mesh, 'pin-1', 0, { position: firstTarget }),
      pinAt(mesh, 'pin-2', last, { position: secondTarget }),
    ];

    const result = solveMls({
      restMesh: mesh,
      pins,
      options: options({ type: 'mls' }),
    });

    const expected = new Float64Array(mesh.vertices.length * 2);
    for (let index = 0; index < mesh.vertices.length; index += 1) {
      const rotated = rotate(mesh.vertices[index]!, angle, center);
      expected[index * 2] = rotated.x;
      expected[index * 2 + 1] = rotated.y;
    }

    expect(maxCoordinateError(result.positions, expected)).toBeLessThan(1e-9);
    expect(result.invertedTriangles).toEqual([]);
  });

  it('is deterministic for identical input', () => {
    const mesh = gridMesh(5, 4);
    const last = mesh.vertices.length - 1;
    const pins = [
      pinAt(mesh, 'pin-1', 0, { fixed: true }),
      pinAt(mesh, 'pin-2', last, { position: { x: 7, y: 6.5 } }),
    ];
    const input = {
      restMesh: mesh,
      pins,
      options: options({ type: 'mls' }),
    };

    const first = solveMls(input);
    const second = solveMls(input);

    expect(Array.from(second.positions)).toEqual(Array.from(first.positions));
    expect(second.iterations).toBe(first.iterations);
    expect(second.converged).toBe(first.converged);
    expect(second.invertedTriangles).toEqual(first.invertedTriangles);
    expect(second.warnings).toEqual(first.warnings);
  });
});

describe('rigid MLS falloff', () => {
  it('is finite and decreases sensibly from the pin to far away', () => {
    const atPin = mlsFalloffWeight(0);
    const near = mlsFalloffWeight(0.01);
    const mid = mlsFalloffWeight(1);
    const far = mlsFalloffWeight(1000);

    expect(Number.isFinite(atPin)).toBe(true);
    expect(Number.isFinite(near)).toBe(true);
    expect(Number.isFinite(mid)).toBe(true);
    expect(Number.isFinite(far)).toBe(true);
    expect(atPin).toBeCloseTo(1 / (MLS_FALLOFF_EPSILON * MLS_FALLOFF_EPSILON), 6);
    expect(atPin).toBeGreaterThan(near);
    expect(near).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(0);
    expect(far).toBeLessThan(1e-5);
    expect(mlsFalloffWeight(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('rigid MLS fixture', () => {
  it('produces finite positions for every fixture vertex with a few pins', () => {
    const bbox = fixtureMesh.stats.bbox;
    const center = {
      x: (bbox.minX + bbox.maxX) / 2,
      y: (bbox.minY + bbox.maxY) / 2,
    };
    const width = bbox.maxX - bbox.minX;
    const height = bbox.maxY - bbox.minY;

    const anchorIndex = nearestVertex(fixtureMesh, center);
    const leftIndex = nearestVertex(fixtureMesh, {
      x: center.x - width * 0.15,
      y: center.y + height * 0.1,
    });
    const rightIndex = nearestVertex(fixtureMesh, {
      x: center.x + width * 0.15,
      y: center.y - height * 0.1,
    });

    const left = fixtureMesh.vertices[leftIndex]!;
    const right = fixtureMesh.vertices[rightIndex]!;
    const pins = [
      pinAt(fixtureMesh, 'pin-1', anchorIndex, { fixed: true }),
      pinAt(fixtureMesh, 'pin-2', leftIndex, {
        position: { x: left.x + 1.5, y: left.y + 0.75 },
      }),
      pinAt(fixtureMesh, 'pin-3', rightIndex, {
        position: { x: right.x - 1, y: right.y - 1.25 },
      }),
    ];

    const start = performance.now();
    const result = solveMls({
      restMesh: fixtureMesh,
      pins,
      options: options({ type: 'mls' }),
    });
    const elapsed = performance.now() - start;

    expect(result.positions).toHaveLength(fixtureMesh.vertices.length * 2);
    expect(allFinite(result.positions)).toBe(true);
    expect(
      result.warnings.some((warning) => warning.code === 'mls-non-finite'),
    ).toBe(false);

    // eslint-disable-next-line no-console
    console.log(
      'fixture MLS:',
      `${fixtureMesh.vertices.length} vertices / ${fixtureMesh.triangles.length} triangles`,
      `iterations ${result.iterations}`,
      `inverted ${result.invertedTriangles.length}`,
      `solve ${elapsed.toFixed(1)} ms`,
      `warnings ${result.warnings.map((warning) => warning.code).join(',') || 'none'}`,
    );
  });
});
