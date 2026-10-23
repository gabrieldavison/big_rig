import { describe, expect, it, vi } from 'vitest';

import {
  createSession,
  createSessionFromParsed,
  GroupMemberNotFoundError,
  GroupNotFoundError,
  InvalidNameError,
  NameConflictError,
  parseSvg,
  type Pin,
  type PinGroup,
  type RigSession,
} from '../../src/index';
import { SQUARE_SVG, syntheticMesh } from '../rig/helpers';

function parsedSquare() {
  return parseSvg(SQUARE_SVG);
}

function sessionWithNamedPins(): RigSession {
  const session = createSessionFromParsed(parsedSquare(), { mesh: syntheticMesh() });
  session.addPin({ x: 7, y: 3, name: 'Hand' });
  session.addPin({ x: 2, y: 2, name: 'Foot' });
  session.addPin({ x: 5, y: 5, name: 'Head' });
  return session;
}

function sourceWithPins(): RigSession {
  return sessionWithNamedPins();
}

function groupNames(session: RigSession): string[] {
  return session.groups.map((group) => group.name);
}

describe('session groups plumbing', () => {
  it('accepts an initial empty group and exposes it', () => {
    const group: PinGroup = { id: 'group-1', name: 'Hands', pinIds: [] };
    const session = createSessionFromParsed(parsedSquare(), {
      mesh: syntheticMesh(),
      groups: [group],
    });

    expect(session.groups).toEqual([group]);
    expect(session.groups).toHaveLength(1);
    expect(session.groups[0]!.id).toBe('group-1');
    expect(session.groups[0]!.name).toBe('Hands');
    expect(session.groups[0]!.pinIds).toEqual([]);
  });

  it('freezes groups, group objects, and their pinIds', () => {
    const session = createSessionFromParsed(parsedSquare(), {
      mesh: syntheticMesh(),
      groups: [{ id: 'group-1', name: 'Hands', pinIds: [] }],
    });

    const group = session.groups[0]!;
    expect(Object.isFrozen(session.groups)).toBe(true);
    expect(Object.isFrozen(group)).toBe(true);
    expect(Object.isFrozen(group.pinIds)).toBe(true);
  });

  it('carries groups through snapshot without aliasing the source pinIds', () => {
    const source = sourceWithPins();
    const pinIds = [source.pins[0]!.id];
    const session = createSessionFromParsed(parsedSquare(), {
      mesh: source.mesh,
      pins: source.pins,
      groups: [{ id: 'group-1', name: 'Hands', pinIds }],
    });

    const snapshot = session.snapshot();
    expect(snapshot.groups).toEqual([
      { id: 'group-1', name: 'Hands', pinIds: [pinIds[0]!] },
    ]);
    expect(Object.isFrozen(snapshot.groups)).toBe(true);
    expect(Object.isFrozen(snapshot.groups![0]!.pinIds)).toBe(true);

    pinIds.push(source.pins[1]!.id);
    expect(session.groups[0]!.pinIds).toEqual([source.pins[0]!.id]);
    expect(snapshot.groups![0]!.pinIds).toEqual([source.pins[0]!.id]);
    expect(session.groups[0]!.pinIds).not.toBe(snapshot.groups![0]!.pinIds);
  });

  it('restores the group list from an older snapshot', () => {
    const session = createSessionFromParsed(parsedSquare(), {
      mesh: syntheticMesh(),
      groups: [{ id: 'group-1', name: 'Hands', pinIds: [] }],
    });
    const older = session.snapshot();

    session.restore({
      ...session.snapshot(),
      groups: [{ id: 'group-9', name: 'Feet', pinIds: [] }],
    });
    expect(groupNames(session)).toEqual(['Feet']);

    session.restore(older);
    expect(session.groups).toEqual([{ id: 'group-1', name: 'Hands', pinIds: [] }]);
    expect(session.snapshot().groups).toEqual([
      { id: 'group-1', name: 'Hands', pinIds: [] },
    ]);
  });

  it('preserves membership order for existing pins', () => {
    const source = createSessionFromParsed(parsedSquare(), { mesh: syntheticMesh() });
    const first = source.addPin({ x: 7, y: 3 });
    const second = source.addPin({ x: 2, y: 2 });
    const pins: Pin[] = [first, second];

    const session = createSessionFromParsed(parsedSquare(), {
      mesh: source.mesh,
      pins,
      groups: [{ id: 'group-1', name: 'Hands', pinIds: [second.id, first.id] }],
    });

    expect(session.groups[0]!.pinIds).toEqual([second.id, first.id]);
    expect(session.pins.map((pin) => pin.id)).toEqual([first.id, second.id]);
  });

  it('accepts groups: [] through createSession', async () => {
    const session = await createSession({ svg: SQUARE_SVG, groups: [] });
    expect(session.groups).toEqual([]);
  });
});

describe('group lookup and creation', () => {
  it('looks up pins and groups by exact stored name', () => {
    const session = sessionWithNamedPins();
    session.createGroup('Hands', ['Hand']);

    expect(session.pinByName('Hand')?.id).toBe('pin-1');
    expect(session.pinByName('hand')).toBeUndefined();
    expect(session.getGroup('Hands')?.id).toBe('group-1');
    expect(session.getGroup('hands')).toBeUndefined();
  });

  it('returns group pins in membership order and throws for unknown groups', () => {
    const session = sessionWithNamedPins();
    session.createGroup('Hands', ['Foot', 'Hand']);

    expect(session.pinsInGroup('Hands').map((pin) => pin.name)).toEqual(['Foot', 'Hand']);
    expect(() => session.pinsInGroup('Feet')).toThrow(GroupNotFoundError);
  });

  it('creates groups with member IDs in order and allows empty groups', () => {
    const session = sessionWithNamedPins();
    const hands = session.createGroup(' Hands ', ['Foot', 'Hand']);
    const empty = session.createGroup('Empty');

    expect(hands).toMatchObject({
      id: 'group-1',
      name: 'Hands',
      pinIds: ['pin-2', 'pin-1'],
    });
    expect(empty.pinIds).toEqual([]);
    expect(session.createGroup('More').id).toBe('group-3');
  });

  it('rejects blank and duplicate group names without changing state', () => {
    const session = sessionWithNamedPins();
    session.createGroup('Hands');
    const before = JSON.stringify(session.groups);

    expect(() => session.createGroup('   ')).toThrow(InvalidNameError);
    expect(() => session.createGroup('Hands')).toThrow(NameConflictError);
    expect(JSON.stringify(session.groups)).toBe(before);
  });

  it('rejects an unknown member name and creates nothing', () => {
    const session = sessionWithNamedPins();
    const before = JSON.stringify(session.groups);

    expect(() => session.createGroup('Hands', ['Hand', 'Ghost'])).toThrow(
      GroupMemberNotFoundError,
    );
    expect(JSON.stringify(session.groups)).toBe(before);
  });

  it('de-duplicates duplicate member input', () => {
    const session = sessionWithNamedPins();
    session.createGroup('Hands', ['Hand', 'Hand', 'Foot']);
    expect(session.pinsInGroup('Hands').map((pin) => pin.name)).toEqual(['Hand', 'Foot']);
  });
});

describe('group membership', () => {
  it('supports many-to-many membership', () => {
    const session = sessionWithNamedPins();
    session.createGroup('Hands', ['Hand']);
    session.createGroup('Limbs', ['Hand', 'Foot']);

    expect(session.pinsInGroup('Hands').map((pin) => pin.name)).toEqual(['Hand']);
    expect(session.pinsInGroup('Limbs').map((pin) => pin.name)).toEqual(['Hand', 'Foot']);
  });

  it('adds selected names atomically and ignores existing members', () => {
    const session = sessionWithNamedPins();
    session.createGroup('Hands', ['Hand']);
    session.addPinsToGroup('Hands', ['Foot', 'Hand']);
    expect(session.pinsInGroup('Hands').map((pin) => pin.name)).toEqual(['Hand', 'Foot']);

    const before = JSON.stringify(session.groups);
    expect(() => session.addPinsToGroup('Hands', ['Head', 'Ghost'])).toThrow(
      GroupMemberNotFoundError,
    );
    expect(JSON.stringify(session.groups)).toBe(before);
  });

  it('removes members, ignores non-members, and rejects unknown names atomically', () => {
    const session = sessionWithNamedPins();
    session.createGroup('Hands', ['Hand', 'Foot', 'Head']);

    session.removePinsFromGroup('Hands', ['Foot']);
    expect(session.pinsInGroup('Hands').map((pin) => pin.name)).toEqual(['Hand', 'Head']);

    const before = JSON.stringify(session.groups);
    expect(() => session.removePinsFromGroup('Hands', ['Hand', 'Ghost'])).toThrow(
      GroupMemberNotFoundError,
    );
    expect(JSON.stringify(session.groups)).toBe(before);
  });

  it('leaves an empty group after removing all members', () => {
    const session = sessionWithNamedPins();
    session.createGroup('Hands', ['Hand', 'Foot']);
    session.removePinsFromGroup('Hands', ['Hand', 'Foot']);
    expect(session.getGroup('Hands')).toBeDefined();
    expect(session.pinsInGroup('Hands')).toEqual([]);
  });
});

describe('pin and group deletion', () => {
  it('removes a deleted pin from every group and keeps empty groups', () => {
    const session = sessionWithNamedPins();
    session.createGroup('Hands', ['Hand']);
    session.createGroup('All', ['Hand', 'Foot']);

    session.deletePin(session.pinByName('Hand')!.id);

    expect(groupNames(session)).toEqual(['Hands', 'All']);
    expect(session.pinsInGroup('Hands')).toEqual([]);
    expect(session.pinsInGroup('All').map((pin) => pin.name)).toEqual(['Foot']);
  });

  it('preserves groups and membership through rebuildMesh', () => {
    const session = sessionWithNamedPins();
    session.createGroup('Hands', ['Hand', 'Foot']);
    const before = JSON.stringify(session.groups);

    session.rebuildMesh({ targetEdgeLength: 1 });

    expect(JSON.stringify(session.groups)).toBe(before);
    expect(session.pinsInGroup('Hands').map((pin) => pin.name)).toEqual(['Hand', 'Foot']);
  });

  it('deletes a group only while keeping pins and other groups', () => {
    const session = sessionWithNamedPins();
    const pinCount = session.pins.length;
    session.createGroup('Hands', ['Hand']);
    session.createGroup('Limbs', ['Hand', 'Foot']);

    session.deleteGroup('Hands', { deletePins: false });

    expect(groupNames(session)).toEqual(['Limbs']);
    expect(session.pins).toHaveLength(pinCount);
    expect(session.pinsInGroup('Limbs').map((pin) => pin.name)).toEqual(['Hand', 'Foot']);
  });

  it('deletes member pins and cleans shared membership on destructive deletion', () => {
    const session = sessionWithNamedPins();
    session.createGroup('Hands', ['Hand', 'Foot']);
    session.createGroup('All', ['Hand', 'Foot', 'Head']);

    session.deleteGroup('Hands', { deletePins: true });

    expect(groupNames(session)).toEqual(['All']);
    expect(session.pins.map((pin) => pin.name)).toEqual(['Head']);
    expect(session.pinsInGroup('All').map((pin) => pin.name)).toEqual(['Head']);
  });

  it('restores pins and groups together from a snapshot', () => {
    const session = sessionWithNamedPins();
    session.createGroup('Hands', ['Hand', 'Foot']);
    session.createGroup('All', ['Hand', 'Foot', 'Head']);
    const snapshot = session.snapshot();

    session.deleteGroup('Hands', { deletePins: true });
    expect(session.pins.map((pin) => pin.name)).toEqual(['Head']);

    session.restore(snapshot);
    expect(session.pins.map((pin) => pin.name)).toEqual(['Hand', 'Foot', 'Head']);
    expect(groupNames(session)).toEqual(['Hands', 'All']);
    expect(session.pinsInGroup('Hands').map((pin) => pin.name)).toEqual(['Hand', 'Foot']);
  });

  it('throws for a missing group and changes nothing', () => {
    const session = sessionWithNamedPins();
    session.createGroup('Hands', ['Hand']);
    const before = JSON.stringify({ pins: session.pins, groups: session.groups });

    expect(() => session.deleteGroup('Feet')).toThrow(GroupNotFoundError);
    expect(JSON.stringify({ pins: session.pins, groups: session.groups })).toBe(before);
  });
});

describe('group translation', () => {
  it('translates rest-relative rather than from the current position', () => {
    const session = sessionWithNamedPins();
    const hand = session.pinByName('Hand')!;
    session.setPinPosition(hand.id, 8, 4);
    session.createGroup('Hands', ['Hand']);

    session.translateGroup('Hands', 1, 2);
    expect(session.pinByName('Hand')!.position).toEqual({ x: 8, y: 5 });
  });

  it('does not accumulate across repeated calls', () => {
    const session = sessionWithNamedPins();
    session.createGroup('Hands', ['Hand']);

    session.translateGroup('Hands', 1, 1);
    session.translateGroup('Hands', 1, 1);
    expect(session.pinByName('Hand')!.position).toEqual({ x: 8, y: 4 });
  });

  it('skips fixed members without adding a pin-fixed warning', () => {
    const session = sessionWithNamedPins();
    const hand = session.pinByName('Hand')!;
    session.setPinFixed(hand.id, true);
    session.createGroup('Hands', ['Hand', 'Foot']);
    const warningCount = session.warnings.length;

    session.translateGroup('Hands', 2, 3);

    expect(session.pinByName('Hand')!.position).toEqual(hand.rest);
    const foot = session.pinByName('Foot')!;
    expect(foot.position).toEqual({ x: foot.rest.x + 2, y: foot.rest.y + 3 });
    expect(session.warnings).toHaveLength(warningCount);
  });

  it('is a no-op for empty and all-fixed groups', () => {
    const session = sessionWithNamedPins();
    const hand = session.pinByName('Hand')!;
    session.setPinFixed(hand.id, true);
    session.createGroup('Hands', ['Hand']);
    session.createGroup('Empty');
    const before = JSON.stringify(session.pins);

    session.translateGroup('Hands', 1, 1);
    session.translateGroup('Empty', 1, 1);
    expect(JSON.stringify(session.pins)).toBe(before);
  });

  it('rejects non-finite deltas', () => {
    const session = sessionWithNamedPins();
    session.createGroup('Hands', ['Hand']);

    expect(() => session.translateGroup('Hands', Number.NaN, 1)).toThrow(RangeError);
    expect(() => session.translateGroup('Hands', 1, Number.POSITIVE_INFINITY)).toThrow(
      RangeError,
    );
  });

  it('delegates to setPins with only movable member IDs', () => {
    const session = sessionWithNamedPins();
    const hand = session.pinByName('Hand')!;
    session.setPinFixed(hand.id, true);
    session.createGroup('Hands', ['Hand', 'Foot']);
    const spy = vi.spyOn(session, 'setPins');

    session.translateGroup('Hands', 1, 1);

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![0]).toEqual({
      [session.pinByName('Foot')!.id]: [
        session.pinByName('Foot')!.rest.x + 1,
        session.pinByName('Foot')!.rest.y + 1,
      ],
    });
  });

  it('translates a member whose pin ID is a prototype key', () => {
    const source = createSessionFromParsed(parsedSquare(), { mesh: syntheticMesh() });
    const base = source.addPin({ x: 7, y: 3 });
    const pin: Pin = { ...base, id: '__proto__', name: 'Proto' };
    const session = createSessionFromParsed(parsedSquare(), {
      mesh: source.mesh,
      pins: [pin],
      groups: [{ id: 'group-1', name: 'Hands', pinIds: ['__proto__'] }],
    });

    session.translateGroup('Hands', 1, 2);

    expect(session.pinByName('Proto')!.position).toEqual({
      x: pin.rest.x + 1,
      y: pin.rest.y + 2,
    });
  });

  it('invalidates the deformation field after translation', () => {
    const session = sessionWithNamedPins();
    session.createGroup('Hands', ['Hand']);
    expect(session.isIdentity).toBe(true);

    session.translateGroup('Hands', 1, 1);
    expect(session.getDeformationField().isIdentity).toBe(false);
  });
});

describe('initial group validation', () => {
  it('accepts valid initial groups and freezes them', () => {
    const source = sourceWithPins();
    const groups: PinGroup[] = [
      { id: 'group-1', name: 'Hands', pinIds: [source.pins[1]!.id, source.pins[0]!.id] },
      { id: 'group-2', name: 'Empty', pinIds: [] },
    ];
    const session = createSessionFromParsed(parsedSquare(), {
      mesh: source.mesh,
      pins: source.pins,
      groups,
    });

    expect(session.groups).toEqual(groups);
    expect(Object.isFrozen(session.groups[0]!.pinIds)).toBe(true);
    expect(session.pinsInGroup('Hands').map((pin) => pin.name)).toEqual(['Foot', 'Hand']);
  });

  it('rejects duplicate and blank group names', () => {
    const source = sourceWithPins();
    expect(() =>
      createSessionFromParsed(parsedSquare(), {
        mesh: source.mesh,
        pins: source.pins,
        groups: [
          { id: 'group-1', name: 'Hands', pinIds: [] },
          { id: 'group-2', name: 'Hands', pinIds: [] },
        ],
      }),
    ).toThrow(NameConflictError);

    expect(() =>
      createSessionFromParsed(parsedSquare(), {
        mesh: source.mesh,
        pins: source.pins,
        groups: [{ id: 'group-1', name: '   ', pinIds: [] }],
      }),
    ).toThrow(InvalidNameError);
  });

  it('rejects duplicate IDs, unknown members, and duplicate members before construction', () => {
    const source = sourceWithPins();
    const pinId = source.pins[0]!.id;

    expect(() =>
      createSessionFromParsed(parsedSquare(), {
        mesh: source.mesh,
        pins: source.pins,
        groups: [
          { id: 'group-1', name: 'Hands', pinIds: [] },
          { id: 'group-1', name: 'Feet', pinIds: [] },
        ],
      }),
    ).toThrow(RangeError);

    expect(() =>
      createSessionFromParsed(parsedSquare(), {
        mesh: source.mesh,
        pins: source.pins,
        groups: [{ id: 'group-1', name: 'Hands', pinIds: ['pin-99'] }],
      }),
    ).toThrow(GroupMemberNotFoundError);

    expect(() =>
      createSessionFromParsed(parsedSquare(), {
        mesh: source.mesh,
        pins: source.pins,
        groups: [{ id: 'group-1', name: 'Hands', pinIds: [pinId, pinId] }],
      }),
    ).toThrow(RangeError);
  });
});
