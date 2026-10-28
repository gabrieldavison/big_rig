import { describe, expect, it } from 'vitest';

import {
  createRigProject,
  createSessionFromParsed,
  loadProject,
  parseSvg,
  serializeProject,
  type RigDocument,
  type RigSession,
} from '../../src/index';
import {
  FIXED_TIME,
  generatedSession,
  projectLayerFromSession,
  singleLayerProject,
  SQUARE_SVG,
  syntheticMesh,
  syntheticSession,
} from './helpers';

function serializeSession(session: RigSession): Promise<RigDocument> {
  return serializeProject(singleLayerProject(session), { createdAt: FIXED_TIME });
}

function posedSession(): Promise<RigSession> {
  return generatedSession().then((session) => {
    const pin = session.addPin({ x: 6.3, y: 3.7, name: 'Hand' });
    session.setPinPosition(pin.id, 8, 4.5);
    session.setSolverOptions({
      maxIterations: 7,
      tolerance: 1e-4,
      weights: 'uniform',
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

function layerOf(document: RigDocument) {
  return document.layers[0]!;
}

describe('project serialize/load round-trip', () => {
  it('preserves mesh, pins, positions, solver options, and poses', async () => {
    const session = await posedSession();
    const document = await serializeSession(session);

    expect(document.format).toBe('big-rig');
    expect(document.version).toBe(3);
    expect(document.layers).toHaveLength(1);
    expect(layerOf(document).source.embeddedSvg.length).toBeGreaterThan(0);
    expect(layerOf(document).pins).toHaveLength(1);
    expect(layerOf(document).poses).toHaveLength(1);

    const loadedProject = await loadProject({ rig: document });
    const loaded = loadedProject.layers[0]!.session;

    expect(loaded.mesh.vertices).toEqual(session.mesh.vertices);
    expect(loaded.mesh.triangles).toEqual(session.mesh.triangles);
    expect(loaded.mesh.generator).toEqual(session.mesh.generator);
    expect(loaded.mesh.stats.vertexCount).toBe(session.mesh.stats.vertexCount);
    expect(loaded.mesh.stats.triangleCount).toBe(session.mesh.stats.triangleCount);
    expect(loaded.mesh.stats.bbox).toEqual(session.mesh.stats.bbox);

    expect(loaded.pins).toEqual(session.pins);
    expect(loaded.pins[0]!.position).toEqual({ x: 8, y: 4.5 });
    expect(loaded.solver).toEqual(session.solver);
    expect(loaded.solver.maxIterations).toBe(7);
    expect(loaded.poses).toEqual(session.poses);

    expect(loaded.source.fileName).toBe('square.svg');
    expect(loaded.source.viewBox).toEqual(layerOf(document).source.viewBox);
    expect(loaded.source.sha256).toBe(layerOf(document).source.sha256);
    expect(loaded.source.embeddedSvg).toBe(layerOf(document).source.embeddedSvg);
    expect(
      loaded.warnings.some((warning) => warning.code === 'rig-source-hash-mismatch'),
    ).toBe(false);
  });

  it('loads a project from JSON text', async () => {
    const session = await posedSession();
    const document = await serializeSession(session);

    const loadedProject = await loadProject({ rig: JSON.stringify(document) });
    const loaded = loadedProject.layers[0]!.session;

    expect(loaded.pins).toEqual(session.pins);
    expect(loaded.poses).toEqual(session.poses);
    expect(loaded.mesh.vertices).toEqual(session.mesh.vertices);
  });

  it('round-trips two independent layers', async () => {
    const body = syntheticSession();
    const bodyPin = body.addPin({ x: 7, y: 3, name: 'Hand' });
    body.setPinPosition(bodyPin.id, 8, 4);
    const face = syntheticSession();
    const facePin = face.addPin({ x: 2, y: 2, name: 'Eye' });

    const project = createRigProject({
      artboard: { x: 0, y: 0, width: 10, height: 10 },
      layers: [
        projectLayerFromSession(body, { id: 'layer-1', name: 'body' }),
        projectLayerFromSession(face, {
          id: 'layer-2',
          name: 'face',
          fileName: 'face.svg',
          placement: { x: 2, y: 3, scale: 0.5 },
        }),
      ],
    });
    const document = await serializeProject(project, { createdAt: FIXED_TIME });
    const loaded = await loadProject({ rig: document });

    expect(loaded.layers.map((entry) => entry.name)).toEqual(['body', 'face']);
    expect(loaded.layers.map((entry) => entry.placement)).toEqual([
      { x: 0, y: 0, scale: 1 },
      { x: 2, y: 3, scale: 0.5 },
    ]);
    expect(loaded.layers[0]!.session.pins).toEqual(body.pins);
    expect(loaded.layers[1]!.session.pins).toEqual(face.pins);

    const faceBefore = loaded.layers[1]!.session.snapshot();
    loaded.layers[0]!.session.setPinPosition(bodyPin.id, 9, 9);
    expect(loaded.layers[1]!.session.snapshot()).toEqual(faceBefore);
    expect(
      loaded.layers[0]!.session.pins.find((pin) => pin.id === bodyPin.id)!.position,
    ).toEqual({ x: 9, y: 9 });
    expect(facePin.id).toBe('pin-1');
  });

  it('defaults a missing cage to ink and round-trips an explicit outer cage', async () => {
    const legacyDocument = await serializeSession(syntheticSession());
    const legacyLayer = layerOf(legacyDocument);
    const legacyOptions = { ...legacyLayer.mesh.generator.options };
    delete (legacyOptions as { cage?: 'ink' | 'outer' }).cage;
    const legacy: RigDocument = {
      ...legacyDocument,
      layers: [
        {
          ...legacyLayer,
          mesh: {
            ...legacyLayer.mesh,
            generator: { ...legacyLayer.mesh.generator, options: legacyOptions },
          },
        },
      ],
    };

    const loadedLegacy = (await loadProject({ rig: legacy })).layers[0]!.session;
    expect(loadedLegacy.mesh.generator.options.cage).toBe('ink');

    const outerSession = await generatedSession();
    const outerDocument = await serializeSession(outerSession);
    expect(layerOf(outerDocument).mesh.generator.options.cage).toBe('outer');

    const loadedOuter = (await loadProject({ rig: outerDocument })).layers[0]!.session;
    expect(loadedOuter.mesh.generator).toEqual(outerSession.mesh.generator);
    expect(loadedOuter.mesh.generator.options.cage).toBe('outer');
  });

  it('round-trips influenceRadius and defaults a layer without it to "auto"', async () => {
    const session = await posedSession();
    session.setSolverOptions({ influenceRadius: 7.5 });
    const document = await serializeSession(session);

    expect(layerOf(document).solver.options.influenceRadius).toBe(7.5);

    const loaded = (await loadProject({ rig: document })).layers[0]!.session;
    expect(loaded.solver.influenceRadius).toBe(7.5);
    expect(loaded.solver).toEqual(session.solver);

    session.setSolverOptions({ influenceRadius: 'auto' });
    const autoDocument = await serializeSession(session);
    expect(layerOf(autoDocument).solver.options.influenceRadius).toBe('auto');
    const autoLoaded = (await loadProject({ rig: autoDocument })).layers[0]!.session;
    expect(autoLoaded.solver.influenceRadius).toBe('auto');

    const layer = layerOf(document);
    const legacyOptions = { ...layer.solver.options };
    delete (legacyOptions as { influenceRadius?: number | 'auto' }).influenceRadius;
    const legacy: RigDocument = {
      ...document,
      layers: [
        { ...layer, solver: { ...layer.solver, options: legacyOptions } },
      ],
    };
    expect(JSON.stringify(legacy)).not.toContain('influenceRadius');
    const legacyLoaded = (await loadProject({ rig: legacy })).layers[0]!.session;
    expect(legacyLoaded.solver.influenceRadius).toBe('auto');
  });

  it('round-trips influence, keeping local explicit and defaulting absent to "layer"', async () => {
    const session = await posedSession();
    session.setSolverOptions({ influence: 'local' });
    const document = await serializeSession(session);

    expect(layerOf(document).solver.options.influence).toBe('local');

    const loaded = (await loadProject({ rig: document })).layers[0]!.session;
    expect(loaded.solver.influence).toBe('local');
    expect(loaded.solver).toEqual(session.solver);

    const layer = layerOf(document);
    const legacyOptions = { ...layer.solver.options };
    delete (legacyOptions as { influence?: 'local' | 'layer' }).influence;
    const legacy: RigDocument = {
      ...document,
      layers: [
        { ...layer, solver: { ...layer.solver, options: legacyOptions } },
      ],
    };
    expect(JSON.stringify(legacy)).not.toContain('"influence"');
    const legacyLoaded = (await loadProject({ rig: legacy })).layers[0]!.session;
    expect(legacyLoaded.solver.influence).toBe('layer');
  });

  it('reuses the stored mesh instead of regenerating it', async () => {
    const session = syntheticSession();
    const document = await serializeSession(session);

    // A generated mesh for this square would have far more than four vertices.
    expect(layerOf(document).mesh.vertices).toHaveLength(4);
    expect(layerOf(document).mesh.generator.name).toBe('synthetic');

    const loaded = (await loadProject({ rig: document })).layers[0]!.session;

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

    const first = await serializeSession(session);
    const second = await serializeSession(session);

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

    const document = await serializeSession(session);
    const loaded = (await loadProject({ rig: document })).layers[0]!.session;

    const after = loaded.getDeformationField();
    expect(Array.from(after.positions)).toEqual(beforePositions);
    expect(loaded.exportSVG()).toBe(exported);
    expect(loaded.pins.map((loadedPin) => loadedPin.position)).toEqual(
      session.pins.map((sessionPin) => sessionPin.position),
    );
  });
});

describe('project serialization prerequisites', () => {
  it('accepts an explicit working viewBox when the source has none', async () => {
    const parsed = parseSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">' +
        '<path d="M0 0 H10 V10 H0 Z" fill="#000"/></svg>',
    );
    expect(parsed.viewBox).toBeNull();

    const session = createSessionFromParsed(parsed, {
      source: { fileName: 'no-viewbox.svg' },
      mesh: syntheticMesh(),
    });

    const project = singleLayerProject(session, {
      fileName: 'no-viewbox.svg',
      viewBox: { x: 0, y: 0, width: 10, height: 10 },
    });
    const document = await serializeProject(project, { createdAt: FIXED_TIME });
    expect(layerOf(document).source.viewBox).toEqual([0, 0, 10, 10]);

    const loaded = (await loadProject({ rig: document })).layers[0]!.session;
    expect(loaded.mesh.vertices).toEqual(session.mesh.vertices);
  });

  it('accepts an explicit file name when the session has none', async () => {
    const session = createSessionFromParsed(parseSvg(SQUARE_SVG), {
      mesh: syntheticMesh(),
    });
    expect(session.source.fileName).toBeNull();

    const document = await serializeProject(
      singleLayerProject(session, { fileName: 'square.svg' }),
      { createdAt: FIXED_TIME },
    );
    expect(layerOf(document).source.fileName).toBe('square.svg');

    const missingName = singleLayerProject(session, { fileName: 'square.svg' });
    const invalid = {
      ...missingName,
      layers: [{ ...missingName.layers[0]!, fileName: '   ' }],
    };
    await expect(
      serializeProject(invalid, { createdAt: FIXED_TIME }),
    ).rejects.toMatchObject({ code: 'missing-source' });
  });
});
