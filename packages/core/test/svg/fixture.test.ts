/// <reference types="node" />

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseSvg, sanitizeSvgText } from '../../src/index';

function readFixture(): string {
  return readFileSync(
    new URL('../../../../fixtures/ink-gesture.svg', import.meta.url),
    'utf8',
  );
}

describe('ink-gesture fixture through the SVG pipeline', () => {
  const source = readFixture();

  it('sanitizes with no warnings and preserves the artwork markup', () => {
    const sanitized = sanitizeSvgText(source);

    expect(sanitized.warnings).toEqual([]);
    expect(sanitized.svgText).toContain('<path');
    expect(sanitized.svgText).not.toContain('<script');
  });

  it('parses 8 paths and 112 subpaths with no warnings', () => {
    const parsed = parseSvg(source);

    expect(parsed.warnings).toEqual([]);
    expect(parsed.paths).toHaveLength(8);
    expect(
      parsed.paths.reduce((count, record) => count + record.path.subpaths.length, 0),
    ).toBe(112);
  });

  it('preserves the negative-origin root viewBox and dimensions', () => {
    const parsed = parseSvg(source);

    expect(parsed.viewBox).toEqual({
      x: 11.969478988647461,
      y: -0.8742710113525392,
      width: 55.97249526977539,
      height: 81.67250747680664,
    });
    expect(parsed.viewBox?.y).toBeLessThan(0);
    expect(parsed.width).toBeCloseTo(55.97249526977539, 10);
    expect(parsed.height).toBeCloseTo(81.67250747680664, 10);
  });

  it('keeps original d data and identity CTMs for an untransformed root', () => {
    const parsed = parseSvg(source);

    for (const record of parsed.paths) {
      expect(record.originalPathData.length).toBeGreaterThan(0);
      expect(record.path.original).toBe(record.originalPathData);
      expect(record.fillRule).toBe('nonzero');
      expect(record.ctm).toEqual({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    }
  });

  it('returns the parsed xmldom document with the root <svg>', () => {
    const parsed = parseSvg(source);

    expect(parsed.document.documentElement).toBe(parsed.root);
    expect(parsed.root.localName).toBe('svg');
  });
});
