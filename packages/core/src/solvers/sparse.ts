/**
 * Small deterministic sparse linear-algebra helpers for the deformation solvers.
 *
 * The mesh solver only needs a graph Laplacian and a conjugate-gradient solve,
 * so this module intentionally avoids a general sparse dependency. Matrices are
 * stored in compressed sparse row (CSR) form with sorted column indices; every
 * traversal follows row and then column order, making repeated solves identical.
 *
 * Edge weights are uniform (`1` per unique mesh edge), matching the plan's
 * stability/determinism default. Nothing here falls back to a dense O(n²)
 * representation: storage and matrix-vector products are O(vertices + edges).
 */

/** A unique undirected mesh edge and the triangles that share it. */
export interface UniformEdge {
  /** Lower vertex index. */
  readonly a: number;
  /** Higher vertex index. */
  readonly b: number;
  /** Uniform edge weight used by the Laplacian. */
  readonly weight: number;
  /** Indices of triangles containing this edge, in ascending order. */
  readonly triangles: readonly number[];
}

/** Compressed sparse row matrix with sorted column indices per row. */
export interface SparseMatrix {
  readonly size: number;
  readonly rowOffsets: Int32Array;
  readonly columnIndices: Int32Array;
  readonly values: Float64Array;
}

/** One additive matrix entry; duplicate row/column pairs are summed. */
export interface SparseEntry {
  readonly row: number;
  readonly column: number;
  readonly value: number;
}

/** Fixed conjugate-gradient relative tolerance used by the solvers. */
export const SPARSE_CG_TOLERANCE = 1e-10;

/** Fixed conjugate-gradient iteration cap used by the solvers. */
export const SPARSE_CG_MAX_ITERATIONS = 1000;

/** Options for {@link conjugateGradient}. */
export interface ConjugateGradientOptions {
  /** Relative residual tolerance; defaults to {@link SPARSE_CG_TOLERANCE}. */
  tolerance?: number;
  /** Iteration cap; defaults to {@link SPARSE_CG_MAX_ITERATIONS}. */
  maxIterations?: number;
  /** Optional initial guess; the default is the zero vector. */
  initial?: ArrayLike<number>;
}

/** Result of a conjugate-gradient solve. */
export interface ConjugateGradientResult {
  x: Float64Array;
  iterations: number;
  /** Final absolute residual norm `||b - A x||`. */
  residual: number;
  /** Final residual divided by `max(1, ||b||)`. */
  relativeResidual: number;
  converged: boolean;
}

function validateSize(size: number): void {
  if (!Number.isInteger(size) || size < 0) {
    throw new RangeError('Sparse matrix size must be a non-negative integer.');
  }
}

/**
 * Build the unique undirected edge list for a triangle mesh.
 *
 * Triangles are visited in array order and their three directed edges are
 * canonicalized to `a < b`, so the returned list is deterministic. Each edge
 * carries the ascending triangle indices that reference it; an interior edge
 * normally has two, a boundary edge one.
 */
export function buildUniformEdgeList(
  vertexCount: number,
  triangles: readonly (readonly [number, number, number])[],
): UniformEdge[] {
  validateSize(vertexCount);

  interface EdgeRecord {
    a: number;
    b: number;
    triangles: number[];
  }

  const records = new Map<number, EdgeRecord>();
  for (let triangleIndex = 0; triangleIndex < triangles.length; triangleIndex += 1) {
    const triangle = triangles[triangleIndex];
    if (triangle === undefined) continue;

    for (let corner = 0; corner < 3; corner += 1) {
      const first = triangle[corner];
      const second = triangle[(corner + 1) % 3];
      if (first === undefined || second === undefined || first === second) continue;

      const a = first < second ? first : second;
      const b = first < second ? second : first;
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || b >= vertexCount) {
        throw new RangeError('Triangle edge references a vertex outside the mesh.');
      }

      const key = a * vertexCount + b;
      const existing = records.get(key);
      if (existing === undefined) {
        records.set(key, { a, b, triangles: [triangleIndex] });
      } else {
        existing.triangles.push(triangleIndex);
      }
    }
  }

  const ordered = [...records.values()].sort((left, right) => left.a - right.a || left.b - right.b);
  return ordered.map((record) => ({
    a: record.a,
    b: record.b,
    weight: 1,
    triangles: record.triangles,
  }));
}

/**
 * Build a CSR matrix from additive entries.
 *
 * Duplicate `(row, column)` entries are summed, columns are sorted numerically,
 * and exact zero entries are omitted. This is the only matrix construction path
 * used by the solvers, so row/column ordering is deterministic.
 */
export function buildSparseMatrix(
  size: number,
  entries: readonly SparseEntry[],
): SparseMatrix {
  validateSize(size);

  const rowMaps: Array<Map<number, number> | undefined> = new Array(size);
  for (const entry of entries) {
    if (!Number.isInteger(entry.row) || !Number.isInteger(entry.column)) {
      throw new RangeError('Sparse entries must use integer row and column indices.');
    }
    if (entry.row < 0 || entry.row >= size || entry.column < 0 || entry.column >= size) {
      throw new RangeError('Sparse entry is outside the matrix bounds.');
    }
    if (entry.value === 0) continue;
    if (!Number.isFinite(entry.value)) {
      throw new RangeError('Sparse matrix entries must be finite.');
    }

    let row = rowMaps[entry.row];
    if (row === undefined) {
      row = new Map<number, number>();
      rowMaps[entry.row] = row;
    }
    row.set(entry.column, (row.get(entry.column) ?? 0) + entry.value);
  }

  const rowOffsets = new Int32Array(size + 1);
  let nonZeroCount = 0;
  for (let row = 0; row < size; row += 1) {
    rowOffsets[row] = nonZeroCount;
    const columns = rowMaps[row];
    if (columns === undefined) continue;
    for (const value of columns.values()) {
      if (value !== 0) nonZeroCount += 1;
    }
  }
  rowOffsets[size] = nonZeroCount;

  const columnIndices = new Int32Array(nonZeroCount);
  const values = new Float64Array(nonZeroCount);
  let offset = 0;
  for (let row = 0; row < size; row += 1) {
    const columns = rowMaps[row];
    if (columns === undefined) continue;

    const sortedColumns = [...columns.keys()].sort((left, right) => left - right);
    for (const column of sortedColumns) {
      const value = columns.get(column);
      if (value === undefined || value === 0) continue;
      columnIndices[offset] = column;
      values[offset] = value;
      offset += 1;
    }
  }

  return { size, rowOffsets, columnIndices, values };
}

/** Multiply a CSR matrix by a vector. */
export function multiplySparseMatrix(
  matrix: SparseMatrix,
  vector: ArrayLike<number>,
): Float64Array {
  if (vector.length !== matrix.size) {
    throw new RangeError('Sparse matrix-vector dimensions do not match.');
  }

  const result = new Float64Array(matrix.size);
  for (let row = 0; row < matrix.size; row += 1) {
    let sum = 0;
    const start = matrix.rowOffsets[row];
    const end = matrix.rowOffsets[row + 1];
    if (start === undefined || end === undefined) continue;
    for (let offset = start; offset < end; offset += 1) {
      const column = matrix.columnIndices[offset];
      const value = matrix.values[offset];
      if (column === undefined || value === undefined) continue;
      sum += value * vector[column]!;
    }
    result[row] = sum;
  }
  return result;
}

function dot(left: ArrayLike<number>, right: ArrayLike<number>): number {
  let sum = 0;
  for (let index = 0; index < left.length; index += 1) {
    sum += left[index]! * right[index]!;
  }
  return sum;
}

/**
 * Solve `A x = b` with unpreconditioned conjugate gradients.
 *
 * `A` must be symmetric positive definite. The relative tolerance is measured
 * against `max(1, ||b||)`, and iteration stops only when that tolerance is met
 * or the fixed iteration cap is reached. The implementation is deterministic
 * for a given matrix, right-hand side, and initial guess.
 */
export function conjugateGradient(
  matrix: SparseMatrix,
  rightHandSide: ArrayLike<number>,
  options: ConjugateGradientOptions = {},
): ConjugateGradientResult {
  if (rightHandSide.length !== matrix.size) {
    throw new RangeError('Conjugate-gradient right-hand side length does not match the matrix.');
  }

  const tolerance = options.tolerance ?? SPARSE_CG_TOLERANCE;
  const maxIterations = options.maxIterations ?? SPARSE_CG_MAX_ITERATIONS;
  if (!Number.isFinite(tolerance) || tolerance <= 0) {
    throw new RangeError('Conjugate-gradient tolerance must be finite and positive.');
  }
  if (!Number.isInteger(maxIterations) || maxIterations < 0) {
    throw new RangeError('Conjugate-gradient maxIterations must be a non-negative integer.');
  }

  const size = matrix.size;
  const x = new Float64Array(size);
  if (options.initial !== undefined) {
    if (options.initial.length !== size) {
      throw new RangeError('Conjugate-gradient initial guess length does not match the matrix.');
    }
    for (let index = 0; index < size; index += 1) {
      const value = options.initial[index]!;
      if (!Number.isFinite(value)) {
        throw new RangeError('Conjugate-gradient initial guess must be finite.');
      }
      x[index] = value;
    }
  }

  const rhs = new Float64Array(size);
  let rhsSquared = 0;
  for (let index = 0; index < size; index += 1) {
    const value = rightHandSide[index]!;
    if (!Number.isFinite(value)) {
      throw new RangeError('Conjugate-gradient right-hand side must be finite.');
    }
    rhs[index] = value;
    rhsSquared += value * value;
  }

  const rhsNorm = Math.sqrt(rhsSquared);
  const threshold = tolerance * Math.max(1, rhsNorm);
  const multiply = (vector: Float64Array): Float64Array =>
    multiplySparseMatrix(matrix, vector);

  const residual = new Float64Array(size);
  const initialProduct = multiply(x);
  for (let index = 0; index < size; index += 1) {
    residual[index] = rhs[index]! - initialProduct[index]!;
  }

  let residualSquared = dot(residual, residual);
  let residualNorm = Math.sqrt(residualSquared);
  if (residualNorm <= threshold) {
    return {
      x,
      iterations: 0,
      residual: residualNorm,
      relativeResidual: residualNorm / Math.max(1, rhsNorm),
      converged: true,
    };
  }

  const direction = new Float64Array(residual);
  let iterations = 0;

  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    const product = multiply(direction);
    const denominator = dot(direction, product);
    if (!Number.isFinite(denominator) || denominator <= 0) {
      return {
        x,
        iterations,
        residual: residualNorm,
        relativeResidual: residualNorm / Math.max(1, rhsNorm),
        converged: false,
      };
    }

    const previousResidualSquared = residualSquared;
    const alpha = previousResidualSquared / denominator;
    for (let index = 0; index < size; index += 1) {
      x[index] = x[index]! + alpha * direction[index]!;
      residual[index] = residual[index]! - alpha * product[index]!;
    }

    residualSquared = dot(residual, residual);
    residualNorm = Math.sqrt(residualSquared);
    iterations = iteration + 1;

    if (residualNorm <= threshold) {
      return {
        x,
        iterations,
        residual: residualNorm,
        relativeResidual: residualNorm / Math.max(1, rhsNorm),
        converged: true,
      };
    }

    const beta = residualSquared / previousResidualSquared;
    for (let index = 0; index < size; index += 1) {
      direction[index] = residual[index]! + beta * direction[index]!;
    }
  }

  return {
    x,
    iterations,
    residual: residualNorm,
    relativeResidual: residualNorm / Math.max(1, rhsNorm),
    converged: false,
  };
}
