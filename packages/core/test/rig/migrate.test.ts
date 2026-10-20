import { describe, expect, it } from 'vitest';

import {
  migrateRig,
  RIG_FORMAT,
  RIG_MIGRATION_STEPS,
  RIG_VERSION,
  RigError,
  RigVersionError,
  serializeRig,
  SUPPORTED_RIG_VERSIONS,
  type RigDocument,
} from '../../src/index';
import { FIXED_TIME, syntheticSession } from './helpers';

async function currentDocument(): Promise<RigDocument> {
  const session = syntheticSession();
  session.addPin({ x: 7, y: 3, name: 'Hand' });
  return serializeRig(session, { createdAt: FIXED_TIME });
}

describe('rig migration', () => {
  it('exposes v1 as the current supported version with no pending steps', () => {
    expect(RIG_FORMAT).toBe('big-rig');
    expect(RIG_VERSION).toBe(1);
    expect(SUPPORTED_RIG_VERSIONS).toContain(1);
    expect(RIG_MIGRATION_STEPS).toHaveLength(0);
  });

  it('accepts the current version from an object or JSON text', async () => {
    const document = await currentDocument();

    const fromObject = migrateRig(document);
    const fromText = migrateRig(JSON.stringify(document));

    expect(fromObject).toEqual(document);
    expect(fromText).toEqual(document);
    expect(fromObject.mesh.vertices).toEqual(document.mesh.vertices);
    expect(fromObject.pins).toEqual(document.pins);
  });

  it('returns a fresh, validated value rather than the input reference', async () => {
    const document = await currentDocument();
    const migrated = migrateRig(document);

    expect(migrated).not.toBe(document);
    expect(migrated.pins).not.toBe(document.pins);
    expect(migrated.mesh.vertices).not.toBe(document.mesh.vertices);
  });

  it('is idempotent for the current version', async () => {
    const document = await currentDocument();
    expect(migrateRig(migrateRig(document))).toEqual(document);
  });

  it('rejects a newer version with a clear upgrade message', async () => {
    const document = await currentDocument();

    try {
      migrateRig({ ...document, version: 2 });
      throw new Error('expected migrateRig to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(RigVersionError);
      expect((error as RigError).code).toBe('unsupported-version');
      expect((error as Error).message).toMatch(/newer than this build supports \(max 1\)/);
      expect((error as Error).message).toMatch(/Upgrade @big-rig\/core/);
    }
  });

  it('rejects unsupported older versions', async () => {
    const document = await currentDocument();

    expect(() => migrateRig({ ...document, version: 0 })).toThrow(/version 0 is not supported/);
    expect(() => migrateRig({ ...document, version: -1 })).toThrow(/not supported/);
  });

  it('rejects a non-integer or missing version', async () => {
    const document = await currentDocument();

    expect(() => migrateRig({ ...document, version: 1.5 })).toThrow(/must be an integer/);
    expect(() => migrateRig({ ...document, version: '1' })).toThrow(/must be an integer/);

    const withoutVersion: Record<string, unknown> = { ...document };
    delete withoutVersion['version'];
    expect(() => migrateRig(withoutVersion)).toThrow(/must be an integer/);
  });

  it('rejects an unknown format even if the version looks valid', async () => {
    const document = await currentDocument();

    try {
      migrateRig({ ...document, format: 'json-puppet' });
      throw new Error('expected migrateRig to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(RigError);
      expect((error as RigError).code).toBe('unknown-format');
    }

    expect(() => migrateRig({ version: 1 })).toThrow(/missing "format"/);
  });
});
