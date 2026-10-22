import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SOLVER_OPTIONS,
  loadRig,
  serializeRig,
  solveArap,
} from '../../src/index';
import { FIXED_TIME, SQUARE_SVG, syntheticSession } from './helpers';

const LEGACY_SOLVER_KEYS = ['type', 'fallback', 'inversionPolicy'] as const;

function collectKeys(value: unknown, keys: Set<string>): Set<string> {
  if (Array.isArray(value)) {
    for (const entry of value) collectKeys(entry, keys);
    return keys;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      keys.add(key);
      collectKeys(entry, keys);
    }
  }
  return keys;
}

async function legacyDocument() {
  const session = syntheticSession();
  const pin = session.addPin({ x: 6.3, y: 3.7, name: 'Hand' });
  session.setPinPosition(pin.id, 8, 4.5);
  const document = await serializeRig(session, { createdAt: FIXED_TIME });

  // A document written before `type`, `fallback`, and `inversionPolicy` were
  // removed from the format.
  return {
    ...document,
    solver: {
      type: 'mls',
      options: {
        ...document.solver.options,
        fallback: 'mls',
        inversionPolicy: 'warn',
      },
    },
  };
}

describe('legacy solver blocks', () => {
  it('loads, resolves defaults, and re-serializes without the removed keys', async () => {
    const legacy = await legacyDocument();

    const loaded = await loadRig({ svg: SQUARE_SVG, rig: legacy });

    expect(loaded.solver).toEqual(DEFAULT_SOLVER_OPTIONS);
    for (const key of LEGACY_SOLVER_KEYS) {
      expect(key in loaded.solver).toBe(false);
    }

    // Loading strips the legacy keys silently: no migration warning.
    expect(loaded.warnings).toEqual([]);

    const reserialized = await serializeRig(loaded, { createdAt: FIXED_TIME });
    const keys = collectKeys(reserialized, new Set<string>());
    for (const key of LEGACY_SOLVER_KEYS) {
      expect(keys.has(key)).toBe(false);
    }

    // The legacy rig re-solves as the current ARAP solver.
    const expected = solveArap({
      restMesh: loaded.mesh,
      pins: loaded.pins,
      options: loaded.solver,
    });
    expect(Array.from(loaded.solve().positions)).toEqual(Array.from(expected.positions));
  });
});
