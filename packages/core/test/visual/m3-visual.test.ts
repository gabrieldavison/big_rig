/// <reference types="node" />

/**
 * M3 visual and structural review-gate evidence.
 *
 * These tests rasterize the source, identity export, pose export, compound-path
 * hole fixture, and editor-preview geometry with one deterministic renderer and
 * compare pixels with an explicit anti-aliasing tolerance. Run with
 * `M3_WRITE_EVIDENCE=1` to refresh the PNGs referenced by
 * `md/features/001_initial_implementation/reviews/m3-review.md`.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MESH_OPTIONS,
  createDeformationField,
  createSessionFromParsed,
  exportSvg,
  meshBounds,
  parsePathData,
  parseSvg,
  type DeformationField,
  type MeshData,
  type ParsedSvg,
  type Vec2,
} from '../../src/index';
import { svgWithPreviewPathData } from './previewSvg';
import {
  RASTER_WIDTH,
  compareRasters,
  inkStats,
  isBackgroundPixel,
  pixelAt,
  rasterizeSvg,
  writePng,
} from './raster';

const FIXTURE_URL = new URL('../../../../fixtures/ink-gesture.svg', import.meta.url);
const ASSETS_URL = new URL(
  '../../../../md/features/001_initial_implementation/reviews/assets/',
  import.meta.url,
);

/** No-op export must be visually identical; allow a tiny anti-aliasing ratio. */
const NOOP_MAX_DIFF_RATIO = 0.001;
/** A pose must visibly change the raster, not merely round a few coordinates. */
const POSE_MIN_DIFF_RATIO = 0.01;
/** Drag-time preview uses tolerance 0.05 versus export's 0.01. */
const DRAG_PREVIEW_MAX_DIFF_RATIO = 0.02;

const COORDINATE_TOLERANCE = 1e-6;
const WRITE_EVIDENCE = process.env['M3_WRITE_EVIDENCE'] === '1';

function readFixture(): string {
  return readFileSync(FIXTURE_URL, 'utf8');
}

function makeMesh(vertices: Vec2[], triangles: [number, number, number][]): MeshData {
  return {
    vertices,
    triangles,
    generator: {
      name: 'synthetic-visual',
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

function quadMesh(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): MeshData {
  return makeMesh(
    [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
    [
      [0, 1, 3],
      [1, 2, 3],
    ],
  );
}

function positionsFor(mesh: MeshData, vertices: readonly Vec2[]): Float64Array {
  const values = new Float64Array(mesh.vertices.length * 2);
  vertices.forEach((vertex, index) => {
    values[index * 2] = vertex.x;
    values[index * 2 + 1] = vertex.y;
  });
  return values;
}

function identityFieldForViewBox(parsed: ParsedSvg): DeformationField {
  const viewBox = parsed.viewBox ?? { x: 0, y: 0, width: 20, height: 20 };
  const mesh = quadMesh(
    viewBox.x,
    viewBox.y,
    viewBox.x + viewBox.width,
    viewBox.y + viewBox.height,
  );
  return createDeformationField(mesh, positionsFor(mesh, mesh.vertices));
}

/**
 * The reproducible M2 review pose on the real fixture using the current defaults:
 * the outer cage and the default ARAP solver path. On this aggressive pose the
 * default whole-layer ARAP reports 3 inverted triangles (the opt-in local region
 * records 8); the default `warn` inversion policy keeps the finite folded ARAP
 * result and surfaces `arap-inverted-triangles`; no substitution model exists.
 */
function fixturePoseField(parsed: ParsedSvg): DeformationField {
  const session = createSessionFromParsed(parsed);
  session.addPin({ x: 38.359, y: 36.482, name: 'Torso', fixed: true });
  const right = session.addPin({ x: 62.333, y: 4.333, name: 'Right Hand' });
  const left = session.addPin({ x: 30.391, y: 55.758, name: 'Left Leg' });
  session.setPinPosition(right.id, 57.333, 7.833);
  session.setPinPosition(left.id, 27.891, 60.758);
  const field = session.solve();
  if (field.isIdentity) throw new Error('Fixture review pose unexpectedly produced identity.');
  return field;
}

function countSubpaths(parsed: ParsedSvg): number {
  return parsed.paths.reduce(
    (count, record) => count + record.path.subpaths.length,
    0,
  );
}

function countSegments(d: string): number {
  return parsePathData(d).subpaths.reduce(
    (count, subpath) => count + subpath.segments.length,
    0,
  );
}

function sourceSegmentCount(parsed: ParsedSvg): number {
  return parsed.paths.reduce((count, record) => count + countSegments(record.originalPathData), 0);
}

function evidencePath(name: string): string {
  return fileURLToPath(new URL(name, ASSETS_URL));
}

function writeEvidenceOnce(name: string, png: Parameters<typeof writePng>[1]): void {
  if (!WRITE_EVIDENCE) return;
  writePng(evidencePath(name), png);
}

function writeTextEvidenceOnce(name: string, text: string): void {
  if (!WRITE_EVIDENCE) return;
  const path = evidencePath(name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, 'utf8');
}

function logMetric(label: string, value: string): void {
  // eslint-disable-next-line no-console
  console.log(`[m3] ${label}: ${value}`);
}

function percent(ratio: number): string {
  return `${(ratio * 100).toFixed(4)}%`;
}

function toPixel(value: number, rasterSize: number, viewBoxSize: number): number {
  return Math.floor((value / viewBoxSize) * rasterSize + 0.5);
}

function assertBackgroundPatch(
  png: Parameters<typeof pixelAt>[0],
  centerX: number,
  centerY: number,
  radius = 2,
): void {
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const pixel = pixelAt(png, centerX + dx, centerY + dy);
      expect(
        isBackgroundPixel(pixel),
        `hole pixel (${centerX + dx}, ${centerY + dy}) is not background: ${JSON.stringify(pixel)}`,
      ).toBe(true);
    }
  }
}

describe('M3 no-op visual fidelity', () => {
  it('rasterizes the source and identity export to the same pixels', () => {
    const source = readFixture();
    const parsed = parseSvg(source);
    const field = identityFieldForViewBox(parsed);
    expect(field.isIdentity).toBe(true);

    const exported = exportSvg(parsed, field);
    expect(exported.svg).toBe(parsed.svgText);

    const sourceRaster = rasterizeSvg(source, { width: RASTER_WIDTH });
    const exportRaster = rasterizeSvg(exported.svg, { width: RASTER_WIDTH });
    expect(exportRaster.width).toBe(sourceRaster.width);
    expect(exportRaster.height).toBe(sourceRaster.height);

    const diff = compareRasters(sourceRaster.png, exportRaster.png);
    logMetric(
      'no-op pixel diff',
      `${diff.changedPixels}/${diff.totalPixels} pixels (${percent(diff.ratio)}), ` +
        `raster ${sourceRaster.width}x${sourceRaster.height}`,
    );

    writeEvidenceOnce('m3-noop-source.png', sourceRaster.png);
    writeEvidenceOnce('m3-noop-export.png', exportRaster.png);
    writeEvidenceOnce('m3-noop-diff.png', diff.diff);

    expect(diff.ratio).toBeLessThanOrEqual(NOOP_MAX_DIFF_RATIO);
  });
});

describe('M3 pose visual and structural fidelity', () => {
  it('moves the drawing while preserving paths, subpaths, and vector output', () => {
    const source = readFixture();
    const parsed = parseSvg(source);
    const field = fixturePoseField(parsed);

    const result = exportSvg(parsed, field);
    const output = parseSvg(result.svg);

    expect(parsed.paths).toHaveLength(8);
    expect(countSubpaths(parsed)).toBe(112);
    expect(output.paths).toHaveLength(8);
    expect(countSubpaths(output)).toBe(112);
    expect(result.svg).not.toMatch(/<image\b/i);
    expect(result.svg).not.toMatch(/<script\b/i);
    expect(result.svg).not.toMatch(/\son[a-z]+\s*=/i);
    expect(result.svg).not.toMatch(/\b(?:href|src|srcset)\s*=\s*["'](?!#)/i);
    expect(result.svg).not.toMatch(/NaN|Infinity/);
    expect((result.svg.match(/<path\b/g) ?? []).length).toBe(8);

    // Compare the pose against the source within the export's expanded
    // viewport, so the diff measures drawing motion rather than framing.
    const sourceAligned = svgWithPreviewPathData(
      parsed,
      identityFieldForViewBox(parsed),
      {},
      output.root,
    );
    const sourceRaster = rasterizeSvg(sourceAligned, { width: RASTER_WIDTH });
    const poseRaster = rasterizeSvg(result.svg, { width: RASTER_WIDTH });
    expect(poseRaster.width).toBe(sourceRaster.width);
    expect(poseRaster.height).toBe(sourceRaster.height);

    const diff = compareRasters(sourceRaster.png, poseRaster.png);
    const beforeInk = inkStats(sourceRaster.png);
    const afterInk = inkStats(poseRaster.png);
    const centroidDelta = Math.hypot(
      afterInk.centroidX - beforeInk.centroidX,
      afterInk.centroidY - beforeInk.centroidY,
    );

    const sourceBytes = Buffer.byteLength(source, 'utf8');
    const exportBytes = Buffer.byteLength(result.svg, 'utf8');
    const sourceSegments = sourceSegmentCount(parsed);
    const exportSegments = output.paths.reduce(
      (count, record) => count + countSegments(record.originalPathData),
      0,
    );

    logMetric(
      'pose pixel diff',
      `${diff.changedPixels}/${diff.totalPixels} pixels (${percent(diff.ratio)}), ` +
        `ink centroid delta ${centroidDelta.toFixed(2)} px`,
    );
    logMetric(
      'pose output',
      `${sourceBytes} → ${exportBytes} bytes (${(exportBytes / sourceBytes).toFixed(2)}×), ` +
        `segments ${sourceSegments} → ${exportSegments} (${(exportSegments / sourceSegments).toFixed(2)}×)`,
    );

    writeEvidenceOnce('m3-pose-export.png', poseRaster.png);
    writeEvidenceOnce('m3-pose-diff.png', diff.diff);
    writeTextEvidenceOnce('m3-fixture-pose.svg', result.svg);

    expect(diff.ratio).toBeGreaterThan(POSE_MIN_DIFF_RATIO);
    expect(centroidDelta).toBeGreaterThan(0);
    expect(exportSegments).toBeGreaterThan(0);
  });
});

describe('M3 transformed groups', () => {
  it('keeps the group transform and deforms in group-local space', () => {
    const source =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
      `<g id="group" transform="translate(10 20) scale(2)">` +
      `<path id="compound" fill-rule="evenodd" fill="#000" ` +
      `d="M0 0 H10 V10 H0 Z M2 2 H8 V8 H2 Z"/>` +
      `</g></svg>`;
    const parsed = parseSvg(source);
    const mesh = quadMesh(0, 0, 100, 100);
    const field = createDeformationField(
      mesh,
      positionsFor(mesh, [
        { x: 20, y: 10 },
        { x: 120, y: 10 },
        { x: 120, y: 110 },
        { x: 20, y: 110 },
      ]),
    );

    const result = exportSvg(parsed, field);
    const output = parseSvg(result.svg);
    expect(output.paths).toHaveLength(1);
    expect(output.paths[0]!.element.getAttribute('fill-rule')).toBe('evenodd');
    expect(output.paths[0]!.path.subpaths).toHaveLength(2);
    expect(result.svg).toContain('transform="translate(10 20) scale(2)"');

    // CTM^-1 * (20, 10) = (10, 5) in group-local space.
    const firstMove = output.paths[0]!.path.subpaths[0]!.move.to;
    expect(firstMove.x).toBeCloseTo(10, COORDINATE_TOLERANCE);
    expect(firstMove.y).toBeCloseTo(5, COORDINATE_TOLERANCE);

    const sourceRaster = rasterizeSvg(source, { width: 300 });
    const exportRaster = rasterizeSvg(result.svg, { width: 300 });
    const diff = compareRasters(sourceRaster.png, exportRaster.png);
    logMetric(
      'transform evidence',
      `group transform preserved; local move (0,0) → (${firstMove.x.toFixed(3)}, ${firstMove.y.toFixed(3)}); ` +
        `subpaths ${output.paths[0]!.path.subpaths.length}; pixel diff ` +
        `${diff.changedPixels}/${diff.totalPixels} (${percent(diff.ratio)})`,
    );
    writeEvidenceOnce('m3-transform-export.png', exportRaster.png);
    writeEvidenceOnce('m3-transform-diff.png', diff.diff);
    writeTextEvidenceOnce('m3-transform-export.svg', result.svg);
    expect(diff.ratio).toBeGreaterThan(0);
  });
});

describe('M3 compound-path holes', () => {
  it('keeps the hole background under a non-affine deformation', () => {
    const donut =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30">` +
      `<path id="donut" fill="#000" fill-rule="evenodd" ` +
      `d="M2 2 H18 V18 H2 Z M6 6 H14 V14 H6 Z"/></svg>`;

    const mesh = quadMesh(0, 0, 30, 30);
    const deformed = positionsFor(mesh, [
      { x: 1, y: 2 },
      { x: 31, y: 1 },
      { x: 29, y: 31 },
      { x: 2, y: 28 },
    ]);
    const field = createDeformationField(mesh, deformed);
    expect(field.isIdentity).toBe(false);

    const parsed = parseSvg(donut);
    const result = exportSvg(parsed, field);
    const output = parseSvg(result.svg);
    expect(output.paths).toHaveLength(1);
    expect(output.paths[0]!.element.getAttribute('fill-rule')).toBe('evenodd');
    expect(output.paths[0]!.path.subpaths).toHaveLength(2);

    const rasterSize = 300;
    const viewBoxSize = 30;
    const beforeRaster = rasterizeSvg(donut, { width: rasterSize });
    const afterRaster = rasterizeSvg(result.svg, { width: rasterSize });
    expect(afterRaster.width).toBe(rasterSize);
    expect(afterRaster.height).toBe(rasterSize);
    const holeDiff = compareRasters(beforeRaster.png, afterRaster.png);

    const restCenter = { x: 10, y: 10 };
    const deformedCenter = field.transformPoint(restCenter.x, restCenter.y);
    const deformedInk = field.transformPoint(4, 4);
    const restCenterPixel = {
      x: toPixel(restCenter.x, rasterSize, viewBoxSize),
      y: toPixel(restCenter.y, rasterSize, viewBoxSize),
    };
    const deformedCenterPixel = {
      x: toPixel(deformedCenter.x, rasterSize, viewBoxSize),
      y: toPixel(deformedCenter.y, rasterSize, viewBoxSize),
    };
    const deformedInkPixel = {
      x: toPixel(deformedInk.x, rasterSize, viewBoxSize),
      y: toPixel(deformedInk.y, rasterSize, viewBoxSize),
    };

    assertBackgroundPatch(beforeRaster.png, restCenterPixel.x, restCenterPixel.y);
    assertBackgroundPatch(
      afterRaster.png,
      deformedCenterPixel.x,
      deformedCenterPixel.y,
    );
    expect(
      isBackgroundPixel(pixelAt(afterRaster.png, deformedInkPixel.x, deformedInkPixel.y)),
      `expected deformed ring pixel (${deformedInkPixel.x}, ${deformedInkPixel.y}) to be ink`,
    ).toBe(false);

    logMetric(
      'hole evidence',
      `rest hole center pixel (${restCenterPixel.x}, ${restCenterPixel.y}); ` +
        `deformed hole center root (${deformedCenter.x.toFixed(3)}, ${deformedCenter.y.toFixed(3)}) ` +
        `pixel (${deformedCenterPixel.x}, ${deformedCenterPixel.y}); ` +
        '25/25 sampled hole pixels background; ring sample ink; ' +
        `before/after diff ${holeDiff.changedPixels}/${holeDiff.totalPixels} (${percent(holeDiff.ratio)})`,
    );

    writeEvidenceOnce('m3-holes-before.png', beforeRaster.png);
    writeEvidenceOnce('m3-holes-after.png', afterRaster.png);
    writeEvidenceOnce('m3-holes-diff.png', holeDiff.diff);
  });
});

describe('M3 preview versus export consistency', () => {
  it('matches final preview geometry pixel-for-pixel and bounds drag-time divergence', () => {
    const parsed = parseSvg(readFixture());
    const field = fixturePoseField(parsed);

    const exported = exportSvg(parsed, field);
    const exportedParsed = parseSvg(exported.svg);
    const exportedPaths = exportedParsed.paths;
    // Export may widen the root viewport to avoid cropping the pose; use that
    // same viewport for preview rasterization so the comparison is about
    // geometry, not framing.
    const previewSvg = svgWithPreviewPathData(parsed, field, {}, exportedParsed.root);

    const previewPaths = parseSvg(previewSvg).paths;
    expect(previewPaths).toHaveLength(exportedPaths.length);
    previewPaths.forEach((record, index) => {
      expect(record.originalPathData).toBe(exportedPaths[index]!.originalPathData);
    });

    const previewRaster = rasterizeSvg(previewSvg, { width: RASTER_WIDTH });
    const exportRaster = rasterizeSvg(exported.svg, { width: RASTER_WIDTH });
    const finalDiff = compareRasters(previewRaster.png, exportRaster.png);

    const dragPreviewSvg = svgWithPreviewPathData(
      parsed,
      field,
      { curveTolerance: 0.05 },
      exportedParsed.root,
    );
    const dragRaster = rasterizeSvg(dragPreviewSvg, { width: RASTER_WIDTH });
    const dragDiff = compareRasters(dragRaster.png, exportRaster.png);

    logMetric(
      'preview vs export (final tolerance 0.01)',
      `${finalDiff.changedPixels}/${finalDiff.totalPixels} pixels (${percent(finalDiff.ratio)})`,
    );
    logMetric(
      'preview vs export (drag tolerance 0.05)',
      `${dragDiff.changedPixels}/${dragDiff.totalPixels} pixels (${percent(dragDiff.ratio)})`,
    );

    writeEvidenceOnce('m3-preview-vs-export.png', exportRaster.png);
    writeEvidenceOnce('m3-preview-vs-export-diff.png', finalDiff.diff);
    writeEvidenceOnce('m3-drag-preview-vs-export-diff.png', dragDiff.diff);

    expect(finalDiff.ratio).toBeLessThanOrEqual(NOOP_MAX_DIFF_RATIO);
    expect(dragDiff.ratio).toBeLessThanOrEqual(DRAG_PREVIEW_MAX_DIFF_RATIO);
  });
});

describe('M3 fixture export checklist', () => {
  it('preserves path/subpath counts and emits only internal vector references', () => {
    const parsed = parseSvg(readFixture());
    const field = fixturePoseField(parsed);
    const result = exportSvg(parsed, field);
    const output = parseSvg(result.svg);

    expect(parsed.paths).toHaveLength(8);
    expect(countSubpaths(parsed)).toBe(112);
    expect(output.paths).toHaveLength(8);
    expect(countSubpaths(output)).toBe(112);
    expect((result.svg.match(/<path\b/g) ?? []).length).toBe(8);
    expect((result.svg.match(/<image\b/g) ?? []).length).toBe(0);
    expect(result.svg).not.toMatch(/\b(?:href|src|srcset)\s*=\s*["'](?!#)/i);
    expect(result.svg).toMatch(/^<svg\b/);

    const originalViewBox = parsed.viewBox;
    expect(originalViewBox).not.toBeNull();
    const viewBox = output.viewBox;
    expect(viewBox).not.toBeNull();
    if (originalViewBox !== null && viewBox !== null) {
      // The region-restricted review pose keeps the artwork inside the source
      // box, so export keeps the original viewport rather than expanding. The
      // original viewport must still remain fully contained (never cropped).
      expect(viewBox.x).toBeLessThanOrEqual(
        originalViewBox.x + COORDINATE_TOLERANCE,
      );
      expect(viewBox.y).toBeLessThanOrEqual(
        originalViewBox.y + COORDINATE_TOLERANCE,
      );
      expect(viewBox.x + viewBox.width).toBeGreaterThanOrEqual(
        originalViewBox.x + originalViewBox.width - COORDINATE_TOLERANCE,
      );
      expect(viewBox.y + viewBox.height).toBeGreaterThanOrEqual(
        originalViewBox.y + originalViewBox.height - COORDINATE_TOLERANCE,
      );
    }
  });
});
