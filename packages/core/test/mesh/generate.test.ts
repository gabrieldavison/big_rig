/// <reference types="node" />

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

const fixtureStart = performance.now();
const fixtureMesh = generateMesh(fixtureParsed);
const fixtureGenerationMilliseconds = performance.now() - fixtureStart;

const fixturePipeline = pipelineMaskAndHoles(fixtureParsed);
const fixtureQuality = analyzeMeshQuality(fixtureMesh.vertices, fixtureMesh.triangles);
const fixtureValidation = validateMesh(fixtureMesh.vertices, fixtureMesh.triangles);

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
};

describe('mesh options and metadata', () => {
  it('uses the plan defaults exactly', () => {
    expect(DEFAULT_MESH_OPTIONS).toEqual({
      rasterResolution: 2048,
      dilation: 0.5,
      simplifyTolerance: 0.08,
      targetEdgeLength: 1,
      minHoleArea: 0.02,
      maxComponents: 128,
    });
    expect(resolveMeshOptions()).toEqual({ ...DEFAULT_MESH_OPTIONS });
    expect(
      resolveMeshOptions({
        rasterResolution: 1024,
        dilation: 0.25,
        simplifyTolerance: 0.1,
        targetEdgeLength: 2,
        minHoleArea: 0.05,
        maxComponents: 4,
      }),
    ).toEqual({
      rasterResolution: 1024,
      dilation: 0.25,
      simplifyTolerance: 0.1,
      targetEdgeLength: 2,
      minHoleArea: 0.05,
      maxComponents: 4,
    });
  });

  it('records resolved generator options on the mesh', () => {
    expect(fixtureMesh.generator.name).toBe('silhouette-cdt');
    expect(fixtureMesh.generator.version).toBe(1);
    expect(fixtureMesh.generator.options).toEqual({ ...DEFAULT_MESH_OPTIONS });
    expect(fixtureMesh.stats.vertexCount).toBe(fixtureMesh.vertices.length);
    expect(fixtureMesh.stats.triangleCount).toBe(fixtureMesh.triangles.length);
  });

  it('rejects invalid option values', () => {
    expect(() => resolveMeshOptions({ targetEdgeLength: 0 })).toThrow(RangeError);
    expect(() => resolveMeshOptions({ dilation: -1 })).toThrow(RangeError);
    expect(() => resolveMeshOptions({ maxComponents: 0 })).toThrow(RangeError);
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

describe('ink-gesture fixture mesh', () => {
  it('generates a finite, valid mesh with plausible counts', () => {
    expect(fixtureValidation.valid).toBe(true);
    expect(fixtureMesh.stats.components).toBe(1);
    expect(fixtureMesh.stats.vertexCount).toBeGreaterThan(400);
    expect(fixtureMesh.stats.vertexCount).toBeLessThan(5000);
    expect(fixtureMesh.stats.triangleCount).toBeGreaterThan(500);
    expect(fixtureMesh.stats.triangleCount).toBeLessThan(5000);
    expect(fixtureMesh.warnings).toHaveLength(0);

    // AABB covers the fixture viewBox with the 0.5-unit dilation margin.
    const viewBox = fixtureParsed.viewBox;
    if (viewBox === null) throw new Error('Fixture must have a viewBox.');
    expect(fixtureMesh.stats.bbox.minX).toBeLessThan(viewBox.x + 2);
    expect(fixtureMesh.stats.bbox.maxX).toBeGreaterThan(viewBox.x + viewBox.width - 2);
    expect(fixtureMesh.stats.bbox.minY).toBeLessThan(viewBox.y + 2);
    expect(fixtureMesh.stats.bbox.maxY).toBeGreaterThan(viewBox.y + viewBox.height - 2);
  });

  it('has no degenerate or inverted triangles', () => {
    expect(fixtureQuality.degenerateTriangleCount).toBe(0);
    expect(fixtureQuality.duplicateVertexCount).toBe(0);
    expect(fixtureQuality.duplicateTriangleCount).toBe(0);
    expect(fixtureQuality.minTriangleArea).toBeGreaterThan(0);
    expect(fixtureQuality.minAngleDegrees).toBeGreaterThan(0.1);

    for (const [ia, ib, ic] of fixtureMesh.triangles) {
      const a = fixtureMesh.vertices[ia];
      const b = fixtureMesh.vertices[ib];
      const c = fixtureMesh.vertices[ic];
      if (a === undefined || b === undefined || c === undefined) {
        throw new Error('Fixture mesh has an invalid triangle index.');
      }
      expect(triangleSignedArea(a, b, c)).toBeGreaterThan(0);
      expect(Number.isFinite(a.x + a.y + b.x + b.y + c.x + c.y)).toBe(true);
    }
  });

  it('filters the same 27 holes as the contour pipeline', () => {
    expect(fixturePipeline.holes).toHaveLength(27);
  });

  it('covers points sampled inside the dilated mask', () => {
    const samples = interiorMaskSamples(fixturePipeline.dilated, 600);
    expect(samples.length).toBeGreaterThan(400);

    let covered = 0;
    for (const sample of samples) {
      if (isCovered(fixtureMesh, sample)) covered += 1;
    }
    expect(covered).toBe(samples.length);
  });

  it('does not cover points inside filtered holes', () => {
    expect(fixturePipeline.holes.length).toBeGreaterThan(0);

    let checked = 0;
    for (const hole of fixturePipeline.holes) {
      const sample = insideLoopPoint(hole);
      expect(sample).not.toBeNull();
      if (sample === null) continue;
      expect(isCovered(fixtureMesh, sample)).toBe(false);
      checked += 1;
    }
    expect(checked).toBe(fixturePipeline.holes.length);
  });

  it('measures generation time at defaults', () => {
    expect(fixtureGenerationMilliseconds).toBeLessThan(1000);
  });
});

describe('determinism', () => {
  it('produces byte-equivalent vertex and triangle arrays', () => {
    const repeated = generateMesh(fixtureParsed);
    expect(JSON.stringify(repeated.vertices)).toBe(JSON.stringify(fixtureMesh.vertices));
    expect(JSON.stringify(repeated.triangles)).toBe(JSON.stringify(fixtureMesh.triangles));
    expect(repeated.generator).toEqual(fixtureMesh.generator);
    expect(repeated.stats).toEqual(fixtureMesh.stats);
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
