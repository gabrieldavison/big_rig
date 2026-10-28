import { describe, expect, it } from 'vitest';

import {
  canonicalRigSource,
  createRigProject,
  createSession,
  hashCanonicalSource,
  hashSvgSource,
  loadProject,
  RIG_SOURCE_HASH_MISMATCH_WARNING_CODE,
  serializeProject,
  sha256Hex,
  type RigDocument,
  type RigProject,
  type RigSession,
} from '../../src/index';
import {
  FIXED_TIME,
  HOSTILE_SVG,
  projectLayerFromSession,
  singleLayerProject,
  SQUARE_SVG,
} from './helpers';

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

function serializeSession(session: RigSession): Promise<RigDocument> {
  return serializeProject(singleLayerProject(session), { createdAt: FIXED_TIME });
}

function layerOf(document: RigDocument) {
  return document.layers[0]!;
}

function tamperedHash(document: RigDocument): RigDocument {
  return {
    ...document,
    layers: [
      {
        ...layerOf(document),
        source: { ...layerOf(document).source, sha256: 'a'.repeat(64) },
      },
    ],
  };
}

function hasMismatchWarning(project: RigProject): boolean {
  return project.layers.some((layer) =>
    layer.session.warnings.some(
      (warning) => warning.code === RIG_SOURCE_HASH_MISMATCH_WARNING_CODE,
    ),
  );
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

  it('stores the canonical string and its hash for every embedded layer', async () => {
    const session = await hostileSession();
    const document = await serializeSession(session);
    const layer = layerOf(document);

    expect(layer.source.embeddedSvg).toBe(session.parsed.svgText);
    expect(layer.source.sha256).toBe(await hashCanonicalSource(layer.source.embeddedSvg));

    const loaded = await loadProject({ rig: document });
    expect(hasMismatchWarning(loaded)).toBe(false);
    expect(loaded.layers[0]!.session.parsed.svgText).toBe(session.parsed.svgText);
  });

  it('accepts a source that matches only after sanitization', async () => {
    const session = await hostileSession();
    const document = await serializeSession(session);

    const loaded = await loadProject({ rig: document });
    expect(hasMismatchWarning(loaded)).toBe(false);
    expect(loaded.layers[0]!.session.parsed.svgText).toBe(session.parsed.svgText);
  });

  it('rejects a layer that hashed the pre-sanitization text as a mismatch', async () => {
    const session = await hostileSession();
    const document = await serializeSession(session);
    const rawHash = await sha256Hex(HOSTILE_SVG);

    expect(rawHash).not.toBe(layerOf(document).source.sha256);

    const preSanitization: RigDocument = {
      ...document,
      layers: [
        {
          ...layerOf(document),
          source: { ...layerOf(document).source, sha256: rawHash },
        },
      ],
    };
    const loaded = await loadProject({ rig: preSanitization });

    expect(hasMismatchWarning(loaded)).toBe(true);
  });
});

describe('per-layer source hash warnings', () => {
  it('warns for a tampered layer hash', async () => {
    const session = await createSession({
      svg: SQUARE_SVG,
      source: { fileName: 'square.svg' },
    });
    const document = await serializeSession(session);
    const loaded = await loadProject({ rig: tamperedHash(document) });

    expect(hasMismatchWarning(loaded)).toBe(true);
    const warning = loaded.layers[0]!.session.warnings.find(
      (candidate) => candidate.code === RIG_SOURCE_HASH_MISMATCH_WARNING_CODE,
    );
    expect(warning?.message).toMatch(/The embedded SVG for layer "body"/);
  });

  it('keeps a mismatch on the tampered layer only', async () => {
    const body = await createSession({
      svg: SQUARE_SVG,
      source: { fileName: 'body.svg' },
    });
    const face = await createSession({
      svg: SQUARE_SVG,
      source: { fileName: 'face.svg' },
    });
    const project = createRigProject({
      artboard: { x: 0, y: 0, width: 10, height: 10 },
      layers: [
        projectLayerFromSession(body, { id: 'layer-1', name: 'body' }),
        projectLayerFromSession(face, {
          id: 'layer-2',
          name: 'face',
          fileName: 'face.svg',
        }),
      ],
    });
    const document = await serializeProject(project, { createdAt: FIXED_TIME });
    const tampered: RigDocument = {
      ...document,
      layers: [
        document.layers[0]!,
        {
          ...document.layers[1]!,
          source: { ...document.layers[1]!.source, sha256: '0'.repeat(64) },
        },
      ],
    };

    const loaded = await loadProject({ rig: tampered });
    expect(hasMismatchWarning(loaded)).toBe(true);
    expect(
      loaded.layers[0]!.session.warnings.some(
        (warning) => warning.code === RIG_SOURCE_HASH_MISMATCH_WARNING_CODE,
      ),
    ).toBe(false);
    expect(
      loaded.layers[1]!.session.warnings.some(
        (warning) => warning.code === RIG_SOURCE_HASH_MISMATCH_WARNING_CODE,
      ),
    ).toBe(true);
  });
});
