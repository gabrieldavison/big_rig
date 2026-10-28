/// <reference types="node" />

/**
 * Session, persistence, and compatibility behaviour for the scale-aware mesh
 * defaults (task 03).
 *
 * These tests prove that calibration reaches every *fresh* session path and
 * nothing else: a prebuilt mesh bypasses generation, a loaded rig keeps its
 * stored mesh and concrete options verbatim, and `rebuildMesh` merges concrete
 * options without re-calibrating or running the vertex guard. Generator and
 * guard behaviour itself is covered by `test/mesh/scale-defaults.test.ts` and
 * `test/mesh/auto-coarsen.test.ts`.
 */

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  createSession,
  createSessionFromParsed,
  DEFAULT_MESH_OPTIONS,
  generateMesh,
  loadProject,
  parseSvg,
  serializeProject,
  type MeshData,
} from '../../src/index';
import { resolveMeshOptionsForDocument } from '../../src/mesh/options.js';
import {
  BUDGET_MET_SVG,
  GUARD_RASTER_RESOLUTION,
  LARGE_VIEWBOX_SVG,
} from '../mesh/meshTestDocuments.js';
import { FIXED_TIME, singleLayerProject } from '../rig/helpers.js';

/** Small document where the per-mode target-edge floors are observable. */
const SMALL_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 30">' +
  '<path d="M2 2 H38 V28 H2 Z" fill="#000"/></svg>';

/** Calibrated values for the large probe document (plan §3.1 worked example). */
const LARGE_CALIBRATED = {
  rasterResolution: 2048,
  dilation: 10.257,
  simplifyTolerance: 3.419,
  targetEdgeLength: 40.45,
  minHoleArea: 0.02,
  maxComponents: 128,
  cage: 'outer',
} as const;

function arrayKey(vertices: readonly { x: number; y: number }[], triangles: readonly (readonly number[])[]): string {
  return JSON.stringify(vertices) + JSON.stringify(triangles);
}

function codes(warnings: readonly { code: string }[]): string[] {
  return warnings.map((warning) => warning.code);
}

function readFixture(path: string): string {
  return readFileSync(new URL(`../../../../fixtures/${path}`, import.meta.url), 'utf8');
}

describe('fresh sessions calibrate', () => {
  it('1. createSession on a large viewBox derives the calibrated density and stays in budget', async () => {
    const session = await createSession({
      svg: LARGE_VIEWBOX_SVG,
      source: { fileName: 'large.svg' },
    });

    expect(session.mesh.generator.options).toEqual(LARGE_CALIBRATED);
    expect(session.mesh.stats.vertexCount).toBeLessThanOrEqual(12_000);
    expect(session.mesh.stats.vertexCount).toBeGreaterThanOrEqual(500);
    expect(session.mesh.stats.components).toBe(4);
    expect(codes(session.warnings)).not.toContain('mesh-auto-coarsened');
  });

  it('2. createSessionFromParsed matches generateMesh options and mesh arrays', () => {
    const parsed = parseSvg(LARGE_VIEWBOX_SVG);
    const session = createSessionFromParsed(parsed, { source: { fileName: 'large.svg' } });
    const direct = generateMesh(parsed);

    expect(session.mesh.generator).toEqual(direct.generator);
    expect(session.mesh.generator.options).toEqual(LARGE_CALIBRATED);
    expect(session.mesh.stats).toEqual(direct.stats);
    expect(arrayKey(session.mesh.vertices, session.mesh.triangles)).toBe(
      arrayKey(direct.vertices, direct.triangles),
    );
  });

  it('3. meshOptions calibration keeps the per-mode target-edge floors', () => {
    const largeParsed = parseSvg(LARGE_VIEWBOX_SVG);
    const inked = createSessionFromParsed(largeParsed, { meshOptions: { cage: 'ink' } });
    expect(inked.mesh.generator.options).toEqual({ ...LARGE_CALIBRATED, cage: 'ink' });
    expect(inked.mesh.generator.options.dilation).toBe(10.257);
    expect(inked.mesh.generator.options.simplifyTolerance).toBe(3.419);
    // The ink floor (1.0) is below the per-pixel term (40.45) for this document.
    expect(inked.mesh.generator.options.targetEdgeLength).toBe(40.45);
    expect(arrayKey(inked.mesh.vertices, inked.mesh.triangles)).toBe(
      arrayKey(
        generateMesh(largeParsed, { cage: 'ink' }).vertices,
        generateMesh(largeParsed, { cage: 'ink' }).triangles,
      ),
    );

    // On a small document the floor itself is what the mode selects.
    const smallParsed = parseSvg(SMALL_SVG);
    expect(
      createSessionFromParsed(smallParsed, { meshOptions: { cage: 'ink' } }).mesh.generator
        .options,
    ).toEqual({ ...DEFAULT_MESH_OPTIONS, cage: 'ink', targetEdgeLength: 1 });
    expect(createSessionFromParsed(smallParsed).mesh.generator.options).toEqual({
      ...DEFAULT_MESH_OPTIONS,
      targetEdgeLength: 3,
    });
  });
});

describe('prebuilt meshes bypass generation', () => {
  it('4. a supplied mesh is reused verbatim even when generation would coarsen', () => {
    const parsed = parseSvg(BUDGET_MET_SVG);
    // Calibrated options passed explicitly: 15344 vertices, no guard. Regenerating
    // through the session defaults would instead coarsen to 6714, so keeping the
    // prebuilt mesh proves generation never ran.
    const calibrated = resolveMeshOptionsForDocument(parsed, {
      rasterResolution: GUARD_RASTER_RESOLUTION,
    });
    const prebuilt: MeshData = generateMesh(parsed, calibrated);
    expect(prebuilt.stats.vertexCount).toBe(15_344);
    expect(prebuilt.generator.options).not.toEqual({ ...DEFAULT_MESH_OPTIONS });

    const session = createSessionFromParsed(parsed, { mesh: prebuilt });
    expect(session.mesh.generator.options).toEqual(calibrated);
    expect(session.mesh.stats).toEqual(prebuilt.stats);
    expect(session.mesh.stats.vertexCount).toBe(15_344);
    expect(arrayKey(session.mesh.vertices, session.mesh.triangles)).toBe(
      arrayKey(prebuilt.vertices, prebuilt.triangles),
    );

    // A conflicting meshOptions block is ignored when a mesh is supplied.
    const withOptions = createSessionFromParsed(parsed, {
      mesh: prebuilt,
      meshOptions: { dilation: 99 },
    });
    expect(withOptions.mesh.generator.options).toEqual(calibrated);
    expect(withOptions.mesh.stats.vertexCount).toBe(15_344);
    expect(arrayKey(withOptions.mesh.vertices, withOptions.mesh.triangles)).toBe(
      arrayKey(prebuilt.vertices, prebuilt.triangles),
    );
  });
});

describe('rig round-trip fidelity', () => {
  it('5. serialize/load keeps the stored mesh, options, stats, pins and groups', async () => {
    const session = await createSession({
      svg: LARGE_VIEWBOX_SVG,
      source: { fileName: 'large.svg' },
    });
    session.addPin({ x: 400, y: 500, name: 'Anchor', fixed: true });
    session.createGroup('Blob', ['Anchor']);

    const project = singleLayerProject(session, { fileName: 'large.svg' });
    const document = await serializeProject(project, {
      createdAt: FIXED_TIME,
    });
    expect(document.version).toBe(3);
    const projectLayer = document.layers[0]!;
    expect(projectLayer.mesh.generator.version).toBe(2);
    // No new rig fields: the calibration rule is never serialized.
    expect(Object.keys(document).sort()).toEqual(
      ['format', 'version', 'artboard', 'layers', 'meta'].sort(),
    );
    expect(Object.keys(projectLayer).sort()).toEqual(
      [
        'id',
        'name',
        'visible',
        'placement',
        'source',
        'mesh',
        'pins',
        'solver',
        'groups',
      ].sort(),
    );

    const loadedProject = await loadProject({ rig: document });
    const loaded = loadedProject.layers[0]!.session;
    expect(arrayKey(loaded.mesh.vertices, loaded.mesh.triangles)).toBe(
      arrayKey(session.mesh.vertices, session.mesh.triangles),
    );
    expect(loaded.mesh.generator.options).toEqual(session.mesh.generator.options);
    expect(loaded.mesh.generator.options).toEqual(LARGE_CALIBRATED);
    expect(loaded.mesh.stats).toEqual(session.mesh.stats);
    // 3112 before the round trip; the single added pin inserts one mesh vertex.
    expect(loaded.mesh.stats.vertexCount).toBe(3113);
    expect(loaded.mesh.stats.triangleCount).toBe(6186);
    expect(loaded.pins).toEqual(session.pins);
    expect(loaded.groups).toEqual(session.groups);
    expect(codes(loaded.warnings)).not.toContain('mesh-auto-coarsened');

    // A stored options block that calibration would not derive survives loading:
    // the stored mesh is authoritative and the loader never re-generates.
    const adjusted = {
      ...document,
      layers: [
        {
          ...projectLayer,
          mesh: {
            ...projectLayer.mesh,
            generator: {
              ...projectLayer.mesh.generator,
              options: {
                ...projectLayer.mesh.generator.options,
                dilation: 2.5,
                simplifyTolerance: 1.5,
                targetEdgeLength: 33,
              },
            },
          },
        },
      ],
    };
    const reloaded = (await loadProject({ rig: adjusted })).layers[0]!.session;
    expect(reloaded.mesh.generator.options).toEqual({
      ...LARGE_CALIBRATED,
      dilation: 2.5,
      simplifyTolerance: 1.5,
      targetEdgeLength: 33,
    });
    expect(arrayKey(reloaded.mesh.vertices, reloaded.mesh.triangles)).toBe(
      arrayKey(session.mesh.vertices, session.mesh.triangles),
    );
  });
});

describe('rebuildMesh merges concrete options without the guard', () => {
  it('6. patches one field and keeps the calibrated values', () => {
    const parsed = parseSvg(LARGE_VIEWBOX_SVG);
    const session = createSessionFromParsed(parsed, { source: { fileName: 'large.svg' } });
    expect(session.mesh.generator.options).toEqual(LARGE_CALIBRATED);

    const result = session.rebuildMesh({ targetEdgeLength: 100 });
    expect(result.mesh.generator.options).toEqual({
      ...LARGE_CALIBRATED,
      targetEdgeLength: 100,
    });
    expect(result.mesh.generator.options.dilation).toBe(10.257);
    expect(result.mesh.generator.options.simplifyTolerance).toBe(3.419);
    // Measured: a 100-unit target edge meshes the probe at 482 vertices.
    expect(result.mesh.stats.vertexCount).toBe(482);
    expect(codes(result.warnings)).not.toContain('mesh-auto-coarsened');

    // The rebuild ran a fully explicit generation, not a re-calibrated one.
    const explicit = generateMesh(parsed, { ...LARGE_CALIBRATED, targetEdgeLength: 100 });
    expect(arrayKey(result.mesh.vertices, result.mesh.triangles)).toBe(
      arrayKey(explicit.vertices, explicit.triangles),
    );
  });

  it('7. rebuildMesh({}) keeps every stored option and matches an explicit generation', () => {
    const parsed = parseSvg(LARGE_VIEWBOX_SVG);
    const session = createSessionFromParsed(parsed, { source: { fileName: 'large.svg' } });

    const result = session.rebuildMesh({});
    expect(result.mesh.generator.options).toEqual(LARGE_CALIBRATED);
    const explicit = generateMesh(parsed, LARGE_CALIBRATED);
    expect(arrayKey(result.mesh.vertices, result.mesh.triangles)).toBe(
      arrayKey(explicit.vertices, explicit.triangles),
    );
    expect(result.mesh.stats).toEqual(explicit.stats);
    expect(codes(result.warnings)).not.toContain('mesh-auto-coarsened');
  });

  it('8. rebuildMesh never applies the vertex guard', () => {
    // The guarded fresh session stores the coarsened options (5.86 / 1.954 / 4.5)
    // and a 6714-vertex mesh. Rebuilding with the *calibrated* target edge (explicit,
    // 3.0) produces a mesh above the budget again; `rebuildMesh` must return it
    // unchanged and must not append `mesh-auto-coarsened`, because a concrete
    // option set never triggers the guard.
    const session = createSessionFromParsed(parseSvg(BUDGET_MET_SVG), {
      meshOptions: { rasterResolution: GUARD_RASTER_RESOLUTION },
    });
    expect(session.mesh.stats.vertexCount).toBe(6_714);
    expect(codes(session.warnings)).toContain('mesh-auto-coarsened');

    const result = session.rebuildMesh({ targetEdgeLength: 3 });
    expect(result.mesh.stats.vertexCount).toBe(15_902);
    expect(result.mesh.stats.vertexCount).toBeGreaterThan(12_000);
    expect(result.mesh.generator.options).toEqual({
      rasterResolution: 2048,
      dilation: 5.86,
      simplifyTolerance: 1.954,
      targetEdgeLength: 3,
      minHoleArea: 0.02,
      maxComponents: 128,
      cage: 'outer',
    });
    expect(codes(result.warnings)).not.toContain('mesh-auto-coarsened');
    expect(codes(session.warnings)).not.toContain('mesh-auto-coarsened');
  });
});

describe('committed rigs stay compatible', () => {
  it('9. stored meshes and non-calibrated options load unchanged', async () => {
    const ink = (await loadProject({ rig: readFixture('ink-gesture.rig.json') })).layers[0]!
      .session;
    expect(ink.mesh.generator.options).toEqual({
      rasterResolution: 2048,
      dilation: 0.5,
      simplifyTolerance: 0.08,
      targetEdgeLength: 1,
      minHoleArea: 0.02,
      maxComponents: 128,
      cage: 'ink',
    });
    expect(ink.mesh.stats.vertexCount).toBe(1377);
    expect(ink.mesh.stats.triangleCount).toBe(2154);
    expect(codes(ink.warnings)).not.toContain('rig-source-hash-mismatch');

    // The simple example rigs store hand-tuned (non-calibrated) options that the
    // formula would never derive for their viewBox; loading must keep them.
    const first = (await loadProject({ rig: readFixture('simple/first.rig.json') })).layers[0]!
      .session;
    expect(first.mesh.generator.options).toEqual({
      rasterResolution: 2048,
      dilation: 15,
      simplifyTolerance: 2,
      targetEdgeLength: 20,
      minHoleArea: 0.02,
      maxComponents: 128,
      cage: 'outer',
    });
    expect(first.mesh.stats.vertexCount).toBe(7319);
    expect(first.mesh.stats.triangleCount).toBe(12376);
    expect(codes(first.warnings)).not.toContain('rig-source-hash-mismatch');

    const tree = (await loadProject({ rig: readFixture('simple/tree.rig.json') })).layers[0]!
      .session;
    expect(tree.mesh.generator.options).toEqual({
      rasterResolution: 2048,
      dilation: 10,
      simplifyTolerance: 2,
      targetEdgeLength: 40,
      minHoleArea: 0.02,
      maxComponents: 128,
      cage: 'outer',
    });
    expect(tree.mesh.stats.vertexCount).toBe(1678);
    expect(tree.mesh.stats.triangleCount).toBe(2453);
    expect(codes(tree.warnings)).not.toContain('rig-source-hash-mismatch');
  });
});
