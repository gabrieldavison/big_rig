/// <reference types="node" />

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

import { describe, expect, it } from 'vitest';

import {
  arapSolver,
  buildSparseMatrix,
  combineArapSteps,
  DEFAULT_MESH_OPTIONS,
  DEFAULT_SOLVER_OPTIONS,
  factorizeSparseCholesky,
  generateMesh,
  meshBounds,
  multiplySparseMatrix,
  parseSvg,
  prepareArap,
  solveArap,
  stepArap,
  triangleSignedArea,
  type ArapPrepared,
  type MeshData,
  type Pin,
  type SolveResult,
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

function maxCoordinateError(actual: Float64Array, expected: Float64Array): number {
  if (actual.length !== expected.length) throw new Error('Position arrays differ in length.');
  let maximum = 0;
  for (let index = 0; index < actual.length; index += 1) {
    const error = Math.abs(actual[index]! - expected[index]!);
    if (error > maximum) maximum = error;
  }
  return maximum;
}

function hashSolve(result: SolveResult): string {
  const hash = createHash('sha256');
  hash.update(
    Buffer.from(result.positions.buffer, result.positions.byteOffset, result.positions.byteLength),
  );
  hash.update(`|${result.iterations}|${result.converged}`);
  return hash.digest('hex');
}

function restPositions(mesh: MeshData): Float64Array {
  const positions = new Float64Array(mesh.vertices.length * 2);
  for (let index = 0; index < mesh.vertices.length; index += 1) {
    const vertex = mesh.vertices[index]!;
    positions[index * 2] = vertex.x;
    positions[index * 2 + 1] = vertex.y;
  }
  return positions;
}

function preparedSnapshot(prepared: ArapPrepared) {
  return {
    edges: prepared.edges.map((edge) => ({ ...edge, triangles: [...edge.triangles] })),
    degrees: Array.from(prepared.degrees),
    isHard: Array.from(prepared.isHard),
    frozenTarget: Array.from(prepared.frozenTarget),
    freeIndex: Array.from(prepared.freeIndex),
    freeVertices: [...prepared.freeVertices],
    matrix: {
      size: prepared.matrix.size,
      rowOffsets: Array.from(prepared.matrix.rowOffsets),
      columnIndices: Array.from(prepared.matrix.columnIndices),
      values: Array.from(prepared.matrix.values),
    },
  };
}

function maxHardPinError(pins: readonly Pin[], positions: Float64Array): number {
  let maximum = 0;
  for (const pin of pins) {
    if (pin.strength !== 1) continue;
    const target = pin.fixed ? pin.rest : pin.position;
    const error = Math.hypot(
      positions[pin.meshVertex * 2]! - target.x,
      positions[pin.meshVertex * 2 + 1]! - target.y,
    );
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

function maxEdgeStretch(mesh: MeshData, positions: Float64Array): number {
  let maximum = 1;
  let seen = new Set<string>();
  for (const [a, b, c] of mesh.triangles) {
    for (const [first, second] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      const key = first < second ? `${first},${second}` : `${second},${first}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const restLength = Math.hypot(
        mesh.vertices[second]!.x - mesh.vertices[first]!.x,
        mesh.vertices[second]!.y - mesh.vertices[first]!.y,
      );
      if (!(restLength > 0)) continue;
      const currentLength = Math.hypot(
        positions[second * 2]! - positions[first * 2]!,
        positions[second * 2 + 1]! - positions[first * 2 + 1]!,
      );
      const stretch = currentLength / restLength;
      if (stretch > maximum) maximum = stretch;
    }
  }
  return maximum;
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

const square = makeMesh(
  [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ],
  [
    [0, 1, 2],
    [0, 2, 3],
  ],
);

const fixtureMesh = generateMesh(parseSvg(readFixture()));

describe('ARAP identity and rigid motion', () => {
  it('returns the rest pose when every pin is already at rest', () => {
    const mesh = gridMesh(5, 4);
    const pins = [
      pinAt(mesh, 'pin-1', 0, { fixed: true }),
      pinAt(mesh, 'pin-2', 5, { fixed: true }),
      pinAt(mesh, 'pin-3', 25, { fixed: true }),
      pinAt(mesh, 'pin-4', 29, { fixed: true }),
    ];
    const result = solveArap({ restMesh: mesh, pins, options: options() });

    const rest = new Float64Array(mesh.vertices.length * 2);
    for (let index = 0; index < mesh.vertices.length; index += 1) {
      rest[index * 2] = mesh.vertices[index]!.x;
      rest[index * 2 + 1] = mesh.vertices[index]!.y;
    }

    expect(result.positions).toHaveLength(mesh.vertices.length * 2);
    expect(maxCoordinateError(result.positions, rest)).toBeLessThan(1e-12);
    expect(result.converged).toBe(true);
    expect(result.iterations).toBeLessThanOrEqual(2);
    expect(result.invertedTriangles).toEqual([]);
    expect(result.warnings).toEqual([]);

    const viaObject = arapSolver.solve({ restMesh: mesh, pins, options: options() });
    expect(Array.from(viaObject.positions)).toEqual(Array.from(result.positions));
  });

  it('rigidly translates the whole mesh when every pin moves by the same vector', () => {
    const mesh = gridMesh(4, 3);
    const translation = { x: 3.25, y: -1.75 };
    const pins = [
      pinAt(mesh, 'pin-1', 0, { position: { x: translation.x, y: translation.y } }),
      pinAt(mesh, 'pin-2', 4, {
        position: { x: 4 + translation.x, y: translation.y },
      }),
      pinAt(mesh, 'pin-3', 15, {
        position: { x: translation.x, y: 3 + translation.y },
      }),
      pinAt(mesh, 'pin-4', 19, {
        position: { x: 4 + translation.x, y: 3 + translation.y },
      }),
    ];
    const result = solveArap({ restMesh: mesh, pins, options: options() });

    const expected = new Float64Array(mesh.vertices.length * 2);
    for (let index = 0; index < mesh.vertices.length; index += 1) {
      expected[index * 2] = mesh.vertices[index]!.x + translation.x;
      expected[index * 2 + 1] = mesh.vertices[index]!.y + translation.y;
    }

    expect(maxCoordinateError(result.positions, expected)).toBeLessThan(1e-9);
    expect(maxHardPinError(pins, result.positions)).toBeLessThan(1e-12);
    expect(result.converged).toBe(true);
    expect(result.invertedTriangles).toEqual([]);
  });
});

describe('ARAP constrained deformation', () => {
  it('deforms a grid smoothly from one fixed corner to one moved corner', () => {
    const mesh = gridMesh(6, 6);
    const last = mesh.vertices.length - 1;
    const pins = [
      pinAt(mesh, 'pin-1', 0, { fixed: true }),
      pinAt(mesh, 'pin-2', last, { position: { x: 8.5, y: 7.5 } }),
    ];
    const result = solveArap({ restMesh: mesh, pins, options: options() });

    expect(result.positions).toHaveLength(mesh.vertices.length * 2);
    expect(allFinite(result.positions)).toBe(true);
    expect(maxHardPinError(pins, result.positions)).toBeLessThan(1e-12);
    // The default iteration budget plus the scale-relative tolerance must still
    // report a stable, finite pose on a large corner move.
    expect(result.iterations).toBeGreaterThan(0);
    expect(result.iterations).toBeLessThanOrEqual(DEFAULT_SOLVER_OPTIONS.maxIterations);
    expect(result.invertedTriangles).toEqual([]);
    expect(maxEdgeStretch(mesh, result.positions)).toBeLessThan(3);

    // The deformation reaches the grid interior rather than leaving it at rest.
    const center = gridMesh(6, 6).vertices.length;
    const centerIndex = Math.floor(center / 2);
    expect(
      Math.hypot(
        result.positions[centerIndex * 2]! - mesh.vertices[centerIndex]!.x,
        result.positions[centerIndex * 2 + 1]! - mesh.vertices[centerIndex]!.y,
      ),
    ).toBeGreaterThan(0.1);
  });

  it('is deterministic for identical input', () => {
    const mesh = gridMesh(5, 5);
    const last = mesh.vertices.length - 1;
    const pins = [
      pinAt(mesh, 'pin-1', 0, { fixed: true }),
      pinAt(mesh, 'pin-2', last, { position: { x: 7, y: 6.5 } }),
    ];

    const first = solveArap({ restMesh: mesh, pins, options: options() });
    const second = solveArap({ restMesh: mesh, pins, options: options() });

    expect(Array.from(second.positions)).toEqual(Array.from(first.positions));
    expect(second.iterations).toBe(first.iterations);
    expect(second.converged).toBe(first.converged);
    expect(second.invertedTriangles).toEqual(first.invertedTriangles);
    expect(second.warnings).toEqual(first.warnings);
  });

  it('keeps hard pins exactly on their targets', () => {
    const mesh = gridMesh(4, 4);
    const last = mesh.vertices.length - 1;
    const pins = [
      pinAt(mesh, 'pin-1', 0, { fixed: true }),
      pinAt(mesh, 'pin-2', 4, { position: { x: 4, y: 2 } }),
      pinAt(mesh, 'pin-3', last, { position: { x: 6.5, y: 5.5 } }),
    ];
    const result = solveArap({ restMesh: mesh, pins, options: options() });

    expect(maxHardPinError(pins, result.positions)).toBeLessThan(1e-12);
  });

  it('pulls a soft pin toward its target without forcing it', () => {
    const mesh = gridMesh(5, 5);
    const anchor = 0;
    const soft = 12;
    const rest = mesh.vertices[soft]!;
    const target = { x: rest.x + 0.8, y: rest.y - 0.6 };
    const pins = [
      pinAt(mesh, 'pin-1', anchor, { fixed: true }),
      pinAt(mesh, 'pin-2', soft, { position: target, strength: 0.8 }),
    ];
    const result = solveArap({ restMesh: mesh, pins, options: options() });

    const finalDistance = Math.hypot(
      result.positions[soft * 2]! - target.x,
      result.positions[soft * 2 + 1]! - target.y,
    );
    const initialDistance = Math.hypot(rest.x - target.x, rest.y - target.y);
    const movedDistance = Math.hypot(
      result.positions[soft * 2]! - rest.x,
      result.positions[soft * 2 + 1]! - rest.y,
    );

    // Penalty behavior: lambda = strength * degree, so the soft pin moves toward
    // the target but keeps a nonzero residual against the anchored mesh.
    expect(movedDistance).toBeGreaterThan(0.1);
    expect(finalDistance).toBeGreaterThan(1e-3);
    expect(finalDistance).toBeLessThan(initialDistance);
    expect(maxHardPinError(pins, result.positions)).toBeLessThan(1e-12);
    expect(result.invertedTriangles).toEqual([]);
  });
});

describe('ARAP input validation', () => {
  it('rejects non-finite rest mesh and pin coordinates', () => {
    const badRest = makeMesh(
      [
        { x: 0, y: 0 },
        { x: Number.NaN, y: 0 },
        { x: 1, y: 1 },
      ],
      [[0, 1, 2]],
    );
    expect(() =>
      solveArap({ restMesh: badRest, pins: [], options: options() }),
    ).toThrow(RangeError);

    const badPin = pinAt(square, 'pin-1', 0, {
      position: { x: Number.POSITIVE_INFINITY, y: 0 },
    });
    expect(() =>
      solveArap({ restMesh: square, pins: [badPin], options: options() }),
    ).toThrow(RangeError);
  });
});

describe('ARAP empty mesh ordering', () => {
  it('returns the empty result before resolving options', () => {
    const empty = makeMesh([], []);
    const result = solveArap({
      restMesh: empty,
      pins: [],
      options: { maxIterations: 0 },
    });

    expect(result.positions).toHaveLength(0);
    expect(result.iterations).toBe(0);
    expect(result.converged).toBe(true);
    expect(result.invertedTriangles).toEqual([]);
    expect(result.warnings.map((warning) => warning.code)).toContain('arap-empty-mesh');
  });
});

describe('ARAP inversion detection', () => {
  it('reports a triangle whose signed area changes sign', () => {
    // Swap two vertices of the first triangle; all vertices are hard-constrained
    // so the solver must return the deliberately inverted pose and flag it.
    const pins = [
      pinAt(square, 'pin-1', 0, { fixed: true }),
      pinAt(square, 'pin-2', 1, { position: { x: 0, y: 1 } }),
      pinAt(square, 'pin-3', 2, { position: { x: 1, y: 0 } }),
      pinAt(square, 'pin-4', 3, { fixed: true }),
    ];
    const result = solveArap({ restMesh: square, pins, options: options() });

    expect(result.positions).toHaveLength(square.vertices.length * 2);
    expect(result.invertedTriangles).toContain(0);
    expect(
      result.warnings.some((warning) => warning.code === 'arap-inverted-triangles'),
    ).toBe(true);
    expect(triangleSignedArea(
      { x: result.positions[0]!, y: result.positions[1]! },
      { x: result.positions[2]!, y: result.positions[3]! },
      { x: result.positions[4]!, y: result.positions[5]! },
    )).toBeLessThan(0);
  });

  it('reports a triangle collapsed below the area epsilon', () => {
    const pins = [
      pinAt(square, 'pin-1', 0, { fixed: true }),
      pinAt(square, 'pin-2', 1, { position: { x: 0, y: 0 } }),
      pinAt(square, 'pin-3', 2, { position: { x: 0, y: 0 } }),
      pinAt(square, 'pin-4', 3, { position: { x: 0, y: 1 } }),
    ];
    const result = solveArap({ restMesh: square, pins, options: options() });

    expect(result.invertedTriangles).toContain(0);
    expect(
      result.warnings.some((warning) => warning.code === 'arap-inverted-triangles'),
    ).toBe(true);
  });
});

describe('ARAP prepared solver', () => {
  it('matches solveArap across the converged prepared steps and the recorded hash', () => {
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
    const left = fixtureMesh.vertices[leftIndex]!;
    const pins = [
      pinAt(fixtureMesh, 'pin-1', anchorIndex, { fixed: true }),
      pinAt(fixtureMesh, 'pin-2', leftIndex, {
        position: { x: left.x + 1.5, y: left.y + 0.75 },
      }),
    ];
    const settings = options({
      maxIterations: 10,
      tolerance: 1e-4,
      influence: 'local',
    });
    const prepared = prepareArap(fixtureMesh, pins, settings);
    const solved = solveArap({ restMesh: fixtureMesh, pins, options: settings });

    let previous: Float64Array | undefined;
    let final: SolveResult | undefined;
    for (let iteration = 1; iteration <= solved.iterations; iteration += 1) {
      final = stepArap(prepared, pins, settings, previous === undefined ? undefined : { previous });
      previous = final.positions;
    }

    expect(final).toBeDefined();
    const stepped = final!;

    expect(Array.from(stepped.positions)).toEqual(Array.from(solved.positions));
    expect(stepped.iterations).toBe(1);
    // The scale-relative tolerance reaches convergence inside the explicit
    // 10-iteration cap (recorded at 5 steps on this fixture).
    expect(solved.iterations).toBe(5);
    expect(solved.converged).toBe(true);
    expect(stepped.converged).toBe(solved.converged);
    expect(stepped.invertedTriangles).toEqual(solved.invertedTriangles);
    expect(hashSolve(solved)).toBe(
      // Feature 004 task 03 restricts the solve to the posed pin's region, so
      // the prepared and full paths still agree bit-for-bit with a new hash.
      // Follow-up 03/05: the scale-relative tolerance and iteration budget moved
      // the converged result; the hash was re-recorded after that change.
      // Factor-once solve: the direct back-substitution is the only linear
      // solver, so this hash also pins the exact direct-solve pose.
      'ad2033f0a2210d704e677e2f45282230293b9a62434622c75f5babfef9bc63c8',
    );
    expect(prepared.region.active).toBe(true);
  });

  it('reuses a prepared system without mutating it', () => {
    const mesh = gridMesh(4, 3);
    const last = mesh.vertices.length - 1;
    const pins = [
      pinAt(mesh, 'pin-1', 0, { fixed: true }),
      pinAt(mesh, 'pin-2', last, { position: { x: 5.5, y: 4.25 } }),
    ];
    const settings = options({});
    const prepared = prepareArap(mesh, pins, settings);
    const before = preparedSnapshot(prepared);

    const first = stepArap(prepared, pins, settings);
    const second = stepArap(prepared, pins, settings);

    expect(Array.from(second.positions)).toEqual(Array.from(first.positions));
    expect(preparedSnapshot(prepared)).toEqual(before);
    expect(Object.isFrozen(prepared)).toBe(true);
    for (const pin of pins) {
      expect(prepared.frozenTarget[pin.meshVertex * 2]).toBe(0);
      expect(prepared.frozenTarget[pin.meshVertex * 2 + 1]).toBe(0);
    }
  });

  it('moves less from a solved warm start than from rest in one step', () => {
    const mesh = gridMesh(6, 6);
    const last = mesh.vertices.length - 1;
    const pins = [
      pinAt(mesh, 'pin-1', 0, { fixed: true }),
      pinAt(mesh, 'pin-2', last, { position: { x: 8.5, y: 7.5 } }),
    ];
    const settings = options({ maxIterations: 10 });
    const solved = solveArap({ restMesh: mesh, pins, options: settings });
    const prepared = prepareArap(mesh, pins, settings);

    const warm = stepArap(prepared, pins, settings, { previous: solved.positions });
    const cold = stepArap(prepared, pins, settings);

    const warmMove = maxCoordinateError(warm.positions, solved.positions);
    const coldMove = maxCoordinateError(cold.positions, restPositions(mesh));

    expect(allFinite(warm.positions)).toBe(true);
    expect(warmMove).toBeLessThan(coldMove);
  });

  it('seeds solveArap from an explicit previous pose and chains the same steps', () => {
    const mesh = gridMesh(6, 6);
    const last = mesh.vertices.length - 1;
    const pins = [
      pinAt(mesh, 'pin-1', 0, { fixed: true }),
      pinAt(mesh, 'pin-2', last, { position: { x: 8.5, y: 7.5 } }),
    ];
    const settings = options({ maxIterations: 10 });
    const prepared = prepareArap(mesh, pins, settings);
    const cold = solveArap({ restMesh: mesh, pins, options: settings });
    const previous = Float64Array.from(cold.positions);
    const warm = solveArap({ restMesh: mesh, pins, options: settings, previous });

    let stepped: Float64Array = previous;
    for (let iteration = 1; iteration <= warm.iterations; iteration += 1) {
      stepped = stepArap(prepared, pins, settings, { previous: stepped }).positions;
    }

    expect(Array.from(warm.positions)).toEqual(Array.from(stepped));
    expect(warm.iterations).toBeGreaterThan(0);
    expect(allFinite(warm.positions)).toBe(true);
  });

  it('honours a per-call iteration budget and only warns for full attempts', () => {
    const mesh = gridMesh(6, 6);
    const last = mesh.vertices.length - 1;
    const pins = [
      pinAt(mesh, 'pin-1', 0, { fixed: true }),
      pinAt(mesh, 'pin-2', last, { position: { x: 8.5, y: 7.5 } }),
    ];
    const settings = options({ maxIterations: 10 });

    const bounded = solveArap({
      restMesh: mesh,
      pins,
      options: settings,
      maxIterations: 2,
      converge: false,
    });
    expect(bounded.iterations).toBe(2);
    expect(bounded.converged).toBe(false);
    expect(
      bounded.warnings.some((warning) => warning.code === 'arap-not-converged'),
    ).toBe(false);

    // The same budget requested as a full attempt keeps the honest warning.
    const fullAttempt = solveArap({
      restMesh: mesh,
      pins,
      options: settings,
      maxIterations: 2,
      converge: true,
    });
    expect(fullAttempt.iterations).toBe(2);
    expect(fullAttempt.converged).toBe(false);
    expect(
      fullAttempt.warnings.some((warning) => warning.code === 'arap-not-converged'),
    ).toBe(true);

    // The override takes precedence over options.maxIterations.
    const defaultBudget = solveArap({ restMesh: mesh, pins, options: settings });
    expect(defaultBudget.iterations).toBeGreaterThan(2);
  });

  it('performs exactly min(maxIterations, steps-until-convergence) steps', () => {
    const mesh = gridMesh(6, 6);
    const last = mesh.vertices.length - 1;
    const pins = [
      pinAt(mesh, 'pin-1', 0, { fixed: true }),
      pinAt(mesh, 'pin-2', last, { position: { x: 8.5, y: 7.5 } }),
    ];
    // A loose tolerance converges inside a small, deterministic step count so
    // the budget can be checked against the natural chain length.
    const settings = options({ maxIterations: 200, tolerance: 1e-2 });
    const natural = solveArap({ restMesh: mesh, pins, options: settings });
    expect(natural.converged).toBe(true);
    expect(natural.iterations).toBeGreaterThan(1);
    expect(natural.iterations).toBeLessThan(settings.maxIterations);

    const prepared = prepareArap(mesh, pins, settings);
    for (let budget = 1; budget <= natural.iterations + 2; budget += 1) {
      const bounded = solveArap({
        restMesh: mesh,
        pins,
        options: settings,
        maxIterations: budget,
        converge: false,
      });
      const expectedSteps = Math.min(budget, natural.iterations);

      expect(bounded.iterations).toBe(expectedSteps);
      expect(bounded.converged).toBe(budget >= natural.iterations);

      // The reported result is exactly the chain of single steps it performed,
      // which is what `combineArapSteps` reports for prepared-system consumers.
      const steps: SolveResult[] = [];
      let previous: Float64Array | undefined;
      for (let step = 0; step < expectedSteps; step += 1) {
        const outcome = stepArap(
          prepared,
          pins,
          settings,
          previous === undefined ? undefined : { previous },
        );
        steps.push(outcome);
        previous = outcome.positions;
      }
      const combined = combineArapSteps(steps);
      expect(combined.iterations).toBe(expectedSteps);
      expect(combined.converged).toBe(bounded.converged);
      expect(combined.invertedTriangles).toEqual(bounded.invertedTriangles);
      expect(Array.from(combined.positions)).toEqual(Array.from(bounded.positions));
    }

    // Above the natural length the solve stops at convergence, not at the cap.
    const generous = solveArap({
      restMesh: mesh,
      pins,
      options: settings,
      maxIterations: natural.iterations + 2,
      converge: false,
    });
    expect(generous.iterations).toBe(natural.iterations);
    expect(generous.converged).toBe(true);
    expect(Array.from(generous.positions)).toEqual(Array.from(natural.positions));
  });

  it('reports one converged step from an already-converged warm start', () => {
    const mesh = gridMesh(6, 6);
    const last = mesh.vertices.length - 1;
    const pins = [
      pinAt(mesh, 'pin-1', 0, { fixed: true }),
      pinAt(mesh, 'pin-2', last, { position: { x: 8.5, y: 7.5 } }),
    ];
    const settings = options({ maxIterations: 200, tolerance: 1e-2 });
    const solved = solveArap({ restMesh: mesh, pins, options: settings });
    expect(solved.converged).toBe(true);

    // A warm start inside the position tolerance converges on its first step,
    // so the budget is not padded: it is legitimate early convergence, not an
    // off-by-one in the per-call override.
    const again = solveArap({
      restMesh: mesh,
      pins,
      options: settings,
      previous: solved.positions,
      maxIterations: 2,
      converge: false,
    });
    expect(again.iterations).toBe(1);
    expect(again.converged).toBe(true);
  });

  it('rejects a malformed warm start with the documented RangeError', () => {
    const mesh = gridMesh(4, 3);
    const last = mesh.vertices.length - 1;
    const pins = [
      pinAt(mesh, 'pin-1', 0, { fixed: true }),
      pinAt(mesh, 'pin-2', last, { position: { x: 5.5, y: 4.25 } }),
    ];
    const settings = options({});

    expect(() =>
      solveArap({ restMesh: mesh, pins, options: settings, previous: new Float64Array(2) }),
    ).toThrow('ARAP warm-start positions must match the rest mesh vertex count.');

    const nonFinite = restPositions(mesh);
    nonFinite[3] = Number.NaN;
    expect(() =>
      solveArap({ restMesh: mesh, pins, options: settings, previous: nonFinite }),
    ).toThrow('ARAP warm-start positions must be finite.');

    const prepared = prepareArap(mesh, pins, settings);
    expect(() => stepArap(prepared, pins, settings, { previous: nonFinite })).toThrow(
      'ARAP warm-start positions must be finite.',
    );
  });

  it('rejects a pin set that differs from the prepared system', () => {
    const mesh = gridMesh(4, 3);
    const last = mesh.vertices.length - 1;
    const first = pinAt(mesh, 'pin-1', 0, { fixed: true });
    const second = pinAt(mesh, 'pin-2', last, { position: { x: 5.5, y: 4.25 } });
    const basePins = [first, second];
    const settings = options({});
    const prepared = prepareArap(mesh, basePins, settings);

    expect(() =>
      stepArap(
        prepared,
        [...basePins, pinAt(mesh, 'pin-3', 1)],
        settings,
      ),
    ).toThrow(RangeError);
    expect(() => stepArap(prepared, [first], settings)).toThrow(RangeError);
    expect(() =>
      stepArap(prepared, [first, { ...second, strength: 0.5 }], settings),
    ).toThrow(RangeError);
    expect(() =>
      stepArap(prepared, [{ ...first, fixed: false }, second], settings),
    ).toThrow(RangeError);
    expect(() =>
      stepArap(prepared, [first, { ...second, strength: 0.5 }], settings),
    ).toThrow(/Rebuild with prepareArap/);

    const moved = stepArap(
      prepared,
      [first, { ...second, position: { x: 6, y: 4.5 } }],
      settings,
    );
    expect(moved.iterations).toBe(1);
    expect(allFinite(moved.positions)).toBe(true);
  });

  it('reports inversion and finiteness exactly as solveArap does on a hostile pose', () => {
    const pins = [
      pinAt(square, 'pin-1', 0, { fixed: true }),
      pinAt(square, 'pin-2', 1, { position: { x: 0, y: 1 } }),
      pinAt(square, 'pin-3', 2, { position: { x: 1, y: 0 } }),
      pinAt(square, 'pin-4', 3, { fixed: true }),
    ];
    const settings = options({});
    const prepared = prepareArap(square, pins, settings);
    const stepped = stepArap(prepared, pins, settings);
    const solved = solveArap({ restMesh: square, pins, options: settings });

    expect(allFinite(stepped.positions)).toBe(true);
    expect(stepped.invertedTriangles).toEqual(solved.invertedTriangles);
    expect(stepped.warnings.map((warning) => warning.code)).toEqual(
      solved.warnings.map((warning) => warning.code),
    );
  });

  it('keeps a detached component with no pins at rest', () => {
    const mesh = makeMesh(
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
        { x: 10, y: 0 },
        { x: 11, y: 0 },
        { x: 11, y: 1 },
        { x: 10, y: 1 },
      ],
      [
        [0, 1, 2],
        [0, 2, 3],
        [4, 5, 6],
        [4, 6, 7],
      ],
    );
    const pins = [
      pinAt(mesh, 'pin-1', 0, { fixed: true }),
      pinAt(mesh, 'pin-2', 2, { position: { x: 1.5, y: 1.5 } }),
    ];
    // Keep the detached component outside the influence radius so it stays at
    // rest, as in the pre-region component-freezing behaviour.
    const settings = options({ influenceRadius: 1, influence: 'local' });
    const prepared = prepareArap(mesh, pins, settings);

    expect(prepared.freeIndex[4]).toBe(-1);
    expect(prepared.frozenTarget[4 * 2]).toBe(10);
    expect(prepared.frozenTarget[4 * 2 + 1]).toBe(0);

    const stepped = stepArap(prepared, pins, settings);
    const solved = solveArap({ restMesh: mesh, pins, options: settings });
    for (let vertex = 4; vertex < mesh.vertices.length; vertex += 1) {
      const rest = mesh.vertices[vertex]!;
      expect(stepped.positions[vertex * 2]).toBe(rest.x);
      expect(stepped.positions[vertex * 2 + 1]).toBe(rest.y);
      expect(solved.positions[vertex * 2]).toBe(rest.x);
      expect(solved.positions[vertex * 2 + 1]).toBe(rest.y);
    }
  });
});

describe('ARAP sparse solve and fixture', () => {
  it('factors the reference Laplacian and satisfies A x = b', () => {
    // 1D Laplacian K = tridiag(-1, 2, -1) is SPD; use a known solution.
    const size = 12;
    const entries = [];
    for (let row = 0; row < size; row += 1) {
      entries.push({ row, column: row, value: 2 });
      if (row > 0) entries.push({ row, column: row - 1, value: -1 });
      if (row + 1 < size) entries.push({ row, column: row + 1, value: -1 });
    }
    const matrix = buildSparseMatrix(size, entries);
    const expected = Float64Array.from({ length: size }, (_, index) => index + 1);
    const rhs = new Float64Array(size);
    for (let row = 0; row < size; row += 1) {
      rhs[row] = 2 * expected[row]!;
      if (row > 0) rhs[row] = rhs[row]! - expected[row - 1]!;
      if (row + 1 < size) rhs[row] = rhs[row]! - expected[row + 1]!;
    }

    const factorization = factorizeSparseCholesky(matrix);
    expect(factorization.ok).toBe(true);
    if (!factorization.ok) return;
    const x = factorization.factor.solve(rhs);
    const residual = multiplySparseMatrix(matrix, x);
    for (let index = 0; index < size; index += 1) {
      expect(residual[index]).toBeCloseTo(rhs[index]!, 9);
    }
  });

  it('solves the fixture mesh with a few pins and stays finite', () => {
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
    const result = solveArap({
      restMesh: fixtureMesh,
      pins,
      options: options({ maxIterations: 10, tolerance: 1e-6 }),
    });
    const elapsed = performance.now() - start;

    expect(result.positions).toHaveLength(fixtureMesh.vertices.length * 2);
    expect(allFinite(result.positions)).toBe(true);
    expect(maxHardPinError(pins, result.positions)).toBeLessThan(1e-12);
    // A second invocation uses the same deterministic path and input.
    const again = solveArap({
      restMesh: fixtureMesh,
      pins,
      options: options({ maxIterations: 10, tolerance: 1e-6 }),
    });
    expect(Array.from(again.positions)).toEqual(Array.from(result.positions));

    // eslint-disable-next-line no-console
    console.log(
      'fixture ARAP:',
      `${fixtureMesh.vertices.length} vertices / ${fixtureMesh.triangles.length} triangles`,
      `iterations ${result.iterations}`,
      `converged ${result.converged}`,
      `hard residual ${maxHardPinError(pins, result.positions).toExponential(2)}`,
      `max edge stretch ${maxEdgeStretch(fixtureMesh, result.positions).toFixed(3)}`,
      `inverted ${result.invertedTriangles.length}`,
      `solve ${elapsed.toFixed(1)} ms`,
      `warnings ${result.warnings.map((warning) => warning.code).join(',') || 'none'}`,
    );
  });
});
