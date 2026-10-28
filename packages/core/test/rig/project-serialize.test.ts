import { beforeAll, describe, expect, it } from 'vitest';

import {
  createRigProject,
  hashCanonicalSource,
  hashSvgSource,
  loadProject,
  parseRigDocument,
  serializeProject,
  RigSerializationError,
  type Pin,
  type PinGroup,
  type Pose,
  type RigProject,
  type RigSession,
} from '../../src/index';

const SQUARE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M0 0 H10 V10 H0 Z" fill="#000"/></svg>';

const FIXED_TIME = '2026-10-28T00:00:00.000Z';
const OTHER_TIME = '2026-10-29T12:34:56.000Z';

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

let canonicalSvg = '';
let canonicalHash = '';
let roundtripProject: RigProject;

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
    solver: { options: { maxIterations: 400, tolerance: 1e-4, weights: 'uniform' } },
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
    meta: { createdAt: FIXED_TIME, appVersion: '0.1.0' },
    ...overrides,
  };
}

interface SessionParts {
  parsed: RigSession['parsed'];
  mesh: RigSession['mesh'];
  pins: readonly Pin[];
  groups: readonly PinGroup[];
  poses: readonly Pose[];
}

/** Structural stand-in so tests can build states the session API would reject. */
function stubSession(base: RigSession, overrides: Partial<SessionParts>): RigSession {
  return {
    parsed: base.parsed,
    mesh: overrides.mesh ?? base.mesh,
    pins: overrides.pins ?? base.pins,
    groups: overrides.groups ?? base.groups,
    poses: overrides.poses ?? base.poses,
    solver: base.solver,
  } as unknown as RigSession;
}

function singleLayerProject(session: RigSession): RigProject {
  const base = roundtripProject.layers[0]!;
  return createRigProject({
    artboard: roundtripProject.artboard,
    layers: [{ ...base, session }],
  });
}

beforeAll(async () => {
  const hashed = await hashSvgSource(SQUARE_SVG);
  canonicalSvg = hashed.canonicalSvg;
  canonicalHash = hashed.sha256;

  roundtripProject = await loadProject({
    rig: project([
      baseLayer({
        pins: [
          pin('pin-1', 'Hand', { rest: [1, 2], position: [3, 4] }),
          pin('pin-2', 'Foot', { rest: [5, 6], position: [7, 8], fixed: true, meshVertex: 1 }),
        ],
        groups: [{ id: 'group-1', name: 'Limbs', pinIds: ['pin-1', 'pin-2'] }],
        poses: [
          { id: 'pose-1', name: 'Wave', positions: { 'pin-1': [5, 6], 'pin-2': [9, 10] } },
        ],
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
        visible: false,
        placement: { x: 3, y: -2, scale: 0.5 },
        source: source({ fileName: 'face.svg' }),
        pins: [pin('pin-3', 'Eye', { meshVertex: 2 })],
        groups: [],
        poses: [],
      }),
    ]),
  });
});

describe('serializeProject', () => {
  it('round-trips a two-layer project through serializeProject and loadProject', async () => {
    const document = await serializeProject(roundtripProject, { createdAt: FIXED_TIME });
    const reloaded = await loadProject({ rig: document });

    expect(reloaded.layers.map((layer) => layer.id)).toEqual(['layer-1', 'layer-2']);
    expect(reloaded.layers.map((layer) => layer.name)).toEqual(['body', 'face']);
    expect(reloaded.layers.map((layer) => layer.visible)).toEqual([true, false]);
    expect(reloaded.layers.map((layer) => layer.placement)).toEqual([
      { x: 0, y: 0, scale: 1 },
      { x: 3, y: -2, scale: 0.5 },
    ]);

    for (let index = 0; index < roundtripProject.layers.length; index += 1) {
      const original = roundtripProject.layers[index]!.session.snapshot();
      const restored = reloaded.layers[index]!.session.snapshot();
      expect(restored.mesh.vertices).toEqual(original.mesh.vertices);
      expect(restored.mesh.triangles).toEqual(original.mesh.triangles);
      expect(restored.pins).toEqual(original.pins);
      expect(restored.groups).toEqual(original.groups);
      expect(restored.poses).toEqual(original.poses);
      expect(restored.solver).toEqual(original.solver);
    }
  });

  it('always embeds both canonical sources with recomputed hashes', async () => {
    const document = await serializeProject(roundtripProject, { createdAt: FIXED_TIME });

    for (let index = 0; index < document.layers.length; index += 1) {
      const layer = document.layers[index]!;
      const projectLayer = roundtripProject.layers[index]!;
      expect(layer.source.embeddedSvg.length).toBeGreaterThan(0);
      expect(await hashCanonicalSource(layer.source.embeddedSvg)).toBe(layer.source.sha256);
      expect(layer.source.fileName).toBe(projectLayer.fileName);
      expect(layer.source.viewBox).toEqual([
        projectLayer.viewBox.x,
        projectLayer.viewBox.y,
        projectLayer.viewBox.width,
        projectLayer.viewBox.height,
      ]);
    }
  });

  it('is byte-identical for the same project and createdAt', async () => {
    const first = await serializeProject(roundtripProject, { createdAt: FIXED_TIME });
    const second = await serializeProject(roundtripProject, { createdAt: FIXED_TIME });

    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  it('changes only meta.createdAt when only the timestamp changes', async () => {
    const first = JSON.parse(
      JSON.stringify(await serializeProject(roundtripProject, { createdAt: FIXED_TIME })),
    ) as Record<string, unknown>;
    const second = JSON.parse(
      JSON.stringify(await serializeProject(roundtripProject, { createdAt: OTHER_TIME })),
    ) as Record<string, unknown>;

    expect((first['meta'] as { createdAt: string }).createdAt).toBe(FIXED_TIME);
    expect({
      ...first,
      meta: { ...(first['meta'] as object), createdAt: OTHER_TIME },
    }).toEqual(second);
  });

  it('rejects inconsistent sessions with the layer id and name in the message', async () => {
    const base = roundtripProject.layers[0]!;
    const firstPin = base.session.pins[0]!;
    const cases: RigSession[] = [
      stubSession(base.session, {
        pins: [firstPin, { ...firstPin, id: 'pin-2' }],
      }),
      stubSession(base.session, {
        pins: [{ ...firstPin, meshVertex: 999 }],
      }),
      stubSession(base.session, {
        groups: [{ id: 'group-1', name: 'Limbs', pinIds: ['ghost'] }],
      }),
    ];

    for (const session of cases) {
      await expect(
        serializeProject(singleLayerProject(session), { createdAt: FIXED_TIME }),
      ).rejects.toBeInstanceOf(RigSerializationError);
      await expect(
        serializeProject(singleLayerProject(session), { createdAt: FIXED_TIME }),
      ).rejects.toThrow(/layer "layer-1" \(body\)/);
    }
  });

  it('rejects an empty fileName or an invalid viewBox with a layer-specific message', async () => {
    const base = roundtripProject.layers[0]!;
    const emptyFileName: RigProject = {
      ...roundtripProject,
      layers: [{ ...base, fileName: '   ' }],
    };
    const invalidViewBox: RigProject = {
      ...roundtripProject,
      layers: [{ ...base, viewBox: { x: 0, y: 0, width: 0, height: 10 } }],
    };

    await expect(
      serializeProject(emptyFileName, { createdAt: FIXED_TIME }),
    ).rejects.toMatchObject({ code: 'missing-source' });
    await expect(
      serializeProject(emptyFileName, { createdAt: FIXED_TIME }),
    ).rejects.toThrow(/layer "layer-1"/);

    await expect(
      serializeProject(invalidViewBox, { createdAt: FIXED_TIME }),
    ).rejects.toMatchObject({ code: 'serialization-failed' });
    await expect(
      serializeProject(invalidViewBox, { createdAt: FIXED_TIME }),
    ).rejects.toThrow(/layer "layer-1"/);
  });

  it('drops poses that reference deleted pins and keeps valid groups', async () => {
    const base = roundtripProject.layers[0]!;
    const validPin = base.session.pins[0]!;
    const session = stubSession(base.session, {
      pins: [validPin],
      groups: [{ id: 'group-1', name: 'Limbs', pinIds: [validPin.id] }],
      poses: [
        {
          id: 'pose-1',
          name: 'Stale',
          positions: { [validPin.id]: [1, 2], ghost: [3, 4] },
        },
      ],
    });

    const document = await serializeProject(singleLayerProject(session), {
      createdAt: FIXED_TIME,
    });
    const layer = document.layers[0]!;

    expect(layer.poses).toEqual([
      { id: 'pose-1', name: 'Stale', positions: { [validPin.id]: [1, 2] } },
    ]);
    expect(layer.groups).toEqual([
      { id: 'group-1', name: 'Limbs', pinIds: [validPin.id] },
    ]);
  });

  it('omits empty groups and poses from the serialized shape', async () => {
    const document = await serializeProject(roundtripProject, { createdAt: FIXED_TIME });
    const face = document.layers[1]!;

    expect('groups' in face).toBe(false);
    expect('poses' in face).toBe(false);
  });

  it('produces a document the schema accepts', async () => {
    const document = await serializeProject(roundtripProject, { createdAt: FIXED_TIME });

    expect(() => parseRigDocument(document)).not.toThrow();
    expect(document.format).toBe('big-rig');
    expect(document.version).toBe(3);
    expect(document.artboard.viewBox).toEqual([0, 0, 10, 10]);
  });
});
