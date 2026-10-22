import { describe, expect, it } from 'vitest';

import {
  loadRig,
  migrateRig,
  RigError,
  RigValidationError,
  RIG_VIEWBOX_MISMATCH_WARNING_CODE,
  serializeRig,
  type RigDocument,
} from '../../src/index';
import { FIXED_TIME, SQUARE_SVG, syntheticSession } from './helpers';

async function baseDocument(): Promise<RigDocument> {
  const session = syntheticSession();
  session.addPin({ x: 7, y: 3, name: 'Hand' });
  return serializeRig(session, { createdAt: FIXED_TIME });
}

function errorIssues(error: unknown): string[] {
  return error instanceof RigError ? [...error.issues] : [];
}

describe('rig schema validation', () => {
  it('rejects an unknown format', async () => {
    const document = await baseDocument();
    try {
      migrateRig({ ...document, format: 'other-rig' });
      throw new Error('expected migrateRig to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(RigError);
      expect((error as RigError).code).toBe('unknown-format');
      expect((error as Error).message).toMatch(/Unsupported rig format/);
    }
  });

  it('rejects duplicate pin IDs with a readable path', async () => {
    const document = await baseDocument();
    const pin = document.pins[0]!;

    try {
      migrateRig({ ...document, pins: [pin, { ...pin }] });
      throw new Error('expected migrateRig to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(RigValidationError);
      expect(errorIssues(error).join(' ')).toMatch(/pins\.1\.id: Duplicate pin ID "pin-1"/);
    }
  });

  it('rejects non-finite coordinates', async () => {
    const document = await baseDocument();
    const pin = document.pins[0]!;

    expect(() =>
      migrateRig({
        ...document,
        pins: [{ ...pin, rest: [Number.POSITIVE_INFINITY, 3] }],
      }),
    ).toThrow(/pins\.0\.rest\.0: Invalid input: expected number, received Infinity/);

    expect(() =>
      migrateRig({
        ...document,
        pins: [{ ...pin, position: [7, Number.NaN] }],
      }),
    ).toThrow(/pins\.0\.position\.1: Invalid input: expected number, received NaN/);
  });

  it('rejects non-finite coordinates hidden in JSON exponents', async () => {
    const document = await baseDocument();
    const json = JSON.stringify(document).replace('"rest":[7,3]', '"rest":[1e999,3]');
    expect(json).toContain('1e999');

    expect(() => migrateRig(json)).toThrow(/pins\.0\.rest\.0: Invalid input: expected number/);
  });

  it('rejects out-of-range triangle indices', async () => {
    const document = await baseDocument();

    try {
      migrateRig({
        ...document,
        mesh: { ...document.mesh, triangles: [[0, 1, 999]] },
      });
      throw new Error('expected migrateRig to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(RigValidationError);
      const issues = errorIssues(error).join(' ');
      expect(issues).toMatch(/mesh\.triangles\.0\.2/);
      expect(issues).toMatch(new RegExp(`only ${document.mesh.vertices.length} vertices`));
    }
  });

  it('rejects a pin meshVertex that does not exist', async () => {
    const document = await baseDocument();
    const pin = document.pins[0]!;

    try {
      migrateRig({ ...document, pins: [{ ...pin, meshVertex: 99 }] });
      throw new Error('expected migrateRig to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(RigValidationError);
      expect(errorIssues(error).join(' ')).toMatch(
        /pins\.0\.meshVertex: Pin "pin-1" references meshVertex 99/,
      );
    }
  });

  it('rejects poses that reference unknown pins', async () => {
    const document = await baseDocument();

    expect(() =>
      migrateRig({
        ...document,
        poses: [{ id: 'pose-a', name: 'Stale', positions: { ghost: [1, 2] } }],
      }),
    ).toThrow(/poses\.0\.positions\.ghost: Pose "pose-a" references pin "ghost"/);
  });

  it('rejects invalid solver options instead of substituting defaults', async () => {
    const document = await baseDocument();

    expect(() =>
      migrateRig({
        ...document,
        solver: { ...document.solver, options: { ...document.solver.options, maxIterations: 0 } },
      }),
    ).toThrow(/solver\.options\.maxIterations/);

    expect(() =>
      migrateRig({
        ...document,
        solver: { ...document.solver, options: { ...document.solver.options, fallback: 'arap' } },
      }),
    ).toThrow(/solver\.options\.fallback/);

    // A document missing `type` must not fall back to a hardcoded solver.
    expect(() =>
      migrateRig({ ...document, solver: { options: document.solver.options } }),
    ).toThrow(/solver\.type/);
  });

  it('accepts an optional influenceRadius and rejects invalid values', async () => {
    const document = await baseDocument();
    // A document written before feature 004 omits the field entirely.
    const legacyOptions = { ...document.solver.options };
    delete (legacyOptions as { influenceRadius?: number | 'auto' }).influenceRadius;
    const legacy = { ...document, solver: { ...document.solver, options: legacyOptions } };
    const withRadius = (influenceRadius: unknown): Record<string, unknown> => ({
      ...document,
      solver: {
        ...document.solver,
        options: { ...document.solver.options, influenceRadius },
      },
    });

    expect(migrateRig(legacy).solver.options.influenceRadius).toBeUndefined();
    expect(migrateRig(withRadius('auto')).solver.options.influenceRadius).toBe('auto');
    expect(migrateRig(withRadius(7.5)).solver.options.influenceRadius).toBe(7.5);

    for (const value of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 'nearest']) {
      expect(() => migrateRig(withRadius(value))).toThrow(/solver\.options\.influenceRadius/);
    }
  });

  it('accepts an optional influence mode and rejects invalid values', async () => {
    const document = await baseDocument();
    const withInfluence = (influence: unknown): Record<string, unknown> => ({
      ...document,
      solver: {
        ...document.solver,
        options: { ...document.solver.options, influence },
      },
    });

    // A document written before the whole-layer mode omits the field entirely.
    const legacyOptions = { ...document.solver.options };
    delete (legacyOptions as { influence?: 'local' | 'layer' }).influence;
    const legacy = { ...document, solver: { ...document.solver, options: legacyOptions } };
    expect(migrateRig(legacy).solver.options.influence).toBeUndefined();
    expect(migrateRig(withInfluence('local')).solver.options.influence).toBe('local');
    expect(migrateRig(withInfluence('layer')).solver.options.influence).toBe('layer');

    for (const value of ['whole', 'global', '', true, 1]) {
      expect(() => migrateRig(withInfluence(value))).toThrow(/solver\.options\.influence/);
    }
  });

  it('rejects an invalid cage value', async () => {
    const document = await baseDocument();

    expect(() =>
      migrateRig({
        ...document,
        mesh: {
          ...document.mesh,
          generator: {
            ...document.mesh.generator,
            options: { ...document.mesh.generator.options, cage: 'holes' },
          },
        },
      }),
    ).toThrow(/mesh\.generator\.options\.cage/);
  });

  it('rejects a malformed source hash', async () => {
    const document = await baseDocument();

    expect(() =>
      migrateRig({ ...document, source: { ...document.source, sha256: 'ABC' } }),
    ).toThrow(/source\.sha256/);
  });

  it('rejects a mesh that cannot be reused', async () => {
    const document = await baseDocument();

    try {
      migrateRig({
        ...document,
        mesh: { ...document.mesh, triangles: [[0, 0, 1]] },
      });
      throw new Error('expected migrateRig to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(RigValidationError);
      expect((error as RigError).code).toBe('invalid-mesh');
      expect((error as Error).message).toMatch(/repeated-index|reused/);
    }
  });

  it('rejects malformed JSON and non-object input', () => {
    expect(() => migrateRig('{not json')).toThrow(/not valid JSON/);

    try {
      migrateRig(null);
      throw new Error('expected migrateRig to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(RigValidationError);
      expect((error as Error).message).toMatch(/must be a JSON object/);
    }

    expect(() => migrateRig([1, 2, 3])).toThrow(/must be a JSON object/);
  });

  it('reports the missing paired source clearly', async () => {
    const document = await baseDocument();
    expect(document.source.embeddedSvg).toBeNull();

    await expect(loadRig({ rig: document })).rejects.toMatchObject({
      code: 'missing-source',
    });
    await expect(loadRig({ rig: document })).rejects.toThrow(/no embedded SVG/);
  });

  it('warns when the rig viewBox disagrees with the SVG', async () => {
    const document = await baseDocument();
    const shifted: RigDocument = {
      ...document,
      source: { ...document.source, viewBox: [0, 0, 20, 20] },
    };

    const loaded = await loadRig({ svg: SQUARE_SVG, rig: shifted });

    expect(
      loaded.warnings.some(
        (warning) => warning.code === RIG_VIEWBOX_MISMATCH_WARNING_CODE,
      ),
    ).toBe(true);
  });
});
