/**
 * Influence-radius option and resolution (feature 004 task 02).
 *
 * ARAP consumes the resolved radius for its region and falloff band; MLS stays
 * the global solver and ignores it (deviation D8). These tests cover option
 * validation, mesh-dependent `'auto'` resolution, and the falloff-band helper.
 *
 * The `'auto'` cases use synthetic meshes that record the real fixture generator
 * densities (outer cage 3.0, ink cage 1.0), because the resolver reads nothing
 * but `MeshData.generator.options.targetEdgeLength`.
 */

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_INFLUENCE_RADIUS,
  DEFAULT_MESH_OPTIONS,
  DEFAULT_SOLVER_OPTIONS,
  INFLUENCE_FALLOFF_BAND_RATIO,
  INFLUENCE_RADIUS_EDGE_MULTIPLIER,
  influenceBandInnerRadius,
  meshBounds,
  resolveInfluenceRadius,
  resolveSolverOptions,
  type MeshData,
  type SolverOptions,
  type Vec2,
} from '../../src/index';

/** Two-triangle square that records `targetEdgeLength` in its generator options. */
function meshWithTargetEdgeLength(targetEdgeLength: number): MeshData {
  const vertices: Vec2[] = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];
  const triangles: [number, number, number][] = [
    [0, 1, 2],
    [0, 2, 3],
  ];
  return {
    vertices,
    triangles,
    generator: {
      name: 'synthetic',
      version: 1,
      options: { ...DEFAULT_MESH_OPTIONS, targetEdgeLength },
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

/** Outer caged fixture mesh density (`fixtures/ink-gesture.svg`, cage `outer`). */
const OUTER_FIXTURE_MESH = meshWithTargetEdgeLength(3.0);
/** Ink caged fixture mesh density (`fixtures/ink-gesture.rig.json`, cage `ink`). */
const INK_FIXTURE_MESH = meshWithTargetEdgeLength(1.0);

describe('influence radius constants', () => {
  it('records the plan §3.2 multiplier, band ratio, and fallback radius', () => {
    expect(INFLUENCE_RADIUS_EDGE_MULTIPLIER).toBe(4);
    expect(INFLUENCE_FALLOFF_BAND_RATIO).toBe(0.35);
    expect(DEFAULT_INFLUENCE_RADIUS).toBe(12);
  });
});

describe('influenceRadius solver option', () => {
  it('defaults to "auto" and keeps explicit values', () => {
    expect(DEFAULT_SOLVER_OPTIONS.influenceRadius).toBe('auto');
    expect(resolveSolverOptions({}).influenceRadius).toBe('auto');
    expect(resolveSolverOptions({ influenceRadius: 'auto' }).influenceRadius).toBe('auto');
    expect(resolveSolverOptions({ influenceRadius: 7.5 }).influenceRadius).toBe(7.5);
    expect(resolveSolverOptions({ influenceRadius: 0.5 }).influenceRadius).toBe(0.5);
  });

  it('rejects values that are not "auto" or a finite positive number', () => {
    const invalid: unknown[] = [0, -1, -0.5, Number.NaN, Number.POSITIVE_INFINITY, 'nearest'];
    for (const value of invalid) {
      expect(() =>
        resolveSolverOptions({ influenceRadius: value as SolverOptions['influenceRadius'] }),
      ).toThrow(RangeError);
    }
  });
});

describe('influence solver option', () => {
  it('defaults to whole-layer and keeps the local opt-in', () => {
    expect(DEFAULT_SOLVER_OPTIONS.influence).toBe('layer');
    expect(resolveSolverOptions({}).influence).toBe('layer');
    expect(resolveSolverOptions({ type: 'arap' }).influence).toBe('layer');
    expect(resolveSolverOptions({ influence: 'layer' }).influence).toBe('layer');
    expect(resolveSolverOptions({ influence: 'local' }).influence).toBe('local');
  });

  it('rejects values that are not "local" or "layer"', () => {
    const invalid: unknown[] = ['whole', 'global', '', true, 1];
    for (const value of invalid) {
      expect(() =>
        resolveSolverOptions({ influence: value as SolverOptions['influence'] }),
      ).toThrow(RangeError);
    }
  });
});

describe('resolveInfluenceRadius', () => {
  it('derives 12 for the outer fixture density and 4 for the ink fixture density', () => {
    expect(resolveInfluenceRadius(resolveSolverOptions(), OUTER_FIXTURE_MESH)).toBe(12);
    expect(resolveInfluenceRadius(resolveSolverOptions(), INK_FIXTURE_MESH)).toBe(4);
    expect(DEFAULT_MESH_OPTIONS.targetEdgeLength).toBe(3.0);
  });

  it('returns an explicit radius unchanged on either mesh', () => {
    const explicit = resolveSolverOptions({ influenceRadius: 7.5 });
    expect(resolveInfluenceRadius(explicit, OUTER_FIXTURE_MESH)).toBe(7.5);
    expect(resolveInfluenceRadius(explicit, INK_FIXTURE_MESH)).toBe(7.5);
    expect(resolveInfluenceRadius({ type: 'arap', influenceRadius: 7.5 }, OUTER_FIXTURE_MESH)).toBe(
      7.5,
    );
  });

  it('falls back to the default radius when the mesh density is unusable', () => {
    for (const targetEdgeLength of [0, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
      const mesh = meshWithTargetEdgeLength(targetEdgeLength);
      expect(resolveInfluenceRadius(resolveSolverOptions(), mesh)).toBe(DEFAULT_INFLUENCE_RADIUS);
      expect(resolveInfluenceRadius(resolveSolverOptions({ influenceRadius: 'auto' }), mesh)).toBe(
        DEFAULT_INFLUENCE_RADIUS,
      );
    }
  });

  it('rejects an explicitly invalid radius instead of substituting a default', () => {
    const invalid: unknown[] = [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 'nearest'];
    for (const value of invalid) {
      expect(() =>
        resolveInfluenceRadius(
          { type: 'arap', influenceRadius: value as SolverOptions['influenceRadius'] },
          OUTER_FIXTURE_MESH,
        ),
      ).toThrow(RangeError);
    }
  });
});

describe('influenceBandInnerRadius', () => {
  it('starts the band at radius * (1 - bandRatio)', () => {
    expect(influenceBandInnerRadius(12)).toBeCloseTo(7.8, 10);
    expect(influenceBandInnerRadius(4)).toBeCloseTo(2.6, 10);
    expect(influenceBandInnerRadius(1)).toBeCloseTo(1 - INFLUENCE_FALLOFF_BAND_RATIO, 10);
  });

  it('rejects a non-finite or non-positive radius', () => {
    for (const radius of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => influenceBandInnerRadius(radius)).toThrow(RangeError);
    }
  });
});
