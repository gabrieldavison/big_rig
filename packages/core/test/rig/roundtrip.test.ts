import { describe, expect, it } from 'vitest';

import {
  createSessionFromParsed,
  loadRig,
  parseSvg,
  serializeRig,
  RIG_SOURCE_MISMATCH_WARNING_CODE,
  type RigSession,
} from '../../src/index';
import {
  FIXED_TIME,
  generatedSession,
  SQUARE_SVG,
  syntheticMesh,
  syntheticSession,
} from './helpers';

function posedSession(): Promise<RigSession> {
  return generatedSession().then((session) => {
    const pin = session.addPin({ x: 6.3, y: 3.7, name: 'Hand' });
    session.setPinPosition(pin.id, 8, 4.5);
    session.setSolverOptions({
      type: 'arap',
      maxIterations: 7,
      tolerance: 1e-4,
      weights: 'uniform',
      fallback: 'none',
      inversionPolicy: 'warn',
    });
    const snapshot = session.snapshot();
    session.restore({
      ...snapshot,
      poses: [
        {
          id: 'pose-a',
          name: 'Reach',
          positions: { [pin.id]: [8, 4.5] },
        },
      ],
    });
    return session;
  });
}

describe('rig serialize/load round-trip', () => {
  it('preserves mesh, pins, positions, solver options, and poses', async () => {
    const session = await posedSession();
    const document = await serializeRig(session, { createdAt: FIXED_TIME });

    expect(document.format).toBe('big-rig');
    expect(document.version).toBe(1);
    expect(document.source.embeddedSvg).toBeNull();
    expect(document.pins).toHaveLength(1);
    expect(document.poses).toHaveLength(1);

    const loaded = await loadRig({ svg: SQUARE_SVG, rig: document });

    expect(loaded.mesh.vertices).toEqual(session.mesh.vertices);
    expect(loaded.mesh.triangles).toEqual(session.mesh.triangles);
    expect(loaded.mesh.generator).toEqual(session.mesh.generator);
    expect(loaded.mesh.stats.vertexCount).toBe(session.mesh.stats.vertexCount);
    expect(loaded.mesh.stats.triangleCount).toBe(session.mesh.stats.triangleCount);
    expect(loaded.mesh.stats.bbox).toEqual(session.mesh.stats.bbox);

    expect(loaded.pins).toEqual(session.pins);
    expect(loaded.pins[0]!.position).toEqual({ x: 8, y: 4.5 });
    expect(loaded.solver).toEqual(session.solver);
    expect(loaded.solver.type).toBe('arap');
    expect(loaded.solver.maxIterations).toBe(7);
    expect(loaded.solver.fallback).toBe('none');
    expect(loaded.solver.inversionPolicy).toBe('warn');
    expect(loaded.poses).toEqual(session.poses);

    expect(loaded.source.fileName).toBe('square.svg');
    expect(loaded.source.viewBox).toEqual(document.source.viewBox);
    expect(loaded.source.sha256).toBe(document.source.sha256);
    expect(loaded.source.embeddedSvg).toBeNull();
    // The paired source matches, so no mismatch warning is added.
    expect(
      loaded.warnings.some((warning) => warning.code === RIG_SOURCE_MISMATCH_WARNING_CODE),
    ).toBe(false);
  });

  it('loads an embedded canonical source without a separate SVG', async () => {
    const session = await posedSession();
    const document = await serializeRig(session, {
      embedSource: true,
      createdAt: FIXED_TIME,
    });

    expect(document.source.embeddedSvg).toBe(session.parsed.svgText);

    const loaded = await loadRig({ rig: document });

    expect(loaded.mesh.vertices).toEqual(session.mesh.vertices);
    expect(loaded.mesh.triangles).toEqual(session.mesh.triangles);
    expect(loaded.pins).toEqual(session.pins);
    expect(loaded.solver).toEqual(session.solver);
    expect(loaded.poses).toEqual(session.poses);
    expect(loaded.source.embeddedSvg).toBe(session.parsed.svgText);
    expect(
      loaded.warnings.some((warning) => warning.code === RIG_SOURCE_MISMATCH_WARNING_CODE),
    ).toBe(false);
  });

  it('loads a paired source from rig JSON text plus SVG text', async () => {
    const session = await posedSession();
    const document = await serializeRig(session, { createdAt: FIXED_TIME });

    const loaded = await loadRig({ svg: SQUARE_SVG, rig: JSON.stringify(document) });

    expect(loaded.pins).toEqual(session.pins);
    expect(loaded.poses).toEqual(session.poses);
    expect(loaded.mesh.vertices).toEqual(session.mesh.vertices);
  });

  it('defaults a missing cage to ink and round-trips an explicit outer cage', async () => {
    const legacyDocument = await serializeRig(syntheticSession(), { createdAt: FIXED_TIME });
    const legacyOptions = { ...legacyDocument.mesh.generator.options };
    delete legacyOptions.cage;
    const legacy = {
      ...legacyDocument,
      mesh: {
        ...legacyDocument.mesh,
        generator: { ...legacyDocument.mesh.generator, options: legacyOptions },
      },
    };

    const loadedLegacy = await loadRig({ svg: SQUARE_SVG, rig: legacy });
    expect(loadedLegacy.mesh.generator.options.cage).toBe('ink');

    const outerSession = await generatedSession();
    const outerDocument = await serializeRig(outerSession, { createdAt: FIXED_TIME });
    expect(outerDocument.mesh.generator.options.cage).toBe('outer');

    const loadedOuter = await loadRig({ svg: SQUARE_SVG, rig: outerDocument });
    expect(loadedOuter.mesh.generator).toEqual(outerSession.mesh.generator);
    expect(loadedOuter.mesh.generator.options.cage).toBe('outer');
  });

  it('round-trips influenceRadius and defaults a rig without it to "auto"', async () => {
    const session = await posedSession();
    session.setSolverOptions({ influenceRadius: 7.5 });
    const document = await serializeRig(session, { createdAt: FIXED_TIME });

    expect(document.solver.options.influenceRadius).toBe(7.5);

    const loaded = await loadRig({ svg: SQUARE_SVG, rig: document });
    expect(loaded.solver.influenceRadius).toBe(7.5);
    expect(loaded.solver).toEqual(session.solver);

    // `'auto'` is written explicitly, so it survives serialization too.
    session.setSolverOptions({ influenceRadius: 'auto' });
    const autoDocument = await serializeRig(session, { createdAt: FIXED_TIME });
    expect(autoDocument.solver.options.influenceRadius).toBe('auto');
    const autoLoaded = await loadRig({ svg: SQUARE_SVG, rig: autoDocument });
    expect(autoLoaded.solver.influenceRadius).toBe('auto');

    // A rig written before the field existed still loads with the default.
    const legacyOptions = { ...document.solver.options };
    delete (legacyOptions as { influenceRadius?: number | 'auto' }).influenceRadius;
    const legacy = {
      ...document,
      solver: { ...document.solver, options: legacyOptions },
    };
    expect(JSON.stringify(legacy)).not.toContain('influenceRadius');
    const legacyLoaded = await loadRig({ svg: SQUARE_SVG, rig: legacy });
    expect(legacyLoaded.solver.influenceRadius).toBe('auto');
  });

  it('round-trips influence, keeping local explicit and defaulting absent to "layer"', async () => {
    const session = await posedSession();
    session.setSolverOptions({ influence: 'local' });
    const document = await serializeRig(session, { createdAt: FIXED_TIME });

    expect(document.solver.options.influence).toBe('local');

    const loaded = await loadRig({ svg: SQUARE_SVG, rig: document });
    expect(loaded.solver.influence).toBe('local');
    expect(loaded.solver).toEqual(session.solver);

    // A rig written before the field existed loads with the whole-layer default.
    const legacyOptions = { ...document.solver.options };
    delete (legacyOptions as { influence?: 'local' | 'layer' }).influence;
    const legacy = {
      ...document,
      solver: { ...document.solver, options: legacyOptions },
    };
    expect(JSON.stringify(legacy)).not.toContain('"influence"');
    const legacyLoaded = await loadRig({ svg: SQUARE_SVG, rig: legacy });
    expect(legacyLoaded.solver.influence).toBe('layer');
  });

  it('reuses the stored mesh instead of regenerating it', async () => {
    const session = syntheticSession();
    const document = await serializeRig(session, { createdAt: FIXED_TIME });

    // A generated mesh for this square would have far more than four vertices.
    expect(document.mesh.vertices).toHaveLength(4);
    expect(document.mesh.generator.name).toBe('synthetic');

    const loaded = await loadRig({ svg: SQUARE_SVG, rig: document });

    expect(loaded.mesh.vertices).toHaveLength(4);
    expect(loaded.mesh.vertices).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ]);
    expect(loaded.mesh.triangles).toEqual([
      [0, 1, 2],
      [0, 2, 3],
    ]);
    expect(loaded.mesh.generator.name).toBe('synthetic');
  });

  it('serializes deterministically for identical state', async () => {
    const session = await posedSession();

    const first = await serializeRig(session, { createdAt: FIXED_TIME });
    const second = await serializeRig(session, { createdAt: FIXED_TIME });

    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it('restores a solved pose exactly', async () => {
    const session = await generatedSession();
    const pin = session.addPin({ x: 6.3, y: 3.7, name: 'Hand' });
    session.setPinPosition(pin.id, 8, 4);
    expect(session.isIdentity).toBe(false);

    const before = session.getDeformationField();
    const beforePositions = Array.from(before.positions);
    const exported = session.exportSVG();

    const document = await serializeRig(session, { createdAt: FIXED_TIME });
    const loaded = await loadRig({ svg: SQUARE_SVG, rig: document });

    const after = loaded.getDeformationField();
    expect(Array.from(after.positions)).toEqual(beforePositions);
    expect(loaded.exportSVG()).toBe(exported);
    expect(loaded.pins.map((loadedPin) => loadedPin.position)).toEqual(
      session.pins.map((sessionPin) => sessionPin.position),
    );
  });
});

describe('rig serialization prerequisites', () => {
  it('requires a source viewBox and accepts an explicit override', async () => {
    const parsed = parseSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">' +
        '<path d="M0 0 H10 V10 H0 Z" fill="#000"/></svg>',
    );
    expect(parsed.viewBox).toBeNull();

    const session = createSessionFromParsed(parsed, {
      source: { fileName: 'no-viewbox.svg' },
      mesh: syntheticMesh(),
    });

    await expect(serializeRig(session, { createdAt: FIXED_TIME })).rejects.toMatchObject({
      code: 'missing-source',
    });

    const document = await serializeRig(session, {
      createdAt: FIXED_TIME,
      viewBox: [0, 0, 10, 10],
    });
    expect(document.source.viewBox).toEqual([0, 0, 10, 10]);

    const loaded = await loadRig({
      svg: parsed.svgText,
      rig: document,
    });
    expect(loaded.mesh.vertices).toEqual(session.mesh.vertices);
  });

  it('requires a source file name and accepts an explicit override', async () => {
    const parsed = parseSvg(SQUARE_SVG);
    const session = createSessionFromParsed(parsed, { mesh: syntheticMesh() });
    expect(session.source.fileName).toBeNull();

    await expect(serializeRig(session, { createdAt: FIXED_TIME })).rejects.toMatchObject({
      code: 'missing-source',
    });

    const document = await serializeRig(session, {
      createdAt: FIXED_TIME,
      fileName: 'square.svg',
    });
    expect(document.source.fileName).toBe('square.svg');
  });
});
