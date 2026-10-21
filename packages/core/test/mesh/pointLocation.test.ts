/// <reference types="node" />

import { describe, expect, it } from 'vitest';

import {
  barycentricContains,
  createTriangleGrid,
  nearestTrianglePoint,
  triangleBarycentric,
  type NearestPointLocation,
  type TriangleGrid,
  type TriangleMeshView,
  type Vec2,
} from '../../src/index';

interface SimpleMesh {
  vertices: Vec2[];
  triangles: [number, number, number][];
}

interface QuadHole {
  columnStart: number;
  columnEnd: number;
  rowStart: number;
  rowEnd: number;
}

/**
 * Regular `size × size` quad grid (y down, one unit per quad) with an optional
 * rectangular block of quads removed, so the grid box contains a hole.
 */
function quadGrid(size: number, hole?: QuadHole): SimpleMesh {
  const vertices: Vec2[] = [];
  const vertexIndex = (column: number, row: number): number => row * (size + 1) + column;
  for (let row = 0; row <= size; row += 1) {
    for (let column = 0; column <= size; column += 1) {
      vertices.push({ x: column, y: row });
    }
  }

  const triangles: [number, number, number][] = [];
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      if (
        hole !== undefined &&
        column >= hole.columnStart &&
        column < hole.columnEnd &&
        row >= hole.rowStart &&
        row < hole.rowEnd
      ) {
        continue;
      }
      triangles.push([vertexIndex(column, row), vertexIndex(column + 1, row), vertexIndex(column + 1, row + 1)]);
      triangles.push([vertexIndex(column, row), vertexIndex(column + 1, row + 1), vertexIndex(column, row + 1)]);
    }
  }

  return { vertices, triangles };
}

/**
 * Build a grid whose mesh counts numeric `triangles[...]` reads.
 *
 * `nearestTrianglePoint` resolves the mesh through the grid, so the grid has to
 * reference the proxy: a single triangle visit reads the array twice (once for
 * the vertex indices, once for the closest-edge indices).
 */
function countedGrid(mesh: TriangleMeshView): {
  grid: TriangleGrid;
  mesh: TriangleMeshView;
  reads: () => number;
} {
  const grid = createTriangleGrid(mesh);
  let reads = 0;
  const triangles = new Proxy(mesh.triangles, {
    get(target, property, receiver) {
      if (typeof property === 'string' && /^\d+$/.test(property)) reads += 1;
      return Reflect.get(target, property, receiver);
    },
  });
  const proxyMesh: TriangleMeshView = { vertices: mesh.vertices, triangles };
  return { grid: { ...grid, mesh: proxyMesh }, mesh: proxyMesh, reads: () => reads };
}

/** Triangle reads a full (exhaustive) scan of `grid` costs: two per cell entry. */
function fullScanReads(grid: TriangleGrid): number {
  return 2 * grid.cellTriangles.length;
}

interface ExhaustiveNearest {
  triangleIndex: number;
  distance: number;
  closestPoint: Vec2;
}

/** Exhaustive closest-surface reference: every triangle, lowest index wins ties. */
function exhaustiveNearest(mesh: TriangleMeshView, point: Vec2): ExhaustiveNearest {
  let triangleIndex = -1;
  let distanceSquared = Number.POSITIVE_INFINITY;
  let closestPoint: Vec2 = { x: Number.NaN, y: Number.NaN };

  for (let index = 0; index < mesh.triangles.length; index += 1) {
    const triangle = mesh.triangles[index]!;
    const a = mesh.vertices[triangle[0]]!;
    const b = mesh.vertices[triangle[1]]!;
    const c = mesh.vertices[triangle[2]]!;

    const barycentric = triangleBarycentric(point, a, b, c);
    if (barycentric !== null && barycentricContains(barycentric)) {
      if (distanceSquared > 0) {
        triangleIndex = index;
        distanceSquared = 0;
        closestPoint = { x: point.x, y: point.y };
      }
      continue;
    }

    const edges: readonly (readonly [Vec2, Vec2])[] = [
      [a, b],
      [b, c],
      [c, a],
    ];
    for (const [start, end] of edges) {
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const lengthSquared = dx * dx + dy * dy;
      let t = 0;
      if (lengthSquared > 0) {
        t = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
      }
      const x = start.x + dx * t;
      const y = start.y + dy * t;
      const candidate = (point.x - x) ** 2 + (point.y - y) ** 2;
      if (candidate < distanceSquared) {
        triangleIndex = index;
        distanceSquared = candidate;
        closestPoint = { x, y };
      }
    }
  }

  return { triangleIndex, distance: Math.sqrt(distanceSquared), closestPoint };
}

function expectMatchesExhaustive(
  nearest: NearestPointLocation | null,
  mesh: TriangleMeshView,
  point: Vec2,
): void {
  const reference = exhaustiveNearest(mesh, point);
  expect(nearest).not.toBeNull();
  expect(nearest!.triangleIndex).toBe(reference.triangleIndex);
  expect(nearest!.distance).toBeCloseTo(reference.distance, 12);
  expect(nearest!.closestPoint.x).toBeCloseTo(reference.closestPoint.x, 12);
  expect(nearest!.closestPoint.y).toBeCloseTo(reference.closestPoint.y, 12);
  // The barycentric weights must reproduce the reported closest point.
  const triangle = mesh.triangles[nearest!.triangleIndex]!;
  const [wa, wb, wc] = nearest!.barycentric;
  const a = mesh.vertices[triangle[0]]!;
  const b = mesh.vertices[triangle[1]]!;
  const c = mesh.vertices[triangle[2]]!;
  expect(wa + wb + wc).toBeCloseTo(1, 12);
  expect(wa * a.x + wb * b.x + wc * c.x).toBeCloseTo(nearest!.closestPoint.x, 12);
  expect(wa * a.y + wb * b.y + wc * c.y).toBeCloseTo(nearest!.closestPoint.y, 12);
  // An inside point has no closest edge, an outside point lies on one.
  expect(nearest!.closestEdge === null).toBe(nearest!.insideTriangle);
}

/** 40 × 40 quads with the central 4 × 4 quads removed (`x`, `y` in `[18, 22]`). */
const holedMesh = quadGrid(40, { columnStart: 18, columnEnd: 22, rowStart: 18, rowEnd: 22 });

describe('nearestTrianglePoint ring search', () => {
  it('stops expanding rings for points inside the grid but outside every triangle', () => {
    const grid = createTriangleGrid(holedMesh);
    const fullScan = fullScanReads(grid);

    const probes: readonly { point: Vec2; distance: number }[] = [
      // Hole centre: the four hole borders all tie at distance 2.
      { point: { x: 20, y: 20 }, distance: 2 },
      { point: { x: 20.3, y: 19.7 }, distance: 1.7 },
      { point: { x: 19.95, y: 19.95 }, distance: 1.95 },
    ];

    for (const probe of probes) {
      const counted = countedGrid(holedMesh);
      const nearest = nearestTrianglePoint(probe.point, counted.mesh, counted.grid);
      expect(nearest).not.toBeNull();
      expect(nearest!.insideTriangle).toBe(false);
      expect(nearest!.distance).toBeCloseTo(probe.distance, 12);
      // The regression: a full scan reads every cell entry twice.
      expect(counted.reads()).toBeLessThan(400);
      expect(counted.reads()).toBeLessThan(fullScan / 20);
      expectMatchesExhaustive(nearest, holedMesh, probe.point);
    }

    // A point inside a triangle still resolves in its own cell only.
    const insideCounted = countedGrid(holedMesh);
    const inside = nearestTrianglePoint({ x: 5, y: 3 }, insideCounted.mesh, insideCounted.grid);
    expect(inside!.insideTriangle).toBe(true);
    expect(inside!.distance).toBe(0);
    expect(insideCounted.reads()).toBeLessThan(100);
    expectMatchesExhaustive(inside, holedMesh, { x: 5, y: 3 });
  });

  it('stops expanding rings for points outside the grid bounds', () => {
    const grid = createTriangleGrid(holedMesh);
    const fullScan = fullScanReads(grid);

    const probes: readonly { point: Vec2; closestPoint: Vec2 }[] = [
      // Left of the grid: the clamped center cell is the first column.
      { point: { x: -0.5, y: 20 }, closestPoint: { x: 0, y: 20 } },
      // Below the grid: the clamped center cell is the last row.
      { point: { x: 20, y: 40.2 }, closestPoint: { x: 20, y: 40 } },
      // Diagonally outside a corner.
      { point: { x: 45, y: 45 }, closestPoint: { x: 40, y: 40 } },
      { point: { x: -25, y: -25 }, closestPoint: { x: 0, y: 0 } },
    ];

    for (const probe of probes) {
      const counted = countedGrid(holedMesh);
      const nearest = nearestTrianglePoint(probe.point, counted.mesh, counted.grid);
      const expectedDistance = Math.hypot(
        probe.point.x - probe.closestPoint.x,
        probe.point.y - probe.closestPoint.y,
      );
      expect(nearest).not.toBeNull();
      expect(nearest!.distance).toBeCloseTo(expectedDistance, 12);
      expect(nearest!.closestPoint.x).toBeCloseTo(probe.closestPoint.x, 12);
      expect(nearest!.closestPoint.y).toBeCloseTo(probe.closestPoint.y, 12);
      expect(counted.reads()).toBeLessThan(200);
      expect(counted.reads()).toBeLessThan(fullScan / 20);
      expectMatchesExhaustive(nearest, holedMesh, probe.point);
    }
  });

  it('matches an exhaustive scan for interior, hole, and off-grid points', () => {
    const meshes: readonly { mesh: SimpleMesh; cellSize?: number }[] = [
      { mesh: holedMesh },
      // Integer cells put the hole borders and the probes on cell boundaries.
      { mesh: holedMesh, cellSize: 1 },
      { mesh: quadGrid(6, { columnStart: 2, columnEnd: 4, rowStart: 2, rowEnd: 4 }) },
      { mesh: quadGrid(5) },
    ];

    for (const { mesh, cellSize } of meshes) {
      const grid = createTriangleGrid(mesh, cellSize === undefined ? {} : { cellSize });
      for (let i = -80; i <= 100; i += 2) {
        // A deterministic lattice of probes inside, on, and outside the grid box.
        const point = { x: i / 7, y: ((i * 37) % 121) / 6 - 3 };
        const nearest = nearestTrianglePoint(point, mesh, grid);
        expectMatchesExhaustive(nearest, mesh, point);
        // Repeat calls agree with the prebuilt grid and with a fresh grid.
        expect(nearestTrianglePoint(point, mesh, grid)).toEqual(nearest);
        expect(nearestTrianglePoint(point, mesh)).toEqual(nearest);
      }
    }
  });

  it('handles non-finite points and empty or degenerate meshes', () => {
    expect(nearestTrianglePoint({ x: Number.NaN, y: 0 }, holedMesh)).toBeNull();
    expect(nearestTrianglePoint({ x: 0, y: Number.POSITIVE_INFINITY }, holedMesh)).toBeNull();
    expect(nearestTrianglePoint({ x: 0, y: 0 }, { vertices: [], triangles: [] })).toBeNull();

    const degenerate: SimpleMesh = {
      vertices: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 2, y: 2 },
      ],
      triangles: [[0, 1, 2]],
    };
    expect(nearestTrianglePoint({ x: 0, y: 1 }, degenerate)).toBeNull();
  });
});
