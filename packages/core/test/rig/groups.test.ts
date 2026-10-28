/// <reference types="node" />

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  createRigProject,
  createSessionFromParsed,
  loadProject,
  parseRigDocument,
  parseSvg,
  serializeProject,
  type PinGroup,
  type RigDocument,
  type RigSession,
} from '../../src/index';
import {
  FIXED_TIME,
  projectLayerFromSession,
  singleLayerProject,
  SQUARE_SVG,
  syntheticSession,
} from './helpers';

function sessionWithPins(): RigSession {
  const source = syntheticSession();
  source.addPin({ x: 7, y: 3, name: 'Hand' });
  source.addPin({ x: 2, y: 2, name: 'Foot' });
  return createSessionFromParsed(parseSvg(SQUARE_SVG), {
    source: { fileName: 'square.svg' },
    mesh: source.mesh,
    pins: source.pins,
  });
}

function groupSession(groups: readonly PinGroup[]): RigSession {
  const source = sessionWithPins();
  return createSessionFromParsed(parseSvg(SQUARE_SVG), {
    source: { fileName: 'square.svg' },
    mesh: source.mesh,
    pins: source.pins,
    groups,
  });
}

async function pinDocument(): Promise<RigDocument> {
  return serializeProject(singleLayerProject(sessionWithPins()), {
    createdAt: FIXED_TIME,
  });
}

async function groupDocument(): Promise<RigDocument> {
  return serializeProject(
    singleLayerProject(
      groupSession([
        { id: 'group-1', name: 'Hands', pinIds: ['pin-2', 'pin-1'] },
        { id: 'group-2', name: 'Empty', pinIds: [] },
      ]),
    ),
    { createdAt: FIXED_TIME },
  );
}

function withLayer(
  document: RigDocument,
  patch: Partial<RigDocument['layers'][number]>,
): RigDocument {
  return {
    ...document,
    layers: [{ ...document.layers[0]!, ...patch }],
  };
}

describe('rig group schema (layer-scoped)', () => {
  it('parses groups and preserves IDs, names, and member order', async () => {
    const document = await groupDocument();
    const parsed = parseRigDocument(document);

    expect(parsed.layers[0]!.groups).toEqual([
      { id: 'group-1', name: 'Hands', pinIds: ['pin-2', 'pin-1'] },
      { id: 'group-2', name: 'Empty', pinIds: [] },
    ]);
  });

  it('rejects duplicate pin names within the layer', async () => {
    const document = await pinDocument();
    const [first, second] = document.layers[0]!.pins;

    expect(() =>
      parseRigDocument(
        withLayer(document, {
          pins: [{ ...first!, name: 'Same' }, { ...second!, name: 'Same' }],
        }),
      ),
    ).toThrow(/layers\.0\.pins\.1\.name: Duplicate pin name "Same"/);
  });

  it('rejects blank pin names', async () => {
    const document = await pinDocument();
    const pin = document.layers[0]!.pins[0]!;

    expect(() =>
      parseRigDocument(withLayer(document, { pins: [{ ...pin, name: '' }] })),
    ).toThrow(/layers\.0\.pins\.0\.name/);
  });

  it('rejects duplicate group IDs', async () => {
    const document = await groupDocument();

    expect(() =>
      parseRigDocument(
        withLayer(document, {
          groups: [
            { id: 'group-1', name: 'Hands', pinIds: ['pin-1'] },
            { id: 'group-1', name: 'Feet', pinIds: ['pin-2'] },
          ],
        }),
      ),
    ).toThrow(/layers\.0\.groups\.1\.id: Duplicate group ID "group-1"/);
  });

  it('rejects duplicate group names', async () => {
    const document = await groupDocument();

    expect(() =>
      parseRigDocument(
        withLayer(document, {
          groups: [
            { id: 'group-1', name: 'Hands', pinIds: ['pin-1'] },
            { id: 'group-2', name: 'Hands', pinIds: ['pin-2'] },
          ],
        }),
      ),
    ).toThrow(/layers\.0\.groups\.1\.name: Duplicate group name "Hands"/);
  });

  it('rejects an unknown group member pin', async () => {
    const document = await groupDocument();

    expect(() =>
      parseRigDocument(
        withLayer(document, {
          groups: [{ id: 'group-1', name: 'Hands', pinIds: ['pin-99'] }],
        }),
      ),
    ).toThrow(
      /layers\.0\.groups\.0\.pinIds\.0: Group "group-1" references pin "pin-99"/,
    );
  });

  it('rejects duplicate members within one group', async () => {
    const document = await groupDocument();

    expect(() =>
      parseRigDocument(
        withLayer(document, {
          groups: [{ id: 'group-1', name: 'Hands', pinIds: ['pin-1', 'pin-1'] }],
        }),
      ),
    ).toThrow(
      /layers\.0\.groups\.0\.pinIds\.1: Group "group-1" lists pin "pin-1" more than once/,
    );
  });

  it('rejects a group that references a pin from another layer', async () => {
    const document = await pinDocument();
    const first = document.layers[0]!;
    const second = {
      ...first,
      id: 'layer-2',
      name: 'face',
      pins: [{ ...first.pins[0]!, id: 'pin-3', name: 'Eye' }],
      groups: undefined,
    };
    const crossLayer: RigDocument = {
      ...document,
      layers: [
        {
          ...first,
          groups: [{ id: 'group-1', name: 'Hands', pinIds: ['pin-3'] }],
        },
        second,
      ],
    };

    expect(() => parseRigDocument(crossLayer)).toThrow(
      /layers\.0\.groups\.0\.pinIds\.0: Group "group-1" references pin "pin-3"/,
    );
  });

  it('allows a pin and a group to share a name', async () => {
    const document = await groupDocument();

    expect(() =>
      parseRigDocument(
        withLayer(document, {
          groups: [{ id: 'group-1', name: 'Hand', pinIds: ['pin-1'] }],
        }),
      ),
    ).not.toThrow();
  });

  it('allows an empty group', async () => {
    const document = await pinDocument();
    const parsed = parseRigDocument(
      withLayer(document, {
        groups: [{ id: 'group-1', name: 'Empty', pinIds: [] }],
      }),
    );
    expect(parsed.layers[0]!.groups).toEqual([
      { id: 'group-1', name: 'Empty', pinIds: [] },
    ]);
  });
});

describe('rig group serialization', () => {
  it('omits the groups key when the layer has no groups', async () => {
    const document = await serializeProject(singleLayerProject(syntheticSession()), {
      createdAt: FIXED_TIME,
    });
    expect('groups' in document.layers[0]!).toBe(false);
    expect(JSON.stringify(document)).not.toContain('"groups"');
  });

  it('serializes groups in session order with membership order', async () => {
    const session = groupSession([
      { id: 'group-2', name: 'Feet', pinIds: ['pin-1'] },
      { id: 'group-1', name: 'Hands', pinIds: ['pin-2', 'pin-1'] },
    ]);
    const document = await serializeProject(singleLayerProject(session), {
      createdAt: FIXED_TIME,
    });

    expect(document.layers[0]!.groups).toEqual([
      { id: 'group-2', name: 'Feet', pinIds: ['pin-1'] },
      { id: 'group-1', name: 'Hands', pinIds: ['pin-2', 'pin-1'] },
    ]);
    expect(() => parseRigDocument(document)).not.toThrow();
  });

  it('round-trips groups through serializeProject and loadProject', async () => {
    const document = await groupDocument();
    const loaded = await loadProject({ rig: document });

    expect(loaded.layers[0]!.session.groups).toEqual([
      { id: 'group-1', name: 'Hands', pinIds: ['pin-2', 'pin-1'] },
      { id: 'group-2', name: 'Empty', pinIds: [] },
    ]);
  });

  it('keeps groups and memberships independent per layer', async () => {
    const body = groupSession([
      { id: 'group-1', name: 'Hands', pinIds: ['pin-1'] },
    ]);
    const face = sessionWithPins();
    const project = createRigProject({
      artboard: { x: 0, y: 0, width: 10, height: 10 },
      layers: [
        projectLayerFromSession(body, { id: 'layer-1', name: 'body' }),
        projectLayerFromSession(face, {
          id: 'layer-2',
          name: 'face',
          fileName: 'face.svg',
        }),
      ],
    });
    const document = await serializeProject(project, { createdAt: FIXED_TIME });
    const loaded = await loadProject({ rig: document });

    expect(loaded.layers[0]!.session.groups).toEqual([
      { id: 'group-1', name: 'Hands', pinIds: ['pin-1'] },
    ]);
    expect(loaded.layers[1]!.session.groups).toEqual([]);
  });
});

describe('rig group load', () => {
  it('loads a layer without groups as an empty group list', async () => {
    const document = await serializeProject(singleLayerProject(syntheticSession()), {
      createdAt: FIXED_TIME,
    });
    const loaded = await loadProject({ rig: document });
    expect(loaded.layers[0]!.session.groups).toEqual([]);
  });

  it('loads stored groups and lets translateGroup move their members', async () => {
    const document = await groupDocument();
    const loaded = await loadProject({ rig: document });
    const session = loaded.layers[0]!.session;

    expect(session.groups.map((group) => group.name)).toEqual(['Hands', 'Empty']);
    expect(session.groups[0]!.pinIds).toEqual(['pin-2', 'pin-1']);

    const before = session.pins.map((pin) => ({ ...pin.position }));
    session.translateGroup('Hands', 2, -1);
    expect(session.pins.map((pin) => pin.position)).toEqual([
      { x: before[0]!.x + 2, y: before[0]!.y - 1 },
      { x: before[1]!.x + 2, y: before[1]!.y - 1 },
    ]);
  });

  it('normalizes duplicate and blank pin/group names with one layer warning', async () => {
    const document = await groupDocument();
    const [first, second] = document.layers[0]!.pins;
    const tampered = withLayer(document, {
      pins: [{ ...first!, name: 'Dup' }, { ...second!, name: 'Dup' }],
      groups: [
        { id: 'group-1', name: '', pinIds: ['pin-1', 'pin-2'] },
        { id: 'group-2', name: 'Dup', pinIds: ['pin-1'] },
      ],
    });

    const loaded = await loadProject({ rig: tampered });
    const session = loaded.layers[0]!.session;
    const warnings = session.warnings.filter(
      (warning) => warning.code === 'rig-names-disambiguated',
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.message).toMatch(/layer "body"/);
    expect(session.pins.map((pin) => pin.name)).toEqual(['Dup', 'Dup 2']);
    expect(session.groups.map((group) => group.name)).toEqual(['Group 1', 'Dup']);

    const reserialized = await serializeProject(loaded, { createdAt: FIXED_TIME });
    const layer = reserialized.layers[0]!;
    expect(layer.groups).toHaveLength(2);
    expect(new Set(layer.groups!.map((group) => group.name)).size).toBe(2);
    expect(new Set(layer.pins.map((pin) => pin.name)).size).toBe(2);
  });

  it('loads and re-serializes the committed fixture byte-for-byte', async () => {
    const rigText = readFileSync(
      new URL('../../../../fixtures/ink-gesture.rig.json', import.meta.url),
      'utf8',
    );

    const loaded = await loadProject({ rig: rigText });
    expect(loaded.layers[0]!.session.groups).toEqual([
      { id: 'group-1', name: 'Hands', pinIds: ['pin-3', 'pin-4'] },
      { id: 'group-2', name: 'Lower Body', pinIds: ['pin-5', 'pin-6'] },
    ]);
    expect(loaded.layers[0]!.session.warnings).toEqual([]);

    const document = await serializeProject(loaded, { createdAt: FIXED_TIME });
    expect(`${JSON.stringify(document, null, 2)}\n`).toBe(rigText);
  });
});
