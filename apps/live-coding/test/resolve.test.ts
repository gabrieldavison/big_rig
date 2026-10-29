import { describe, expect, it } from 'vitest';

import {
  moveCommand,
  nudgeCommand,
  resetCommand,
  resolveLayer,
  resolveTarget,
  selectCommand,
} from '../src/resolve';
import type { RemoteState, RemoteStateLayer } from '../src/types';

const MAIN_LAYER: RemoteStateLayer = {
  id: 'layer-main',
  name: 'Main',
  visible: true,
  posed: false,
  placement: { x: 0, y: 0, scale: 1 },
  pins: [
    {
      id: 'pin-right-hand',
      name: 'Right Hand',
      rest: { x: 40, y: 10 },
      position: { x: 40, y: 10 },
      fixed: false,
    },
    {
      id: 'pin-hands',
      name: 'Hands',
      rest: { x: 20, y: 30 },
      position: { x: 20, y: 30 },
      fixed: false,
    },
    {
      id: 'pin-left-foot',
      name: 'Left Foot',
      rest: { x: 10, y: 90 },
      position: { x: 10, y: 90 },
      fixed: false,
    },
  ],
  groups: [{ id: 'group-hands', name: 'Hands', pins: ['pin-right-hand'] }],
};

const SECOND_LAYER: RemoteStateLayer = {
  id: 'layer-second',
  name: 'Second',
  visible: true,
  posed: false,
  placement: { x: 0, y: 0, scale: 1 },
  pins: [
    {
      id: 'pin-second',
      name: 'Second Pin',
      rest: { x: 5, y: 5 },
      position: { x: 5, y: 5 },
      fixed: false,
    },
  ],
  groups: [],
};

const STATE: RemoteState = {
  project: { fileName: 'demo.rig.json', dirty: false },
  artboard: { viewBox: [0, 0, 100, 100] },
  activeLayer: 'layer-main',
  layers: [MAIN_LAYER, SECOND_LAYER],
  warnings: 0,
};

function warningOf(result: object): string {
  if ('warning' in result && typeof result.warning === 'string') {
    return result.warning;
  }
  throw new Error(`Expected a warning, received ${JSON.stringify(result)}`);
}

describe('resolveLayer', () => {
  it('resolves the active layer when no reference is given', () => {
    expect(resolveLayer(undefined, STATE)).toEqual({ layer: MAIN_LAYER });
    expect(resolveLayer('', STATE)).toEqual({ layer: MAIN_LAYER });
  });

  it('warns when there is no active layer', () => {
    const state: RemoteState = { ...STATE, activeLayer: null };
    expect(warningOf(resolveLayer(undefined, state))).toBe(
      'No active layer is available.',
    );

    const stale: RemoteState = { ...STATE, activeLayer: 'missing-layer' };
    expect(warningOf(resolveLayer(undefined, stale))).toBe(
      'No active layer is available.',
    );
  });

  it('matches by id before name', () => {
    const state: RemoteState = {
      ...STATE,
      layers: [
        { ...MAIN_LAYER, name: 'layer-second' },
        { ...SECOND_LAYER, name: 'Renamed' },
      ],
    };
    expect(resolveLayer('layer-second', state)).toEqual({
      layer: state.layers[1],
    });
  });

  it('matches a trimmed exact name', () => {
    expect(resolveLayer('  Second  ', STATE)).toEqual({ layer: SECOND_LAYER });
  });

  it('warns for an unknown layer', () => {
    expect(warningOf(resolveLayer('Nope', STATE))).toBe(
      'Unknown layer "Nope".',
    );
  });
});

describe('resolveTarget', () => {
  it('resolves a bare name group-first and emits the layer id', () => {
    expect(resolveTarget('Hands', STATE)).toEqual({
      command: { layer: 'layer-main', groups: ['Hands'] },
    });
  });

  it('falls back to a pin when no group matches', () => {
    expect(resolveTarget('Right Hand', STATE)).toEqual({
      command: { layer: 'layer-main', pins: ['Right Hand'] },
    });
    expect(resolveTarget('Left Foot', STATE)).toEqual({
      command: { layer: 'layer-main', pins: ['Left Foot'] },
    });
  });

  it('warns for an unknown bare name or missing active layer', () => {
    expect(warningOf(resolveTarget('Nope', STATE))).toBe(
      'Unknown target "Nope".',
    );

    const state: RemoteState = { ...STATE, activeLayer: null };
    expect(warningOf(resolveTarget('Hands', state))).toBe(
      'No active layer is available.',
    );
  });

  it('resolves an explicit group against a layer id or name', () => {
    expect(resolveTarget({ layer: 'layer-main', group: 'Hands' }, STATE)).toEqual(
      {
        command: { layer: 'layer-main', groups: ['Hands'] },
      },
    );
    expect(resolveTarget({ layer: 'Second', group: 'Hands' }, STATE)).toEqual({
      warning: 'Unknown group "Hands" in layer "layer-second".',
    });
  });

  it('resolves an explicit pin, even when a group shares its name', () => {
    expect(
      resolveTarget({ layer: 'Main', pin: 'Hands' }, STATE),
    ).toEqual({
      command: { layer: 'layer-main', pins: ['Hands'] },
    });
    expect(
      resolveTarget({ layer: 'Second', pin: 'Second Pin' }, STATE),
    ).toEqual({
      command: { layer: 'layer-second', pins: ['Second Pin'] },
    });
  });

  it('warns for an unknown explicit layer or pin', () => {
    expect(
      warningOf(resolveTarget({ layer: 'Nope', pin: 'Right Hand' }, STATE)),
    ).toBe('Unknown layer "Nope".');
    expect(
      warningOf(resolveTarget({ layer: 'Main', pin: 'Nope' }, STATE)),
    ).toBe('Unknown pin "Nope" in layer "layer-main".');
  });
});

describe('moveCommand and nudgeCommand', () => {
  it('emits a rest-relative setOffset with resolved pins', () => {
    expect(moveCommand('Right Hand', 4, -2, STATE)).toEqual({
      command: {
        op: 'setOffset',
        layer: 'layer-main',
        pins: ['Right Hand'],
        offset: { dx: 4, dy: -2 },
      },
    });
  });

  it('emits a current-relative translate with resolved groups', () => {
    expect(nudgeCommand({ layer: 'Main', group: 'Hands' }, 1, 2, STATE)).toEqual(
      {
        command: {
          op: 'translate',
          layer: 'layer-main',
          groups: ['Hands'],
          by: { dx: 1, dy: 2 },
        },
      },
    );
  });

  it('warns for an unresolvable target without emitting', () => {
    const result = moveCommand('Nope', 1, 2, STATE);
    expect(warningOf(result)).toBe('Unknown target "Nope".');
    expect('command' in result).toBe(false);
  });

  it('validates coordinates before resolving the target', () => {
    expect(warningOf(moveCommand('Nope', Number.NaN, 0, STATE))).toContain(
      'dx',
    );
  });

  const nonFinite: ReadonlyArray<readonly [string, number, number]> = [
    ['dx', Number.NaN, 0],
    ['dx', Number.POSITIVE_INFINITY, 0],
    ['dx', Number.NEGATIVE_INFINITY, 0],
    ['dy', 0, Number.NaN],
    ['dy', 0, Number.POSITIVE_INFINITY],
    ['dy', 0, Number.NEGATIVE_INFINITY],
  ];

  const builders = [
    ['moveCommand', moveCommand],
    ['nudgeCommand', nudgeCommand],
  ] as const;

  for (const [name, build] of builders) {
    it.each(nonFinite)(`${name} drops non-finite %s`, (axis, dx, dy) => {
      const result = build('Right Hand', dx, dy, STATE);
      expect(warningOf(result)).toContain(axis);
      expect('command' in result).toBe(false);
    });
  }
});

describe('resetCommand and selectCommand', () => {
  it('omits the layer for an absent reference', () => {
    expect(resetCommand(undefined, STATE)).toEqual({ command: { op: 'reset' } });
    expect(resetCommand('', STATE)).toEqual({ command: { op: 'reset' } });
  });

  it('resolves a reset layer name to its id', () => {
    expect(resetCommand('Second', STATE)).toEqual({
      command: { op: 'reset', layer: 'layer-second' },
    });
  });

  it('warns for an unknown reset layer', () => {
    expect(warningOf(resetCommand('Nope', STATE))).toBe(
      'Unknown layer "Nope".',
    );
  });

  it('emits selectLayer for a resolved layer id or name', () => {
    expect(selectCommand('Second', STATE)).toEqual({
      command: { op: 'selectLayer', layer: 'layer-second' },
    });
    expect(selectCommand('layer-main', STATE)).toEqual({
      command: { op: 'selectLayer', layer: 'layer-main' },
    });
  });

  it('warns for an unknown select layer', () => {
    expect(warningOf(selectCommand('Nope', STATE))).toBe(
      'Unknown layer "Nope".',
    );
  });
});
