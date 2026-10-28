import { beforeAll, describe, expect, it } from 'vitest';

import {
  createRigProject,
  hashSvgSource,
  loadProject,
  RIG_SOURCE_HASH_MISMATCH_WARNING_CODE,
  RIG_VIEWBOX_MISMATCH_WARNING_CODE,
  RigValidationError,
  RigVersionError,
  type ProjectLayer,
  type RigProject,
} from '../../src/index';

const SQUARE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M0 0 H10 V10 H0 Z" fill="#000"/></svg>';

const MESH = {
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
    [0, 10],
  ],
  triangles: [
    [0, 1, 2],
    [0, 2, 3],
  ],
};

const SOLVER = {
  options: {
    maxIterations: 400,
    tolerance: 1e-4,
    weights: 'uniform',
  },
};

let canonicalSvg = '';
let canonicalHash = '';
let validProject: RigProject;

function source(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    fileName: 'body.svg',
    sha256: canonicalHash,
    viewBox: [0, 0, 10, 10],
    embeddedSvg: canonicalSvg,
    ...overrides,
  };
}

function pin(
  id: string,
  name: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    name,
    rest: [0, 0],
    position: [0, 0],
    fixed: false,
    strength: 1,
    meshVertex: 0,
    ...overrides,
  };
}

function baseLayer(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'layer-1',
    name: 'body',
    visible: true,
    placement: { x: 0, y: 0, scale: 1 },
    source: source(),
    mesh: MESH,
    pins: [],
    solver: SOLVER,
    ...overrides,
  };
}

function project(
  layers: readonly unknown[],
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    format: 'big-rig',
    version: 3,
    artboard: { viewBox: [0, 0, 10, 10] },
    layers,
    meta: { createdAt: '2026-10-28T00:00:00.000Z', appVersion: '0.1.0' },
    ...overrides,
  };
}

beforeAll(async () => {
  const hashed = await hashSvgSource(SQUARE_SVG);
  canonicalSvg = hashed.canonicalSvg;
  canonicalHash = hashed.sha256;
  validProject = await loadProject({ rig: project([baseLayer()]) });
});

describe('loadProject', () => {
  it('loads a two-layer project preserving order, ids, names, visibility, and placement', async () => {
    const loaded = await loadProject({
      rig: project([
        baseLayer({
          id: 'layer-1',
          name: 'body',
          visible: true,
          placement: { x: 0, y: 0, scale: 1 },
        }),
        baseLayer({
          id: 'layer-2',
          name: 'face',
          visible: false,
          placement: { x: 3, y: -2, scale: 0.5 },
          source: source({ fileName: 'face.svg' }),
        }),
      ]),
    });

    expect(loaded.layers.map((layer) => layer.id)).toEqual(['layer-1', 'layer-2']);
    expect(loaded.layers.map((layer) => layer.name)).toEqual(['body', 'face']);
    expect(loaded.layers.map((layer) => layer.visible)).toEqual([true, false]);
    expect(loaded.layers[1]!.placement).toEqual({ x: 3, y: -2, scale: 0.5 });
    expect(loaded.layers.map((layer) => layer.fileName)).toEqual(['body.svg', 'face.svg']);
    expect(loaded.layers.map((layer) => layer.viewBox)).toEqual([
      { x: 0, y: 0, width: 10, height: 10 },
      { x: 0, y: 0, width: 10, height: 10 },
    ]);
  });

  it('restores each layer state from the stored values with independent sessions', async () => {
    const loaded = await loadProject({
      rig: project([
        baseLayer({
          pins: [pin('pin-1', 'Hand', { rest: [1, 2], position: [3, 4] })],
          groups: [{ id: 'group-1', name: 'Hands', pinIds: ['pin-1'] }],
          poses: [{ id: 'pose-1', name: 'Wave', positions: { 'pin-1': [5, 6] } }],
          solver: {
            options: {
              maxIterations: 120,
              tolerance: 1e-3,
              weights: 'uniform',
              influenceRadius: 4,
              influence: 'local',
            },
          },
        }),
        baseLayer({
          id: 'layer-2',
          name: 'face',
          pins: [pin('pin-2', 'Eye', { meshVertex: 2 })],
          groups: [],
          poses: [],
        }),
      ]),
    });

    const [body, face] = loaded.layers as [ProjectLayer, ProjectLayer];
    const bodyState = body.session.snapshot();
    const faceState = face.session.snapshot();

    expect(bodyState.pins.map(({ id, name, rest, position, meshVertex }) => ({
      id,
      name,
      rest,
      position,
      meshVertex,
    }))).toEqual([
      { id: 'pin-1', name: 'Hand', rest: { x: 1, y: 2 }, position: { x: 3, y: 4 }, meshVertex: 0 },
    ]);
    expect(bodyState.groups).toEqual([{ id: 'group-1', name: 'Hands', pinIds: ['pin-1'] }]);
    expect(bodyState.poses).toEqual([
      { id: 'pose-1', name: 'Wave', positions: { 'pin-1': [5, 6] } },
    ]);
    expect(body.session.solver.maxIterations).toBe(120);
    expect(body.session.solver.tolerance).toBe(1e-3);
    expect(body.session.solver.influenceRadius).toBe(4);
    expect(body.session.solver.influence).toBe('local');
    expect(bodyState.mesh.vertices).toEqual(MESH.vertices.map(([x, y]) => ({ x, y })));
    expect(bodyState.mesh.triangles).toEqual(MESH.triangles);

    expect(faceState.pins.map(({ id, name, meshVertex }) => ({ id, name, meshVertex }))).toEqual([
      { id: 'pin-2', name: 'Eye', meshVertex: 2 },
    ]);
    expect(faceState.groups).toEqual([]);
    expect(faceState.poses).toEqual([]);

    const faceBefore = face.session.snapshot();
    body.session.setPinPosition('pin-1', 8, 9);
    expect(face.session.snapshot()).toEqual(faceBefore);
  });

  it('reuses a hand-authored mesh exactly and does not regenerate it', async () => {
    const loaded = await loadProject({ rig: project([baseLayer()]) });
    const state = loaded.layers[0]!.session.snapshot();

    expect(state.mesh.vertices).toEqual(MESH.vertices.map(([x, y]) => ({ x, y })));
    expect(state.mesh.triangles).toEqual(MESH.triangles);
    expect(state.warnings.some((warning) => warning.code === 'mesh-auto-coarsened')).toBe(false);
  });

  it('warns about a tampered source hash on that layer only', async () => {
    const loaded = await loadProject({
      rig: project([
        baseLayer(),
        baseLayer({
          id: 'layer-2',
          name: 'face',
          source: source({ sha256: '0'.repeat(64) }),
        }),
      ]),
    });

    const [body, face] = loaded.layers as [ProjectLayer, ProjectLayer];
    expect(
      body.session.warnings.some(
        (warning) => warning.code === RIG_SOURCE_HASH_MISMATCH_WARNING_CODE,
      ),
    ).toBe(false);
    const mismatch = face.session.warnings.find(
      (warning) => warning.code === RIG_SOURCE_HASH_MISMATCH_WARNING_CODE,
    );
    expect(mismatch?.message).toMatch(/The embedded SVG for layer "face"/);
  });

  it('warns when a layer source viewBox differs from the embedded SVG', async () => {
    const loaded = await loadProject({
      rig: project([baseLayer({ source: source({ viewBox: [0, 0, 20, 20] }) })]),
    });

    expect(
      loaded.layers[0]!.session.warnings.some(
        (warning) => warning.code === RIG_VIEWBOX_MISMATCH_WARNING_CODE,
      ),
    ).toBe(true);
  });

  it('normalizes duplicate and blank pin names per layer before validation', async () => {
    const loaded = await loadProject({
      rig: project([
        baseLayer({
          pins: [
            pin('pin-1', 'Arm'),
            pin('pin-2', 'Arm', { meshVertex: 1 }),
            pin('pin-3', '   ', { meshVertex: 2 }),
          ],
        }),
        baseLayer({
          id: 'layer-2',
          name: 'face',
          pins: [pin('pin-4', 'Arm', { meshVertex: 1 })],
        }),
      ]),
    });

    const [body, face] = loaded.layers as [ProjectLayer, ProjectLayer];
    expect(body.session.pins.map((entry) => entry.name)).toEqual(['Arm', 'Arm 2', 'Pin 3']);
    const warning = body.session.warnings.find(
      (entry) => entry.code === 'rig-names-disambiguated',
    );
    expect(warning?.message).toMatch(/layer "body"/);
    expect(
      face.session.warnings.some((entry) => entry.code === 'rig-names-disambiguated'),
    ).toBe(false);
    expect(face.session.pins.map((entry) => entry.name)).toEqual(['Arm']);
  });

  it('reports an invalid second-layer mesh with the layer named', async () => {
    const badMesh = {
      ...MESH,
      triangles: [
        [0, 0, 1],
        [0, 2, 3],
      ],
    };

    await expect(
      loadProject({
        rig: project([baseLayer(), baseLayer({ id: 'layer-2', name: 'face', mesh: badMesh })]),
      }),
    ).rejects.toMatchObject({ code: 'invalid-mesh' });
  });

  it('keeps out-of-range pin meshVertex layer-scoped in the schema error', async () => {
    await expect(
      loadProject({
        rig: project([
          baseLayer(),
          baseLayer({
            id: 'layer-2',
            name: 'face',
            pins: [pin('pin-2', 'Eye', { meshVertex: 99 })],
          }),
        ]),
      }),
    ).rejects.toThrow(/layers\.1\.pins\.0\.meshVertex/);
  });

  it('reports a malformed embedded SVG with the layer named', async () => {
    await expect(
      loadProject({
        rig: project([
          baseLayer({
            id: 'layer-1',
            name: 'body',
            source: source({ embeddedSvg: '<svg><path' }),
          }),
        ]),
      }),
    ).rejects.toThrow(/layer "layer-1"/);
  });

  it('rejects v2/v4 with RigVersionError and an empty layers array with the schema', async () => {
    await expect(loadProject({ rig: project([baseLayer()], { version: 2 }) })).rejects.toBeInstanceOf(
      RigVersionError,
    );
    await expect(loadProject({ rig: project([baseLayer()], { version: 4 }) })).rejects.toBeInstanceOf(
      RigVersionError,
    );
    await expect(loadProject({ rig: project([]) })).rejects.toBeInstanceOf(RigValidationError);
  });

  it('does not mutate the input document', async () => {
    const raw = project([
      baseLayer({
        pins: [pin('pin-1', 'Arm'), pin('pin-2', 'Arm', { meshVertex: 1 })],
      }),
    ]);
    const before = JSON.parse(JSON.stringify(raw)) as unknown;

    await loadProject({ rig: raw });

    expect(raw).toEqual(before);
  });
});

describe('createRigProject', () => {
  function layerWith(overrides: Partial<ProjectLayer>): ProjectLayer {
    return { ...validProject.layers[0]!, ...overrides };
  }

  const artboard = { x: 0, y: 0, width: 10, height: 10 };

  it('rejects an invalid artboard', () => {
    expect(() =>
      createRigProject({
        artboard: { x: 0, y: 0, width: 0, height: 10 },
        layers: [validProject.layers[0]!],
      }),
    ).toThrow(/artboard\.viewBox/);
  });

  it('rejects an empty layer list', () => {
    expect(() => createRigProject({ artboard, layers: [] })).toThrow(/at least one layer/);
  });

  it('rejects duplicate ids and duplicate or blank names', () => {
    const base = validProject.layers[0]!;
    expect(() =>
      createRigProject({
        artboard,
        layers: [base, layerWith({ id: base.id, name: 'other' })],
      }),
    ).toThrow(/duplicate layer id/);
    expect(() =>
      createRigProject({
        artboard,
        layers: [base, layerWith({ id: 'layer-2', name: ` ${base.name} ` })],
      }),
    ).toThrow(/duplicate layer name/);
    expect(() =>
      createRigProject({ artboard, layers: [layerWith({ name: '   ' })] }),
    ).toThrow(/non-empty/);
  });

  it('rejects invalid placement, empty fileName, and invalid viewBox', () => {
    expect(() =>
      createRigProject({
        artboard,
        layers: [layerWith({ placement: { x: 0, y: 0, scale: 0 } })],
      }),
    ).toThrow(/placement\.scale/);
    expect(() =>
      createRigProject({
        artboard,
        layers: [layerWith({ placement: { x: Number.POSITIVE_INFINITY, y: 0, scale: 1 } })],
      }),
    ).toThrow(/placement\.x/);
    expect(() =>
      createRigProject({ artboard, layers: [layerWith({ fileName: '   ' })] }),
    ).toThrow(/fileName/);
    expect(() =>
      createRigProject({
        artboard,
        layers: [layerWith({ viewBox: { x: 0, y: 0, width: 0, height: 10 } })],
      }),
    ).toThrow(/viewBox/);
  });

  it('looks layers up case-sensitively and preserves layer order', () => {
    const second = layerWith({ id: 'layer-2', name: 'face' });
    const built = createRigProject({
      artboard,
      layers: [validProject.layers[0]!, second],
    });

    expect(built.layers.map((layer) => layer.id)).toEqual(['layer-1', 'layer-2']);
    expect(built.layerById('layer-2')?.name).toBe('face');
    expect(built.layerById('missing')).toBeUndefined();
    expect(built.layerByName('face')?.id).toBe('layer-2');
    expect(built.layerByName('FACE')).toBeUndefined();
    expect(built.layerByName('missing')).toBeUndefined();
  });
});
