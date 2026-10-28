/// <reference types="node" />

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MESH_OPTIONS,
  INK_CAGE_TARGET_EDGE_LENGTH,
  parseSvg,
  resolveMeshOptions,
  resolveMeshOptionsForDocument as resolveFromBarrel,
  type MeshOptions,
  type ParsedSvg,
} from '../../src/index';
import {
  AUTO_COARSEN_RETRY_LIMIT,
  AUTO_MESH_VERTEX_BUDGET,
  autoCoarsenWarning,
  autoDerivedFields,
  coarsenAutoMeshOptions,
  resolveMeshOptionsForDocument,
} from '../../src/mesh/options.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Synthetic large-viewBox document matching the plan's worked example. */
const LARGE_SVG =
  `<svg xmlns="${SVG_NS}" viewBox="0 0 2427 3501">` +
  '<path d="M0 0 L2427 0 L2427 3501 L0 3501 Z"/>' +
  '</svg>';

/** Small document whose short side keeps every value at its absolute floor. */
const SMALL_SVG =
  `<svg xmlns="${SVG_NS}" viewBox="0 0 40 30">` +
  '<path d="M0 0 L40 0 L40 30 L0 30 Z"/>' +
  '</svg>';

function parse(svg: string): ParsedSvg {
  return parseSvg(svg);
}

function parseFixture(name: string): ParsedSvg {
  return parseSvg(readFileSync(new URL(`../../../../fixtures/${name}`, import.meta.url), 'utf8'));
}

const large = parse(LARGE_SVG);
const small = parse(SMALL_SVG);

/** Expected `resolveMeshOptionsForDocument` output for the large document. */
const LARGE_CALIBRATED = {
  rasterResolution: 2048,
  dilation: 10.257,
  simplifyTolerance: 3.419,
  targetEdgeLength: 40.45,
  minHoleArea: 0.02,
  maxComponents: 128,
  cage: 'outer',
} as const;

describe('resolveMeshOptionsForDocument', () => {
  it('1. derives density from a large viewBox and the default raster resolution', () => {
    const resolved = resolveFromBarrel(large);
    expect(resolved).toEqual(LARGE_CALIBRATED);
    expect(resolved.dilation).toBe(10.257);
    expect(resolved.simplifyTolerance).toBe(3.419);
    expect(resolved.targetEdgeLength).toBe(40.45);
    expect(resolved.rasterResolution).toBe(2048);
    expect(resolved.cage).toBe('outer');
    expect(resolved.minHoleArea).toBe(0.02);
    expect(resolved.maxComponents).toBe(128);
  });

  it('2. scales the pixel size with an explicit raster resolution', () => {
    const resolved = resolveMeshOptionsForDocument(large, { rasterResolution: 1024 });
    expect(resolved).toEqual({
      ...LARGE_CALIBRATED,
      rasterResolution: 1024,
      dilation: 20.514,
      simplifyTolerance: 6.838,
      targetEdgeLength: 40.45,
    });
  });

  it('3. keeps the fixtures at their floors (sketch simplify 0.081)', () => {
    const ink = parseFixture('ink-gesture.svg');
    const sketch = parseFixture('sketch.svg');

    expect(resolveMeshOptionsForDocument(ink)).toEqual({
      ...DEFAULT_MESH_OPTIONS,
      dilation: 0.5,
      simplifyTolerance: 0.08,
      targetEdgeLength: 3.0,
    });
    expect(resolveMeshOptionsForDocument(ink, { cage: 'ink' })).toEqual({
      ...DEFAULT_MESH_OPTIONS,
      cage: 'ink',
      dilation: 0.5,
      simplifyTolerance: 0.08,
      targetEdgeLength: INK_CAGE_TARGET_EDGE_LENGTH,
    });
    expect(resolveMeshOptionsForDocument(sketch)).toEqual({
      ...DEFAULT_MESH_OPTIONS,
      dilation: 0.5,
      simplifyTolerance: 0.081,
      targetEdgeLength: 3.0,
    });
  });

  it('4. lets each explicit field override independently, unrounded', () => {
    expect(resolveMeshOptionsForDocument(large, { dilation: 0 })).toEqual({
      ...LARGE_CALIBRATED,
      dilation: 0,
    });
    expect(resolveMeshOptionsForDocument(large, { simplifyTolerance: 0 })).toEqual({
      ...LARGE_CALIBRATED,
      simplifyTolerance: 0,
    });
    expect(resolveMeshOptionsForDocument(large, { targetEdgeLength: 0.5 })).toEqual({
      ...LARGE_CALIBRATED,
      targetEdgeLength: 0.5,
    });

    const explicit = resolveMeshOptionsForDocument(large, {
      dilation: 0.123456,
      simplifyTolerance: 0.654321,
      targetEdgeLength: 0.987654,
    });
    expect(explicit.dilation).toBe(0.123456);
    expect(explicit.simplifyTolerance).toBe(0.654321);
    expect(explicit.targetEdgeLength).toBe(0.987654);
  });

  it('5. applies the per-mode target-edge floors on a small viewBox', () => {
    expect(resolveMeshOptionsForDocument(small)).toEqual({
      ...DEFAULT_MESH_OPTIONS,
      targetEdgeLength: 3.0,
    });
    expect(resolveMeshOptionsForDocument(small, { cage: 'ink' })).toEqual({
      ...DEFAULT_MESH_OPTIONS,
      cage: 'ink',
      targetEdgeLength: 1.0,
    });
    expect(resolveMeshOptionsForDocument(small).dilation).toBe(0.5);
    expect(resolveMeshOptionsForDocument(small).simplifyTolerance).toBe(0.08);
    expect(resolveMeshOptionsForDocument(small, { cage: 'ink' }).dilation).toBe(0.5);
    expect(resolveMeshOptionsForDocument(small, { cage: 'ink' }).simplifyTolerance).toBe(0.08);
  });

  it('6. falls back to root width/height, then to the absolute floors', () => {
    const sized = parse(
      `<svg xmlns="${SVG_NS}" width="40" height="30">` +
        '<path d="M0 0 L40 0 L40 30 L0 30 Z"/>' +
        '</svg>',
    );
    expect(sized.viewBox).toBeNull();
    expect(resolveMeshOptionsForDocument(sized)).toEqual({
      ...DEFAULT_MESH_OPTIONS,
      targetEdgeLength: 3.0,
    });
    expect(resolveMeshOptionsForDocument(sized, { cage: 'ink' })).toEqual({
      ...DEFAULT_MESH_OPTIONS,
      cage: 'ink',
      targetEdgeLength: 1.0,
    });

    // The width/height branch must also be able to exceed the floors; a small
    // document alone cannot distinguish it from the no-bounds fallback.
    const largeSized = parse(
      `<svg xmlns="${SVG_NS}" width="2427" height="3501">` +
        '<path d="M0 0 L2427 0 L2427 3501 L0 3501 Z"/>' +
        '</svg>',
    );
    expect(largeSized.viewBox).toBeNull();
    expect(resolveMeshOptionsForDocument(largeSized)).toEqual(LARGE_CALIBRATED);

    const unsized = parse(
      `<svg xmlns="${SVG_NS}">` + '<path d="M0 0 L40 0 L40 30 Z"/>' + '</svg>',
    );
    expect(unsized.viewBox).toBeNull();
    expect(unsized.width).toBeNull();
    expect(unsized.height).toBeNull();
    expect(resolveMeshOptionsForDocument(unsized)).toEqual({
      ...DEFAULT_MESH_OPTIONS,
      targetEdgeLength: 3.0,
    });
    expect(resolveMeshOptionsForDocument(unsized, { cage: 'ink' })).toEqual({
      ...DEFAULT_MESH_OPTIONS,
      cage: 'ink',
      targetEdgeLength: 1.0,
    });
  });

  it('7. prefers the viewBox over disagreeing root width/height', () => {
    const mixed = parse(
      `<svg xmlns="${SVG_NS}" viewBox="0 0 2427 3501" width="40" height="30">` +
        '<path d="M0 0 L40 0 L40 30 Z"/>' +
        '</svg>',
    );
    expect(mixed.viewBox).not.toBeNull();
    expect(resolveMeshOptionsForDocument(mixed)).toEqual(LARGE_CALIBRATED);
  });

  it('8. still rejects invalid explicit values with RangeError', () => {
    expect(() => resolveMeshOptionsForDocument(large, { targetEdgeLength: 0 })).toThrow(
      RangeError,
    );
    expect(() => resolveMeshOptionsForDocument(large, { dilation: -1 })).toThrow(RangeError);
    expect(() => resolveMeshOptionsForDocument(large, { maxComponents: 0 })).toThrow(RangeError);
    expect(() =>
      resolveMeshOptionsForDocument(large, { cage: 'holes' } as unknown as MeshOptions),
    ).toThrow(RangeError);
  });

  it('9. does not mutate the caller options or the parsed document', () => {
    const options = Object.freeze({ rasterResolution: 1024, cage: 'ink' as const });
    const before = { ...options };
    const viewBoxBefore = large.viewBox === null ? null : { ...large.viewBox };

    const resolved = resolveMeshOptionsForDocument(large, options);

    expect(options).toEqual(before);
    expect(resolved.rasterResolution).toBe(1024);
    expect(resolved.cage).toBe('ink');
    expect(large.viewBox).toEqual(viewBoxBefore);
  });

  it('10. leaves resolveMeshOptions and DEFAULT_MESH_OPTIONS unchanged', () => {
    expect(DEFAULT_MESH_OPTIONS).toEqual({
      rasterResolution: 2048,
      dilation: 0.5,
      simplifyTolerance: 0.08,
      targetEdgeLength: 3,
      minHoleArea: 0.02,
      maxComponents: 128,
      cage: 'outer',
    });
    expect(resolveMeshOptions()).toEqual({ ...DEFAULT_MESH_OPTIONS });
    expect(resolveMeshOptions({})).toEqual({ ...DEFAULT_MESH_OPTIONS });
    expect(resolveMeshOptions({ cage: 'ink' })).toEqual({
      ...DEFAULT_MESH_OPTIONS,
      cage: 'ink',
      targetEdgeLength: INK_CAGE_TARGET_EDGE_LENGTH,
    });
  });
});

describe('autoDerivedFields', () => {
  it('11. reports each omitted field independently', () => {
    expect(autoDerivedFields({})).toEqual({
      dilation: true,
      simplifyTolerance: true,
      targetEdgeLength: true,
    });
    expect(autoDerivedFields({ dilation: 0 })).toEqual({
      dilation: false,
      simplifyTolerance: true,
      targetEdgeLength: true,
    });
    expect(autoDerivedFields({ simplifyTolerance: 0 })).toEqual({
      dilation: true,
      simplifyTolerance: false,
      targetEdgeLength: true,
    });
    expect(autoDerivedFields({ targetEdgeLength: 2 })).toEqual({
      dilation: true,
      simplifyTolerance: true,
      targetEdgeLength: false,
    });
    expect(
      autoDerivedFields({ dilation: 0, simplifyTolerance: 0, targetEdgeLength: 1 }),
    ).toEqual({
      dilation: false,
      simplifyTolerance: false,
      targetEdgeLength: false,
    });

    const first = autoDerivedFields({});
    const second = autoDerivedFields({});
    expect(first).not.toBe(second);
    expect(first).toEqual(second);
  });
});

describe('coarsenAutoMeshOptions', () => {
  it('12. coarsens only the auto fields, deterministically and without mutation', () => {
    const resolved = resolveMeshOptionsForDocument(large);
    const auto = autoDerivedFields({});
    const snapshot = { ...resolved };

    const coarsened = coarsenAutoMeshOptions(resolved, auto);
    expect(coarsened).toEqual({
      ...resolved,
      dilation: 12.821,
      simplifyTolerance: 4.274,
      targetEdgeLength: 60.675,
    });
    expect(resolved).toEqual(snapshot);
    expect(coarsenAutoMeshOptions(resolved, auto)).toEqual(coarsened);

    const explicitResolved = resolveMeshOptionsForDocument(large, {
      dilation: 0.25,
      simplifyTolerance: 0.5,
      targetEdgeLength: 7,
    });
    const partial = coarsenAutoMeshOptions(explicitResolved, {
      dilation: false,
      simplifyTolerance: true,
      targetEdgeLength: false,
    });
    expect(partial.dilation).toBe(0.25);
    expect(partial.simplifyTolerance).toBe(0.625);
    expect(partial.targetEdgeLength).toBe(7);
    expect(explicitResolved.dilation).toBe(0.25);
    expect(explicitResolved.simplifyTolerance).toBe(0.5);
    expect(explicitResolved.targetEdgeLength).toBe(7);
  });
});

describe('autoCoarsenWarning', () => {
  it('13. builds the exact met and not-met warnings', () => {
    const resolved = resolveMeshOptionsForDocument(large);
    const met = autoCoarsenWarning(resolved, 9000, 1);
    expect(met).toEqual({
      code: 'mesh-auto-coarsened',
      message:
        'Mesh defaults were coarsened to fit the solver budget: ' +
        'dilation 10.257, simplify 3.419, target edge 40.45. ' +
        `Final mesh has 9000 vertices (budget ${AUTO_MESH_VERTEX_BUDGET}).`,
      severity: 'warning',
    });

    const notMet = autoCoarsenWarning(resolved, 20000, AUTO_COARSEN_RETRY_LIMIT);
    expect(notMet).toEqual({
      code: 'mesh-auto-coarsened',
      message:
        'Mesh defaults were coarsened to fit the solver budget: ' +
        'dilation 10.257, simplify 3.419, target edge 40.45. ' +
        'Final mesh has 20000 vertices, above the 12000-vertex budget ' +
        'after 3 coarsen retries; the solver may reject this mesh.',
      severity: 'warning',
    });

    expect(AUTO_MESH_VERTEX_BUDGET).toBe(12_000);
    expect(AUTO_COARSEN_RETRY_LIMIT).toBe(3);
  });
});
