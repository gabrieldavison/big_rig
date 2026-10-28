import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SOLVER_OPTIONS,
  loadProject,
  serializeProject,
  solveArap,
} from '../../src/index';
import { FIXED_TIME, singleLayerProject, syntheticSession } from './helpers';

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

async function legacyDocument(): Promise<Record<string, unknown>> {
  const session = syntheticSession();
  const pin = session.addPin({ x: 6.3, y: 3.7, name: 'Hand' });
  session.setPinPosition(pin.id, 8, 4.5);
  const document = await serializeProject(singleLayerProject(session), {
    createdAt: FIXED_TIME,
  });
  const layer = document.layers[0]!;

  // A document written before `type`, `fallback`, and `inversionPolicy` were
  // removed from the format. The non-strict solver object strips them on read.
  return {
    ...document,
    layers: [
      {
        ...layer,
        solver: {
          type: 'mls',
          options: {
            ...layer.solver.options,
            fallback: 'mls',
            inversionPolicy: 'warn',
          },
        },
      },
    ],
  };
}

describe('legacy solver blocks', () => {
  it('loads, resolves defaults, and re-serializes without the removed keys', async () => {
    const legacy = await legacyDocument();
    const project = await loadProject({ rig: legacy });
    const session = project.layers[0]!.session;

    expect(session.solver).toEqual(DEFAULT_SOLVER_OPTIONS);
    for (const key of LEGACY_SOLVER_KEYS) {
      expect(key in session.solver).toBe(false);
    }

    // Loading strips the legacy keys silently: no migration warning.
    expect(session.warnings).toEqual([]);

    const reserialized = await serializeProject(project, { createdAt: FIXED_TIME });
    const keys = collectKeys(reserialized, new Set<string>());
    for (const key of LEGACY_SOLVER_KEYS) {
      expect(keys.has(key)).toBe(false);
    }

    // The legacy layer re-solves as the current ARAP solver.
    const expected = solveArap({
      restMesh: session.mesh,
      pins: session.pins,
      options: session.solver,
    });
    expect(Array.from(session.solve().positions)).toEqual(Array.from(expected.positions));
  });
});
