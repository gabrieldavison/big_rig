/// <reference types="node" />

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MESH_OPTIONS,
  EXPORT_DEFAULT_CURVE_TOLERANCE,
  EXPORT_DEFAULT_MAX_SUBDIVISION_DEPTH,
  EXPORT_DEFAULT_PRECISION,
  createDeformationField,
  exportSvg,
  meshBounds,
  parsePathData,
  parseSvg,
  type DeformationField,
  type MeshData,
  type ParsedSvg,
  type SubPath,
  type Vec2,
} from '../../src/index';

function makeMesh(vertices: Vec2[], triangles: [number, number, number][]): MeshData {
  return {
    vertices,
    triangles,
    generator: {
      name: 'synthetic',
      version: 1,
      options: { ...DEFAULT_MESH_OPTIONS },
    },
    stats: {
      vertexCount: vertices.length,
      triangleCount: triangles.length,
      bbox: meshBounds(vertices),
      components: 1,
    },
    warnings: [],
  };
}

function meshFor(parsed: ParsedSvg): MeshData {
  const viewBox = parsed.viewBox ?? { x: 0, y: 0, width: 20, height: 20 };
  const x0 = viewBox.x;
  const y0 = viewBox.y;
  const x1 = viewBox.x + viewBox.width;
  const y1 = viewBox.y + viewBox.height;

  return makeMesh(
    [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
    [
      [0, 1, 2],
      [0, 2, 3],
    ],
  );
}

function positions(mesh: MeshData, dx = 0, dy = 0): Float64Array {
  const values = new Float64Array(mesh.vertices.length * 2);
  mesh.vertices.forEach((vertex, index) => {
    values[index * 2] = vertex.x + dx;
    values[index * 2 + 1] = vertex.y + dy;
  });
  return values;
}

function fieldFor(parsed: ParsedSvg, dx = 0, dy = 0): DeformationField {
  const mesh = meshFor(parsed);
  return createDeformationField(mesh, positions(mesh, dx, dy));
}

function readFixture(): string {
  return readFileSync(
    new URL('../../../../fixtures/ink-gesture.svg', import.meta.url),
    'utf8',
  );
}

function findById(parsed: ParsedSvg, id: string): typeof parsed.root | null {
  const stack: (typeof parsed.root)[] = [parsed.root];
  while (stack.length > 0) {
    const element = stack.pop() as typeof parsed.root;
    if (element.getAttribute('id') === id) return element;
    for (const child of Array.from(element.childNodes)) {
      if (child.nodeType === 1) stack.push(child as typeof parsed.root);
    }
  }
  return null;
}

function elementNames(parsed: ParsedSvg): string[] {
  const names: string[] = [];
  const stack: (typeof parsed.root)[] = [parsed.root];
  while (stack.length > 0) {
    const element = stack.pop() as typeof parsed.root;
    names.push((element.localName ?? element.nodeName).toLowerCase());
    for (const child of Array.from(element.childNodes)) {
      if (child.nodeType === 1) stack.push(child as typeof parsed.root);
    }
  }
  return names;
}

function subpathPoints(subpath: SubPath): Vec2[] {
  const points: Vec2[] = [{ ...subpath.move.to }];
  for (const segment of subpath.segments) {
    if (segment.type === 'C') {
      points.push({ ...segment.control1 }, { ...segment.control2 }, { ...segment.to });
    } else if (segment.type === 'Q') {
      points.push({ ...segment.control }, { ...segment.to });
    } else {
      points.push({ ...segment.to });
    }
  }
  return points;
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function boundsOf(points: readonly Vec2[]): Bounds {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return { minX, minY, maxX, maxY };
}

function countSegments(d: string): number {
  return parsePathData(d).subpaths.reduce(
    (count, subpath) => count + subpath.segments.length,
    0,
  );
}

function sourceSegmentCount(parsed: ParsedSvg): number {
  return parsed.paths.reduce(
    (count, record) =>
      count +
      record.path.subpaths.reduce((sum, subpath) => sum + subpath.segments.length, 0),
    0,
  );
}

describe('exportSvg identity and structure preservation', () => {
  it('returns the sanitized source text exactly and preserves every path for identity', () => {
    const parsed = parseSvg(readFixture());
    const field = fieldFor(parsed);
    expect(field.isIdentity).toBe(true);

    const result = exportSvg(parsed, field);
    expect(result.svg).toBe(parsed.svgText);
    expect(result.warnings).toEqual([]);

    const reparsed = parseSvg(result.svg);
    expect(reparsed.paths).toHaveLength(8);
    expect(reparsed.paths.map((record) => record.originalPathData)).toEqual(
      parsed.paths.map((record) => record.originalPathData),
    );
    expect(reparsed.paths.reduce((count, record) => count + record.path.subpaths.length, 0)).toBe(
      112,
    );
  });

  it('translates geometry without changing path or subpath counts', () => {
    const parsed = parseSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">` +
        `<path id="p" fill="#000" d="M2 2 L8 2 L8 8 Z M10 10 L12 10"/></svg>`,
    );
    const field = fieldFor(parsed, 3, -2);
    expect(field.isIdentity).toBe(false);

    const result = exportSvg(parsed, field);
    const output = parseSvg(result.svg);
    expect(output.paths).toHaveLength(1);

    const d = output.paths[0]!.originalPathData;
    expect(d).not.toBe(parsed.paths[0]!.originalPathData);
    expect(d).not.toMatch(/NaN|Infinity/);

    const path = parsePathData(d);
    expect(path.subpaths).toHaveLength(2);
    expect(path.subpaths[0]!.move.to.x).toBeCloseTo(5, 6);
    expect(path.subpaths[0]!.move.to.y).toBeCloseTo(0, 6);
    expect(path.subpaths[1]!.move.to.x).toBeCloseTo(13, 6);
    expect(path.subpaths[1]!.move.to.y).toBeCloseTo(8, 6);
    expect(path.subpaths[0]!.closed).toBe(true);
    expect(path.subpaths[1]!.closed).toBe(false);
    // Geometry stayed inside the source viewport, so the viewport is untouched.
    expect(output.viewBox).toEqual(parsed.viewBox);
  });

  it('expands the root viewBox and viewport when a pose leaves the source bounds', () => {
    const parsed = parseSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" ` +
        `viewBox="0 0 20 20">` +
        `<path id="p" fill="#000" d="M2 2 H8 V8 H2 Z"/></svg>`,
    );
    const field = fieldFor(parsed, 15, 0);
    expect(field.isIdentity).toBe(false);

    const result = exportSvg(parsed, field);
    const output = parseSvg(result.svg);
    // The path now reaches x=23; y still fits the original 0–20 range.
    expect(output.viewBox).toEqual({ x: 0, y: 0, width: 23, height: 20 });
    expect(output.root.getAttribute('width')).toBe('23');
    expect(output.root.getAttribute('height')).toBe('20');

    const path = parsePathData(output.paths[0]!.originalPathData);
    expect(path.subpaths[0]!.move.to.x).toBeCloseTo(17, 6);
    expect(path.subpaths[0]!.move.to.y).toBeCloseTo(2, 6);
    expect(path.subpaths[0]!.segments[0]?.to.x).toBeCloseTo(23, 6);
  });

  it('expands the exported viewport left/up as well as right/down', () => {
    const parsed = parseSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">` +
        `<path id="p" fill="#000" d="M2 2 H8 V8 H2 Z"/></svg>`,
    );
    const field = fieldFor(parsed, -5, -5);
    const output = parseSvg(exportSvg(parsed, field).svg);
    // The path's top-left moves from (2,2) to (-3,-3); the original viewBox
    // still contributes 0–20 on both axes.
    expect(output.viewBox).toEqual({ x: -3, y: -3, width: 23, height: 23 });
    // Without explicit width/height attributes there is nothing to rescale.
    expect(output.root.getAttribute('width')).toBeNull();
    expect(output.root.getAttribute('height')).toBeNull();
  });

  it('derives a viewport from width/height when the root has no viewBox', () => {
    const parsed = parseSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">` +
        `<path id="p" fill="#000" d="M2 2 H8 V8 H2 Z"/></svg>`,
    );
    const field = fieldFor(parsed, 15, 0);
    const output = parseSvg(exportSvg(parsed, field).svg);
    expect(output.viewBox).toEqual({ x: 0, y: 0, width: 23, height: 20 });
    expect(output.root.getAttribute('width')).toBe('23');
    expect(output.root.getAttribute('height')).toBe('20');
  });

  it('scales absolute-unit width/height but leaves relative units alone', () => {
    const absolute = parseSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" width="20mm" height="20mm" ` +
        `viewBox="0 0 20 20"><path fill="#000" d="M2 2 H8 V8 H2 Z"/></svg>`,
    );
    const absoluteOutput = parseSvg(
      exportSvg(absolute, fieldFor(absolute, 15, 0)).svg,
    );
    expect(absoluteOutput.root.getAttribute('width')).toBe('23mm');
    expect(absoluteOutput.root.getAttribute('height')).toBe('20mm');

    const relative = parseSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" ` +
        `viewBox="0 0 20 20"><path fill="#000" d="M2 2 H8 V8 H2 Z"/></svg>`,
    );
    const relativeOutput = parseSvg(
      exportSvg(relative, fieldFor(relative, 15, 0)).svg,
    );
    expect(relativeOutput.root.getAttribute('width')).toBe('100%');
    expect(relativeOutput.root.getAttribute('height')).toBe('100%');
    expect(relativeOutput.viewBox).toEqual({ x: 0, y: 0, width: 23, height: 20 });
  });

  it('includes transformed cubic extrema when expanding the viewport', () => {
    const parsed = parseSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">` +
        `<g transform="translate(1 2) scale(2)">` +
        `<path fill="#000" d="M0 0 C2 10 4 10 6 0"/></g></svg>`,
    );
    const output = parseSvg(exportSvg(parsed, fieldFor(parsed, 10, 10)).svg);
    expect(output.viewBox).not.toBeNull();
    if (output.viewBox === null) return;
    // Root-space curve: (1,2) -> (13,2), control y=22, peak y=17.
    // Translation by (10,10) makes the true extrema x=23, y=27.
    expect(output.viewBox.x).toBeCloseTo(0, 6);
    expect(output.viewBox.y).toBeCloseTo(0, 6);
    expect(output.viewBox.width).toBeCloseTo(23, 2);
    expect(output.viewBox.height).toBeCloseTo(27, 2);
  });

  it('keeps a transformed group transform and deforms geometry in group-local space', () => {
    const parsed = parseSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
        `<g id="group" transform="translate(10 20) scale(2)">` +
        `<path id="p" fill-rule="evenodd" class="ink" fill="#123456" stroke="#654321" ` +
        `stroke-width="0.5" d="M0 0 H5 V5 H0 Z M1 1 H4 V4 H1 Z"/>` +
        `</g></svg>`,
    );
    const field = fieldFor(parsed, 20, 10);
    const result = exportSvg(parsed, field);
    const output = parseSvg(result.svg);

    const group = findById(output, 'group');
    expect(group?.getAttribute('transform')).toBe('translate(10 20) scale(2)');

    const record = output.paths.find((candidate) => candidate.element.getAttribute('id') === 'p');
    expect(record).toBeDefined();
    expect(record?.element.getAttribute('fill-rule')).toBe('evenodd');
    expect(record?.element.getAttribute('class')).toBe('ink');
    expect(record?.element.getAttribute('fill')).toBe('#123456');
    expect(record?.element.getAttribute('stroke')).toBe('#654321');
    expect(record?.element.getAttribute('stroke-width')).toBe('0.5');

    const path = parsePathData(record!.originalPathData);
    expect(path.subpaths).toHaveLength(2);
    // CTM^-1 * (20, 10) = (10, 5) in this group's local space.
    expect(path.subpaths[0]!.move.to.x).toBeCloseTo(10, 6);
    expect(path.subpaths[0]!.move.to.y).toBeCloseTo(5, 6);
    expect(path.subpaths[1]!.move.to.x).toBeCloseTo(11, 6);
    expect(path.subpaths[1]!.move.to.y).toBeCloseTo(6, 6);
  });

  it('preserves compound paths, fill rules, styles, and class attributes', () => {
    const parsed = parseSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30">` +
        `<path id="nonzero" class="ink" fill="#123456" stroke="#654321" stroke-width="0.5" ` +
        `fill-rule="nonzero" d="M2 2 H12 V12 H2 Z M4 4 H10 V10 H4 Z"/>` +
        `<path id="evenodd" style="fill-rule:evenodd;fill:#abcdef" ` +
        `d="M16 2 H26 V12 H16 Z M18 4 H24 V10 H18 Z"/></svg>`,
    );
    const field = fieldFor(parsed, 1, 2);
    const result = exportSvg(parsed, field);
    const output = parseSvg(result.svg);

    expect(output.paths).toHaveLength(2);
    const nonzero = output.paths.find((record) => record.element.getAttribute('id') === 'nonzero');
    const evenodd = output.paths.find((record) => record.element.getAttribute('id') === 'evenodd');
    expect(nonzero?.fillRule).toBe('nonzero');
    expect(evenodd?.fillRule).toBe('evenodd');
    expect(nonzero?.element.getAttribute('fill-rule')).toBe('nonzero');
    expect(evenodd?.element.getAttribute('style')).toContain('fill-rule:evenodd');
    expect(nonzero?.element.getAttribute('class')).toBe('ink');

    for (const record of output.paths) {
      const path = parsePathData(record.originalPathData);
      expect(path.subpaths).toHaveLength(2);
      expect(record.originalPathData).not.toMatch(/NaN|Infinity/);
    }
  });

  it('keeps a donut hole after deformation', () => {
    const parsed = parseSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">` +
        `<path id="donut" fill-rule="evenodd" d="M2 2 H18 V18 H2 Z M6 6 H14 V14 H6 Z"/></svg>`,
    );
    const field = fieldFor(parsed, 2, 3);
    const result = exportSvg(parsed, field);
    const output = parseSvg(result.svg);
    const record = output.paths[0]!;

    expect(record.element.getAttribute('fill-rule')).toBe('evenodd');
    const path = parsePathData(record.originalPathData);
    expect(path.subpaths).toHaveLength(2);

    const outer = boundsOf(subpathPoints(path.subpaths[0]!));
    const hole = boundsOf(subpathPoints(path.subpaths[1]!));
    expect(outer.minX).toBeCloseTo(4, 6);
    expect(outer.minY).toBeCloseTo(5, 6);
    expect(outer.maxX).toBeCloseTo(20, 6);
    expect(outer.maxY).toBeCloseTo(21, 6);
    expect(hole.minX).toBeGreaterThan(outer.minX + 1);
    expect(hole.minY).toBeGreaterThan(outer.minY + 1);
    expect(hole.maxX).toBeLessThan(outer.maxX - 1);
    expect(hole.maxY).toBeLessThan(outer.maxY - 1);
  });
});

describe('exportSvg unsupported content and validation', () => {
  it('preserves text/image/filter/mask/clip-path/use and reports one warning per kind', () => {
    const parsed = parseSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">` +
        `<defs>` +
        `<filter id="soften"><feGaussianBlur stdDeviation="0.5"/></filter>` +
        `<mask id="m"><rect width="1" height="1"/></mask>` +
        `<clipPath id="c"><path id="clip" d="M0 0 H5 V5 H0 Z"/></clipPath>` +
        `</defs>` +
        `<text id="label" x="2" y="4">Keep</text>` +
        `<image id="pic" href="#none" x="1" y="1" width="2" height="2"/>` +
        `<use id="u" href="#label"/>` +
        `<path id="visible" d="M1 1 H10 V10 H1 Z"/>` +
        `<g filter="url(#soften)" clip-path="url(#c)">` +
        `<path id="filtered" d="M2 2 H9 V9 H2 Z"/>` +
        `</g></svg>`,
    );
    const field = fieldFor(parsed, 1, 1);
    const result = exportSvg(parsed, field);

    const unsupported = result.warnings.filter(
      (warning) => warning.code === 'unsupported-content',
    );
    expect(unsupported).toHaveLength(6);
    expect(unsupported.map((warning) => warning.message)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('<text>'),
        expect.stringContaining('<image>'),
        expect.stringContaining('filter'),
        expect.stringContaining('mask'),
        expect.stringContaining('clip-path'),
        expect.stringContaining('<use>'),
      ]),
    );

    const output = parseSvg(result.svg);
    const names = elementNames(output);
    for (const name of ['text', 'image', 'filter', 'mask', 'clippath', 'use']) {
      expect(names).toContain(name);
    }

    const label = findById(output, 'label');
    expect(label?.getAttribute('x')).toBe('2');
    expect(label?.getAttribute('y')).toBe('4');

    // Definition paths are preserved, not deformed; directly rendered paths are.
    const clip = output.paths.find((record) => record.element.getAttribute('id') === 'clip');
    expect(clip?.originalPathData).toBe('M0 0 H5 V5 H0 Z');
    const visible = output.paths.find((record) => record.element.getAttribute('id') === 'visible');
    const filtered = output.paths.find((record) => record.element.getAttribute('id') === 'filtered');
    expect(visible?.originalPathData).not.toBe('M1 1 H10 V10 H1 Z');
    expect(filtered?.originalPathData).not.toBe('M2 2 H9 V9 H2 Z');
  });

  it('refuses to drop unsupported content when preserveUnsupported is false', () => {
    const parsed = parseSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">` +
        `<text>Keep</text><path d="M1 1 H9 V9 H1 Z"/></svg>`,
    );
    const field = fieldFor(parsed, 1, 1);

    expect(() => exportSvg(parsed, field, { preserveUnsupported: false })).toThrow(
      /cannot drop unsupported SVG content/i,
    );
  });

  it('does not introduce raster images, scripts, event handlers, or external references', () => {
    const parsed = parseSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">` +
        `<path id="p" d="M2 2 H18 V18 H2 Z"/></svg>`,
    );
    const field = fieldFor(parsed, 2, 2);
    const result = exportSvg(parsed, field);

    expect(result.svg).not.toMatch(/<image\b/i);
    expect(result.svg).not.toMatch(/<script\b/i);
    expect(result.svg).not.toMatch(/\son[a-z]+\s*=/i);
    expect(result.svg).not.toMatch(/\b(?:href|src|srcset)\s*=\s*["'](?!#)/i);

    const reparsed = parseSvg(result.svg);
    const removed = reparsed.warnings.filter((warning) =>
      warning.code.startsWith('removed-'),
    );
    expect(removed).toEqual([]);
    expect(elementNames(reparsed)).not.toContain('image');
    expect(elementNames(reparsed)).not.toContain('script');
  });

  it('produces valid XML that the core can parse again with unchanged path/subpath counts', () => {
    const parsed = parseSvg(readFixture());
    const field = fieldFor(parsed, 1.5, -0.75);
    const result = exportSvg(parsed, field);
    const reparsed = parseSvg(result.svg);

    expect(reparsed.paths).toHaveLength(parsed.paths.length);
    expect(
      reparsed.paths.reduce((count, record) => count + record.path.subpaths.length, 0),
    ).toBe(parsed.paths.reduce((count, record) => count + record.path.subpaths.length, 0));
    expect(result.svg).not.toMatch(/NaN|Infinity/);
  });

  it('is deterministic for identical parsed input and field', () => {
    const parsed = parseSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">` +
        `<path fill-rule="evenodd" d="M2 2 C6 0 10 4 18 2 L18 18 H2 Z M6 6 L14 6 L14 14 L6 14 Z"/>` +
        `</svg>`,
    );
    const field = fieldFor(parsed, 2, 3);
    const first = exportSvg(parsed, field);
    const second = exportSvg(parsed, field);

    expect(second.svg).toBe(first.svg);
    expect(second.warnings).toEqual(first.warnings);
  });

  it('exposes the documented export defaults', () => {
    expect(EXPORT_DEFAULT_PRECISION).toBe(3);
    expect(EXPORT_DEFAULT_CURVE_TOLERANCE).toBe(0.01);
    expect(EXPORT_DEFAULT_MAX_SUBDIVISION_DEPTH).toBe(8);
  });

  it('measures output size and segment growth on the fixture pose', () => {
    const parsed = parseSvg(readFixture());
    const field = fieldFor(parsed, 1.5, -0.75);
    const result = exportSvg(parsed, field);
    const output = parseSvg(result.svg);
    const sourceSegments = sourceSegmentCount(parsed);
    const exportedSegments = output.paths.reduce(
      (count, record) => count + countSegments(record.originalPathData),
      0,
    );

    // eslint-disable-next-line no-console
    console.log(
      `[task-16] export ${result.svg.length} chars (${new TextEncoder().encode(result.svg).byteLength} bytes)` +
        `; segments ${sourceSegments} → ${exportedSegments}` +
        `; paths ${output.paths.length}; subpaths ${output.paths.reduce(
          (count, record) => count + record.path.subpaths.length,
          0,
        )}`,
    );

    expect(result.svg.length).toBeGreaterThan(parsed.svgText.length);
    expect(exportedSegments).toBeGreaterThan(0);
  });
});
