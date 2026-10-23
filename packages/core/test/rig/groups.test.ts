/// <reference types="node" />

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  createSessionFromParsed,
  loadRig,
  migrateRig,
  parseRigDocument,
  parseSvg,
  serializeRig,
  type PinGroup,
  type RigDocument,
  type RigSession,
} from '../../src/index';
import { FIXED_TIME, SQUARE_SVG, syntheticSession } from './helpers';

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

function withGroups(groups: readonly PinGroup[]): RigSession {
  const source = sessionWithPins();
  return createSessionFromParsed(parseSvg(SQUARE_SVG), {
    source: { fileName: 'square.svg' },
    mesh: source.mesh,
    pins: source.pins,
    groups,
  });
}

async function pinDocument(): Promise<RigDocument> {
  return serializeRig(sessionWithPins(), { createdAt: FIXED_TIME });
}

async function groupDocument(embedSource = false): Promise<RigDocument> {
  const source = sessionWithPins();
  const groups: PinGroup[] = [
    { id: 'group-1', name: 'Hands', pinIds: ['pin-2', 'pin-1'] },
    { id: 'group-2', name: 'Empty', pinIds: [] },
  ];
  const session = createSessionFromParsed(parseSvg(SQUARE_SVG), {
    source: { fileName: 'square.svg' },
    mesh: source.mesh,
    pins: source.pins,
    groups,
  });
  return serializeRig(session, { createdAt: FIXED_TIME, embedSource });
}

describe('rig group schema', () => {
  it('parses groups and preserves IDs, names, and member order', async () => {
    const document = await groupDocument();
    const parsed = parseRigDocument(document);

    expect(parsed.groups).toEqual([
      { id: 'group-1', name: 'Hands', pinIds: ['pin-2', 'pin-1'] },
      { id: 'group-2', name: 'Empty', pinIds: [] },
    ]);
  });

  it('rejects duplicate pin names', async () => {
    const document = await pinDocument();
    const [first, second] = document.pins;

    expect(() =>
      parseRigDocument({
        ...document,
        pins: [{ ...first!, name: 'Same' }, { ...second!, name: 'Same' }],
      }),
    ).toThrow(/pins\.1\.name: Duplicate pin name "Same"/);
  });

  it('rejects blank pin names', async () => {
    const document = await pinDocument();
    const pin = document.pins[0]!;

    expect(() =>
      parseRigDocument({ ...document, pins: [{ ...pin, name: '' }] }),
    ).toThrow(/pins\.0\.name/);
  });

  it('rejects duplicate group IDs', async () => {
    const document = await groupDocument();

    expect(() =>
      parseRigDocument({
        ...document,
        groups: [
          { id: 'group-1', name: 'Hands', pinIds: ['pin-1'] },
          { id: 'group-1', name: 'Feet', pinIds: ['pin-2'] },
        ],
      }),
    ).toThrow(/groups\.1\.id: Duplicate group ID "group-1"/);
  });

  it('rejects duplicate group names', async () => {
    const document = await groupDocument();

    expect(() =>
      parseRigDocument({
        ...document,
        groups: [
          { id: 'group-1', name: 'Hands', pinIds: ['pin-1'] },
          { id: 'group-2', name: 'Hands', pinIds: ['pin-2'] },
        ],
      }),
    ).toThrow(/groups\.1\.name: Duplicate group name "Hands"/);
  });

  it('rejects an unknown group member pin', async () => {
    const document = await groupDocument();

    expect(() =>
      parseRigDocument({
        ...document,
        groups: [{ id: 'group-1', name: 'Hands', pinIds: ['pin-99'] }],
      }),
    ).toThrow(/groups\.0\.pinIds\.0: Group "group-1" references pin "pin-99"/);
  });

  it('rejects duplicate members within one group', async () => {
    const document = await groupDocument();

    expect(() =>
      parseRigDocument({
        ...document,
        groups: [{ id: 'group-1', name: 'Hands', pinIds: ['pin-1', 'pin-1'] }],
      }),
    ).toThrow(/groups\.0\.pinIds\.1: Group "group-1" lists pin "pin-1" more than once/);
  });

  it('allows a pin and a group to share a name', async () => {
    const document = await groupDocument();

    expect(() =>
      parseRigDocument({
        ...document,
        groups: [{ id: 'group-1', name: 'Hand', pinIds: ['pin-1'] }],
      }),
    ).not.toThrow();
  });

  it('allows an empty group', async () => {
    const document = await pinDocument();
    const parsed = parseRigDocument({
      ...document,
      groups: [{ id: 'group-1', name: 'Empty', pinIds: [] }],
    });
    expect(parsed.groups).toEqual([{ id: 'group-1', name: 'Empty', pinIds: [] }]);
  });
});

describe('rig group serialization', () => {
  it('omits the groups key when the session has no groups', async () => {
    const document = await serializeRig(syntheticSession(), { createdAt: FIXED_TIME });
    expect('groups' in document).toBe(false);
    expect(JSON.stringify(document)).not.toContain('"groups"');
  });

  it('serializes groups in session order with membership order', async () => {
    const session = withGroups([
      { id: 'group-2', name: 'Feet', pinIds: ['pin-1'] },
      { id: 'group-1', name: 'Hands', pinIds: ['pin-2', 'pin-1'] },
    ]);
    const document = await serializeRig(session, { createdAt: FIXED_TIME });

    expect(document.groups).toEqual([
      { id: 'group-2', name: 'Feet', pinIds: ['pin-1'] },
      { id: 'group-1', name: 'Hands', pinIds: ['pin-2', 'pin-1'] },
    ]);
    expect(() => parseRigDocument(document)).not.toThrow();
  });

  it('round-trips groups through serializeRig and loadRig', async () => {
    const document = await groupDocument(true);
    const loaded = await loadRig({ rig: document });

    expect(loaded.groups).toEqual([
      { id: 'group-1', name: 'Hands', pinIds: ['pin-2', 'pin-1'] },
      { id: 'group-2', name: 'Empty', pinIds: [] },
    ]);
  });
});

describe('rig group load and migration', () => {
  it('loads a v2 document without groups as an empty group list', async () => {
    const document = await serializeRig(syntheticSession(), {
      createdAt: FIXED_TIME,
      embedSource: true,
    });
    const loaded = await loadRig({ rig: document });
    expect(loaded.groups).toEqual([]);
  });

  it('loads stored groups', async () => {
    const document = await groupDocument(true);
    const loaded = await loadRig({ rig: document });
    expect(loaded.groups.map((group) => group.name)).toEqual(['Hands', 'Empty']);
    expect(loaded.groups[0]!.pinIds).toEqual(['pin-2', 'pin-1']);
  });

  it('normalizes duplicate and blank pin/group names with one warning', async () => {
    const document = await groupDocument(true);
    const [first, second] = document.pins;
    const tampered = {
      ...document,
      pins: [{ ...first!, name: 'Dup' }, { ...second!, name: 'Dup' }],
      groups: [
        { id: 'group-1', name: '', pinIds: ['pin-1', 'pin-2'] },
        { id: 'group-2', name: 'Dup', pinIds: ['pin-1'] },
      ],
    };

    const loaded = await loadRig({ rig: tampered });
    const warnings = loaded.warnings.filter(
      (warning) => warning.code === 'rig-names-disambiguated',
    );
    expect(warnings).toHaveLength(1);
    expect(loaded.pins.map((pin) => pin.name)).toEqual(['Dup', 'Dup 2']);
    expect(loaded.groups.map((group) => group.name)).toEqual(['Group 1', 'Dup']);

    const reserialized = await serializeRig(loaded, {
      createdAt: FIXED_TIME,
      embedSource: true,
    });
    expect(reserialized.groups).toHaveLength(2);
    expect(new Set(reserialized.groups!.map((group) => group.name)).size).toBe(2);
    expect(new Set(reserialized.pins.map((pin) => pin.name)).size).toBe(2);
  });

  it('returns a valid RigDocument from migrateRig for duplicate/blank names', async () => {
    const document = await groupDocument();
    const [first, second] = document.pins;

    const migrated = migrateRig({
      ...document,
      pins: [{ ...first!, name: '' }, { ...second!, name: 'Same' }],
      groups: [
        { id: 'group-1', name: 'Same', pinIds: ['pin-1'] },
        { id: 'group-2', name: 'Same', pinIds: ['pin-2'] },
      ],
    });

    expect(migrated.pins.map((pin) => pin.name)).toEqual(['Pin 1', 'Same']);
    expect(migrated.groups!.map((group) => group.name)).toEqual(['Same', 'Same 2']);
    expect(() => parseRigDocument(migrated)).not.toThrow();
  });

  it('loads and re-serializes the committed fixture byte-for-byte', async () => {
    const svg = readFileSync(
      new URL('../../../../fixtures/ink-gesture.svg', import.meta.url),
      'utf8',
    );
    const rigText = readFileSync(
      new URL('../../../../fixtures/ink-gesture.rig.json', import.meta.url),
      'utf8',
    );

    const loaded = await loadRig({ rig: rigText, svg, allowSourceMismatch: false });
    expect(loaded.groups).toEqual([
      { id: 'group-1', name: 'Hands', pinIds: ['pin-3', 'pin-4'] },
      { id: 'group-2', name: 'Lower Body', pinIds: ['pin-5', 'pin-6'] },
    ]);
    expect(loaded.warnings).toEqual([]);

    const document = await serializeRig(loaded, {
      fileName: 'ink-gesture.svg',
      createdAt: FIXED_TIME,
    });
    expect(`${JSON.stringify(document, null, 2)}\n`).toBe(rigText);
  });
});
