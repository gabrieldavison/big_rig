/// <reference types="node" />

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  loadProject,
  normalizeRigLayerNames,
  normalizeRigNames,
  serializeProject,
  type RigDocument,
} from '../../src/index';
import {
  FIXED_TIME,
  sampleLayerDocument,
  singleLayerProject,
  syntheticSession,
} from './helpers';

function namesOf(document: unknown): string[] {
  const record = document as { pins?: { name?: string }[] };
  return (record.pins ?? []).map((pin) => pin.name ?? '');
}

function groupNamesOf(document: unknown): string[] {
  const record = document as { groups?: { name?: string }[] };
  return (record.groups ?? []).map((group) => group.name ?? '');
}

function layerOfNames(document: unknown): {
  pins: string[];
  groups: string[];
  id: string;
  name: string;
} {
  const layer = document as {
    id: string;
    name: string;
    pins?: { name?: string }[];
    groups?: { name?: string }[];
  };
  return {
    id: layer.id,
    name: layer.name,
    pins: (layer.pins ?? []).map((pin) => pin.name ?? ''),
    groups: (layer.groups ?? []).map((group) => group.name ?? ''),
  };
}

async function currentDocument(): Promise<RigDocument> {
  const session = syntheticSession();
  session.addPin({ x: 7, y: 3, name: 'Hand' });
  return serializeProject(singleLayerProject(session), { createdAt: FIXED_TIME });
}

describe('normalizeRigNames', () => {
  it('disambiguates duplicate pin names in document order', () => {
    const result = normalizeRigNames({
      pins: [{ name: 'Name' }, { name: 'Name' }, { name: 'Name' }],
    });

    expect(namesOf(result.document)).toEqual(['Name', 'Name 2', 'Name 3']);
    expect(result.changes).toEqual([
      { kind: 'pin', index: 1, from: 'Name', to: 'Name 2' },
      { kind: 'pin', index: 2, from: 'Name', to: 'Name 3' },
    ]);
  });

  it('replaces blank pin names with Pin N', () => {
    const result = normalizeRigNames({
      pins: [{ name: '' }, { name: '   ' }],
    });

    expect(namesOf(result.document)).toEqual(['Pin 1', 'Pin 2']);
    expect(result.changes.map((change) => change.from)).toEqual(['', '']);
  });

  it('disambiguates blank and duplicate group names independently', () => {
    const result = normalizeRigNames({
      groups: [{ name: '' }, { name: 'Feet' }, { name: ' Feet ' }],
    });

    expect(groupNamesOf(result.document)).toEqual(['Group 1', 'Feet', 'Feet 2']);
    expect(result.changes).toEqual([
      { kind: 'group', index: 0, from: '', to: 'Group 1' },
      { kind: 'group', index: 2, from: ' Feet ', to: 'Feet 2' },
    ]);
  });

  it('keeps pin and group namespaces independent', () => {
    const raw = {
      pins: [{ name: 'Hands' }],
      groups: [{ name: 'Hands' }],
    };
    const result = normalizeRigNames(raw);
    expect(result.changes).toEqual([]);
    expect(result.document).toBe(raw);
  });

  it('compares names exactly and case-sensitively', () => {
    const raw = {
      pins: [{ name: 'Hand' }, { name: 'hand' }],
      groups: [{ name: 'Hand' }, { name: 'hand' }],
    };
    expect(normalizeRigNames(raw).changes).toEqual([]);
  });

  it('is idempotent', () => {
    const first = normalizeRigNames({
      pins: [{ name: 'Name' }, { name: 'Name' }],
      groups: [{ name: '' }],
    });
    const second = normalizeRigNames(first.document);

    expect(second.changes).toEqual([]);
    expect(second.document).toEqual(first.document);
  });

  it('accepts JSON text input', () => {
    const result = normalizeRigNames(JSON.stringify({ pins: [{ name: 'A' }, { name: 'A' }] }));
    expect(namesOf(result.document)).toEqual(['A', 'A 2']);
    expect(result.changes).toHaveLength(1);
  });

  it('returns malformed input unchanged', () => {
    expect(normalizeRigNames(42)).toEqual({ document: 42, changes: [] });
    expect(normalizeRigNames('{not json').changes).toEqual([]);

    const nonString = { pins: [{ name: 7 }, 'junk'], groups: 'nope' };
    const result = normalizeRigNames(nonString);
    expect(result.changes).toEqual([]);
    expect(result.document).toBe(nonString);
  });
});

describe('normalizeRigLayerNames', () => {
  it('normalizes pins and groups inside one layer only', () => {
    const layer = {
      ...sampleLayerDocument(),
      pins: [
        { ...sampleLayerDocument().pins[0]!, name: 'Arm' },
        { ...sampleLayerDocument().pins[0]!, id: 'pin-2', name: 'Arm' },
        { ...sampleLayerDocument().pins[0]!, id: 'pin-3', name: '  ' },
      ],
      groups: [
        { id: 'group-1', name: '', pinIds: ['pin-1'] },
        { id: 'group-2', name: 'Arm', pinIds: ['pin-2'] },
      ],
    };

    const result = normalizeRigLayerNames(layer);
    const normalized = layerOfNames(result.layer);

    expect(normalized.id).toBe('layer-1');
    expect(normalized.name).toBe('body');
    expect(normalized.pins).toEqual(['Arm', 'Arm 2', 'Pin 3']);
    expect(normalized.groups).toEqual(['Group 1', 'Arm']);
    expect(result.changes.map((change) => change.kind)).toEqual([
      'pin',
      'pin',
      'group',
    ]);
    expect(layer.pins.map((pin) => pin.name)).toEqual(['Arm', 'Arm', '  ']);
  });

  it('is idempotent and leaves clean layers as the same reference', () => {
    const layer = { ...sampleLayerDocument(), pins: [], groups: [] };
    const clean = normalizeRigLayerNames(layer);
    expect(clean.changes).toEqual([]);
    expect(clean.layer).toBe(layer);

    const dirty = {
      ...layer,
      pins: [
        { ...sampleLayerDocument().pins[0]!, name: 'A' },
        { ...sampleLayerDocument().pins[0]!, id: 'pin-2', name: 'A' },
      ],
    };
    const first = normalizeRigLayerNames(dirty);
    const second = normalizeRigLayerNames(first.layer);
    expect(second.changes).toEqual([]);
    expect(second.layer).toEqual(first.layer);
  });

  it('returns malformed layers unchanged', () => {
    expect(normalizeRigLayerNames(42)).toEqual({ layer: 42, changes: [] });
    const malformed = { pins: 'junk', groups: [{ name: 7 }] };
    expect(normalizeRigLayerNames(malformed).changes).toEqual([]);
  });
});

describe('name normalization during project loading', () => {
  it('repairs duplicate and blank pin/group names before schema validation', async () => {
    const session = syntheticSession();
    session.addPin({ x: 7, y: 3, name: 'Hand' });
    const document = await serializeProject(singleLayerProject(session), {
      createdAt: FIXED_TIME,
    });
    const layer = document.layers[0]!;
    const pin = layer.pins[0]!;

    const tampered: RigDocument = {
      ...document,
      layers: [
        {
          ...layer,
          pins: [
            { ...pin, name: 'Dup' },
            { ...pin, id: 'pin-2', name: 'Dup' },
            { ...pin, id: 'pin-3', name: '   ' },
          ],
          groups: [
            { id: 'group-1', name: '', pinIds: ['pin-1'] },
            { id: 'group-2', name: 'Dup', pinIds: ['pin-2'] },
          ],
        },
      ],
    };

    const loaded = await loadProject({ rig: tampered });
    const loadedLayer = loaded.layers[0]!;
    const nameWarnings = loadedLayer.session.warnings.filter(
      (warning) => warning.code === 'rig-names-disambiguated',
    );
    expect(nameWarnings).toHaveLength(1);
    expect(nameWarnings[0]!.message).toMatch(/layer "body"/);
    expect(loadedLayer.session.pins.map((entry) => entry.name)).toEqual([
      'Dup',
      'Dup 2',
      'Pin 3',
    ]);
    expect(loadedLayer.session.groups.map((group) => group.name)).toEqual([
      'Group 1',
      'Dup',
    ]);

    const reserialized = await serializeProject(loaded, { createdAt: FIXED_TIME });
    const reloaded = await loadProject({ rig: reserialized });
    expect(
      reloaded.layers[0]!.session.warnings.some(
        (warning) => warning.code === 'rig-names-disambiguated',
      ),
    ).toBe(false);
  });

  it('repairs names independently per layer', async () => {
    const document = await currentDocument();
    const base = document.layers[0]!;
    const pin = base.pins[0]!;
    const twoLayers: RigDocument = {
      ...document,
      layers: [
        {
          ...base,
          pins: [
            { ...pin, name: 'Arm' },
            { ...pin, id: 'pin-2', name: 'Arm' },
          ],
        },
        {
          ...base,
          id: 'layer-2',
          name: 'face',
          pins: [{ ...pin, id: 'pin-3', name: 'Arm' }],
        },
      ],
    };

    const loaded = await loadProject({ rig: twoLayers });
    expect(loaded.layers[0]!.session.pins.map((entry) => entry.name)).toEqual([
      'Arm',
      'Arm 2',
    ]);
    expect(loaded.layers[1]!.session.pins.map((entry) => entry.name)).toEqual(['Arm']);
    expect(
      loaded.layers[0]!.session.warnings.some(
        (warning) => warning.code === 'rig-names-disambiguated',
      ),
    ).toBe(true);
    expect(
      loaded.layers[1]!.session.warnings.some(
        (warning) => warning.code === 'rig-names-disambiguated',
      ),
    ).toBe(false);
  });

  it('adds no name warning for the unmodified fixture', async () => {
    const rig = readFileSync(
      new URL('../../../../fixtures/ink-gesture.rig.json', import.meta.url),
      'utf8',
    );

    const project = await loadProject({ rig });
    expect(
      project.layers[0]!.session.warnings.some(
        (warning) => warning.code === 'rig-names-disambiguated',
      ),
    ).toBe(false);
  });
});
