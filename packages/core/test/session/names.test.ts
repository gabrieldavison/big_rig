import { describe, expect, it } from 'vitest';

import {
  createSessionFromParsed,
  InvalidNameError,
  NameConflictError,
  parseSvg,
  type Pin,
} from '../../src/index';
import { SQUARE_SVG, syntheticMesh } from '../rig/helpers';

function parsedSquare() {
  return parseSvg(SQUARE_SVG);
}

function pinAt(name: string, id = 'pin-1'): Pin {
  return {
    id,
    name,
    rest: { x: 7, y: 3 },
    position: { x: 7, y: 3 },
    fixed: false,
    strength: 1,
    meshVertex: 0,
  };
}

describe('session pin names', () => {
  it('trims supplied addPin names', () => {
    const session = createSessionFromParsed(parsedSquare(), { mesh: syntheticMesh() });
    const pin = session.addPin({ x: 7, y: 3, name: '  Hand  ' });
    expect(pin.name).toBe('Hand');
  });

  it('rejects blank and duplicate addPin names without mutating state', () => {
    const session = createSessionFromParsed(parsedSquare(), { mesh: syntheticMesh() });
    const first = session.addPin({ x: 7, y: 3, name: 'Hand' });
    const meshBefore = JSON.stringify(session.mesh);
    const pinsBefore = session.pins.map((pin) => pin.id);

    expect(() => session.addPin({ x: 2, y: 2, name: '   ' })).toThrow(InvalidNameError);
    expect(() => session.addPin({ x: 2, y: 2, name: 'Hand' })).toThrow(NameConflictError);

    expect(session.pins.map((pin) => pin.id)).toEqual(pinsBefore);
    expect(session.pins).toHaveLength(1);
    expect(session.pins[0]!.name).toBe(first.name);
    expect(JSON.stringify(session.mesh)).toBe(meshBefore);
  });

  it('skips a default Pin N name that a user already renamed to', () => {
    const session = createSessionFromParsed(parsedSquare(), { mesh: syntheticMesh() });
    session.addPin({ x: 7, y: 3 });
    session.addPin({ x: 2, y: 2 });
    const third = session.addPin({ x: 8, y: 8 });
    session.updatePin(third.id, { name: 'Pin 4' });

    const next = session.addPin({ x: 4, y: 4 });
    expect(next.id).toBe('pin-4');
    expect(next.name).toBe('Pin 5');
  });

  it('trims updatePin names and rejects blank/another pin names', () => {
    const session = createSessionFromParsed(parsedSquare(), { mesh: syntheticMesh() });
    const first = session.addPin({ x: 7, y: 3, name: 'Hand' });
    const second = session.addPin({ x: 2, y: 2, name: 'Foot' });

    session.updatePin(first.id, { name: '  Wrist ' });
    expect(session.pins[0]!.name).toBe('Wrist');

    expect(() => session.updatePin(first.id, { name: '   ' })).toThrow(InvalidNameError);
    expect(() => session.updatePin(second.id, { name: 'Wrist' })).toThrow(NameConflictError);
    expect(session.pins[0]!.name).toBe('Wrist');
    expect(session.pins[1]!.name).toBe('Foot');
  });

  it('treats renaming to the current name as a no-op', () => {
    const session = createSessionFromParsed(parsedSquare(), { mesh: syntheticMesh() });
    const pin = session.addPin({ x: 7, y: 3, name: 'Hand' });

    expect(() => session.updatePin(pin.id, { name: 'Hand' })).not.toThrow();
    expect(session.pins[0]!.name).toBe('Hand');
  });

  it('leaves strength unchanged when a combined rename conflicts', () => {
    const session = createSessionFromParsed(parsedSquare(), { mesh: syntheticMesh() });
    session.addPin({ x: 7, y: 3, name: 'Hand' });
    const second = session.addPin({ x: 2, y: 2, name: 'Foot' });

    expect(() =>
      session.updatePin(second.id, { name: 'Hand', strength: 0.4 }),
    ).toThrow(NameConflictError);
    expect(session.pins[1]!.name).toBe('Foot');
    expect(session.pins[1]!.strength).toBe(1);
  });

  it('rejects blank and duplicate initial pin names', () => {
    expect(() =>
      createSessionFromParsed(parsedSquare(), {
        mesh: syntheticMesh(),
        pins: [pinAt('')],
      }),
    ).toThrow(InvalidNameError);

    expect(() =>
      createSessionFromParsed(parsedSquare(), {
        mesh: syntheticMesh(),
        pins: [pinAt('Hand', 'pin-1'), pinAt('Hand', 'pin-2')],
      }),
    ).toThrow(NameConflictError);
  });

  it('accepts valid initial pin names', () => {
    const session = createSessionFromParsed(parsedSquare(), {
      mesh: syntheticMesh(),
      pins: [pinAt('Hand', 'pin-1'), pinAt('Foot', 'pin-2')],
    });
    expect(session.pins.map((pin) => pin.name)).toEqual(['Hand', 'Foot']);
  });
});
