import { describe, expect, it } from 'vitest';

import {
  canonicalRigSource,
  createSession,
  hashCanonicalSource,
  hashSvgSource,
  loadRig,
  RigSourceMismatchError,
  RIG_SOURCE_MISMATCH_WARNING_CODE,
  serializeRig,
  sha256Hex,
  type RigDocument,
  type RigSession,
} from '../../src/index';
import { FIXED_TIME, HOSTILE_SVG, SQUARE_SVG } from './helpers';

const SHA256_OF_ABC = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

async function hostileSession(): Promise<RigSession> {
  return createSession({
    svg: HOSTILE_SVG,
    source: { fileName: 'square.svg' },
    mesh: {
      rasterResolution: 32,
      dilation: 0.25,
      simplifyTolerance: 0.05,
      targetEdgeLength: 2,
      minHoleArea: 0.02,
      maxComponents: 8,
    },
  });
}

function tamperedHash(document: RigDocument): RigDocument {
  return {
    ...document,
    source: { ...document.source, sha256: 'a'.repeat(64) },
  };
}

function hasMismatchWarning(session: RigSession): boolean {
  return session.warnings.some((warning) => warning.code === RIG_SOURCE_MISMATCH_WARNING_CODE);
}

describe('canonical source hashing', () => {
  it('hashes UTF-8 text with SHA-256', async () => {
    expect(await sha256Hex('abc')).toBe(SHA256_OF_ABC);
    expect(await hashCanonicalSource('abc')).toBe(SHA256_OF_ABC);
  });

  it('hashes the sanitized canonical source, not the raw text', async () => {
    const canonical = canonicalRigSource(HOSTILE_SVG);
    expect(canonical.canonicalSvg).not.toContain('script');
    expect(canonical.canonicalSvg).not.toContain('onload');

    const hashed = await hashSvgSource(HOSTILE_SVG);
    expect(hashed.canonicalSvg).toBe(canonical.canonicalSvg);
    expect(hashed.sha256).toBe(await hashCanonicalSource(canonical.canonicalSvg));
    expect(hashed.sha256).not.toBe(await sha256Hex(HOSTILE_SVG));
    expect(hashed.warnings.length).toBeGreaterThan(0);
  });

  it('stores the canonical string and its hash when embedding the source', async () => {
    const session = await hostileSession();
    const document = await serializeRig(session, {
      embedSource: true,
      createdAt: FIXED_TIME,
    });

    expect(document.source.embeddedSvg).toBe(session.parsed.svgText);
    expect(document.source.sha256).toBe(await hashCanonicalSource(document.source.embeddedSvg!));

    const loaded = await loadRig({ rig: document });
    expect(hasMismatchWarning(loaded)).toBe(false);
  });

  it('accepts a source that matches only after sanitization', async () => {
    const session = await hostileSession();
    const document = await serializeRig(session, { createdAt: FIXED_TIME });

    // The raw hostile text sanitizes to the same canonical source the rig was
    // saved from, so the hash matches even though the files differ byte-wise.
    const loaded = await loadRig({ svg: HOSTILE_SVG, rig: document });
    expect(hasMismatchWarning(loaded)).toBe(false);
    expect(loaded.parsed.svgText).toBe(session.parsed.svgText);
  });

  it('rejects a rig that hashed the pre-sanitization text as a mismatch', async () => {
    const session = await hostileSession();
    const document = await serializeRig(session, { createdAt: FIXED_TIME });
    const rawHash = await sha256Hex(HOSTILE_SVG);

    expect(rawHash).not.toBe(document.source.sha256);

    const preSanitizationRig: RigDocument = {
      ...document,
      source: { ...document.source, sha256: rawHash },
    };
    const loaded = await loadRig({ svg: HOSTILE_SVG, rig: preSanitizationRig });

    expect(hasMismatchWarning(loaded)).toBe(true);
  });
});

describe('source mismatch policy', () => {
  it('warns by default', async () => {
    const session = await createSession({ svg: SQUARE_SVG, source: { fileName: 'square.svg' } });
    const document = await serializeRig(session, { createdAt: FIXED_TIME });

    const loaded = await loadRig({ svg: SQUARE_SVG, rig: tamperedHash(document) });

    expect(hasMismatchWarning(loaded)).toBe(true);
    const warning = loaded.warnings.find(
      (candidate) => candidate.code === RIG_SOURCE_MISMATCH_WARNING_CODE,
    );
    expect(warning?.message).toMatch(/does not match/);
  });

  it('warns when allowSourceMismatch is explicitly true', async () => {
    const session = await createSession({ svg: SQUARE_SVG, source: { fileName: 'square.svg' } });
    const document = await serializeRig(session, { createdAt: FIXED_TIME });

    const loaded = await loadRig({
      svg: SQUARE_SVG,
      rig: tamperedHash(document),
      allowSourceMismatch: true,
    });

    expect(hasMismatchWarning(loaded)).toBe(true);
  });

  it('throws when allowSourceMismatch is false', async () => {
    const session = await createSession({ svg: SQUARE_SVG, source: { fileName: 'square.svg' } });
    const document = await serializeRig(session, { createdAt: FIXED_TIME });
    const tampered = tamperedHash(document);

    await expect(
      loadRig({ svg: SQUARE_SVG, rig: tampered, allowSourceMismatch: false }),
    ).rejects.toBeInstanceOf(RigSourceMismatchError);

    await expect(
      loadRig({ svg: SQUARE_SVG, rig: tampered, allowSourceMismatch: false }),
    ).rejects.toMatchObject({
      code: 'source-hash-mismatch',
      expected: 'a'.repeat(64),
      actual: document.source.sha256,
    });
  });
});
