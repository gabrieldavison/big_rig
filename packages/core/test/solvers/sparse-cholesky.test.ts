import { describe, expect, it } from 'vitest';

import {
  buildSparseMatrix,
  DEFAULT_MESH_OPTIONS,
  factorizeSparseCholesky,
  meshBounds,
  multiplySparseMatrix,
  prepareArap,
  reverseCuthillMcKeeOrdering,
  SolveError,
  SPARSE_CHOLESKY_MAX_BAND_VALUES,
  type MeshData,
  type Pin,
  type SparseEntry,
  type SparseMatrix,
  type Vec2,
} from '../../src/index';

function tridiagonalSystem(size: number) {
  const entries: SparseEntry[] = [];
  for (let row = 0; row < size; row += 1) {
    entries.push({ row, column: row, value: 2 });
    if (row > 0) entries.push({ row, column: row - 1, value: -1 });
    if (row + 1 < size) entries.push({ row, column: row + 1, value: -1 });
  }
  const rightHandSide = new Float64Array(size);
  for (let index = 0; index < size; index += 1) {
    rightHandSide[index] = Math.sin(index * 0.37) + Math.cos(index * 0.11);
  }
  return { matrix: buildSparseMatrix(size, entries), rightHandSide };
}

function maxDifference(left: ArrayLike<number>, right: ArrayLike<number>): number {
  let maximum = 0;
  for (let index = 0; index < left.length; index += 1) {
    maximum = Math.max(maximum, Math.abs(left[index]! - right[index]!));
  }
  return maximum;
}

function factorOf(matrix: SparseMatrix) {
  const result = factorizeSparseCholesky(matrix);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(`expected a factor, received ${result.reason}`);
  return result.factor;
}

/** A fan triangulation: the hub touches every leaf, so RCM orders it badly. */
function fanMesh(leafCount: number): MeshData {
  const vertices: Vec2[] = [{ x: 0, y: 0 }];
  for (let leaf = 1; leaf <= leafCount; leaf += 1) {
    const angle = (leaf / leafCount) * Math.PI * 2;
    vertices.push({ x: Math.cos(angle), y: Math.sin(angle) });
  }
  const triangles: [number, number, number][] = [];
  for (let leaf = 1; leaf < leafCount; leaf += 1) {
    triangles.push([0, leaf, leaf + 1]);
  }
  return makeMesh(vertices, triangles);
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

function pinAt(
  mesh: MeshData,
  id: string,
  meshVertex: number,
  patch: { position?: Vec2; fixed?: boolean } = {},
): Pin {
  const rest = mesh.vertices[meshVertex]!;
  const position = patch.position ?? rest;
  return {
    id,
    name: id,
    rest: { x: rest.x, y: rest.y },
    position: { x: position.x, y: position.y },
    fixed: patch.fixed ?? false,
    strength: 1,
    meshVertex,
  };
}

describe('sparse Cholesky factorization', () => {
  it('solves a reference system to a small matrix residual', () => {
    const { matrix, rightHandSide } = tridiagonalSystem(24);
    const factor = factorOf(matrix);

    const direct = factor.solve(rightHandSide);
    const product = multiplySparseMatrix(matrix, direct);
    expect(maxDifference(product, rightHandSide)).toBeLessThan(1e-9);
    expect(factor.bandwidth).toBeLessThanOrEqual(2);
    expect(factor.factorNonZeros).toBeGreaterThan(0);
  });

  it('reuses the supplied output buffer without allocating a new result', () => {
    const { matrix, rightHandSide } = tridiagonalSystem(16);
    const factor = factorOf(matrix);

    const out = new Float64Array(matrix.size);
    const returned = factor.solve(rightHandSide, out);
    expect(returned).toBe(out);

    // Supplying no output still returns a correctly sized fresh array.
    const fresh = factor.solve(rightHandSide);
    expect(fresh).not.toBe(out);
    expect(maxDifference(fresh, out)).toBe(0);
  });

  it('is deterministic across repeated permutations and factorizations', () => {
    const { matrix, rightHandSide } = tridiagonalSystem(30);
    const firstOrdering = reverseCuthillMcKeeOrdering(matrix);
    const secondOrdering = reverseCuthillMcKeeOrdering(matrix);
    expect(Array.from(secondOrdering.permutation)).toEqual(Array.from(firstOrdering.permutation));
    expect(Array.from(secondOrdering.inverse)).toEqual(Array.from(firstOrdering.inverse));
    expect(secondOrdering.bandwidth).toBe(firstOrdering.bandwidth);

    const firstFactor = factorOf(matrix);
    const secondFactor = factorOf(matrix);
    expect(secondFactor.bandwidth).toBe(firstFactor.bandwidth);
    expect(secondFactor.factorNonZeros).toBe(firstFactor.factorNonZeros);
    expect(Array.from(secondFactor.ordering.permutation)).toEqual(
      Array.from(firstFactor.ordering.permutation),
    );
    expect(Array.from(secondFactor.solve(rightHandSide))).toEqual(
      Array.from(firstFactor.solve(rightHandSide)),
    );
  });

  it('reports not-positive-definite for a genuinely indefinite matrix', () => {
    // ARAP's reduced matrix is SPD by construction, so this branch is exercised
    // directly with a matrix that really is not positive definite.
    const indefinite = buildSparseMatrix(2, [
      { row: 0, column: 0, value: -1 },
      { row: 1, column: 1, value: 1 },
    ]);
    expect(factorizeSparseCholesky(indefinite)).toEqual({
      ok: false,
      reason: 'not-positive-definite',
    });
  });
});

describe('sparse Cholesky contract details', () => {
  it('produces a bijective permutation and matching inverse', () => {
    const { matrix } = tridiagonalSystem(31);
    const ordering = reverseCuthillMcKeeOrdering(matrix);
    const permutation = Array.from(ordering.permutation);
    expect(permutation).toHaveLength(matrix.size);
    expect(new Set(permutation).size).toBe(matrix.size);
    for (let oldIndex = 0; oldIndex < matrix.size; oldIndex += 1) {
      expect(ordering.permutation[ordering.inverse[oldIndex]!]).toBe(oldIndex);
      expect(ordering.inverse[ordering.permutation[oldIndex]!]).toBe(oldIndex);
    }
  });

  it('allows the output to alias the right-hand side', () => {
    const { matrix, rightHandSide } = tridiagonalSystem(18);
    const factor = factorOf(matrix);

    const expected = factor.solve(rightHandSide);
    const aliased = Float64Array.from(rightHandSide);
    const returned = factor.solve(aliased, aliased);
    expect(returned).toBe(aliased);
    expect(maxDifference(aliased, expected)).toBe(0);
  });

  it('reuses one factor across different right-hand sides and repeated solves', () => {
    const { matrix, rightHandSide } = tridiagonalSystem(20);
    const factor = factorOf(matrix);

    const secondRhs = Float64Array.from(rightHandSide, (value, index) =>
      value + Math.cos(index * 0.31),
    );
    const first = factor.solve(rightHandSide);
    const second = factor.solve(secondRhs);
    const repeatedFirst = factor.solve(rightHandSide);

    const fresh = factorOf(matrix);
    expect(maxDifference(first, fresh.solve(rightHandSide))).toBe(0);
    expect(maxDifference(second, fresh.solve(secondRhs))).toBe(0);
    expect(maxDifference(repeatedFirst, first)).toBe(0);
    expect(maxDifference(first, second)).toBeGreaterThan(1e-6);
  });

  it('does not modify the input matrix', () => {
    const { matrix, rightHandSide } = tridiagonalSystem(22);
    const before = {
      rowOffsets: Array.from(matrix.rowOffsets),
      columnIndices: Array.from(matrix.columnIndices),
      values: Array.from(matrix.values),
    };

    const factor = factorOf(matrix);
    factor.solve(rightHandSide);

    expect(Array.from(matrix.rowOffsets)).toEqual(before.rowOffsets);
    expect(Array.from(matrix.columnIndices)).toEqual(before.columnIndices);
    expect(Array.from(matrix.values)).toEqual(before.values);
  });

  it('refuses a band over the memory budget instead of allocating it', () => {
    // A star graph orders badly on purpose: reverse Cuthill–McKee puts the
    // hub adjacent to nearly every leaf, so the bandwidth approaches `size`.
    // This is the one configuration that can make `size x (bandwidth + 1)`
    // exceed the budget, and it is the reason the budget exists.
    const size = 2100;
    const entries: SparseEntry[] = [];
    for (let leaf = 1; leaf < size; leaf += 1) {
      entries.push({ row: 0, column: leaf, value: -1 });
      entries.push({ row: leaf, column: 0, value: -1 });
      entries.push({ row: leaf, column: leaf, value: 2 });
    }
    entries.push({ row: 0, column: 0, value: size });
    const matrix = buildSparseMatrix(size, entries);

    const bandwidth = reverseCuthillMcKeeOrdering(matrix).bandwidth;
    expect(size * (bandwidth + 1)).toBeGreaterThan(SPARSE_CHOLESKY_MAX_BAND_VALUES);

    expect(factorizeSparseCholesky(matrix)).toEqual({
      ok: false,
      reason: 'band-budget-exceeded',
    });
  });

  it('reports an over-budget ARAP system as a typed, actionable error', () => {
    const size = 2100;
    const entries: SparseEntry[] = [];
    for (let leaf = 1; leaf < size; leaf += 1) {
      entries.push({ row: 0, column: leaf, value: -1 });
      entries.push({ row: leaf, column: 0, value: -1 });
      entries.push({ row: leaf, column: leaf, value: 2 });
    }
    entries.push({ row: 0, column: 0, value: size });
    const matrix = buildSparseMatrix(size, entries);
    expect(factorizeSparseCholesky(matrix)).toEqual({
      ok: false,
      reason: 'band-budget-exceeded',
    });

    const mesh = fanMesh(1500);
    const pins = [pinAt(mesh, 'pin-1', 1, { fixed: true })];
    let error: unknown;
    try {
      prepareArap(mesh, pins, {});
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(SolveError);
    const solveError = error as SolveError;
    expect(solveError.code).toBe('linear-system-too-large');
    expect(solveError.systemSize).toBeGreaterThan(0);
    expect(solveError.message).toMatch(/memory budget/i);
    expect(solveError.message).toMatch(/coarser Target edge length/i);
  });
});
