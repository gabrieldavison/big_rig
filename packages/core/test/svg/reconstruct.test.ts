/// <reference types="node" />

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MESH_OPTIONS,
  computeDeformedPathData,
  computePreviewPathData,
  createDeformationField,
  createSessionFromParsed,
  evaluateCubic,
  evaluateQuadratic,
  meshBounds,
  parsePathData,
  parseSvg,
  reconstructSubPath,
  RECONSTRUCT_DEFAULT_CURVE_TOLERANCE,
  RECONSTRUCT_DEFAULT_MAX_SUBDIVISION_DEPTH,
  RECONSTRUCT_DEFAULT_PRECISION,
  formatCoordinate,
  type CubicBezier,
  type DeformationField,
  type MeshData,
  type PathElementRecord,
  type SubPath,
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

/** Unit square from (0,0) to (10,10) split on the 0–2 diagonal. */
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

function positions(mesh: MeshData, dx = 0, dy = 0): Float64Array {
  const values = new Float64Array(mesh.vertices.length * 2);
  mesh.vertices.forEach((vertex, index) => {
    values[index * 2] = vertex.x + dx;
    values[index * 2 + 1] = vertex.y + dy;
  });
  return values;
}

function recordFrom(d: string, transform?: string): PathElementRecord {
  const transformAttribute = transform === undefined ? '' : ` transform="${transform}"`;
  const parsed = parseSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">` +
      `<path fill-rule="evenodd"${transformAttribute} d="${d}"/></svg>`,
  );
  const record = parsed.paths[0];
  if (record === undefined) throw new Error('Test SVG did not produce a path record.');
  return record;
}

/**
 * Strongly nonlinear fake field used to exercise reconstruction independently
 * of the solver. It is not a valid mesh interpolation, but it is deterministic
 * and satisfies the public field contract.
 */
function nonlinearField(): DeformationField {
  const mesh = squareMesh();
  const solved = positions(mesh);
  return {
    restMesh: mesh,
    positions: solved,
    isIdentity: false,
    transformPoint(x: number, y: number): Vec2 {
      return {
        x: x + 0.9 * Math.sin(y * 0.6) + 0.2 * y,
        y: y + 0.7 * Math.sin(x * 0.5) - 0.1 * x,
      };
    },
    transformPoints(points: Float64Array): Float64Array {
      const result = new Float64Array(points.length);
      for (let index = 0; index < points.length; index += 2) {
        const mapped = this.transformPoint(points[index]!, points[index + 1]!);
        result[index] = mapped.x;
        result[index + 1] = mapped.y;
      }
      return result;
    },
    inverseTransformPoint(): Vec2 | null {
      return null;
    },
  };
}

interface CurveSample {
  point: Vec2;
  curve: CubicBezier | null;
  from: Vec2;
  to: Vec2;
}

function sampleSubPath(subpath: SubPath, perCurve: number): CurveSample[] {
  const samples: CurveSample[] = [];
  let current = subpath.move.to;
  samples.push({ point: current, curve: null, from: current, to: current });

  for (const segment of subpath.segments) {
    if (segment.type === 'L') {
      samples.push({ point: segment.to, curve: null, from: current, to: segment.to });
    } else if (segment.type === 'C') {
      const curve: CubicBezier = {
        p0: current,
        p1: segment.control1,
        p2: segment.control2,
        p3: segment.to,
      };
      for (let index = 0; index <= perCurve; index += 1) {
        samples.push({
          point: evaluateCubic(curve, index / perCurve),
          curve,
          from: current,
          to: segment.to,
        });
      }
    } else {
      const curve = { p0: current, p1: segment.control, p2: segment.to };
      for (let index = 0; index <= perCurve; index += 1) {
        samples.push({
          point: evaluateQuadratic(curve, index / perCurve),
          curve: null,
          from: current,
          to: segment.to,
        });
      }
    }
    current = segment.to;
  }

  if (subpath.closed) {
    samples.push({
      point: subpath.move.to,
      curve: null,
      from: current,
      to: subpath.move.to,
    });
  }
  return samples;
}

function samplePathData(d: string, perCurve = 48): Vec2[] {
  const path = parsePathData(d);
  return path.subpaths.flatMap((subpath) =>
    sampleSubPath(subpath, perCurve).map((sample) => sample.point),
  );
}

function nearestDistance(point: Vec2, samples: readonly Vec2[]): number {
  let best = Infinity;
  for (const sample of samples) {
    best = Math.min(best, Math.hypot(point.x - sample.x, point.y - sample.y));
  }
  return best;
}

function readFixture(): string {
  return readFileSync(
    new URL('../../../../fixtures/ink-gesture.svg', import.meta.url),
    'utf8',
  );
}

/** The reproducible M2/M3 review pose, using the default ARAP solver. */
function fixtureField(): DeformationField {
  const session = createSessionFromParsed(parseSvg(readFixture()));
  session.addPin({ x: 38.359, y: 36.482, name: 'Torso', fixed: true });
  const right = session.addPin({ x: 62.333, y: 4.333, name: 'Right Hand' });
  const left = session.addPin({ x: 30.391, y: 55.758, name: 'Left Leg' });
  session.setPinPosition(right.id, 57.333, 7.833);
  session.setPinPosition(left.id, 27.891, 60.758);
  const field = session.solve();
  if (field.isIdentity) throw new Error('Fixture review pose unexpectedly produced identity.');
  return field;
}

function countParsedSegments(d: string): number {
  return parsePathData(d).subpaths.reduce(
    (count, subpath) => count + subpath.segments.length,
    0,
  );
}

function countSourceSegments(record: PathElementRecord): number {
  return record.path.subpaths.reduce((count, subpath) => {
    let extra = 0;
    if (subpath.closed) {
      const last = subpath.segments[subpath.segments.length - 1];
      const end = last === undefined ? subpath.move.to : last.to;
      if (
        end.x !== subpath.move.to.x ||
        end.y !== subpath.move.to.y
      ) {
        extra = 1;
      }
    }
    return count + subpath.segments.length + extra;
  }, 0);
}

describe('reconstructSubPath and computeDeformedPathData', () => {
  it('returns the original d byte-for-byte for an identity field', () => {
    const original = 'M 0,0 L10,0 L10 10 Z M2 2 L5 2';
    const record = recordFrom(original);
    const mesh = squareMesh();
    const field = createDeformationField(mesh, positions(mesh));

    expect(field.isIdentity).toBe(true);
    expect(computeDeformedPathData(record, field)).toBe(original);
    // Identity wins before option validation, exactly like reset must.
    expect(computeDeformedPathData(record, field, { precision: -1 })).toBe(original);
  });

  it('translates geometry under a pure translation and keeps subpaths/Z', () => {
    const record = recordFrom('M0 0 L4 0 L4 4 Z M6 1 L9 1 L9 3');
    const mesh = squareMesh();
    const field = createDeformationField(mesh, positions(mesh, 4, -3));
    const output = computeDeformedPathData(record, field);
    const parsed = parsePathData(output);

    expect(parsed.subpaths).toHaveLength(record.path.subpaths.length);
    expect(parsed.subpaths.map((subpath) => subpath.closed)).toEqual([true, false]);

    const first = record.path.subpaths[0]!;
    expect(parsed.subpaths[0]!.move.to.x).toBeCloseTo(first.move.to.x + 4, 5);
    expect(parsed.subpaths[0]!.move.to.y).toBeCloseTo(first.move.to.y - 3, 5);
    expect(parsed.subpaths[0]!.segments[1]!.to.x).toBeCloseTo(4 + 4, 5);
    expect(parsed.subpaths[0]!.segments[1]!.to.y).toBeCloseTo(4 - 3, 5);
    // The explicit close segment ends at the translated subpath start.
    expect(parsed.subpaths[0]!.segments.at(-1)!.to.x).toBeCloseTo(0 + 4, 5);
    expect(parsed.subpaths[0]!.segments.at(-1)!.to.y).toBeCloseTo(0 - 3, 5);
  });

  it('stays within tolerance of deformed source samples under a strong field', () => {
    const field = nonlinearField();
    const subpath = parsePathData('M0 0 C2 12 8 -8 10 4').subpaths[0]!;
    const tolerance = 0.02;
    const output = reconstructSubPath(subpath, field, {
      curveTolerance: tolerance,
      precision: 6,
    });
    const actual = samplePathData(output, 96);
    const source = sampleSubPath(subpath, 64);
    let worst = 0;

    for (const sample of source) {
      const expected = field.transformPoint(sample.point.x, sample.point.y);
      worst = Math.max(worst, nearestDistance(expected, actual));
    }

    // The contract checks t=0.25/0.5/0.75; dense sampling is slightly looser.
    expect(worst).toBeLessThanOrEqual(tolerance * 1.5);
  });

  it('parses and emits finite absolute M/L/C/Q/Z on the whole fixture', () => {
    const fixture = parseSvg(readFixture());
    const field = fixtureField();
    let subpathCount = 0;

    for (const record of fixture.paths) {
      const d = computeDeformedPathData(record, field);
      expect(d).not.toMatch(/NaN|Infinity/);
      const parsed = parsePathData(d);
      subpathCount += parsed.subpaths.length;
      for (const subpath of parsed.subpaths) {
        expect(subpath.move.type).toBe('M');
        for (const segment of subpath.segments) {
          expect(['L', 'C', 'Q']).toContain(segment.type);
        }
      }
    }

    expect(fixture.paths).toHaveLength(8);
    expect(subpathCount).toBe(112);
  });

  it('respects maxSubdivisionDepth and terminates on a hostile tolerance', () => {
    const field = nonlinearField();
    const subpath = parsePathData('M0 0 C0 20 10 -20 10 0').subpaths[0]!;

    const depthZero = parsePathData(
      reconstructSubPath(subpath, field, {
        curveTolerance: 1e-12,
        maxSubdivisionDepth: 0,
      }),
    );
    expect(countParsedSegments('M0 0 C0 20 10 -20 10 0')).toBe(1);
    expect(
      depthZero.subpaths.reduce((count, candidate) => count + candidate.segments.length, 0),
    ).toBe(1);

    const started = Date.now();
    const depthTwo = reconstructSubPath(subpath, field, {
      curveTolerance: 1e-12,
      maxSubdivisionDepth: 2,
    });
    const segments = parsePathData(depthTwo).subpaths.reduce(
      (count, candidate) => count + candidate.segments.length,
      0,
    );

    expect(segments).toBeLessThanOrEqual(2 ** 2);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('preview and final reconstruction call the same implementation', () => {
    const record = recordFrom('M0 0 C2 1 7 1 9 5 L1 6 Z');
    const field = nonlinearField();
    const options = { curveTolerance: 0.005, precision: 4, maxSubdivisionDepth: 6 };

    expect(computePreviewPathData(record, field, options)).toBe(
      computeDeformedPathData(record, field, options),
    );
  });

  it('measures segment growth and curve error for the representative pose', () => {
    const fixture = parseSvg(readFixture());
    const field = fixtureField();
    const source = fixture.paths.reduce(
      (count, record) => count + countSourceSegments(record),
      0,
    );
    let reconstructed = 0;
    let dragReconstructed = 0;
    let worstError = 0;

    for (const record of fixture.paths) {
      const d = computeDeformedPathData(record, field);
      const dragD = computeDeformedPathData(record, field, { curveTolerance: 0.05 });
      reconstructed += countParsedSegments(d);
      dragReconstructed += countParsedSegments(dragD);

      const actual = samplePathData(d, 12);
      for (const subpath of record.path.subpaths) {
        for (const sample of sampleSubPath(subpath, 4)) {
          const expected = field.transformPoint(sample.point.x, sample.point.y);
          worstError = Math.max(worstError, nearestDistance(expected, actual));
        }
      }
    }

    const growth = reconstructed / source;
    const dragGrowth = dragReconstructed / source;

    // eslint-disable-next-line no-console
    console.log(
      `[task-15] fixture segments: ${source} → ${reconstructed} (${growth.toFixed(2)}×)` +
        `; drag tolerance 0.05: ${dragReconstructed} (${dragGrowth.toFixed(2)}×, ` +
        `${(((dragReconstructed - reconstructed) / reconstructed) * 100).toFixed(1)}% fewer)` +
        `; dense source-sample error ≤ ${worstError.toFixed(4)} root units`,
    );
    expect(growth).toBeGreaterThan(0);
    expect(growth).toBeLessThan(12);
    expect(worstError).toBeLessThanOrEqual(0.01 * 1.5 + 1e-9);
  });

  it('exposes documented defaults', () => {
    expect(RECONSTRUCT_DEFAULT_PRECISION).toBe(3);
    expect(RECONSTRUCT_DEFAULT_CURVE_TOLERANCE).toBe(0.01);
    expect(RECONSTRUCT_DEFAULT_MAX_SUBDIVISION_DEPTH).toBe(8);
  });
});


describe('formatCoordinate fast path parity', () => {
  /** The pre-optimization implementation, kept as the exact oracle. */
  function referenceFormatCoordinate(value: number, precision: number): string {
    const rounded = Number(value.toFixed(precision));
    return Object.is(rounded, -0) ? '0' : String(rounded);
  }

  function nextUp(value: number): number {
    if (!Number.isFinite(value)) return value;
    if (value === 0) return Number.MIN_VALUE;
    const buffer = new ArrayBuffer(8);
    const view = new DataView(buffer);
    view.setFloat64(0, value, false);
    const bits = view.getBigUint64(0, false);
    view.setBigUint64(0, value > 0 ? bits + 1n : bits - 1n, false);
    return view.getFloat64(0, false);
  }

  function nextDown(value: number): number {
    return -nextUp(-value);
  }

  function deterministicValues(): number[] {
    const values: number[] = [
      0,
      -0,
      0.5,
      -0.5,
      2.5,
      -2.5,
      1.5,
      -1.5,
      1.0005,
      0.0005,
      66.5005,
      999.9995,
      1e-7,
      -1e-7,
      1e-9,
      -1e-9,
      1e21,
      -1e21,
      0.1 + 0.2,
      1 / 3,
      Math.PI,
      Number.MIN_VALUE,
      -Number.MIN_VALUE,
      Number.MAX_VALUE,
      -Number.MAX_VALUE,
      1e15,
      -1e15,
      1e15 - 1,
    ];

    // Values across several orders of magnitude, both signs.
    for (let exponent = -9; exponent <= 9; exponent += 1) {
      const scale = 10 ** exponent;
      for (let mantissa = 1; mantissa <= 99; mantissa += 3) {
        const value = mantissa * scale;
        values.push(value, -value, value / 7, -value / 7);
      }
    }

    // Integers and exact decimal fractions.
    for (let integer = -200; integer <= 200; integer += 1) {
      values.push(integer, integer + 0.25, integer + 0.75);
    }

    // Exact-looking p-decimal ties plus one ULP on either side.
    for (let precision = 0; precision <= 12; precision += 1) {
      const scale = 10 ** precision;
      for (let numerator = -40; numerator <= 40; numerator += 1) {
        const tie = (numerator + 0.5) / scale;
        values.push(tie, nextUp(tie), nextDown(tie), -tie, nextUp(-tie), nextDown(-tie));
      }
    }

    // Values on both sides of the boundary that rounds to the next integer.
    for (let precision = 0; precision <= 12; precision += 1) {
      const scale = 10 ** precision;
      for (let integer = -20; integer <= 20; integer += 1) {
        const edge = integer + 1 - 0.5 / scale;
        for (const offset of [-1, -0.6, -0.4, 0, 0.4, 0.6, 1]) {
          const value = edge + offset / scale;
          values.push(value, -value, nextUp(value), nextDown(value));
        }
      }
    }

    // Coordinates from real reconstructed fixture path data. Parse the
    // high-precision output so the sample contains the actual rounded values
    // the formatter would emit at precision 12.
    const fixture = parseSvg(readFixture());
    const field = fixtureField();
    for (const record of fixture.paths) {
      const d = computeDeformedPathData(record, field, { precision: 12 });
      for (const match of d.matchAll(/-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/gi)) {
        values.push(Number(match[0]));
      }
      for (const subpath of record.path.subpaths) {
        const points = [subpath.move.to];
        for (const segment of subpath.segments) {
          if (segment.type === 'C') points.push(segment.control1, segment.control2);
          if (segment.type === 'Q') points.push(segment.control);
          points.push(segment.to);
        }
        for (const point of points) {
          const posed = field.transformPoint(point.x, point.y);
          values.push(posed.x, posed.y, -posed.x, -posed.y);
        }
      }
    }

    return values;
  }

  it('matches the toFixed/Number/String reference for every supported precision', () => {
    const values = deterministicValues();
    let checked = 0;

    for (let precision = 0; precision <= 12; precision += 1) {
      for (const value of values) {
        const expected = referenceFormatCoordinate(value, precision);
        const actual = formatCoordinate(value, precision);
        if (actual !== expected) {
          throw new Error(
            `formatCoordinate(${String(value)}, ${precision}) was ${actual}, expected ${expected}`,
          );
        }
        checked += 1;
      }
    }

    // Keep the differential sample large enough to make accidental coverage
    // regressions visible while staying deterministic and fast in CI.
    expect(checked).toBeGreaterThan(150_000);
  });
});
