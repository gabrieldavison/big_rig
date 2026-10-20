import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MESH_OPTIONS,
  PREVIEW_COORDINATE_PRECISION,
  PREVIEW_CURVE_TOLERANCE,
  PREVIEW_FLATTEN_TOLERANCE,
  applyToPoint,
  computeDeformedPathData,
  computePreviewPathData,
  createDeformationField,
  invert,
  meshBounds,
  parsePathData,
  parseSvg,
  RECONSTRUCT_DEFAULT_CURVE_TOLERANCE,
  RECONSTRUCT_DEFAULT_PRECISION,
  type AffineMatrix,
  type MeshData,
  type PathElementRecord,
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

function endpoints(d: string): Vec2[] {
  const parsed = parsePathData(d);
  const points: Vec2[] = [];
  for (const subpath of parsed.subpaths) {
    points.push(subpath.move.to);
    for (const segment of subpath.segments) points.push(segment.to);
  }
  return points;
}

describe('computePreviewPathData is the shared reconstruction', () => {
  it('returns the original d byte-for-byte for an identity field', () => {
    const original = 'M 0,0 L10,0 L10 10 Z M2 2 L5 2';
    const record = recordFrom(original);
    const mesh = squareMesh();
    const field = createDeformationField(mesh, positions(mesh));

    expect(field.isIdentity).toBe(true);
    expect(computePreviewPathData(record, field)).toBe(original);
    expect(record.originalPathData).toBe(original);
  });

  it('is exact even when options would otherwise round coordinates', () => {
    const record = recordFrom('M0.123456 0.654321L9.999999 10.000001Z');
    const mesh = squareMesh();
    const field = createDeformationField(mesh, positions(mesh));

    expect(computePreviewPathData(record, field, { precision: 0 })).toBe(
      record.originalPathData,
    );
  });

  it('calls the same function as final/export reconstruction', () => {
    const record = recordFrom(
      'M0 0 C2 1 7 1 9 5 C10 8 8 10 4 9 L1 6 Z M2 2 L5 2 L5 5 Z',
      'translate(3 4) scale(0.75) rotate(12)',
    );
    const mesh = squareMesh();
    const field = createDeformationField(mesh, positions(mesh, 1.5, -2.25));
    const options = { curveTolerance: 0.005, precision: 4 };

    expect(computePreviewPathData(record, field, options)).toBe(
      computeDeformedPathData(record, field, options),
    );
  });

  it('maps local → root → posed root → local at subpath endpoints', () => {
    // Keep the whole path inside the synthetic mesh so the translation field is
    // exactly affine and no extra subdivision is required.
    const record = recordFrom(
      'M0 0 C1 2 3 2 4 1 L1 3 Z M2 1 L3 2 L3 4 Z',
      'translate(1 1) scale(0.5) rotate(5)',
    );
    const mesh = squareMesh();
    const field = createDeformationField(mesh, positions(mesh, 1.5, -2.25));
    const inverseCtm = invert(record.ctm);

    const preview = computePreviewPathData(record, field, { precision: 6 });
    const actual = endpoints(preview);

    const expected: Vec2[] = [];
    for (const subpath of record.path.subpaths) {
      const map = (point: Vec2): Vec2 => {
        const pointRoot = applyToPoint(record.ctm, point);
        return applyToPoint(inverseCtm, field.transformPoint(pointRoot.x, pointRoot.y));
      };
      expected.push(map(subpath.move.to));
      for (const segment of subpath.segments) expected.push(map(segment.to));
      const last = subpath.segments[subpath.segments.length - 1];
      if (
        subpath.closed &&
        last !== undefined &&
        (last.to.x !== subpath.move.to.x || last.to.y !== subpath.move.to.y)
      ) {
        expected.push(map(subpath.move.to));
      }
    }

    expect(actual).toHaveLength(expected.length);
    let worst = 0;
    for (let index = 0; index < expected.length; index += 1) {
      worst = Math.max(worst, Math.hypot(
        actual[index]!.x - expected[index]!.x,
        actual[index]!.y - expected[index]!.y,
      ));
    }
    expect(worst).toBeLessThan(10 ** -6);
  });

  it('keeps subpath boundaries and open/closed state', () => {
    const record = recordFrom('M0 0 L4 0 L4 4 Z M6 1 L9 1 L9 3');
    const mesh = squareMesh();
    const field = createDeformationField(mesh, positions(mesh, 0.25, 0.5));

    const parsedPreview = parsePathData(computePreviewPathData(record, field));
    expect(parsedPreview.subpaths).toHaveLength(record.path.subpaths.length);
    expect(parsedPreview.subpaths.map((subpath) => subpath.closed)).toEqual([true, false]);
    expect(parsedPreview.subpaths[0]?.move.to).not.toEqual(record.path.subpaths[0]?.move.to);
    expect(record.fillRule).toBe('evenodd');
  });

  it('honours coordinate precision options', () => {
    const record = recordFrom('M0 0 C0 10 10 10 10 0 L0 0 Z');
    const mesh = squareMesh();
    const field = createDeformationField(mesh, positions(mesh, 2.25, 1.75));

    const coarse = endpoints(
      computePreviewPathData(record, field, { precision: 0 }),
    );
    for (const point of coarse) {
      expect(Number.isInteger(point.x)).toBe(true);
      expect(Number.isInteger(point.y)).toBe(true);
    }
  });
});

describe('computePreviewPathData validation', () => {
  it('rejects invalid reconstruction options', () => {
    const record = recordFrom('M0 0 L10 10');
    const mesh = squareMesh();
    const field = createDeformationField(mesh, positions(mesh, 1, 1));

    expect(() => computePreviewPathData(record, field, { curveTolerance: 0 })).toThrow(
      RangeError,
    );
    expect(() => computePreviewPathData(record, field, { precision: -1 })).toThrow(RangeError);
    expect(() => computePreviewPathData(record, field, { precision: 1.5 })).toThrow(RangeError);
  });

  it('reports a singular record CTM instead of emitting nonsense', () => {
    const record = recordFrom('M0 0 L10 10');
    const singular: AffineMatrix = { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0 };
    const mesh = squareMesh();
    const field = createDeformationField(mesh, positions(mesh, 1, 1));

    expect(() => computePreviewPathData({ ...record, ctm: singular }, field)).toThrow(
      /singular/i,
    );
  });

  it('uses documented defaults and keeps deprecated aliases aligned', () => {
    expect(PREVIEW_CURVE_TOLERANCE).toBe(RECONSTRUCT_DEFAULT_CURVE_TOLERANCE);
    expect(PREVIEW_FLATTEN_TOLERANCE).toBe(RECONSTRUCT_DEFAULT_CURVE_TOLERANCE);
    expect(PREVIEW_COORDINATE_PRECISION).toBe(RECONSTRUCT_DEFAULT_PRECISION);
    expect(PREVIEW_CURVE_TOLERANCE).toBeGreaterThan(0);
    expect(Number.isInteger(PREVIEW_COORDINATE_PRECISION)).toBe(true);
  });
});
