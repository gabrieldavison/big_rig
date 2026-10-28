/// <reference types="node" />

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  createSessionFromParsed,
  DEFAULT_MESH_OPTIONS,
  DEFAULT_SOLVER_OPTIONS,
  generateMesh,
  parseSvg,
  prepareArap,
  resolveSolverOptions,
  validateMesh,
  type MeshData,
  type ParsedSvg,
} from '../../src/index';
import { LARGE_VIEWBOX_SVG } from './meshTestDocuments.js';

function parseFixture(name: string): ParsedSvg {
  return parseSvg(readFileSync(new URL(`../../../../fixtures/${name}`, import.meta.url), 'utf8'));
}

function meshHashInput(mesh: MeshData): string {
  return JSON.stringify(mesh.vertices) + JSON.stringify(mesh.triangles);
}

const largeParsed = parse(LARGE_VIEWBOX_SVG);
const largeMesh = generateMesh(largeParsed);

function parse(svg: string): ParsedSvg {
  return parseSvg(svg);
}

describe('scale-aware mesh defaults in generateMesh', () => {
  it('1. records the calibrated options for a large viewBox', () => {
    expect(largeMesh.generator.options).toEqual({
      rasterResolution: 2048,
      dilation: 10.257,
      simplifyTolerance: 3.419,
      targetEdgeLength: 40.45,
      minHoleArea: 0.02,
      maxComponents: 128,
      cage: 'outer',
    });
  });

  it('2. produces a valid in-budget mesh without component or refinement warnings', () => {
    expect(largeMesh.stats.vertexCount).toBeGreaterThanOrEqual(500);
    expect(largeMesh.stats.vertexCount).toBeLessThanOrEqual(12_000);
    expect(validateMesh(largeMesh.vertices, largeMesh.triangles).valid).toBe(true);
    const codes = largeMesh.warnings.map((warning) => warning.code);
    expect(codes).not.toContain('mesh-component-limit');
    expect(codes).not.toContain('mesh-refinement-capped');
    expect(codes).not.toContain('mesh-auto-coarsened');
  });

  it('3. prepares ARAP for the calibrated mesh with a fixed and a movable pin', () => {
    const session = createSessionFromParsed(largeParsed);
    session.addPin({ x: 400, y: 500, fixed: true, name: 'Anchor' });
    session.addPin({ x: 1800, y: 900, name: 'Pull' });

    const prepared = prepareArap(
      session.mesh,
      session.pins,
      resolveSolverOptions(DEFAULT_SOLVER_OPTIONS),
    );
    expect(prepared.matrix.size).toBeGreaterThan(0);
  });

  it('4. is deterministic for identical input and options', () => {
    const again = generateMesh(largeParsed);
    expect(JSON.stringify(again.vertices)).toBe(JSON.stringify(largeMesh.vertices));
    expect(JSON.stringify(again.triangles)).toBe(JSON.stringify(largeMesh.triangles));
    expect(again.generator).toEqual(largeMesh.generator);
    expect(again.stats).toEqual(largeMesh.stats);
    expect(again.warnings).toEqual(largeMesh.warnings);
  });

  it('5. records explicit values unchanged and never warns', () => {
    const explicit = generateMesh(largeParsed, {
      dilation: 2,
      simplifyTolerance: 1,
      targetEdgeLength: 60,
    });
    expect(explicit.generator.options).toEqual({
      ...DEFAULT_MESH_OPTIONS,
      dilation: 2,
      simplifyTolerance: 1,
      targetEdgeLength: 60,
    });
    expect(explicit.warnings.some((warning) => warning.code === 'mesh-auto-coarsened')).toBe(
      false,
    );
  });

  it('6. keeps the empty-mesh warning and adds no auto warning for empty documents', () => {
    const empty = generateMesh(parse(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"/>`));
    expect(empty.stats.vertexCount).toBe(0);
    expect(empty.warnings.some((warning) => warning.code === 'empty-mesh')).toBe(true);
    expect(empty.warnings.some((warning) => warning.code === 'mesh-auto-coarsened')).toBe(false);
    // Calibration still applies to the recorded options of an empty mesh.
    expect(empty.generator.options.dilation).toBe(0.5);
    expect(empty.generator.options.targetEdgeLength).toBe(3);

    const sliver = generateMesh(
      parse(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
          '<path d="M1 1 L1.00001 1 L1 1.00001 Z"/></svg>',
      ),
      { rasterResolution: 128, dilation: 0 },
    );
    expect(sliver.stats.vertexCount).toBe(0);
    expect(sliver.warnings.some((warning) => warning.code === 'empty-mesh')).toBe(true);
    expect(sliver.warnings.some((warning) => warning.code === 'mesh-auto-coarsened')).toBe(false);
  });

  it('7. keeps the fixtures valid and deterministic (sketch resolves simplify 0.081)', () => {
    const inkParsed = parseFixture('ink-gesture.svg');
    const inkOuter = generateMesh(inkParsed);
    const inkCage = generateMesh(inkParsed, { cage: 'ink' });

    // Unchanged from baseline.md: the ink fixture stays on both floors.
    expect(inkOuter.generator.options).toEqual({ ...DEFAULT_MESH_OPTIONS });
    expect(inkOuter.stats.vertexCount).toBe(357);
    expect(inkOuter.stats.triangleCount).toBe(455);
    expect(validateMesh(inkOuter.vertices, inkOuter.triangles).valid).toBe(true);
    expect(inkCage.generator.options).toEqual({
      ...DEFAULT_MESH_OPTIONS,
      cage: 'ink',
      targetEdgeLength: 1,
    });
    expect(inkCage.stats.vertexCount).toBe(1371);
    expect(inkCage.stats.triangleCount).toBe(2142);
    expect(validateMesh(inkCage.vertices, inkCage.triangles).valid).toBe(true);
    expect(meshHashInput(generateMesh(inkParsed))).toBe(meshHashInput(inkOuter));
    expect(meshHashInput(generateMesh(inkParsed, { cage: 'ink' }))).toBe(meshHashInput(inkCage));

    // Sketch's simplify leaves the floor (2 px > 0.08 at its viewBox scale).
    const sketchParsed = parseFixture('sketch.svg');
    const sketchOuter = generateMesh(sketchParsed);
    const sketchCage = generateMesh(sketchParsed, { cage: 'ink' });
    expect(sketchOuter.generator.options.simplifyTolerance).toBe(0.081);
    expect(sketchOuter.generator.options.dilation).toBe(0.5);
    expect(sketchOuter.generator.options.targetEdgeLength).toBe(3);
    // Measured after wiring calibration: 522 / 642 vertices / triangles.
    expect(sketchOuter.stats.vertexCount).toBe(522);
    expect(sketchOuter.stats.triangleCount).toBe(642);
    expect(sketchOuter.stats.components).toBe(3);
    expect(validateMesh(sketchOuter.vertices, sketchOuter.triangles).valid).toBe(true);

    expect(sketchCage.generator.options.simplifyTolerance).toBe(0.081);
    expect(sketchCage.generator.options.targetEdgeLength).toBe(1);
    // Measured after wiring calibration: 1595 / 2465 vertices / triangles.
    expect(sketchCage.stats.vertexCount).toBe(1595);
    expect(sketchCage.stats.triangleCount).toBe(2465);
    expect(validateMesh(sketchCage.vertices, sketchCage.triangles).valid).toBe(true);
    expect(meshHashInput(generateMesh(sketchParsed))).toBe(meshHashInput(sketchOuter));
    expect(meshHashInput(generateMesh(sketchParsed, { cage: 'ink' }))).toBe(
      meshHashInput(sketchCage),
    );
  });
});
