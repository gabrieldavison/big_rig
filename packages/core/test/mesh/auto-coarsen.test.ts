/// <reference types="node" />

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MESH_OPTIONS,
  generateMesh,
  parseSvg,
  validateMesh,
  type MeshOptions,
} from '../../src/index';
import {
  AUTO_COARSEN_RETRY_LIMIT,
  AUTO_MESH_VERTEX_BUDGET,
  autoCoarsenWarning,
  autoDerivedFields,
  coarsenAutoMeshOptions,
  resolveMeshOptionsForDocument,
} from '../../src/mesh/options.js';
import {
  BUDGET_EXHAUSTED_SVG,
  BUDGET_MET_SVG,
  GUARD_RASTER_RESOLUTION,
} from './meshTestDocuments.js';

function autoWarnings(mesh: { warnings: { code: string }[] }): { code: string }[] {
  return mesh.warnings.filter((warning) => warning.code === 'mesh-auto-coarsened');
}

describe('vertex guard arithmetic', () => {
  it('8. coarsens only auto fields and reports the budget outcome', () => {
    const resolved = {
      ...DEFAULT_MESH_OPTIONS,
      dilation: 10.257,
      simplifyTolerance: 3.419,
      targetEdgeLength: 40.45,
    };

    const all = coarsenAutoMeshOptions(resolved, {
      dilation: true,
      simplifyTolerance: true,
      targetEdgeLength: true,
    });
    expect(all.dilation).toBe(12.821);
    expect(all.simplifyTolerance).toBe(4.274);
    expect(all.targetEdgeLength).toBe(60.675);
    expect(all.rasterResolution).toBe(resolved.rasterResolution);
    expect(all.minHoleArea).toBe(resolved.minHoleArea);
    expect(all.maxComponents).toBe(resolved.maxComponents);
    expect(all.cage).toBe(resolved.cage);

    const explicit = coarsenAutoMeshOptions(resolved, {
      dilation: false,
      simplifyTolerance: false,
      targetEdgeLength: false,
    });
    expect(explicit).toEqual(resolved);

    // Boundary case: an explicit field is copied verbatim even when the others move.
    const mixed = coarsenAutoMeshOptions(resolved, {
      dilation: false,
      simplifyTolerance: true,
      targetEdgeLength: false,
    });
    expect(mixed.dilation).toBe(10.257);
    expect(mixed.simplifyTolerance).toBe(4.274);
    expect(mixed.targetEdgeLength).toBe(40.45);

    expect(autoCoarsenWarning(resolved, 9000, 1)).toEqual({
      code: 'mesh-auto-coarsened',
      message:
        'Mesh defaults were coarsened to fit the solver budget: ' +
        'dilation 10.257, simplify 3.419, target edge 40.45. ' +
        'Final mesh has 9000 vertices (budget 12000).',
      severity: 'warning',
    });
    expect(autoCoarsenWarning(resolved, 20_000, AUTO_COARSEN_RETRY_LIMIT)).toEqual({
      code: 'mesh-auto-coarsened',
      message:
        'Mesh defaults were coarsened to fit the solver budget: ' +
        'dilation 10.257, simplify 3.419, target edge 40.45. ' +
        'Final mesh has 20000 vertices, above the 12000-vertex budget ' +
        'after 3 coarsen retries; the solver may reject this mesh.',
      severity: 'warning',
    });
  });

  it('9. pins the budget and retry contract', () => {
    expect(AUTO_MESH_VERTEX_BUDGET).toBe(12_000);
    expect(AUTO_COARSEN_RETRY_LIMIT).toBe(3);
  });
});

describe('vertex guard integration', () => {
  const metParsed = parseSvg(BUDGET_MET_SVG);
  const metRaster: MeshOptions = { rasterResolution: GUARD_RASTER_RESOLUTION };
  const metCalibrated = resolveMeshOptionsForDocument(metParsed, metRaster);
  // Fully explicit call: every density field is concrete, so the guard is bypassed.
  const metInitial = generateMesh(metParsed, metCalibrated);
  const metGuarded = generateMesh(metParsed, metRaster);

  it('10. coarsens an over-budget calibrated mesh back under the budget', () => {
    // Measured: 15344 vertices with the calibrated options passed explicitly.
    expect(metInitial.stats.vertexCount).toBeGreaterThan(AUTO_MESH_VERTEX_BUDGET);
    expect(metInitial.warnings.some((warning) => warning.code === 'mesh-auto-coarsened')).toBe(
      false,
    );

    // Measured: 6714 vertices after one coarsening retry (dilation 5.86,
    // simplify 1.954, target edge 4.5).
    expect(metGuarded.stats.vertexCount).toBeLessThanOrEqual(AUTO_MESH_VERTEX_BUDGET);
    expect(validateMesh(metGuarded.vertices, metGuarded.triangles).valid).toBe(true);

    const warnings = autoWarnings(metGuarded);
    expect(warnings).toHaveLength(1);
    expect(metGuarded.warnings.at(-1)).toBe(warnings[0]);
    expect(metGuarded.warnings.at(-1)).toEqual(
      autoCoarsenWarning(metGuarded.generator.options, metGuarded.stats.vertexCount, 1),
    );

    // Only the auto-derived density fields moved.
    expect(metGuarded.generator.options.rasterResolution).toBe(metCalibrated.rasterResolution);
    expect(metGuarded.generator.options.minHoleArea).toBe(metCalibrated.minHoleArea);
    expect(metGuarded.generator.options.maxComponents).toBe(metCalibrated.maxComponents);
    expect(metGuarded.generator.options.cage).toBe(metCalibrated.cage);
    expect(metGuarded.generator.options.dilation).toBeGreaterThan(metCalibrated.dilation);
    expect(metGuarded.generator.options.simplifyTolerance).toBeGreaterThan(
      metCalibrated.simplifyTolerance,
    );
    expect(metGuarded.generator.options.targetEdgeLength).toBeGreaterThan(
      metCalibrated.targetEdgeLength,
    );

    // The mesh record carries the final options, not the initial ones.
    expect(metGuarded.generator.options).not.toEqual(metCalibrated);
  });

  it('11. exhausts the retries and reports the budget failure', () => {
    const parsed = parseSvg(BUDGET_EXHAUSTED_SVG);
    const options: MeshOptions = { rasterResolution: GUARD_RASTER_RESOLUTION };
    const guarded = generateMesh(parsed, options);

    // Measured: capped at 100004 vertices initially, 12442 after three retries.
    expect(guarded.stats.vertexCount).toBeGreaterThan(AUTO_MESH_VERTEX_BUDGET);
    const warnings = autoWarnings(guarded);
    expect(warnings).toHaveLength(1);
    expect(guarded.warnings.at(-1)).toBe(warnings[0]);
    expect(guarded.warnings.at(-1)?.message).toContain(
      `above the ${AUTO_MESH_VERTEX_BUDGET}-vertex budget after ${AUTO_COARSEN_RETRY_LIMIT} coarsen retries`,
    );
    expect(guarded.generator.options.targetEdgeLength).toBe(10.125);
    // The warning always reports the options the returned mesh carries.
    expect(guarded.warnings.at(-1)).toEqual(
      autoCoarsenWarning(
        guarded.generator.options,
        guarded.stats.vertexCount,
        AUTO_COARSEN_RETRY_LIMIT,
      ),
    );
  });

  it('12. is deterministic for the guarded document', () => {
    const again = generateMesh(metParsed, metRaster);
    expect(again.generator.options).toEqual(metGuarded.generator.options);
    expect(JSON.stringify(again.vertices)).toBe(JSON.stringify(metGuarded.vertices));
    expect(JSON.stringify(again.triangles)).toBe(JSON.stringify(metGuarded.triangles));
    expect(again.warnings.map((warning) => warning.message)).toEqual(
      metGuarded.warnings.map((warning) => warning.message),
    );
  });

  it('13. leaves an explicit density field untouched while auto fields coarsen', () => {
    const pinned = generateMesh(metParsed, {
      ...metRaster,
      targetEdgeLength: metCalibrated.targetEdgeLength,
    });

    // Measured: target edge stays 3 while dilation 4.688 → 9.156 and simplify
    // 1.563 → 3.054 over three retries; the mesh stays above the budget.
    expect(pinned.generator.options.targetEdgeLength).toBe(metCalibrated.targetEdgeLength);
    expect(pinned.generator.options.dilation).toBeGreaterThan(metCalibrated.dilation);
    expect(pinned.generator.options.simplifyTolerance).toBeGreaterThan(
      metCalibrated.simplifyTolerance,
    );
    expect(pinned.stats.vertexCount).toBeGreaterThan(AUTO_MESH_VERTEX_BUDGET);
    expect(autoWarnings(pinned)).toHaveLength(1);
    expect(pinned.warnings.at(-1)?.message).toContain('after 3 coarsen retries');
    // The warning's values and budget outcome come from the returned mesh.
    expect(pinned.warnings.at(-1)).toEqual(
      autoCoarsenWarning(pinned.generator.options, pinned.stats.vertexCount, 3),
    );
  });

  it('14. never coarsens or warns for fully explicit over-budget calls', () => {
    // The calibrated (initial) options are explicit here and exceed the budget.
    expect(metInitial.stats.vertexCount).toBeGreaterThan(AUTO_MESH_VERTEX_BUDGET);
    expect(autoWarnings(metInitial)).toHaveLength(0);

    // Replaying the guarded result's options reproduces it exactly, unwarned.
    // Every density field in those options is concrete, so none is auto.
    expect(autoDerivedFields(metGuarded.generator.options)).toEqual({
      dilation: false,
      simplifyTolerance: false,
      targetEdgeLength: false,
    });
    const replay = generateMesh(metParsed, metGuarded.generator.options);
    expect(JSON.stringify(replay.vertices)).toBe(JSON.stringify(metGuarded.vertices));
    expect(JSON.stringify(replay.triangles)).toBe(JSON.stringify(metGuarded.triangles));
    expect(replay.generator.options).toEqual(metGuarded.generator.options);
    expect(autoWarnings(replay)).toHaveLength(0);
  });
});
