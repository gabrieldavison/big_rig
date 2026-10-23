/// <reference types="node" />

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  loadRig,
  migrateRig,
  normalizeRigNames,
  parseRigDocument,
  serializeRig,
  type RigDocument,
} from '../../src/index';
import { FIXED_TIME, syntheticSession } from './helpers';

function namesOf(document: unknown): string[] {
  const record = document as { pins?: { name?: string }[]; groups?: { name?: string }[] };
  return (record.pins ?? []).map((pin) => pin.name ?? '');
}

function groupNamesOf(document: unknown): string[] {
  const record = document as { groups?: { name?: string }[] };
  return (record.groups ?? []).map((group) => group.name ?? '');
}

async function currentDocument(): Promise<RigDocument> {
  const session = syntheticSession();
  session.addPin({ x: 7, y: 3, name: 'Hand' });
  return serializeRig(session, { createdAt: FIXED_TIME });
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

describe('name normalization through migration and loading', () => {
  it('makes a duplicate/blank-name document schema-valid through migrateRig', async () => {
    const document = await currentDocument();
    const pin = document.pins[0]!;

    const migrated = migrateRig({
      ...document,
      pins: [
        { ...pin, name: '' },
        { ...pin, id: 'pin-2', name: '  ' },
        { ...pin, id: 'pin-3', name: 'Hand' },
      ],
    });

    expect(migrated.pins.map((entry) => entry.name)).toEqual(['Pin 1', 'Pin 2', 'Hand']);
    expect(() => parseRigDocument(migrated)).not.toThrow();
  });

  it('warns once on load and re-serializes a clean, reloadable document', async () => {
    const session = syntheticSession();
    session.addPin({ x: 7, y: 3, name: 'Hand' });
    const document = await serializeRig(session, {
      createdAt: FIXED_TIME,
      embedSource: true,
    });
    const pin = document.pins[0]!;

    const loaded = await loadRig({
      rig: {
        ...document,
        pins: [
          { ...pin, name: 'Dup' },
          { ...pin, id: 'pin-2', name: 'Dup' },
          { ...pin, id: 'pin-3', name: '   ' },
        ],
      },
    });

    const nameWarnings = loaded.warnings.filter(
      (warning) => warning.code === 'rig-names-disambiguated',
    );
    expect(nameWarnings).toHaveLength(1);
    expect(loaded.pins.map((entry) => entry.name)).toEqual(['Dup', 'Dup 2', 'Pin 3']);

    const reserialized = await serializeRig(loaded, {
      createdAt: FIXED_TIME,
      embedSource: true,
    });
    const reloaded = await loadRig({ rig: reserialized });
    expect(
      reloaded.warnings.some((warning) => warning.code === 'rig-names-disambiguated'),
    ).toBe(false);
  });

  it('adds no name warning for the unmodified fixture', async () => {
    const svg = readFileSync(
      new URL('../../../../fixtures/ink-gesture.svg', import.meta.url),
      'utf8',
    );
    const rig = readFileSync(
      new URL('../../../../fixtures/ink-gesture.rig.json', import.meta.url),
      'utf8',
    );

    const session = await loadRig({ rig, svg });
    expect(
      session.warnings.some((warning) => warning.code === 'rig-names-disambiguated'),
    ).toBe(false);
  });
});
