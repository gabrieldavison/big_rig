import { describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_MESH_OPTIONS,
  DEFAULT_SOLVER_OPTIONS,
  SOLVER_FALLBACK_WARNING_CODE,
  applyArapFallback,
  arapSolver,
  createSolver,
  meshBounds,
  mlsSolver,
  resolveSolverOptions,
  solveArap,
  solveMls,
  solveWithFallback,
  type MeshData,
  type Pin,
  type Vec2,
} from '../../src/index';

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

function options(patch: Partial<typeof DEFAULT_SOLVER_OPTIONS> = {}) {
  return { ...DEFAULT_SOLVER_OPTIONS, ...patch };
}

function expectSameSolve(actual: ReturnType<typeof solveArap>, expected: ReturnType<typeof solveArap>) {
  expect(Array.from(actual.positions)).toEqual(Array.from(expected.positions));
  expect(actual.iterations).toBe(expected.iterations);
  expect(actual.converged).toBe(expected.converged);
  expect(actual.invertedTriangles).toEqual(expected.invertedTriangles);
  expect(actual.warnings).toEqual(expected.warnings);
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

/** Deliberately swaps two square corners so ARAP must report an inversion. */
const invertedPins = [
  pinAt(square, 'pin-1', 0, { fixed: true }),
  pinAt(square, 'pin-2', 1, { position: { x: 0, y: 1 } }),
  pinAt(square, 'pin-3', 2, { position: { x: 1, y: 0 } }),
  pinAt(square, 'pin-4', 3, { fixed: true }),
];

const invertedInput = {
  restMesh: square,
  pins: invertedPins,
  options: options({ type: 'arap', fallback: 'mls', inversionPolicy: 'fallback' }),
};

describe('v1 default solver', () => {
  it('defaults to ARAP and keeps MLS selectable', () => {
    expect(DEFAULT_SOLVER_OPTIONS.type).toBe('arap');
    expect(DEFAULT_SOLVER_OPTIONS.inversionPolicy).toBe('warn');
    expect(resolveSolverOptions().type).toBe('arap');
    expect(resolveSolverOptions({}).inversionPolicy).toBe('warn');

    const mesh = gridMesh(4, 3);
    const last = mesh.vertices.length - 1;
    const pins = [
      pinAt(mesh, 'pin-1', 0, { fixed: true }),
      pinAt(mesh, 'pin-2', last, { position: { x: 6.5, y: 5.25 } }),
    ];
    const defaultInput = {
      restMesh: mesh,
      pins,
      options: resolveSolverOptions(),
    };
    const defaultResult = solveWithFallback(defaultInput);
    expect(Array.from(defaultResult.positions)).toEqual(
      Array.from(solveArap(defaultInput).positions),
    );
    expect(createSolver('arap', defaultInput.options).type).toBe('arap');

    const mlsInput = {
      restMesh: mesh,
      pins,
      options: resolveSolverOptions({ type: 'mls' }),
    };
    const mlsResult = solveWithFallback(mlsInput);
    expect(Array.from(mlsResult.positions)).toEqual(
      Array.from(solveMls(mlsInput).positions),
    );
    expect(createSolver('mls', mlsInput.options).type).toBe('mls');
  });
});

describe('solver registry selection', () => {
  it('runs the solver type requested at construction', () => {
    const mesh = gridMesh(4, 3);
    const last = mesh.vertices.length - 1;
    const pins = [
      pinAt(mesh, 'pin-1', 0, { fixed: true }),
      pinAt(mesh, 'pin-2', last, { position: { x: 6.5, y: 5.25 } }),
    ];
    const arapInput = {
      restMesh: mesh,
      pins,
      options: options({ type: 'arap' }),
    };
    const mlsInput = {
      restMesh: mesh,
      pins,
      options: options({ type: 'mls' }),
    };

    const arapRegistry = createSolver('arap', arapInput.options);
    const mlsRegistry = createSolver('mls', mlsInput.options);

    expect(arapRegistry.type).toBe('arap');
    expect(mlsRegistry.type).toBe('mls');
    expect(Array.from(arapRegistry.solve(arapInput).positions)).toEqual(
      Array.from(solveArap(arapInput).positions),
    );
    // The registry's type wins over a conflicting input option type.
    expect(Array.from(mlsRegistry.solve(arapInput).positions)).toEqual(
      Array.from(solveMls(mlsInput).positions),
    );
  });

  it('does not fall back when ARAP succeeds', () => {
    const mesh = gridMesh(4, 3);
    const last = mesh.vertices.length - 1;
    const input = {
      restMesh: mesh,
      pins: [
        pinAt(mesh, 'pin-1', 0, { fixed: true }),
        pinAt(mesh, 'pin-2', last, { position: { x: 3.5, y: 2.25 } }),
      ],
      options: options({ type: 'arap', fallback: 'mls' }),
    };

    const result = createSolver('arap', input.options).solveWithFallback(input);
    expect(
      result.warnings.some((warning) => warning.code === SOLVER_FALLBACK_WARNING_CODE),
    ).toBe(false);
    expect(Array.from(result.positions)).toEqual(
      Array.from(solveArap(input).positions),
    );
  });
});

describe('ARAP → MLS fallback', () => {
  it('falls back to MLS on an inverted ARAP result and emits a warning', () => {
    const rawArap = solveArap(invertedInput);
    expect(rawArap.invertedTriangles.length).toBeGreaterThan(0);

    const registry = createSolver('arap', invertedInput.options);
    const result = registry.solveWithFallback(invertedInput);
    const fallbackWarning = result.warnings.find(
      (warning) => warning.code === SOLVER_FALLBACK_WARNING_CODE,
    );

    expect(fallbackWarning).toBeDefined();
    expect(fallbackWarning?.message).toMatch(/MLS/i);
    expect(fallbackWarning?.message).toMatch(/inverted/i);
    expect(result.iterations).toBe(0);
    expect(Array.from(result.positions)).toEqual(
      Array.from(mlsSolver.solve(invertedInput).positions),
    );
  });

  it('keeps the finite inverted ARAP result under the default warn policy', () => {
    const defaultOptions = resolveSolverOptions({ type: 'arap', fallback: 'mls' });
    expect(defaultOptions.inversionPolicy).toBe('warn');
    const input = { ...invertedInput, options: defaultOptions };
    const rawArap = solveArap(input);
    expect(rawArap.invertedTriangles.length).toBeGreaterThan(0);

    const result = createSolver('arap', input.options).solveWithFallback(input);

    expect(
      result.warnings.some((warning) => warning.code === SOLVER_FALLBACK_WARNING_CODE),
    ).toBe(false);
    expect(result.invertedTriangles.length).toBeGreaterThan(0);
    expect(result.warnings.some((warning) => warning.code === 'arap-inverted-triangles')).toBe(
      true,
    );
    expect(Array.from(result.positions)).toEqual(Array.from(rawArap.positions));
  });

  it('falls back on non-finite ARAP even when inversionPolicy is warn', () => {
    const mesh = gridMesh(3, 2);
    const input = {
      restMesh: mesh,
      pins: [pinAt(mesh, 'pin-1', 0, { fixed: true })],
      options: options({ type: 'arap', fallback: 'mls', inversionPolicy: 'warn' }),
    };
    const nonFinite = new Float64Array(mesh.vertices.length * 2);
    nonFinite.fill(Number.NaN);
    const spy = vi.spyOn(arapSolver, 'solve').mockReturnValue({
      positions: nonFinite,
      iterations: 1,
      converged: false,
      invertedTriangles: [],
      warnings: [],
    });

    try {
      const result = createSolver('arap', input.options).solveWithFallback(input);
      const fallbackWarning = result.warnings.find(
        (warning) => warning.code === SOLVER_FALLBACK_WARNING_CODE,
      );

      expect(fallbackWarning).toBeDefined();
      expect(fallbackWarning?.message).toMatch(/non-finite/i);
      expect(Array.from(result.positions)).toEqual(
        Array.from(mlsSolver.solve(input).positions),
      );
    } finally {
      spy.mockRestore();
    }
  });

  it('returns the ARAP result as-is when fallback is none', () => {
    const input = {
      ...invertedInput,
      options: options({ type: 'arap', fallback: 'none' }),
    };
    const result = createSolver('arap', input.options).solveWithFallback(input);

    expect(
      result.warnings.some((warning) => warning.code === SOLVER_FALLBACK_WARNING_CODE),
    ).toBe(false);
    expect(result.invertedTriangles).toContain(0);
    expect(Array.from(result.positions)).toEqual(
      Array.from(solveArap(input).positions),
    );
  });

  it('exposes the same fallback policy through the top-level helper', () => {
    const fallbackResult = solveWithFallback(invertedInput);
    expect(
      fallbackResult.warnings.some(
        (warning) => warning.code === SOLVER_FALLBACK_WARNING_CODE,
      ),
    ).toBe(true);

    const mlsInput = {
      ...invertedInput,
      options: options({ type: 'mls' }),
    };
    const mlsResult = solveWithFallback(mlsInput);
    expect(
      mlsResult.warnings.some(
        (warning) => warning.code === SOLVER_FALLBACK_WARNING_CODE,
      ),
    ).toBe(false);
    expect(Array.from(mlsResult.positions)).toEqual(
      Array.from(solveMls(mlsInput).positions),
    );
  });

  it('matches solveWithFallback in applyArapFallback for every fallback branch', () => {
    const cases = [
      invertedInput,
      { ...invertedInput, options: options({ type: 'arap', fallback: 'mls', inversionPolicy: 'warn' }) },
      { ...invertedInput, options: options({ type: 'arap', fallback: 'none' }) },
    ];

    for (const input of cases) {
      const raw = solveArap(input);
      const oldResult = createSolver('arap', input.options).solveWithFallback(input);
      const extracted = applyArapFallback(
        input,
        raw,
        resolveSolverOptions(input.options),
      );
      expectSameSolve(extracted, oldResult);
    }

    const mesh = gridMesh(3, 2);
    const nonFiniteInput = {
      restMesh: mesh,
      pins: [pinAt(mesh, 'pin-1', 0, { fixed: true })],
      options: options({ type: 'arap', fallback: 'mls', inversionPolicy: 'warn' }),
    };
    const nonFinite = new Float64Array(mesh.vertices.length * 2);
    nonFinite.fill(Number.NaN);
    const fabricated = {
      positions: nonFinite,
      iterations: 1,
      converged: false,
      invertedTriangles: [],
      warnings: [],
    };
    const spy = vi.spyOn(arapSolver, 'solve').mockReturnValue(fabricated);
    try {
      const oldResult = createSolver('arap', nonFiniteInput.options).solveWithFallback(
        nonFiniteInput,
      );
      const extracted = applyArapFallback(
        nonFiniteInput,
        fabricated,
        resolveSolverOptions(nonFiniteInput.options),
      );
      expectSameSolve(extracted, oldResult);
    } finally {
      spy.mockRestore();
    }
  });
});
