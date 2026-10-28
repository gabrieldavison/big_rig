import { describe, expect, it } from 'vitest';

import {
  loadProject,
  parseRigDocument,
  RigError,
  RigValidationError,
  RigVersionError,
  RIG_VIEWBOX_MISMATCH_WARNING_CODE,
  serializeProject,
  type RigDocument,
  type RigLayerDocument,
} from '../../src/index';
import {
  FIXED_TIME,
  sampleLayerDocument,
  sampleProjectDocument,
  syntheticProject,
} from './helpers';

function baseDocument(): RigDocument {
  return sampleProjectDocument();
}

function layer(document: RigDocument): RigLayerDocument {
  return document.layers[0]!;
}

function withLayers(document: RigDocument, layers: readonly RigLayerDocument[]): RigDocument {
  return { ...document, layers: [...layers] };
}

function errorIssues(error: unknown): string[] {
  return error instanceof RigError ? [...error.issues] : [];
}

describe('big-rig v3 project schema validation', () => {
  it('rejects an unknown or missing format', () => {
    expect(() => parseRigDocument({ ...baseDocument(), format: 'other-rig' })).toThrow(
      /Unsupported rig format/,
    );

    const missing: Record<string, unknown> = { ...baseDocument() };
    delete missing['format'];
    expect(() => parseRigDocument(missing)).toThrow(/missing "format"/);
  });

  it('rejects removed and future versions with RigVersionError', () => {
    for (const version of [1, 2, 4]) {
      expect(() => parseRigDocument({ ...baseDocument(), version })).toThrow(RigVersionError);
    }
  });

  it('rejects an empty layers array', () => {
    try {
      parseRigDocument(withLayers(baseDocument(), []));
      throw new Error('expected parseRigDocument to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(RigValidationError);
      expect(errorIssues(error).join(' ')).toMatch(/^layers/);
    }
  });

  it('rejects duplicate layer ids and duplicate or blank layer names', () => {
    const first = layer(baseDocument());
    const duplicateId = withLayers(baseDocument(), [
      first,
      { ...sampleLayerDocument(), id: first.id, name: 'other' },
    ]);
    expect(() => parseRigDocument(duplicateId)).toThrow(/layers\.1\.id: Duplicate layer id/);

    const duplicateName = withLayers(baseDocument(), [
      first,
      { ...sampleLayerDocument(), id: 'layer-2', name: ` ${first.name} ` },
    ]);
    expect(() => parseRigDocument(duplicateName)).toThrow(
      /layers\.1\.name: Duplicate layer name/,
    );

    const blank = withLayers(baseDocument(), [{ ...first, name: '   ' }]);
    expect(() => parseRigDocument(blank)).toThrow(/layers\.0\.name: Layer 0 has an empty name/);
  });

  it('rejects invalid placement and embedded sources', () => {
    const first = layer(baseDocument());
    for (const [patch, path] of [
      [{ placement: { ...first.placement, scale: 0 } }, /layers\.0\.placement\.scale/],
      [{ placement: { ...first.placement, scale: -1 } }, /layers\.0\.placement\.scale/],
      [
        { placement: { ...first.placement, x: Number.POSITIVE_INFINITY } },
        /layers\.0\.placement\.x/,
      ],
    ] as const) {
      expect(() =>
        parseRigDocument(withLayers(baseDocument(), [{ ...first, ...patch }])),
      ).toThrow(path);
    }

    const noSource = { ...first } as Record<string, unknown>;
    const source = { ...first.source } as Record<string, unknown>;
    delete source['embeddedSvg'];
    noSource['source'] = source;
    expect(() =>
      parseRigDocument(withLayers(baseDocument(), [noSource as unknown as RigLayerDocument])),
    ).toThrow(/layers\.0\.source\.embeddedSvg/);

    for (const embeddedSvg of ['', null]) {
      expect(() =>
        parseRigDocument(
          withLayers(baseDocument(), [
            { ...first, source: { ...first.source, embeddedSvg: embeddedSvg as string } },
          ]),
        ),
      ).toThrow(/layers\.0\.source\.embeddedSvg/);
    }
  });

  it('rejects duplicate pin IDs with a layer-scoped path', () => {
    const first = layer(baseDocument());
    const pin = first.pins[0]!;

    try {
      parseRigDocument(
        withLayers(baseDocument(), [{ ...first, pins: [pin, { ...pin }] }]),
      );
      throw new Error('expected parseRigDocument to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(RigValidationError);
      expect(errorIssues(error).join(' ')).toMatch(
        /layers\.0\.pins\.1\.id: Duplicate pin ID "pin-1"/,
      );
    }
  });

  it('rejects non-finite pin coordinates', () => {
    const first = layer(baseDocument());
    const pin = first.pins[0]!;

    expect(() =>
      parseRigDocument(
        withLayers(baseDocument(), [
          { ...first, pins: [{ ...pin, rest: [Number.POSITIVE_INFINITY, 3] }] },
        ]),
      ),
    ).toThrow(
      /layers\.0\.pins\.0\.rest\.0: Invalid input: expected number, received Infinity/,
    );

    expect(() =>
      parseRigDocument(
        withLayers(baseDocument(), [
          { ...first, pins: [{ ...pin, position: [7, Number.NaN] }] },
        ]),
      ),
    ).toThrow(/layers\.0\.pins\.0\.position\.1: Invalid input: expected number, received NaN/);
  });

  it('rejects non-finite coordinates hidden in JSON exponents', () => {
    const json = JSON.stringify(baseDocument()).replace('"rest":[7,3]', '"rest":[1e999,3]');
    expect(json).toContain('1e999');
    expect(() => parseRigDocument(json)).toThrow(
      /layers\.0\.pins\.0\.rest\.0: Invalid input: expected number/,
    );
  });

  it('rejects out-of-range triangle indices with a layer-scoped path', () => {
    const first = layer(baseDocument());

    try {
      parseRigDocument(
        withLayers(baseDocument(), [
          { ...first, mesh: { ...first.mesh, triangles: [[0, 1, 999]] } },
        ]),
      );
      throw new Error('expected parseRigDocument to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(RigValidationError);
      const issues = errorIssues(error).join(' ');
      expect(issues).toMatch(/layers\.0\.mesh\.triangles\.0\.2/);
      expect(issues).toMatch(new RegExp(`only ${first.mesh.vertices.length} vertices`));
    }
  });

  it('rejects a pin meshVertex that does not exist', () => {
    const first = layer(baseDocument());
    const pin = first.pins[0]!;

    expect(() =>
      parseRigDocument(
        withLayers(baseDocument(), [
          { ...first, pins: [{ ...pin, meshVertex: 99 }] },
        ]),
      ),
    ).toThrow(/layers\.0\.pins\.0\.meshVertex: Pin "pin-1" references meshVertex 99/);
  });

  it('rejects poses that reference unknown pins', () => {
    const first = layer(baseDocument());

    expect(() =>
      parseRigDocument(
        withLayers(baseDocument(), [
          {
            ...first,
            poses: [{ id: 'pose-a', name: 'Stale', positions: { ghost: [1, 2] } }],
          },
        ]),
      ),
    ).toThrow(
      /layers\.0\.poses\.0\.positions\.ghost: Pose "pose-a" references pin "ghost"/,
    );
  });

  it('rejects invalid solver options instead of substituting defaults', () => {
    const first = layer(baseDocument());

    expect(() =>
      parseRigDocument(
        withLayers(baseDocument(), [
          {
            ...first,
            solver: {
              options: { ...first.solver.options, maxIterations: 0 },
            },
          },
        ]),
      ),
    ).toThrow(/layers\.0\.solver\.options\.maxIterations/);
  });

  it('accepts optional influenceRadius values and rejects invalid ones', () => {
    const first = layer(baseDocument());
    const withoutRadius = { ...first.solver.options };
    delete (withoutRadius as { influenceRadius?: number | 'auto' }).influenceRadius;

    expect(() =>
      parseRigDocument(
        withLayers(baseDocument(), [
          { ...first, solver: { options: withoutRadius } },
        ]),
      ),
    ).not.toThrow();
    expect(
      parseRigDocument(
        withLayers(baseDocument(), [
          { ...first, solver: { options: { ...first.solver.options, influenceRadius: 'auto' } } },
        ]),
      ).layers[0]!.solver.options.influenceRadius,
    ).toBe('auto');
    expect(
      parseRigDocument(
        withLayers(baseDocument(), [
          { ...first, solver: { options: { ...first.solver.options, influenceRadius: 7.5 } } },
        ]),
      ).layers[0]!.solver.options.influenceRadius,
    ).toBe(7.5);

    for (const value of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 'nearest']) {
      expect(() =>
        parseRigDocument(
          withLayers(baseDocument(), [
            {
              ...first,
              solver: { options: { ...first.solver.options, influenceRadius: value as number } },
            },
          ]),
        ),
      ).toThrow(/layers\.0\.solver\.options\.influenceRadius/);
    }
  });

  it('accepts optional influence values and rejects invalid ones', () => {
    const first = layer(baseDocument());
    const withoutInfluence = { ...first.solver.options };
    delete (withoutInfluence as { influence?: 'local' | 'layer' }).influence;

    for (const influence of [undefined, 'local', 'layer'] as const) {
      const options =
        influence === undefined
          ? withoutInfluence
          : { ...first.solver.options, influence };
      expect(() =>
        parseRigDocument(
          withLayers(baseDocument(), [{ ...first, solver: { options } }]),
        ),
      ).not.toThrow();
    }

    for (const value of ['whole', 'global', '', true, 1]) {
      expect(() =>
        parseRigDocument(
          withLayers(baseDocument(), [
            {
              ...first,
              solver: { options: { ...first.solver.options, influence: value as 'local' } },
            },
          ]),
        ),
      ).toThrow(/layers\.0\.solver\.options\.influence/);
    }
  });

  it('rejects an invalid cage value', () => {
    const first = layer(baseDocument());

    expect(() =>
      parseRigDocument(
        withLayers(baseDocument(), [
          {
            ...first,
            mesh: {
              ...first.mesh,
              generator: {
                ...first.mesh.generator,
                options: {
                  ...first.mesh.generator.options,
                  cage: 'holes' as 'ink',
                },
              },
            },
          },
        ]),
      ),
    ).toThrow(/layers\.0\.mesh\.generator\.options\.cage/);
  });

  it('rejects a malformed source hash', () => {
    const first = layer(baseDocument());

    expect(() =>
      parseRigDocument(
        withLayers(baseDocument(), [
          { ...first, source: { ...first.source, sha256: 'ABC' } },
        ]),
      ),
    ).toThrow(/layers\.0\.source\.sha256/);
  });

  it('rejects a mesh that cannot be reused during load', async () => {
    const first = layer(baseDocument());
    const document = withLayers(baseDocument(), [
      { ...first, mesh: { ...first.mesh, triangles: [[0, 0, 1]] } },
    ]);

    await expect(loadProject({ rig: document })).rejects.toMatchObject({
      code: 'invalid-mesh',
    });
    await expect(loadProject({ rig: document })).rejects.toThrow(/layer "layer-1"/);
  });

  it('rejects malformed JSON and non-object input', () => {
    expect(() => parseRigDocument('{not json')).toThrow(/not valid JSON/);

    for (const input of [null, [1, 2, 3]]) {
      try {
        parseRigDocument(input);
        throw new Error('expected parseRigDocument to throw');
      } catch (error) {
        expect(error).toBeInstanceOf(RigError);
        expect((error as RigError).code).toBe('invalid-json');
        expect((error as Error).message).toMatch(/must be a JSON object/);
      }
    }
  });

  it('warns when a layer viewBox disagrees with its embedded SVG', async () => {
    const document = await serializeProject(syntheticProject(), { createdAt: FIXED_TIME });
    const first = layer(document);
    const shifted: RigDocument = {
      ...document,
      layers: [
        {
          ...first,
          source: { ...first.source, viewBox: [0, 0, 20, 20] },
        },
      ],
    };

    const project = await loadProject({ rig: shifted });
    expect(
      project.layers[0]!.session.warnings.some(
        (warning) => warning.code === RIG_VIEWBOX_MISMATCH_WARNING_CODE,
      ),
    ).toBe(true);
  });
});
