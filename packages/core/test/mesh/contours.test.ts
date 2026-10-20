/// <reference types="node" />

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  classifyContours,
  contourSignedArea,
  createContour,
  createMask,
  DEFAULT_MIN_HOLE_AREA,
  dilateMask,
  dilationInPixels,
  extractContours,
  filterHoles,
  groupContours,
  isHoleContour,
  isOuterContour,
  parseSvg,
  pointInContour,
  rasterizePaths,
  rasterPathFromRecord,
  simplifyContour,
  simplifyContours,
  type Contour,
  type RasterMask,
  type Vec2,
} from '../../src/index';

function readFixture(): string {
  return readFileSync(
    new URL('../../../../fixtures/ink-gesture.svg', import.meta.url),
    'utf8',
  );
}

/** Fill a half-open rectangle of pixel indices with ink. */
function fillPixels(
  mask: RasterMask,
  xStart: number,
  yStart: number,
  xEnd: number,
  yEnd: number,
): void {
  for (let y = yStart; y < yEnd; y += 1) {
    for (let x = xStart; x < xEnd; x += 1) {
      mask.data[y * mask.width + x] = 1;
    }
  }
}

/** Build a one-unit-per-pixel mask from `1`/`0` rows (row 0 is the top). */
function maskFromRows(rows: readonly string[]): RasterMask {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const mask = createMask(
    { minX: 0, minY: 0, maxX: width, maxY: height },
    Math.max(width, height),
  );

  for (let y = 0; y < height; y += 1) {
    const row = rows[y] ?? '';
    for (let x = 0; x < Math.min(width, row.length); x += 1) {
      if (row[x] === '1') mask.data[y * mask.width + x] = 1;
    }
  }

  return mask;
}

function expectFiniteClosed(contour: Contour): void {
  expect(contour.closed).toBe(true);
  expect(contour.points.length).toBeGreaterThanOrEqual(3);
  expect(contour.orientation).toBe(contour.signedArea >= 0 ? 'cw' : 'ccw');
  for (const point of contour.points) {
    expect(Number.isFinite(point.x)).toBe(true);
    expect(Number.isFinite(point.y)).toBe(true);
  }
  expect(contourSignedArea(contour.points)).toBeCloseTo(contour.signedArea, 9);
}

function cross(origin: Vec2, a: Vec2, b: Vec2): number {
  return (a.x - origin.x) * (b.y - origin.y) - (a.y - origin.y) * (b.x - origin.x);
}

function onSegment(a: Vec2, b: Vec2, point: Vec2): boolean {
  return (
    Math.min(a.x, b.x) <= point.x &&
    point.x <= Math.max(a.x, b.x) &&
    Math.min(a.y, b.y) <= point.y &&
    point.y <= Math.max(a.y, b.y)
  );
}

/** Closed-segment intersection test, including touching/collinear overlap. */
function segmentsIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  if (
    Math.max(a.x, b.x) < Math.min(c.x, d.x) ||
    Math.max(c.x, d.x) < Math.min(a.x, b.x) ||
    Math.max(a.y, b.y) < Math.min(c.y, d.y) ||
    Math.max(c.y, d.y) < Math.min(a.y, b.y)
  ) {
    return false;
  }

  const o1 = Math.sign(cross(a, b, c));
  const o2 = Math.sign(cross(a, b, d));
  const o3 = Math.sign(cross(c, d, a));
  const o4 = Math.sign(cross(c, d, b));

  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(a, b, c)) return true;
  if (o2 === 0 && onSegment(a, b, d)) return true;
  if (o3 === 0 && onSegment(c, d, a)) return true;
  if (o4 === 0 && onSegment(c, d, b)) return true;
  return false;
}

/** Assert the loop visits each vertex once and no two edges touch or cross. */
function expectSimpleLoop(contour: Contour): void {
  const points = contour.points;
  const seen = new Set<string>();
  for (const point of points) {
    const key = `${point.x},${point.y}`;
    expect(seen.has(key)).toBe(false);
    seen.add(key);
  }

  for (let first = 0; first < points.length; first += 1) {
    const a = points[first];
    const b = points[(first + 1) % points.length];
    if (a === undefined || b === undefined) throw new Error('missing point');

    for (let second = first + 1; second < points.length; second += 1) {
      if (second === first + 1 || (second + 1) % points.length === first) continue;
      const c = points[second];
      const d = points[(second + 1) % points.length];
      if (c === undefined || d === undefined) throw new Error('missing point');
      expect(segmentsIntersect(a, b, c, d)).toBe(false);
    }
  }
}

function distanceToSegment(point: Vec2, start: Vec2, end: Vec2): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(point.x - start.x, point.y - start.y);

  const t = Math.max(
    0,
    Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared),
  );
  return Math.hypot(point.x - (start.x + dx * t), point.y - (start.y + dy * t));
}

/** Largest distance from any of `points` to the closed polyline `loop`. */
function maxDeviation(points: readonly Vec2[], loop: readonly Vec2[]): number {
  let worst = 0;
  for (const point of points) {
    let closest = Number.POSITIVE_INFINITY;
    for (let index = 0; index < loop.length; index += 1) {
      const start = loop[index];
      const end = loop[(index + 1) % loop.length];
      if (start === undefined || end === undefined) continue;
      closest = Math.min(closest, distanceToSegment(point, start, end));
    }
    worst = Math.max(worst, closest);
  }
  return worst;
}

function totalPoints(contours: readonly Contour[]): number {
  return contours.reduce((sum, contour) => sum + contour.points.length, 0);
}

function rectangleMask(): RasterMask {
  const mask = createMask({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, 100);
  fillPixels(mask, 20, 20, 60, 40);
  return mask;
}

function donutMask(): RasterMask {
  const mask = createMask({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, 100);
  fillPixels(mask, 10, 10, 60, 60);
  for (let y = 25; y < 45; y += 1) {
    for (let x = 25; x < 45; x += 1) mask.data[y * mask.width + x] = 0;
  }
  return mask;
}

describe('extractContours', () => {
  it('extracts one closed outer contour for a filled rectangle', () => {
    const mask = rectangleMask();
    const contours = extractContours(mask);

    expect(contours).toHaveLength(1);
    const contour = contours[0];
    if (contour === undefined) throw new Error('expected a contour');

    expectFiniteClosed(contour);
    expectSimpleLoop(contour);
    expect(contour.orientation).toBe('cw');
    expect(isOuterContour(contour)).toBe(true);
    expect(isHoleContour(contour)).toBe(false);

    // Pixels [20, 60) x [20, 40) at 0.1 units per pixel is 4 x 2 user units.
    expect(Math.abs(contour.signedArea)).toBeCloseTo(8, 1);

    const xs = contour.points.map((point) => point.x);
    const ys = contour.points.map((point) => point.y);
    expect(Math.min(...xs)).toBeCloseTo(2, 1);
    expect(Math.max(...xs)).toBeCloseTo(6, 1);
    expect(Math.min(...ys)).toBeCloseTo(2, 1);
    expect(Math.max(...ys)).toBeCloseTo(4, 1);

    // ViewBox coordinates, not pixel indices.
    for (const point of contour.points) {
      expect(point.x).toBeGreaterThanOrEqual(mask.origin.x);
      expect(point.x).toBeLessThanOrEqual(mask.origin.x + mask.width * mask.pixelSize);
      expect(point.y).toBeGreaterThanOrEqual(mask.origin.y);
      expect(point.y).toBeLessThanOrEqual(mask.origin.y + mask.height * mask.pixelSize);
    }
  });

  it('extracts an outer contour plus a hole for a donut', () => {
    const contours = extractContours(donutMask());
    expect(contours).toHaveLength(2);

    const { outers, holes } = classifyContours(contours);
    expect(outers).toHaveLength(1);
    expect(holes).toHaveLength(1);

    const outer = outers[0];
    const hole = holes[0];
    if (outer === undefined || hole === undefined) throw new Error('missing donut contours');

    expectFiniteClosed(outer);
    expectFiniteClosed(hole);
    expectSimpleLoop(outer);
    expectSimpleLoop(hole);

    expect(outer.orientation).toBe('cw');
    expect(hole.orientation).toBe('ccw');
    expect(outer.signedArea).toBeGreaterThan(0);
    expect(hole.signedArea).toBeLessThan(0);

    // 50 x 50 pixel outer square and a 20 x 20 pixel hole at 0.1 units/pixel.
    expect(outer.signedArea).toBeCloseTo(25, 1);
    expect(Math.abs(hole.signedArea)).toBeCloseTo(4, 1);

    // The hole sits strictly inside the outer boundary.
    expect(pointInContour(outer, hole.points[0] ?? { x: 0, y: 0 })).toBe(true);

    const groups = groupContours(contours, 0);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.holes).toHaveLength(1);
  });

  it('extracts two outers for two disjoint rectangles', () => {
    const mask = createMask({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, 100);
    fillPixels(mask, 2, 2, 12, 12);
    fillPixels(mask, 40, 40, 60, 60);

    const contours = extractContours(mask);
    expect(contours).toHaveLength(2);

    const { outers, holes } = classifyContours(contours);
    expect(outers).toHaveLength(2);
    expect(holes).toHaveLength(0);
    for (const outer of outers) {
      expectFiniteClosed(outer);
      expectSimpleLoop(outer);
      expect(outer.orientation).toBe('cw');
    }

    const areas = outers.map((outer) => outer.signedArea).sort((a, b) => a - b);
    expect(areas[0]).toBeCloseTo(1, 1);
    expect(areas[1]).toBeCloseTo(4, 1);

    const groups = groupContours(contours, 0);
    expect(groups).toHaveLength(2);
    expect(groups.every((group) => group.holes.length === 0)).toBe(true);
  });

  it('keeps a thin stroke', () => {
    const mask = rasterizePaths(
      [
        {
          polygons: [
            [
              { x: 1, y: 5 },
              { x: 9, y: 5 },
              { x: 9, y: 5.06 },
              { x: 1, y: 5.06 },
            ],
          ],
          fillRule: 'nonzero',
        },
      ],
      { bounds: { minX: 0, minY: 0, maxX: 10, maxY: 10 }, resolution: 200 },
    );

    const contours = extractContours(mask);
    expect(contours).toHaveLength(1);

    const stroke = contours[0];
    if (stroke === undefined) throw new Error('expected a stroke contour');
    expectFiniteClosed(stroke);
    expectSimpleLoop(stroke);

    const xs = stroke.points.map((point) => point.x);
    const ys = stroke.points.map((point) => point.y);
    const width = Math.max(...xs) - Math.min(...xs);
    const height = Math.max(...ys) - Math.min(...ys);
    expect(width).toBeGreaterThan(7);
    expect(height).toBeLessThan(0.25);
    expect(Math.abs(stroke.signedArea)).toBeGreaterThan(0.3);

    // Simplification must not erase a feature thinner than its tolerance.
    const simplified = simplifyContour(stroke, 0.08);
    expect(simplified.points.length).toBeGreaterThanOrEqual(3);
    expect(Math.sign(simplified.signedArea)).toBe(Math.sign(stroke.signedArea));
    expect(Math.abs(simplified.signedArea)).toBeGreaterThan(0.3);
  });

  it('produces closed, simple loops for checkerboard and saddle masks', () => {
    const checkerboard = createMask({ minX: 0, minY: 0, maxX: 8, maxY: 8 }, 8);
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        checkerboard.data[y * checkerboard.width + x] = (x + y) % 2;
      }
    }

    const checkerContours = extractContours(checkerboard);
    // Ink is treated as 4-connected, so every diagonal touch stays separate.
    expect(checkerContours).toHaveLength(32);
    for (const contour of checkerContours) {
      expectFiniteClosed(contour);
      expectSimpleLoop(contour);
      expect(contour.signedArea).toBeCloseTo(0.5, 9);
      expect(contour.orientation).toBe('cw');
    }

    // Two diagonally touching pixels must produce two loops, not a figure-eight.
    const diagonal = maskFromRows(['100', '010', '001']);
    const diagonalContours = extractContours(diagonal);
    expect(diagonalContours).toHaveLength(3);
    for (const contour of diagonalContours) {
      expectSimpleLoop(contour);
      expect(contour.points).toHaveLength(4);
    }

    // A background channel pinched between ink arms (saddle vertices on both
    // sides) must still trace one simple loop.
    const pinched = extractContours(maskFromRows(['101', '101', '111']));
    expect(pinched).toHaveLength(1);
    const pinchedContour = pinched[0];
    if (pinchedContour === undefined) throw new Error('expected a pinched contour');
    expectFiniteClosed(pinchedContour);
    expectSimpleLoop(pinchedContour);
    expect(pinchedContour.signedArea).toBeGreaterThan(0);
  });

  it('handles empty, fully inked, and border-touching masks', () => {
    const empty = createMask({ minX: 0, minY: 0, maxX: 4, maxY: 4 }, 4);
    expect(extractContours(empty)).toEqual([]);

    const full = createMask({ minX: 0, minY: 0, maxX: 4, maxY: 4 }, 4);
    full.data.fill(1);
    const fullContours = extractContours(full);
    expect(fullContours).toHaveLength(1);
    const fullContour = fullContours[0];
    if (fullContour === undefined) throw new Error('expected a full-mask contour');
    expectFiniteClosed(fullContour);
    // Clamped to the covered rectangle: corners are chamfered, never outside.
    for (const point of fullContour.points) {
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.x).toBeLessThanOrEqual(4);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeLessThanOrEqual(4);
    }
    expect(Math.abs(fullContour.signedArea)).toBeGreaterThan(12);
    expect(Math.abs(fullContour.signedArea)).toBeLessThanOrEqual(16);

    const border = createMask({ minX: 2, minY: 3, maxX: 6, maxY: 7 }, 4);
    fillPixels(border, 0, 0, border.width, 1);
    const borderContours = extractContours(border);
    expect(borderContours).toHaveLength(1);
    const borderContour = borderContours[0];
    if (borderContour === undefined) throw new Error('expected a border contour');
    expectFiniteClosed(borderContour);
    for (const point of borderContour.points) {
      expect(point.x).toBeGreaterThanOrEqual(border.origin.x - 1e-9);
      expect(point.y).toBeGreaterThanOrEqual(border.origin.y - 1e-9);
      expect(point.y).toBeLessThanOrEqual(border.origin.y + border.height * border.pixelSize + 1e-9);
    }
  });

  it('is deterministic for identical masks', () => {
    const mask = donutMask();
    const first = extractContours(mask);
    const second = extractContours(mask);
    expect(second).toEqual(first);

    const repeated = createMask({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, 100);
    fillPixels(repeated, 10, 10, 60, 60);
    for (let y = 25; y < 45; y += 1) {
      for (let x = 25; x < 45; x += 1) repeated.data[y * repeated.width + x] = 0;
    }
    expect(extractContours(repeated)).toEqual(first);
  });

  it('validates options and honours minArea', () => {
    const mask = donutMask();
    expect(() => extractContours(mask, { threshold: Number.NaN })).toThrow(RangeError);
    expect(() => extractContours(mask, { minArea: -1 })).toThrow(RangeError);

    const all = extractContours(mask);
    expect(all).toHaveLength(2);
    expect(extractContours(mask, { minArea: 10 })).toHaveLength(1);
    expect(extractContours(mask, { minArea: 1000 })).toHaveLength(0);
  });

  it('emits collinear runs only when asked', () => {
    const mask = rectangleMask();
    const compact = extractContours(mask);
    const verbose = extractContours(mask, { dropCollinear: false });
    expect(compact).toHaveLength(1);
    expect(verbose).toHaveLength(1);
    const compactPoints = compact[0]?.points.length ?? 0;
    const verbosePoints = verbose[0]?.points.length ?? 0;
    expect(compactPoints).toBeLessThan(verbosePoints);
    expect(compact[0]?.signedArea).toBeCloseTo(verbose[0]?.signedArea ?? 0, 9);
  });
});

describe('simplifyContour', () => {
  it('respects the RDP tolerance on a rasterized disc', () => {
    const mask = createMask({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, 200);
    const center = 100;
    const radius = 60;
    for (let y = 0; y < mask.height; y += 1) {
      for (let x = 0; x < mask.width; x += 1) {
        const dx = x - center;
        const dy = y - center;
        if (dx * dx + dy * dy <= radius * radius) mask.data[y * mask.width + x] = 1;
      }
    }

    const contours = extractContours(mask);
    expect(contours).toHaveLength(1);
    const original = contours[0];
    if (original === undefined) throw new Error('expected a disc contour');
    expectSimpleLoop(original);

    const tolerance = 0.08;
    const simplified = simplifyContour(original, tolerance);
    expectFiniteClosed(simplified);
    expectSimpleLoop(simplified);
    expect(simplified.points.length).toBeGreaterThanOrEqual(3);
    expect(simplified.points.length).toBeLessThan(original.points.length / 2);
    expect(maxDeviation(original.points, simplified.points)).toBeLessThanOrEqual(tolerance + 1e-9);
    expect(Math.sign(simplified.signedArea)).toBe(Math.sign(original.signedArea));
    const areaRatio = Math.abs(simplified.signedArea) / Math.abs(original.signedArea);
    expect(areaRatio).toBeGreaterThan(0.97);
    expect(areaRatio).toBeLessThan(1.03);
  });

  it('keeps at least three unique points for aggressive tolerances', () => {
    const rectangle = extractContours(rectangleMask())[0];
    if (rectangle === undefined) throw new Error('expected a rectangle contour');

    for (const tolerance of [0.08, 1, 100]) {
      const simplified = simplifyContour(rectangle, tolerance);
      expect(simplified.points.length).toBeGreaterThanOrEqual(3);
      expect(new Set(simplified.points.map((p) => `${p.x},${p.y}`)).size).toBe(
        simplified.points.length,
      );
      expect(Math.sign(simplified.signedArea)).toBe(Math.sign(rectangle.signedArea));
      expectSimpleLoop(simplified);
    }
  });

  it('is deterministic, tolerant of 0, and validates the tolerance', () => {
    const rectangle = extractContours(rectangleMask())[0];
    if (rectangle === undefined) throw new Error('expected a rectangle contour');

    expect(simplifyContour(rectangle, 0.08)).toEqual(simplifyContour(rectangle, 0.08));
    const unchanged = simplifyContour(rectangle, 0);
    expect(unchanged.points).toHaveLength(rectangle.points.length);
    expect(unchanged.signedArea).toBeCloseTo(rectangle.signedArea, 12);

    expect(() => simplifyContour(rectangle, -0.1)).toThrow(RangeError);
    expect(() => simplifyContour(rectangle, Number.NaN)).toThrow(RangeError);
  });

  it('simplifies lists in order', () => {
    const contours = extractContours(donutMask());
    const simplified = simplifyContours(contours, 0.08);
    expect(simplified).toHaveLength(contours.length);
    for (let index = 0; index < contours.length; index += 1) {
      expect(simplified[index]?.orientation).toBe(contours[index]?.orientation);
    }
    expect(simplifyContours(contours, 0.08)).toEqual(simplified);
  });
});

describe('classifyContours, filterHoles, groupContours', () => {
  it('filters tiny holes by minHoleArea', () => {
    const mask = createMask({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, 100);
    fillPixels(mask, 10, 10, 60, 60);
    for (let y = 25; y < 45; y += 1) {
      for (let x = 25; x < 45; x += 1) mask.data[y * mask.width + x] = 0;
    }
    // A single-pixel artifact inside the ink ring.
    mask.data[15 * mask.width + 15] = 0;

    const contours = extractContours(mask);
    const { outers, holes } = classifyContours(contours);
    expect(outers).toHaveLength(1);
    expect(holes).toHaveLength(2);

    expect(DEFAULT_MIN_HOLE_AREA).toBe(0.02);
    const kept = filterHoles(holes, 0.05);
    expect(kept).toHaveLength(1);
    expect(Math.abs(kept[0]?.signedArea ?? 0)).toBeCloseTo(4, 1);
    expect(filterHoles(holes, 0)).toHaveLength(2);
    expect(() => filterHoles(holes, -1)).toThrow(RangeError);

    const groups = groupContours(contours, 0.05);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.holes).toHaveLength(1);

    const unfiltered = groupContours(contours, 0);
    expect(unfiltered[0]?.holes).toHaveLength(2);
    // The default keeps the real hole and drops the sub-0.02 artifact.
    expect(groupContours(contours)[0]?.holes).toHaveLength(1);
  });

  it('classifies by containment when orientation is ambiguous', () => {
    const outer = createContour([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ]);
    // Deliberately wound like an outer boundary; containment must win.
    const inner = createContour([
      { x: 3, y: 3 },
      { x: 7, y: 3 },
      { x: 7, y: 7 },
      { x: 3, y: 7 },
    ]);

    expect(isHoleContour(inner)).toBe(false);
    expect(pointInContour(outer, { x: 5, y: 5 })).toBe(true);
    expect(pointInContour(inner, { x: 5, y: 5 })).toBe(true);

    const { outers, holes } = classifyContours([inner, outer]);
    expect(outers).toHaveLength(1);
    expect(outers[0]?.signedArea).toBeCloseTo(100, 9);
    expect(holes).toHaveLength(1);
    expect(holes[0]?.signedArea).toBeCloseTo(16, 9);
  });

  it('groups each hole with its innermost outer boundary', () => {
    const outer = createContour([
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 30 },
      { x: 0, y: 30 },
    ]);
    const hole = createContour([
      { x: 10, y: 10 },
      { x: 10, y: 20 },
      { x: 20, y: 20 },
      { x: 20, y: 10 },
    ]);
    const island = createContour([
      { x: 12, y: 12 },
      { x: 18, y: 12 },
      { x: 18, y: 18 },
      { x: 12, y: 18 },
    ]);
    const islandHole = createContour([
      { x: 14, y: 14 },
      { x: 14, y: 16 },
      { x: 16, y: 16 },
      { x: 16, y: 14 },
    ]);

    expect(Math.sign(hole.signedArea)).toBe(-1);
    expect(Math.sign(islandHole.signedArea)).toBe(-1);

    const groups = groupContours([islandHole, island, hole, outer], 0);
    expect(groups).toHaveLength(2);

    expect(groups[0]?.outer.signedArea).toBeCloseTo(900, 9);
    expect(groups[0]?.holes).toHaveLength(1);
    expect(groups[0]?.holes[0]?.signedArea).toBeCloseTo(-100, 9);

    expect(groups[1]?.outer.signedArea).toBeCloseTo(36, 9);
    expect(groups[1]?.holes).toHaveLength(1);
    expect(groups[1]?.holes[0]?.signedArea).toBeCloseTo(-4, 9);

    // Nesting wins over orientation: a loop with nothing around it is an outer,
    // even when its winding looks like a hole.
    const lonely = groupContours([hole], 0);
    expect(lonely).toHaveLength(1);
    expect(lonely[0]?.outer.signedArea).toBeCloseTo(-100, 9);
    expect(lonely[0]?.holes).toHaveLength(0);
  });
});

describe('ink-gesture fixture contours', () => {
  const parsed = parseSvg(readFixture());
  const viewBox = parsed.viewBox;
  if (viewBox === null) throw new Error('Fixture must have a valid viewBox.');

  const rasterPaths = parsed.paths.map((record) => rasterPathFromRecord(record, 0.002));
  const bounds = {
    minX: viewBox.x,
    minY: viewBox.y,
    maxX: viewBox.x + viewBox.width,
    maxY: viewBox.y + viewBox.height,
  };

  const mask = rasterizePaths(rasterPaths, { bounds });
  const dilated = dilateMask(mask, dilationInPixels(0.5, mask));
  const raw = extractContours(dilated);
  const rawGroups = groupContours(raw, DEFAULT_MIN_HOLE_AREA);
  const simplified = simplifyContours(raw, 0.08);
  const simplifiedGroups = groupContours(simplified, DEFAULT_MIN_HOLE_AREA);

  const rawPoints = totalPoints(raw);
  const simplifiedPoints = totalPoints(simplified);

  it('produces one dominant outer family with holes after 0.5-unit dilation', () => {
    expect(raw.length).toBeGreaterThan(1);

    const { outers, holes } = classifyContours(raw);
    expect(outers.length).toBeGreaterThanOrEqual(1);
    expect(outers.length).toBeLessThanOrEqual(3);
    expect(holes.length).toBeGreaterThan(0);

    const dominant = outers[0];
    if (dominant === undefined) throw new Error('expected a dominant outer contour');
    const totalOuterArea = outers.reduce((sum, outer) => sum + Math.abs(outer.signedArea), 0);
    expect(Math.abs(dominant.signedArea) / totalOuterArea).toBeGreaterThan(0.99);

    expect(simplifiedGroups).toHaveLength(rawGroups.length);
    expect(simplifiedGroups[0]?.holes.length).toBeGreaterThan(0);
    expect(simplifiedGroups[0]?.holes.length).toBeLessThanOrEqual(
      rawGroups[0]?.holes.length ?? 0,
    );
    // Hole filtering is active: raw holes below the default 0.02 area are dropped.
    expect(holes.length).toBeGreaterThan(simplifiedGroups[0]?.holes.length ?? 0);

    // eslint-disable-next-line no-console
    console.log(
      'fixture contours:',
      `raw ${raw.length} (${outers.length} outer / ${holes.length} hole)`,
      `groups ${rawGroups.length}`,
      `dominant holes raw ${rawGroups[0]?.holes.length ?? 0}`,
      `kept ${simplifiedGroups[0]?.holes.length ?? 0}`,
      `points ${rawPoints} -> ${simplifiedPoints}`,
    );
  });

  it('simplifies without eliminating the figure', () => {
    expect(simplified).toHaveLength(raw.length);
    expect(simplifiedPoints).toBeLessThan(rawPoints * 0.25);

    const rawDominant = rawGroups[0];
    const simplifiedDominant = simplifiedGroups[0];
    if (rawDominant === undefined || simplifiedDominant === undefined) {
      throw new Error('expected a dominant group');
    }

    const rawArea = Math.abs(rawDominant.outer.signedArea);
    const simplifiedArea = Math.abs(simplifiedDominant.outer.signedArea);
    expect(simplifiedArea / rawArea).toBeGreaterThan(0.95);
    expect(simplifiedArea / rawArea).toBeLessThan(1.05);
  });

  it('keeps every fixture contour closed, finite, and inside the viewBox', () => {
    const minX = viewBox.x - 1e-9;
    const minY = viewBox.y - 1e-9;
    const maxX = viewBox.x + viewBox.width + 1e-9;
    const maxY = viewBox.y + viewBox.height + 1e-9;

    for (const contour of [...raw, ...simplified]) {
      expectFiniteClosed(contour);
      for (const point of contour.points) {
        expect(point.x).toBeGreaterThanOrEqual(minX);
        expect(point.x).toBeLessThanOrEqual(maxX);
        expect(point.y).toBeGreaterThanOrEqual(minY);
        expect(point.y).toBeLessThanOrEqual(maxY);
      }
    }

    for (const contour of simplified) {
      expectSimpleLoop(contour);
      expect(Math.abs(contour.signedArea)).toBeGreaterThan(0);
    }
  });

  it('is deterministic for the fixture', () => {
    const repeated = extractContours(dilated);
    expect(repeated).toEqual(raw);
    expect(simplifyContours(repeated, 0.08)).toEqual(simplified);
  });
});
