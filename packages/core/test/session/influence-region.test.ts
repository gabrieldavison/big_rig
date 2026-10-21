/// <reference types="node" />

import { describe, expect, it } from 'vitest';

import {
  createSessionFromParsed,
  generateMesh,
  parseSvg,
  prepareArap,
  type MeshData,
  type Pin,
  type RigSession,
  type TriangleGrid,
  type Vec2,
} from '../../src/index';

const squareSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">' +
  '<path d="M0 0 H20 V20 H0 Z" fill="#000"/></svg>';

interface SessionInternals {
  _prepared: unknown;
  _preparedKey: string | null;
  _lastPositions: Float64Array | null;
  _restGrid: { mesh: MeshData; grid: TriangleGrid } | null;
}

function internals(session: RigSession): SessionInternals {
  return session as unknown as SessionInternals;
}

function restPositions(mesh: MeshData): Float64Array {
  const positions = new Float64Array(mesh.vertices.length * 2);
  for (let vertex = 0; vertex < mesh.vertices.length; vertex += 1) {
    const rest = mesh.vertices[vertex]!;
    positions[vertex * 2] = rest.x;
    positions[vertex * 2 + 1] = rest.y;
  }
  return positions;
}

function pinRest(session: RigSession, id: string): Vec2 {
  const pin = session.pins.find((candidate) => candidate.id === id);
  if (pin === undefined) throw new Error(`Missing pin ${id}.`);
  return { x: pin.rest.x, y: pin.rest.y };
}

function currentKeyPins(session: RigSession): string {
  return session.pins
    .map((pin: Pin) => {
      const posed =
        pin.strength > 0 &&
        !pin.fixed &&
        (pin.position.x !== pin.rest.x || pin.position.y !== pin.rest.y);
      return `${pin.meshVertex}:${pin.fixed ? 1 : 0}:${pin.strength}:${posed ? 1 : 0}`;
    })
    .join(';');
}

describe('session influence radius', () => {
  it('resolves from mesh density and updates after solver, mesh, and restore changes', () => {
    const parsed = parseSvg(squareSvg);
    const session = createSessionFromParsed(parsed, {
      mesh: generateMesh(parsed, { targetEdgeLength: 1 }),
    });

    expect(session.influenceRadius).toBe(4);

    session.setSolverOptions({ influenceRadius: 7.5 });
    expect(session.influenceRadius).toBe(7.5);

    session.rebuildMesh({ targetEdgeLength: 2 });
    expect(session.influenceRadius).toBe(7.5);

    const snapshot = session.snapshot();
    session.setSolverOptions({ influenceRadius: 'auto' });
    expect(session.influenceRadius).toBe(8);

    session.restore(snapshot);
    expect(session.influenceRadius).toBe(7.5);

    session.setSolverOptions({ influenceRadius: 'auto' });
    expect(session.influenceRadius).toBe(8);
  });

  it('resolves the fixture outer-cage density to 12 units', () => {
    const parsed = parseSvg(squareSvg);
    const session = createSessionFromParsed(parsed, {
      mesh: generateMesh(parsed, { targetEdgeLength: 3 }),
    });
    expect(session.influenceRadius).toBe(12);
    expect(session.solver.influenceRadius).toBe('auto');
  });
});

describe('session region cache and posed-ness', () => {
  function createGridSession(): RigSession {
    return createSessionFromParsed(parseSvg(squareSvg), {
      mesh: generateMesh(parseSvg(squareSvg), { targetEdgeLength: 2 }),
      solver: { type: 'arap', fallback: 'none', influenceRadius: 4 },
    });
  }

  it('reuses the prepared region across position-only drags', () => {
    const session = createGridSession();
    const anchor = session.addPin({ x: 2, y: 2, fixed: true });
    const movable = session.addPin({ x: 16, y: 16 });
    session.setPinPosition(movable.id, 17, 17);
    session.solve({ interactive: true });

    const prepared = internals(session)._prepared;
    const key = internals(session)._preparedKey;
    expect(prepared).not.toBeNull();
    expect(key).not.toBeNull();

    for (const [x, y] of [
      [17.5, 16.5],
      [18, 16],
      [17.25, 16.75],
    ] as const) {
      session.setPinPosition(movable.id, x, y);
      session.solve({ interactive: true });
      expect(internals(session)._prepared).toBe(prepared);
      expect(internals(session)._preparedKey).toBe(key);
    }

    expect(anchor.id).toBe(session.pins[0]!.id);
  });

  it('returns to the exact rest pose when a pin is moved back to rest, then re-prepares', () => {
    const session = createGridSession();
    session.addPin({ x: 2, y: 2, fixed: true });
    const movable = session.addPin({ x: 16, y: 16 });
    const rest = pinRest(session, movable.id);
    session.setPinPosition(movable.id, 17, 17);
    const posedFrame = session.solve({ interactive: true });
    expect(posedFrame.isIdentity).toBe(false);

    const posedPrepared = internals(session)._prepared;
    expect(posedPrepared).not.toBeNull();
    const posedPreparedKey = internals(session)._preparedKey;
    expect(posedPreparedKey).not.toBeNull();
    const posedPinSetKey = (posedPrepared as { pinSetKey: string }).pinSetKey;

    session.setPinPosition(movable.id, rest.x, rest.y);
    expect(internals(session)._prepared).toBeNull();
    expect(internals(session)._preparedKey).toBeNull();
    // No pin remains posed, so the previous solved positions are no longer a
    // valid warm start for the next pose.
    expect(internals(session)._lastPositions).toBeNull();

    const reset = session.solve();
    expect(reset.isIdentity).toBe(true);
    expect(Array.from(reset.positions)).toEqual(Array.from(restPositions(session.mesh)));

    const current = currentKeyPins(session);
    expect(current).not.toBe(posedPinSetKey);

    session.setPinPosition(movable.id, 17.5, 16.5);
    const nextFrame = session.solve({ interactive: true });
    const rePrepared = internals(session)._prepared;
    expect(rePrepared).not.toBe(posedPrepared);
    expect((rePrepared as { pinSetKey: string }).pinSetKey).toBe(currentKeyPins(session));
    expect(nextFrame.isIdentity).toBe(false);
    expect(internals(session)._prepared).toBe(rePrepared);
  });

  it('invalidates when the resolved radius option changes', () => {
    const session = createGridSession();
    session.addPin({ x: 2, y: 2, fixed: true });
    const movable = session.addPin({ x: 16, y: 16 });
    session.setPinPosition(movable.id, 17, 17);
    session.solve({ interactive: true });
    const prepared = internals(session)._prepared;
    expect(prepared).not.toBeNull();

    session.setSolverOptions({ influenceRadius: 6 });
    expect(internals(session)._prepared).toBeNull();
    expect(session.influenceRadius).toBe(6);

    session.solve({ interactive: true });
    const next = internals(session)._prepared;
    expect(next).not.toBeNull();
    expect(next).not.toBe(prepared);
    const region = (next as { region: { radius: number } }).region;
    expect(region.radius).toBe(6);
  });

  it('keeps the prepared region inactive when every pin is at rest', () => {
    const session = createGridSession();
    session.addPin({ x: 2, y: 2, fixed: true });
    session.addPin({ x: 16, y: 16 });

    const field = session.solve();
    expect(field.isIdentity).toBe(true);
    const prepared = prepareArap(session.mesh, session.pins, session.solver);
    expect(prepared.region.active).toBe(false);
    expect(prepared.region.freeVertexCount).toBe(0);
    expect(prepared.region.bandVertexCount).toBe(0);
    expect(prepared.region.frozenVertexCount).toBe(0);
  });
});
