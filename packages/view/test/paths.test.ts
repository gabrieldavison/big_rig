/// <reference types="node" />

import { readFileSync } from 'node:fs';

import { beforeAll, describe, expect, it } from 'vitest';

import {
  DEFAULT_MESH_OPTIONS,
  computeDeformedPathData,
  createDeformationField,
  generateMesh,
  loadProject,
  meshBounds,
  parseSvg,
  type DeformationField,
  type MeshData,
  type ParsedSvg,
  type PathElementRecord,
  type RigSession,
  type Vec2,
} from '@big-rig/core';

import { deformedPathData } from '../src/paths.js';

const FIXTURE_DIR = new URL('../../../fixtures/', import.meta.url);
const INK_RIG_URL = new URL('ink-gesture.rig.json', FIXTURE_DIR);
const SKETCH_SVG_URL = new URL('sketch.svg', FIXTURE_DIR);

const DEFINITION_CONTAINERS = [
  'defs',
  'clipPath',
  'mask',
  'filter',
  'pattern',
  'marker',
  'symbol',
  'foreignObject',
] as const;

function translatedField(mesh: MeshData, dx: number): DeformationField {
  const positions = new Float64Array(mesh.vertices.length * 2);
  mesh.vertices.forEach((vertex, index) => {
    positions[index * 2] = vertex.x + dx;
    positions[index * 2 + 1] = vertex.y;
  });
  return createDeformationField(mesh, positions);
}

function syntheticSquareMesh(size: number): MeshData {
  const vertices: Vec2[] = [
    { x: 0, y: 0 },
    { x: size, y: 0 },
    { x: size, y: size },
    { x: 0, y: size },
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

function definitionDocument(): string {
  const definitions = DEFINITION_CONTAINERS.map((container, index) => {
    const from = index + 2;
    const to = index + 6;
    const d = `M${from} ${from} H${to} V${to} H${from} Z`;
    return `<${container}><path id="definition-${index}" d="${d}"/></${container}>`;
  }).join('');

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">` +
    `<path id="visible" d="M1 1 H9 V9 H1 Z"/>` +
    definitions +
    `</svg>`
  );
}

function indexWithId(parsed: ParsedSvg, id: string): number {
  const index = parsed.paths.findIndex(
    (record: PathElementRecord) => record.element.getAttribute('id') === id,
  );
  if (index < 0) throw new Error(`Expected the test document to contain path "${id}".`);
  return index;
}

describe('deformedPathData fixture counts', () => {
  let inkSession: RigSession;
  let inkField: DeformationField;
  let sketchParsed: ParsedSvg;
  let sketchField: DeformationField;

  beforeAll(async () => {
    const project = await loadProject({
      rig: readFileSync(INK_RIG_URL, 'utf8'),
    });
    const layer = project.layers[0];
    if (layer === undefined) {
      throw new Error('The ink-gesture project must contain at least one layer.');
    }
    inkSession = layer.session;
    inkField = inkSession.solve();

    sketchParsed = parseSvg(readFileSync(SKETCH_SVG_URL, 'utf8'));
    sketchField = translatedField(generateMesh(sketchParsed), 1);
  });

  it('returns one entry per ink-gesture path with a non-identity saved pose', () => {
    expect(inkSession.parsed.paths).toHaveLength(8);
    expect(inkField.isIdentity).toBe(false);

    const result = deformedPathData(inkSession.parsed, inkField);
    expect(result).toHaveLength(8);
    expect(result.every((entry) => typeof entry === 'string')).toBe(true);
  });

  it('returns one entry per sketch path', () => {
    expect(sketchParsed.paths).toHaveLength(214);
    expect(sketchField.isIdentity).toBe(false);

    const result = deformedPathData(sketchParsed, sketchField);
    expect(result).toHaveLength(214);
    expect(result.every((entry) => typeof entry === 'string')).toBe(true);
  });

  it('agrees with per-record computeDeformedPathData for every non-null entry', () => {
    const fixtures = [
      { parsed: inkSession.parsed, field: inkField },
      { parsed: sketchParsed, field: sketchField },
    ];

    for (const { parsed, field } of fixtures) {
      const result = deformedPathData(parsed, field);
      parsed.paths.forEach((record, index) => {
        const value = result[index];
        if (value === null) return;
        expect(value).toBe(computeDeformedPathData(record, field));
      });
    }
  });

  it('returns every entry null for an identity field', () => {
    const result = deformedPathData(inkSession.parsed, translatedField(inkSession.mesh, 0));
    expect(result).toEqual(new Array(inkSession.parsed.paths.length).fill(null));

    const includingDefinitions = deformedPathData(inkSession.parsed, translatedField(inkSession.mesh, 0), {
      includeDefinitions: true,
      tolerance: 0.05,
    });
    expect(includingDefinitions).toEqual(new Array(inkSession.parsed.paths.length).fill(null));
  });

  it('passes an explicit tolerance through to core per record', () => {
    const result = deformedPathData(sketchParsed, sketchField, { tolerance: 0.05 });
    sketchParsed.paths.forEach((record, index) => {
      expect(result[index]).toBe(
        computeDeformedPathData(record, sketchField, { curveTolerance: 0.05 }),
      );
    });
  });

  it('is deterministic for repeated calls with the same field and tolerance', () => {
    const first = deformedPathData(sketchParsed, sketchField, { tolerance: 0.05 });
    const second = deformedPathData(sketchParsed, sketchField, { tolerance: 0.05 });
    expect(second).toEqual(first);
  });
});

describe('deformedPathData definition paths', () => {
  // The inline document does not need a generated mesh; a synthetic translation
  // field exercises the artwork decision without a solver.
  const parsed = parseSvg(definitionDocument());
  const field = translatedField(syntheticSquareMesh(40), 1);
  const restField = translatedField(syntheticSquareMesh(40), 0);

  it('parses the visible path and all eight definition paths', () => {
    expect(parsed.paths).toHaveLength(1 + DEFINITION_CONTAINERS.length);
    expect(indexWithId(parsed, 'visible')).toBe(0);
  });

  it('skips definition indexes and deforms the visible path by default', () => {
    const definitionIndexes = DEFINITION_CONTAINERS.map((_container, index) =>
      indexWithId(parsed, `definition-${index}`),
    );

    const result = deformedPathData(parsed, field);
    expect(result).toHaveLength(parsed.paths.length);
    for (const index of definitionIndexes) expect(result[index]).toBeNull();
    expect(typeof result[indexWithId(parsed, 'visible')]).toBe('string');
  });

  it('includes definition paths when includeDefinitions is true', () => {
    const result = deformedPathData(parsed, field, { includeDefinitions: true });
    expect(result).toHaveLength(parsed.paths.length);
    expect(result.every((entry) => typeof entry === 'string')).toBe(true);
  });

  it('still returns all null for an identity field', () => {
    expect(restField.isIdentity).toBe(true);
    expect(
      deformedPathData(parsed, restField, { includeDefinitions: true, tolerance: 0.05 }),
    ).toEqual(new Array(parsed.paths.length).fill(null));
  });
});
