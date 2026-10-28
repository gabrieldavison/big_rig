import { describe, expect, it } from 'vitest';

import {
  parseRigDocument,
  RIG_FORMAT,
  RIG_VERSION,
  RigError,
  RigValidationError,
  RigVersionError,
  SUPPORTED_RIG_VERSIONS,
  type RigLayerDocument,
} from '../../src/index';

const META = {
  createdAt: '2026-10-28T00:00:00.000Z',
  appVersion: '0.1.0',
};

const SHA256 = 'a'.repeat(64);

function source(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    fileName: 'art.svg',
    sha256: SHA256,
    viewBox: [0, 0, 10, 10],
    embeddedSvg: '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0H10V10H0Z"/></svg>',
    ...overrides,
  };
}

function baseLayer(id = 'layer-1', name = 'Layer 1'): RigLayerDocument {
  return {
    id,
    name,
    visible: true,
    placement: { x: 0, y: 0, scale: 1 },
    source: source() as RigLayerDocument['source'],
    mesh: {
      generator: {
        name: 'synthetic',
        version: 1,
        options: {
          rasterResolution: 32,
          dilation: 0,
          simplifyTolerance: 0,
          targetEdgeLength: 1,
          minHoleArea: 0.02,
        },
      },
      vertices: [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
      triangles: [[0, 1, 2]],
    },
    pins: [],
    solver: {
      options: {
        maxIterations: 400,
        tolerance: 1e-4,
        weights: 'uniform',
      },
    },
  };
}

function pin(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'pin-1',
    name: 'Pin 1',
    rest: [0, 0],
    position: [0, 0],
    fixed: false,
    strength: 1,
    meshVertex: 0,
    ...overrides,
  };
}

function project(layers: readonly unknown[]): Record<string, unknown> {
  return {
    format: RIG_FORMAT,
    version: RIG_VERSION,
    artboard: { viewBox: [0, 0, 10, 10] },
    layers,
    meta: META,
  };
}

function parseError(value: unknown): RigError {
  try {
    parseRigDocument(value);
  } catch (error) {
    if (error instanceof RigError) return error;
    throw error;
  }
  throw new Error('expected parseRigDocument to throw');
}

function joinedIssues(error: RigError): string {
  return error.issues.join(' ');
}

describe('big-rig v3 project schema', () => {
  it('parses a minimal single-layer project', () => {
    const document = parseRigDocument(project([baseLayer()]));

    expect(document.format).toBe('big-rig');
    expect(document.version).toBe(3);
    expect(document.artboard.viewBox).toEqual([0, 0, 10, 10]);
    expect(document.layers).toHaveLength(1);
    expect(document.layers[0]!.id).toBe('layer-1');
  });

  it('parses a valid two-layer project preserving order', () => {
    const document = parseRigDocument(
      project([baseLayer('layer-1', 'body'), baseLayer('layer-2', 'face')]),
    );

    expect(document.layers.map((layer) => layer.id)).toEqual(['layer-1', 'layer-2']);
    expect(document.layers.map((layer) => layer.name)).toEqual(['body', 'face']);
  });

  it('rejects an empty layers array', () => {
    const error = parseError(project([]));

    expect(error).toBeInstanceOf(RigValidationError);
    expect(error.message).toMatch(/layers/);
    expect(joinedIssues(error)).toMatch(/^layers/);
  });

  it('rejects duplicate layer ids with a layers.<i>.id path', () => {
    const error = parseError(
      project([baseLayer('layer-1', 'body'), baseLayer('layer-1', 'face')]),
    );

    expect(error).toBeInstanceOf(RigValidationError);
    expect(joinedIssues(error)).toMatch(/layers\.1\.id: Duplicate layer id "layer-1"/);
  });

  it('rejects duplicate layer names with a layers.<i>.name path', () => {
    const error = parseError(
      project([baseLayer('layer-1', 'body'), baseLayer('layer-2', 'body')]),
    );

    expect(joinedIssues(error)).toMatch(/layers\.1\.name: Duplicate layer name "body"/);
  });

  it('rejects a whitespace-only layer name', () => {
    const error = parseError(project([baseLayer('layer-1', '   ')]));

    expect(joinedIssues(error)).toMatch(/layers\.0\.name: Layer 0 has an empty name/);
  });

  it('rejects a whitespace-only layer id', () => {
    const error = parseError(project([baseLayer('   ', 'body')]));

    expect(joinedIssues(error)).toMatch(/layers\.0\.id: Layer 0 has an empty id/);
  });

  it('rejects non-positive placement scale and non-finite placement coordinates', () => {
    const withScale = (scale: number): Record<string, unknown> => {
      const layer = baseLayer();
      return { ...layer, placement: { ...layer.placement, scale } };
    };
    expect(joinedIssues(parseError(project([withScale(0)])))).toMatch(
      /layers\.0\.placement\.scale/,
    );
    expect(joinedIssues(parseError(project([withScale(-1)])))).toMatch(
      /layers\.0\.placement\.scale/,
    );

    for (const axis of ['x', 'y'] as const) {
      const layer = baseLayer();
      const bad = {
        ...layer,
        placement: { ...layer.placement, [axis]: Number.POSITIVE_INFINITY },
      };
      expect(joinedIssues(parseError(project([bad])))).toMatch(
        new RegExp(`layers\\.0\\.placement\\.${axis}`),
      );
    }

    const layer = baseLayer();
    const nan = { ...layer, placement: { ...layer.placement, x: Number.NaN } };
    expect(joinedIssues(parseError(project([nan])))).toMatch(/layers\.0\.placement\.x/);
  });

  it('rejects a missing, empty, or null embeddedSvg', () => {
    const missing = baseLayer();
    delete (missing.source as { embeddedSvg?: string }).embeddedSvg;
    expect(joinedIssues(parseError(project([missing])))).toMatch(
      /layers\.0\.source\.embeddedSvg/,
    );

    const empty = { ...baseLayer(), source: source({ embeddedSvg: '' }) };
    expect(joinedIssues(parseError(project([empty])))).toMatch(
      /layers\.0\.source\.embeddedSvg/,
    );

    const nulled = { ...baseLayer(), source: source({ embeddedSvg: null }) };
    expect(joinedIssues(parseError(project([nulled])))).toMatch(
      /layers\.0\.source\.embeddedSvg/,
    );
  });

  it('reports a second-layer pin meshVertex issue under layers.1.pins', () => {
    const first = baseLayer('layer-1', 'body');
    const second = {
      ...baseLayer('layer-2', 'face'),
      pins: [pin({ id: 'pin-2', name: 'Pin 2', meshVertex: 99 })],
    };

    const error = parseError(project([first, second]));

    expect(error).toBeInstanceOf(RigValidationError);
    expect(joinedIssues(error)).toMatch(/layers\.1\.pins\.0\.meshVertex: Pin "pin-2"/);
  });

  it('rejects a group referencing a pin in another layer', () => {
    const first = {
      ...baseLayer('layer-1', 'body'),
      groups: [{ id: 'group-1', name: 'Hands', pinIds: ['pin-2'] }],
    };
    const second = {
      ...baseLayer('layer-2', 'face'),
      pins: [pin({ id: 'pin-2', name: 'Pin 2' })],
    };

    const error = parseError(project([first, second]));

    expect(joinedIssues(error)).toMatch(
      /layers\.0\.groups\.0\.pinIds\.0: Group "group-1" references pin "pin-2"/,
    );
  });

  it('accepts empty pins, groups, and poses', () => {
    const layer = { ...baseLayer(), pins: [], groups: [], poses: [] };
    const document = parseRigDocument(project([layer]));

    expect(document.layers[0]!.pins).toEqual([]);
    expect(document.layers[0]!.groups).toEqual([]);
    expect(document.layers[0]!.poses).toEqual([]);
  });

  it('rejects removed and future versions with RigVersionError', () => {
    for (const version of [1, 2, 4]) {
      const error = parseError({ ...project([baseLayer()]), version });
      expect(error).toBeInstanceOf(RigVersionError);
      expect(error.message).toMatch(/v3/);
      expect(error.message).toMatch(new RegExp(`version ${version}`));
    }
  });

  it('rejects a non-integer, string, or missing version with RigVersionError', () => {
    for (const version of [1.5, '3']) {
      const error = parseError({ ...project([baseLayer()]), version });
      expect(error).toBeInstanceOf(RigVersionError);
      expect(error.message).toMatch(/integer/);
      expect(error.message).toMatch(/v3/);
    }

    const missing: Record<string, unknown> = project([baseLayer()]);
    delete missing['version'];
    const error = parseError(missing);
    expect(error).toBeInstanceOf(RigVersionError);
    expect(error.message).toMatch(/v3/);
  });

  it('rejects an unknown format', () => {
    const error = parseError({ ...project([baseLayer()]), format: 'json-puppet' });

    expect(error).toBeInstanceOf(RigError);
    expect(error.code).toBe('unknown-format');
    expect(error.message).toMatch(/Unsupported rig format/);
  });

  it('exposes v3 as the only supported version', () => {
    expect(RIG_FORMAT).toBe('big-rig');
    expect(RIG_VERSION).toBe(3);
    expect(SUPPORTED_RIG_VERSIONS).toEqual([3]);
  });
});
