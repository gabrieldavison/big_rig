/// <reference types="node" />

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MESH_OPTIONS,
  dilateMask,
  dilationInPixels,
  extractContours,
  generateMesh,
  groupContours,
  parseSvg,
  pointInContour,
  poly2TriTriangulator,
  rasterizePaths,
  rasterPathFromRecord,
  resolveMeshOptions,
  simplifyContours,
  TriangulationError,
  triangleSignedArea,
  validateMesh,
  analyzeMeshQuality,
  type Contour,
  type MeshData,
  type ParsedSvg,
  type RasterMask,
  type Vec2,
} from '../../src/index';

function readFixture(): string {
  return readFileSync(
    new URL('../../../../fixtures/ink-gesture.svg', import.meta.url),
    'utf8',
  );
}

function viewBoxBounds(parsed: ParsedSvg) {
  const viewBox = parsed.viewBox;
  if (viewBox === null) throw new Error('Fixture must have a valid viewBox.');
  return {
    minX: viewBox.x,
    minY: viewBox.y,
    maxX: viewBox.x + viewBox.width,
    maxY: viewBox.y + viewBox.height,
  };
}

function pipelineMaskAndHoles(parsed: ParsedSvg): {
  dilated: RasterMask;
  holes: Contour[];
} {
  const bounds = viewBoxBounds(parsed);
  const rasterPaths = parsed.paths.map((record) => rasterPathFromRecord(record, 0.002));
  const mask = rasterizePaths(rasterPaths, { bounds, resolution: 2048 });
  const dilated = dilateMask(mask, dilationInPixels(0.5, mask));
  const contours = simplifyContours(extractContours(dilated), 0.08);
  const groups = groupContours(contours, 0.02);
  return { dilated, holes: groups.flatMap((group) => group.holes) };
}

function pointInTriangle(point: Vec2, a: Vec2, b: Vec2, c: Vec2): boolean {
  const epsilon = 1e-9;
  const area = triangleSignedArea(a, b, c);
  if (!(Math.abs(area) > 0)) return false;
  const sign = Math.sign(area);
  const s1 = sign * triangleSignedArea(a, b, point);
  const s2 = sign * triangleSignedArea(b, c, point);
  const s3 = sign * triangleSignedArea(c, a, point);
  return s1 >= -epsilon && s2 >= -epsilon && s3 >= -epsilon;
}

function isCovered(mesh: MeshData, point: Vec2): boolean {
  for (const [ia, ib, ic] of mesh.triangles) {
    const a = mesh.vertices[ia];
    const b = mesh.vertices[ib];
    const c = mesh.vertices[ic];
    if (a === undefined || b === undefined || c === undefined) continue;
    if (pointInTriangle(point, a, b, c)) return true;
  }
  return false;
}

/** Pixel centers at least one pixel inside the ink mask. */
function interiorMaskSamples(mask: RasterMask, limit: number): Vec2[] {
  const candidates: Vec2[] = [];
  for (let y = 1; y < mask.height - 1; y += 1) {
    for (let x = 1; x < mask.width - 1; x += 1) {
      let allInk = true;
      for (let dy = -1; dy <= 1 && allInk; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (mask.data[(y + dy) * mask.width + (x + dx)] !== 1) {
            allInk = false;
            break;
          }
        }
      }
      if (!allInk) continue;
      candidates.push({
        x: mask.origin.x + (x + 0.5) * mask.pixelSize,
        y: mask.origin.y + (y + 0.5) * mask.pixelSize,
      });
    }
  }

  const step = Math.max(1, Math.floor(candidates.length / limit));
  const samples: Vec2[] = [];
  for (let index = 0; index < candidates.length && samples.length < limit; index += step) {
    const sample = candidates[index];
    if (sample !== undefined) samples.push(sample);
  }
  return samples;
}

/** A point just inside a loop, found from its longest usable edge. */
function insideLoopPoint(contour: Contour): Vec2 | null {
  const points = contour.points;
  const count = points.length;
  const sign = contour.signedArea >= 0 ? 1 : -1;

  for (let index = 0; index < count; index += 1) {
    const start = points[index];
    const end = points[(index + 1) % count];
    if (start === undefined || end === undefined) continue;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    if (!(length > 0)) continue;

    const epsilon = Math.min(length * 1e-4, 0.005);
    // Interior normal for a positive-area loop is (-dy, dx).
    const point = {
      x: (start.x + end.x) / 2 + (sign * -dy * epsilon) / length,
      y: (start.y + end.y) / 2 + (sign * dx * epsilon) / length,
    };
    if (pointInContour(contour, point)) return point;
  }
  return null;
}

function meshForSvg(svg: string, options = {}): MeshData {
  return generateMesh(parseSvg(svg), options);
}

const fixtureText = readFixture();
const fixtureParsed = parseSvg(fixtureText);

/** Pre-change default (`cage: 'ink'`, target edge 1.0) fixture output. */
const INK_FIXTURE_HASH =
  '3932f5f9dd5bea2e5e8b9a72d6f352ecafa8dd154e2639f63851318a4fa67a24';

function meshHash(mesh: MeshData): string {
  return createHash('sha256')
    .update(JSON.stringify(mesh.vertices) + JSON.stringify(mesh.triangles))
    .digest('hex');
}

const fixtureStart = performance.now();
const fixtureMesh = generateMesh(fixtureParsed);
const fixtureGenerationMilliseconds = performance.now() - fixtureStart;
const fixtureInkMesh = generateMesh(fixtureParsed, { cage: 'ink' });

const fixturePipeline = pipelineMaskAndHoles(fixtureParsed);
const fixtureQuality = analyzeMeshQuality(fixtureMesh.vertices, fixtureMesh.triangles);
const fixtureInkQuality = analyzeMeshQuality(fixtureInkMesh.vertices, fixtureInkMesh.triangles);
const fixtureValidation = validateMesh(fixtureMesh.vertices, fixtureMesh.triangles);
const fixtureInkValidation = validateMesh(fixtureInkMesh.vertices, fixtureInkMesh.triangles);

const rectangleSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 8">' +
  '<path d="M1 1 H9 V7 H1 Z" fill="#000"/></svg>';
const donutSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 8">' +
  '<path fill-rule="evenodd" d="M1 1 H9 V7 H1 Z M3 3 H7 V5 H3 Z" fill="#000"/></svg>';
const exactingOptions = {
  rasterResolution: 512,
  dilation: 0,
  simplifyTolerance: 0,
  targetEdgeLength: 1,
  minHoleArea: 0.02,
  cage: 'ink' as const,
};

describe('mesh options and metadata', () => {
  it('uses the outer cage defaults exactly', () => {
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
  });

  it('resolves per-mode density and honors explicit overrides', () => {
    expect(resolveMeshOptions({ cage: 'ink' })).toEqual({
      ...DEFAULT_MESH_OPTIONS,
      cage: 'ink',
      targetEdgeLength: 1,
    });
    expect(resolveMeshOptions({ cage: 'outer' })).toEqual({ ...DEFAULT_MESH_OPTIONS });
    expect(resolveMeshOptions({ cage: 'outer', targetEdgeLength: 1 })).toEqual({
      ...DEFAULT_MESH_OPTIONS,
      targetEdgeLength: 1,
    });
    expect(
      resolveMeshOptions({
        rasterResolution: 1024,
        dilation: 0.25,
        simplifyTolerance: 0.1,
        targetEdgeLength: 2,
        minHoleArea: 0.05,
        maxComponents: 4,
        cage: 'ink',
      }),
    ).toEqual({
      rasterResolution: 1024,
      dilation: 0.25,
      simplifyTolerance: 0.1,
      targetEdgeLength: 2,
      minHoleArea: 0.05,
      maxComponents: 4,
      cage: 'ink',
    });
  });

  it('keeps the legacy ink cage byte-identical to the pre-change hash', () => {
    expect(resolveMeshOptions({ cage: 'ink' }).targetEdgeLength).toBe(1);
    expect(meshHash(fixtureInkMesh)).toBe(INK_FIXTURE_HASH);
    expect(fixtureInkMesh.stats.vertexCount).toBe(1371);
    expect(fixtureInkMesh.stats.triangleCount).toBe(2142);
  });

  it('records resolved generator options on the mesh', () => {
    expect(fixtureMesh.generator.name).toBe('silhouette-cdt');
    expect(fixtureMesh.generator.version).toBe(2);
    expect(fixtureMesh.generator.options).toEqual({ ...DEFAULT_MESH_OPTIONS });
    expect(fixtureMesh.stats.vertexCount).toBe(fixtureMesh.vertices.length);
    expect(fixtureMesh.stats.triangleCount).toBe(fixtureMesh.triangles.length);

    expect(fixtureInkMesh.generator.version).toBe(2);
    expect(fixtureInkMesh.generator.options.cage).toBe('ink');
    expect(fixtureInkMesh.generator.options.targetEdgeLength).toBe(1);
  });

  it('rejects invalid option values', () => {
    expect(() => resolveMeshOptions({ targetEdgeLength: 0 })).toThrow(RangeError);
    expect(() => resolveMeshOptions({ dilation: -1 })).toThrow(RangeError);
    expect(() => resolveMeshOptions({ maxComponents: 0 })).toThrow(RangeError);
    expect(() =>
      resolveMeshOptions({ cage: 'holes' as unknown as 'ink' }),
    ).toThrow(RangeError);
  });
});

describe('simple polygon meshes', () => {
  it('covers a rectangle and excludes the outside', () => {
    const mesh = meshForSvg(rectangleSvg, exactingOptions);
    const validation = validateMesh(mesh.vertices, mesh.triangles);

    expect(validation.valid).toBe(true);
    expect(mesh.triangles.length).toBeGreaterThan(10);
    expect(mesh.stats.bbox.minX).toBeCloseTo(1, 1);
    expect(mesh.stats.bbox.minY).toBeCloseTo(1, 1);
    expect(mesh.stats.bbox.maxX).toBeCloseTo(9, 1);
    expect(mesh.stats.bbox.maxY).toBeCloseTo(7, 1);

    let area = 0;
    for (const [ia, ib, ic] of mesh.triangles) {
      const a = mesh.vertices[ia];
      const b = mesh.vertices[ib];
      const c = mesh.vertices[ic];
      if (a !== undefined && b !== undefined && c !== undefined) area += triangleSignedArea(a, b, c);
    }
    expect(area).toBeGreaterThan(48 * 0.97);
    expect(area).toBeLessThan(48 * 1.03);

    expect(isCovered(mesh, { x: 5, y: 4 })).toBe(true);
    expect(isCovered(mesh, { x: 0.5, y: 4 })).toBe(false);
    expect(isCovered(mesh, { x: 5, y: 7.5 })).toBe(false);
  });

  it('excludes a donut hole while covering the ring', () => {
    const mesh = meshForSvg(donutSvg, exactingOptions);
    const validation = validateMesh(mesh.vertices, mesh.triangles);

    expect(validation.valid).toBe(true);
    expect(mesh.triangles.length).toBeGreaterThan(10);

    let area = 0;
    for (const [ia, ib, ic] of mesh.triangles) {
      const a = mesh.vertices[ia];
      const b = mesh.vertices[ib];
      const c = mesh.vertices[ic];
      if (a !== undefined && b !== undefined && c !== undefined) area += triangleSignedArea(a, b, c);
    }
    expect(area).toBeGreaterThan(40 * 0.96);
    expect(area).toBeLessThan(40 * 1.04);

    expect(isCovered(mesh, { x: 5, y: 4 })).toBe(false);
    expect(isCovered(mesh, { x: 2, y: 4 })).toBe(true);
    expect(isCovered(mesh, { x: 8, y: 4 })).toBe(true);
    expect(isCovered(mesh, { x: 5, y: 2 })).toBe(true);
    expect(isCovered(mesh, { x: 5, y: 6 })).toBe(true);
  });
});

describe('ink-gesture fixture meshes', () => {
  it('generates finite, valid outer and ink meshes with plausible per-mode counts', () => {
    expect(fixtureValidation.valid).toBe(true);
    expect(fixtureInkValidation.valid).toBe(true);

    // Measured outer cage: 357 vertices / 455 triangles, one component.
    expect(fixtureMesh.stats.components).toBe(1);
    expect(fixtureMesh.stats.vertexCount).toBeGreaterThan(100);
    expect(fixtureMesh.stats.vertexCount).toBeLessThan(1000);
    expect(fixtureMesh.stats.triangleCount).toBeGreaterThan(100);
    expect(fixtureMesh.stats.triangleCount).toBeLessThan(1500);

    // Ink cage keeps the legacy density and count.
    expect(fixtureInkMesh.stats.components).toBe(1);
    expect(fixtureInkMesh.stats.vertexCount).toBeGreaterThan(400);
    expect(fixtureInkMesh.stats.vertexCount).toBeLessThan(5000);
    expect(fixtureInkMesh.stats.triangleCount).toBeGreaterThan(500);
    expect(fixtureInkMesh.stats.triangleCount).toBeLessThan(5000);
    expect(fixtureMesh.warnings).toHaveLength(0);
    expect(fixtureInkMesh.warnings).toHaveLength(0);

    // AABB covers the fixture viewBox with the 0.5-unit dilation margin.
    const viewBox = fixtureParsed.viewBox;
    if (viewBox === null) throw new Error('Fixture must have a viewBox.');
    for (const mesh of [fixtureMesh, fixtureInkMesh]) {
      expect(mesh.stats.bbox.minX).toBeLessThan(viewBox.x + 2);
      expect(mesh.stats.bbox.maxX).toBeGreaterThan(viewBox.x + viewBox.width - 2);
      expect(mesh.stats.bbox.minY).toBeLessThan(viewBox.y + 2);
      expect(mesh.stats.bbox.maxY).toBeGreaterThan(viewBox.y + viewBox.height - 2);
    }
  });

  it('has no degenerate or inverted triangles in either mode', () => {
    for (const quality of [fixtureQuality, fixtureInkQuality]) {
      expect(quality.degenerateTriangleCount).toBe(0);
      expect(quality.duplicateVertexCount).toBe(0);
      expect(quality.duplicateTriangleCount).toBe(0);
      expect(quality.minTriangleArea).toBeGreaterThan(0);
      expect(quality.minAngleDegrees).toBeGreaterThan(0.1);
    }

    for (const mesh of [fixtureMesh, fixtureInkMesh]) {
      for (const [ia, ib, ic] of mesh.triangles) {
        const a = mesh.vertices[ia];
        const b = mesh.vertices[ib];
        const c = mesh.vertices[ic];
        if (a === undefined || b === undefined || c === undefined) {
          throw new Error('Fixture mesh has an invalid triangle index.');
        }
        expect(triangleSignedArea(a, b, c)).toBeGreaterThan(0);
        expect(Number.isFinite(a.x + a.y + b.x + b.y + c.x + c.y)).toBe(true);
      }
    }
  });

  it('filters the same 27 holes as the contour pipeline', () => {
    expect(fixturePipeline.holes).toHaveLength(27);
  });

  it('covers every point sampled inside the dilated ink mask in both modes', () => {
    const samples = interiorMaskSamples(fixturePipeline.dilated, 600);
    expect(samples.length).toBeGreaterThan(400);

    for (const mesh of [fixtureMesh, fixtureInkMesh]) {
      let covered = 0;
      for (const sample of samples) {
        if (isCovered(mesh, sample)) covered += 1;
      }
      expect(covered).toBe(samples.length);
    }
  });

  it('covers filtered hole points in outer mode and excludes them in ink mode', () => {
    expect(fixturePipeline.holes.length).toBeGreaterThan(0);

    let checked = 0;
    for (const hole of fixturePipeline.holes) {
      const sample = insideLoopPoint(hole);
      expect(sample).not.toBeNull();
      if (sample === null) continue;
      expect(isCovered(fixtureMesh, sample)).toBe(true);
      expect(isCovered(fixtureInkMesh, sample)).toBe(false);
      checked += 1;
    }
    expect(checked).toBe(fixturePipeline.holes.length);
  });

  it('measures generation time at outer defaults', () => {
    expect(fixtureGenerationMilliseconds).toBeLessThan(1000);
  });
});

describe('determinism', () => {
  it('produces byte-equivalent vertex and triangle arrays in both modes', () => {
    for (const options of [{}, { cage: 'ink' as const }]) {
      const first = generateMesh(fixtureParsed, options);
      const repeated = generateMesh(fixtureParsed, options);
      expect(JSON.stringify(repeated.vertices)).toBe(JSON.stringify(first.vertices));
      expect(JSON.stringify(repeated.triangles)).toBe(JSON.stringify(first.triangles));
      expect(repeated.generator).toEqual(first.generator);
      expect(repeated.stats).toEqual(first.stats);
    }
  });
});

describe('hostile and degenerate input', () => {
  it('cleans collinear and repeated loop points in the triangulator adapter', () => {
    const result = poly2TriTriangulator.triangulate({
      outer: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 0 },
        { x: 2, y: 0 },
        { x: 2, y: 2 },
        { x: 0, y: 2 },
      ],
    });
    const validation = validateMesh(result.vertices, result.triangles);
    expect(result.triangles.length).toBeGreaterThan(0);
    expect(validation.valid).toBe(true);
  });

  it('rejects self-touching loops instead of emitting invalid triangles', () => {
    expect(() =>
      poly2TriTriangulator.triangulate({
        outer: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 0, y: 0 },
          { x: 1, y: 1 },
        ],
      }),
    ).toThrow(TriangulationError);
  });

  it('returns a valid empty mesh for sub-pixel sliver geometry', () => {
    const parsed = parseSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
        '<path d="M1 1 L1.00001 1 L1 1.00001 Z"/></svg>',
    );
    const mesh = generateMesh(parsed, { rasterResolution: 128, dilation: 0 });
    expect(mesh.triangles).toHaveLength(0);
    expect(mesh.vertices).toHaveLength(0);
    expect(validateMesh(mesh.vertices, mesh.triangles).valid).toBe(true);
    expect(mesh.warnings.some((warning) => warning.code === 'empty-mesh')).toBe(true);
  });

  it('honors the component safety limit without throwing', () => {
    const squares = [1, 6, 11, 16, 21]
      .map((x) => `M${x} 1 h1 v1 h-1 Z`)
      .join(' ');
    const parsed = parseSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 25 4"><path d="${squares}"/></svg>`,
    );
    const mesh = generateMesh(parsed, {
      rasterResolution: 256,
      dilation: 0.2,
      maxComponents: 1,
    });

    expect(validateMesh(mesh.vertices, mesh.triangles).valid).toBe(true);
    expect(mesh.stats.components).toBe(1);
    expect(mesh.warnings.some((warning) => warning.code === 'mesh-component-limit')).toBe(true);
  });
});
