/**
 * Small deterministic sparse linear-algebra helpers for the deformation solvers.
 *
 * The mesh solver needs a graph Laplacian and a factor-once direct solve for its
 * constant reduced matrix, so this module intentionally avoids a general sparse
 * dependency. Matrices are stored in compressed sparse row (CSR) form with
 * sorted column indices; every traversal follows row and then column order,
 * making repeated solves identical.
 *
 * {@link factorizeSparseCholesky} reorders with a deterministic reverse
 * Cuthill–McKee permutation and factors a flat band once; per-iteration work is
 * only back-substitution. The band is a bounded O(size × bandwidth) budget: a
 * matrix whose factor would exceed {@link SPARSE_CHOLESKY_MAX_BAND_VALUES}
 * reports a `band-budget-exceeded` failure instead of allocating it, and a
 * non-positive or non-finite pivot reports `not-positive-definite`. The caller
 * turns that typed failure into an actionable solver error; there is no
 * iterative fallback. Edge weights are uniform (`1` per unique mesh edge),
 * matching the plan's stability/determinism default. Nothing here falls back to
 * a dense O(n²) representation: storage and matrix-vector products are
 * O(vertices + edges), and the band factor is O(size × bandwidth).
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

/**
 * Maximum number of `Float64` values the banded Cholesky factor may allocate.
 *
 * The band is `size × (bandwidth + 1)`, which is small for mesh-like orderings
 * but can grow toward `size²` for a pathological ordering. `4_194_304` values
 * is a ~32 MB ceiling; when a factor would exceed it, {@link
 * factorizeSparseCholesky} reports `band-budget-exceeded` instead of risking a
 * multi-hundred-MB allocation on the main thread.
 */
export const SPARSE_CHOLESKY_MAX_BAND_VALUES = 4_194_304;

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

/**
 * Deterministic reverse Cuthill–McKee ordering for a symmetric sparse matrix.
 *
 * The ordering is a bandwidth-reducing permutation: `order.permutation[new]`
 * is the original row/column index placed at `new`, and `order.inverse[old]` is
 * its position in the new ordering. Every choice has a fixed tie-break — the
 * next BFS start is the unvisited node with the smallest degree, then the
 * smallest index; neighbours are queued by degree, then index — so repeated
 * runs (and runs on different platforms) produce identical arrays. There is no
 * hashing or `Map` iteration in the traversal.
 */
export interface SparseOrdering {
  /** `permutation[newIndex] = oldIndex`. */
  readonly permutation: Int32Array;
  /** `inverse[oldIndex] = newIndex`. */
  readonly inverse: Int32Array;
  /** Maximum `|inverse[row] - inverse[column]|` over the matrix graph. */
  readonly bandwidth: number;
}

/**
 * Sparse Cholesky factorization of a banded, reordered SPD matrix.
 *
 * The factor stores the lower-triangular Cholesky factor in a flat row-major
 * band (`bandwidth + 1` values per row) and keeps the ordering so `solve` can
 * permute the right-hand side, run a forward/back substitution, and scatter the
 * result back. `solve` reuses internal workspace, so supplying `out` avoids any
 * per-call allocation. A factor is not safe for re-entrant/concurrent use.
 */
export interface SparseCholeskyFactorization {
  readonly size: number;
  /** Bandwidth after reverse Cuthill–McKee reordering. */
  readonly bandwidth: number;
  /** Number of non-zero values in the stored Cholesky factor. */
  readonly factorNonZeros: number;
  readonly ordering: SparseOrdering;
  /**
   * Solve `A x = b` by back-substitution. `out` may alias `rightHandSide`;
   * the right-hand side is copied into internal workspace before the result is
   * written, so no stale values are read.
   */
  solve(rightHandSide: ArrayLike<number>, out?: Float64Array): Float64Array;
}

function rowDegree(matrix: SparseMatrix, row: number): number {
  const start = matrix.rowOffsets[row]!;
  const end = matrix.rowOffsets[row + 1]!;
  return end - start;
}

/**
 * Compute the deterministic reverse Cuthill–McKee ordering described by
 * {@link SparseOrdering}. Isolated vertices are appended in index order when
 * their component is selected, so disconnected systems stay deterministic too.
 */
export function reverseCuthillMcKeeOrdering(matrix: SparseMatrix): SparseOrdering {
  const size = matrix.size;
  const degrees = new Int32Array(size);
  for (let row = 0; row < size; row += 1) {
    degrees[row] = rowDegree(matrix, row);
  }

  const visited = new Uint8Array(size);
  const bfsOrder: number[] = [];

  while (bfsOrder.length < size) {
    // Stable tie-break: lowest degree, then lowest original index.
    let start = -1;
    for (let node = 0; node < size; node += 1) {
      if (visited[node] === 1) continue;
      if (
        start < 0 ||
        degrees[node]! < degrees[start]! ||
        (degrees[node] === degrees[start] && node < start)
      ) {
        start = node;
      }
    }
    if (start < 0) break;

    visited[start] = 1;
    const queue: number[] = [start];
    for (let head = 0; head < queue.length; head += 1) {
      const node = queue[head]!;
      const neighbours: number[] = [];
      const startOffset = matrix.rowOffsets[node]!;
      const endOffset = matrix.rowOffsets[node + 1]!;
      for (let offset = startOffset; offset < endOffset; offset += 1) {
        const neighbour = matrix.columnIndices[offset]!;
        if (neighbour === node || visited[neighbour] === 1) continue;
        neighbours.push(neighbour);
      }
      neighbours.sort(
        (left, right) =>
          degrees[left]! - degrees[right]! || left - right,
      );
      for (const neighbour of neighbours) {
        if (visited[neighbour] === 1) continue;
        visited[neighbour] = 1;
        queue.push(neighbour);
      }
    }
    // A plain loop avoids the `RangeError` that spreading a very large queue
    // (roughly >100k arguments) would throw for one big connected component.
    for (const node of queue) bfsOrder.push(node);
  }

  const permutation = new Int32Array(size);
  for (let index = 0; index < size; index += 1) {
    permutation[index] = bfsOrder[size - 1 - index]!;
  }
  const inverse = new Int32Array(size);
  for (let index = 0; index < size; index += 1) {
    inverse[permutation[index]!] = index;
  }

  let bandwidth = 0;
  for (let row = 0; row < size; row += 1) {
    const rowIndex = inverse[row]!;
    const start = matrix.rowOffsets[row]!;
    const end = matrix.rowOffsets[row + 1]!;
    for (let offset = start; offset < end; offset += 1) {
      const column = matrix.columnIndices[offset]!;
      const difference = Math.abs(rowIndex - inverse[column]!);
      if (difference > bandwidth) bandwidth = difference;
    }
  }

  return { permutation, inverse, bandwidth };
}

/** Why a banded Cholesky factorization could not be produced. */
export type SparseCholeskyFailureReason =
  | 'band-budget-exceeded'
  | 'not-positive-definite';

/** Discriminated outcome of {@link factorizeSparseCholesky}. */
export type SparseCholeskyResult =
  | { readonly ok: true; readonly factor: SparseCholeskyFactorization }
  | { readonly ok: false; readonly reason: SparseCholeskyFailureReason };

/**
 * Factor a symmetric positive-definite sparse matrix once for repeated solves.
 *
 * The matrix is reordered with {@link reverseCuthillMcKeeOrdering} and the
 * lower triangle is copied into a flat band before an in-place Cholesky
 * factorization. A failure is reported as a discriminated result so the caller
 * can raise the matching actionable error: `band-budget-exceeded` when the band
 * would exceed {@link SPARSE_CHOLESKY_MAX_BAND_VALUES}, `not-positive-definite`
 * when any pivot is non-positive or non-finite. The matrix is not modified. All
 * traversal and arithmetic order is fixed by the ordering arrays, so the factor
 * is deterministic for identical input.
 */
export function factorizeSparseCholesky(matrix: SparseMatrix): SparseCholeskyResult {
  const size = matrix.size;
  const ordering = reverseCuthillMcKeeOrdering(matrix);
  const bandwidth = ordering.bandwidth;
  const width = bandwidth + 1;

  // Refuse to allocate a band that could exhaust the tab; the caller reports
  // the documented memory limit instead of risking O(size x bandwidth) storage.
  // Dividing rather than multiplying keeps the test safe for size values whose
  // product would lose precision.
  if (size > 0 && width > SPARSE_CHOLESKY_MAX_BAND_VALUES / size) {
    return { ok: false, reason: 'band-budget-exceeded' };
  }

  const band = new Float64Array(size * width);

  // Copy the lower triangle of the permuted matrix into band storage. Both
  // halves of a symmetric matrix map to the same slot; the value is identical,
  // so assignment (not accumulation) preserves the diagonal exactly once.
  for (let row = 0; row < size; row += 1) {
    const rowIndex = ordering.inverse[row]!;
    const start = matrix.rowOffsets[row]!;
    const end = matrix.rowOffsets[row + 1]!;
    for (let offset = start; offset < end; offset += 1) {
      const column = matrix.columnIndices[offset]!;
      const columnIndex = ordering.inverse[column]!;
      if (columnIndex > rowIndex) continue;
      const distance = rowIndex - columnIndex;
      if (distance > bandwidth) continue;
      band[rowIndex * width + distance] = matrix.values[offset]!;
    }
  }

  for (let row = 0; row < size; row += 1) {
    const rowBase = row * width;
    const startColumn = Math.max(0, row - bandwidth);
    for (let column = startColumn; column <= row; column += 1) {
      const columnBase = column * width;
      let sum = band[rowBase + (row - column)]!;
      const startInner = Math.max(startColumn, column - bandwidth);
      for (let inner = startInner; inner < column; inner += 1) {
        sum -= band[rowBase + (row - inner)]! * band[columnBase + (column - inner)]!;
      }

      if (column === row) {
        if (!Number.isFinite(sum) || sum <= 0) {
          return { ok: false, reason: 'not-positive-definite' };
        }
        const diagonal = Math.sqrt(sum);
        if (!Number.isFinite(diagonal) || diagonal === 0) {
          return { ok: false, reason: 'not-positive-definite' };
        }
        band[rowBase] = diagonal;
      } else {
        const diagonal = band[columnBase]!;
        if (!Number.isFinite(diagonal) || diagonal === 0) {
          return { ok: false, reason: 'not-positive-definite' };
        }
        const value = sum / diagonal;
        if (!Number.isFinite(value)) {
          return { ok: false, reason: 'not-positive-definite' };
        }
        band[rowBase + (row - column)] = value;
      }
    }
  }

  let factorNonZeros = 0;
  for (let index = 0; index < band.length; index += 1) {
    if (band[index] !== 0) factorNonZeros += 1;
  }

  const permutation = ordering.permutation;
  const permutedRhs = new Float64Array(size);
  const permutedSolution = new Float64Array(size);

  const solve = (rightHandSide: ArrayLike<number>, out?: Float64Array): Float64Array => {
    if (rightHandSide.length !== size) {
      throw new RangeError('Sparse Cholesky right-hand side length does not match the matrix.');
    }
    for (let index = 0; index < size; index += 1) {
      if (!Number.isFinite(rightHandSide[index]!)) {
        throw new RangeError('Sparse Cholesky right-hand side must be finite.');
      }
    }
    const target = out ?? new Float64Array(size);
    if (target.length !== size) {
      throw new RangeError('Sparse Cholesky output length does not match the matrix.');
    }

    // Forward substitution: L z = P b.
    for (let row = 0; row < size; row += 1) {
      const rowBase = row * width;
      let sum = rightHandSide[permutation[row]!]!;
      const startColumn = Math.max(0, row - bandwidth);
      for (let column = startColumn; column < row; column += 1) {
        sum -= band[rowBase + (row - column)]! * permutedRhs[column]!;
      }
      permutedRhs[row] = sum / band[rowBase]!;
    }

    // Back substitution: Lᵀ y = z.
    for (let row = size - 1; row >= 0; row -= 1) {
      let sum = permutedRhs[row]!;
      const endRow = Math.min(size - 1, row + bandwidth);
      for (let other = row + 1; other <= endRow; other += 1) {
        sum -= band[other * width + (other - row)]! * permutedSolution[other]!;
      }
      permutedSolution[row] = sum / band[row * width]!;
    }

    for (let row = 0; row < size; row += 1) {
      target[permutation[row]!] = permutedSolution[row]!;
    }
    return target;
  };

  return {
    ok: true,
    factor: {
      size,
      bandwidth,
      factorNonZeros,
      ordering,
      solve,
    },
  };
}
