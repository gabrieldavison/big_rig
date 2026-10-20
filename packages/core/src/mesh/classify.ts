/**
 * Outer/hole classification, hole filtering, and outer-family grouping.
 *
 * A contour's role is decided by nesting depth: a sample point taken just
 * *outside* the loop is tested against every other loop, and an even depth
 * (0, 2, …) means an outer boundary while an odd depth (1, 3, …) means a hole.
 * Containment is the robust rule; orientation only breaks ties for degenerate
 * loops that have no usable edge. For masks produced by {@link extractContours}
 * both rules agree, because outer boundaries are `cw` (positive area) and holes
 * are `ccw` (negative area).
 *
 * Sampling from the outside rather than the inside is what makes nesting work:
 * the point sits in the material or background immediately surrounding the loop,
 * so "is this loop nested inside that loop?" is answered correctly even when a
 * smaller island occupies the loop's interior. The sample is the midpoint of the
 * loop's longest edge pushed off the boundary by a relative epsilon, which keeps
 * the rule deterministic and free of arbitrary tolerances.
 */

import type { Vec2 } from '../geometry/point.js';
import type { Contour } from './contours.js';

/** Working minimum hole area from the plan, in viewBox units². */
export const DEFAULT_MIN_HOLE_AREA = 0.02;

/** An outer boundary together with the holes it directly encloses. */
export interface ContourGroup {
  outer: Contour;
  holes: Contour[];
}

/** Contours split by role, each list sorted deterministically. */
export interface ClassifiedContours {
  outers: Contour[];
  holes: Contour[];
}

interface ContourBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface ClassifiedEntry {
  contour: Contour;
  area: number;
  bounds: ContourBounds;
  outside: Vec2 | null;
}

function contourBounds(contour: Contour): ContourBounds {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const point of contour.points) {
    if (point.x < minX) minX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.x > maxX) maxX = point.x;
    if (point.y > maxY) maxY = point.y;
  }

  if (!(minX <= maxX) || !(minY <= maxY)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  return { minX, minY, maxX, maxY };
}

function boundsContainPoint(bounds: ContourBounds, point: Vec2): boolean {
  return (
    point.x >= bounds.minX &&
    point.x <= bounds.maxX &&
    point.y >= bounds.minY &&
    point.y <= bounds.maxY
  );
}

/**
 * Even-odd point-in-polygon test against an implicitly closed contour.
 *
 * Points exactly on the boundary are not guaranteed either way; callers sample
 * just off the boundary, so this only matters for malformed input.
 */
export function pointInContour(contour: Contour, point: Vec2): boolean {
  const points = contour.points;
  const count = points.length;
  if (count < 3) return false;

  let inside = false;
  for (let index = 0, previous = count - 1; index < count; previous = index, index += 1) {
    const current = points[index];
    const other = points[previous];
    if (current === undefined || other === undefined) continue;
    if (current.y > point.y !== other.y > point.y) {
      const x = current.x + ((point.y - current.y) / (other.y - current.y)) * (other.x - current.x);
      if (point.x < x) inside = !inside;
    }
  }

  return inside;
}

/**
 * A point just outside the loop, on the far side from the loop's interior.
 *
 * The midpoint of the longest edge (ties resolve to the lowest index) is pushed
 * away from the interior normal by a relative epsilon, so it never coincides with
 * a lattice vertex. Returns `null` for loops without a usable edge.
 */
function loopOutsidePoint(contour: Contour): Vec2 | null {
  const points = contour.points;
  const count = points.length;
  if (count < 3) return null;

  let bestIndex = -1;
  let bestLengthSquared = 0;

  for (let index = 0; index < count; index += 1) {
    const start = points[index];
    const end = points[(index + 1) % count];
    if (start === undefined || end === undefined) continue;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared > bestLengthSquared) {
      bestLengthSquared = lengthSquared;
      bestIndex = index;
    }
  }

  if (bestIndex < 0 || bestLengthSquared <= 0) return null;

  const start = points[bestIndex];
  const end = points[(bestIndex + 1) % count];
  if (start === undefined || end === undefined) return null;

  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const edgeLength = Math.sqrt(bestLengthSquared);
  const epsilon = Math.max(1e-9, edgeLength * 1e-6);
  // Interior normal for a positive-area loop is (-dy, dx); negate it to step out.
  const sign = contour.signedArea >= 0 ? 1 : -1;

  return {
    x: (start.x + end.x) / 2 + (sign * dy * epsilon) / edgeLength,
    y: (start.y + end.y) / 2 - (sign * dx * epsilon) / edgeLength,
  };
}

/** Orientation-based role, ignoring containment. */
export function isOuterContour(contour: Contour): boolean {
  return contour.signedArea >= 0;
}

/** Orientation-based role, ignoring containment. */
export function isHoleContour(contour: Contour): boolean {
  return contour.signedArea < 0;
}

function compareContours(first: ClassifiedEntry, second: ClassifiedEntry): number {
  const areaDifference = second.area - first.area;
  if (areaDifference !== 0) return areaDifference;

  const firstPoint = first.contour.points[0];
  const secondPoint = second.contour.points[0];
  if (firstPoint !== undefined && secondPoint !== undefined) {
    if (firstPoint.x !== secondPoint.x) return firstPoint.x - secondPoint.x;
    if (firstPoint.y !== secondPoint.y) return firstPoint.y - secondPoint.y;
  }

  return first.bounds.minY - second.bounds.minY || first.bounds.minX - second.bounds.minX;
}

function entryFor(contour: Contour): ClassifiedEntry {
  return {
    contour,
    area: Math.abs(contour.signedArea),
    bounds: contourBounds(contour),
    outside: loopOutsidePoint(contour),
  };
}

/**
 * Split contours into outer boundaries and holes.
 *
 * Nesting depth decides the role; orientation is used only when a loop has no
 * usable edge to sample. Both output lists are sorted by decreasing absolute
 * area, then by first point, so the order is deterministic.
 */
export function classifyContours(contours: readonly Contour[]): ClassifiedContours {
  const entries = contours.map((contour) => entryFor(contour));
  const outers: ClassifiedEntry[] = [];
  const holes: ClassifiedEntry[] = [];

  for (const entry of entries) {
    let isOuter: boolean;

    if (entry.outside === null || entry.area === 0) {
      isOuter = isOuterContour(entry.contour);
    } else {
      let depth = 0;
      for (const other of entries) {
        if (other === entry) continue;
        if (other.area <= entry.area) continue;
        if (!boundsContainPoint(other.bounds, entry.outside)) continue;
        if (pointInContour(other.contour, entry.outside)) depth += 1;
      }
      isOuter = depth % 2 === 0;
    }

    if (isOuter) outers.push(entry);
    else holes.push(entry);
  }

  outers.sort(compareContours);
  holes.sort(compareContours);

  return {
    outers: outers.map((entry) => entry.contour),
    holes: holes.map((entry) => entry.contour),
  };
}

/**
 * Keep holes whose absolute area is at least `minArea` viewBox units².
 *
 * The input order is preserved; tiny raster artifacts are dropped by area.
 */
export function filterHoles(
  holes: readonly Contour[],
  minArea: number = DEFAULT_MIN_HOLE_AREA,
): Contour[] {
  if (!Number.isFinite(minArea) || minArea < 0) {
    throw new RangeError('Minimum hole area must be a finite, non-negative number.');
  }
  return holes.filter((hole) => Math.abs(hole.signedArea) >= minArea);
}

/**
 * Group each outer boundary with the holes it directly encloses.
 *
 * Holes smaller than `minHoleArea` (default {@link DEFAULT_MIN_HOLE_AREA}) are
 * filtered out first. Each remaining hole is attached to the smallest-area outer
 * contour that contains it; a hole with no container is dropped. Groups are
 * sorted by decreasing outer area, so the dominant family comes first.
 */
export function groupContours(
  contours: readonly Contour[],
  minHoleArea: number = DEFAULT_MIN_HOLE_AREA,
): ContourGroup[] {
  const { outers, holes } = classifyContours(contours);
  const outerEntries = outers.map((contour) => entryFor(contour));
  const groups: ContourGroup[] = outerEntries.map((entry) => ({ outer: entry.contour, holes: [] }));
  const groupHoles = groups.map(() => [] as ClassifiedEntry[]);

  for (const hole of filterHoles(holes, minHoleArea)) {
    const sample = loopOutsidePoint(hole);
    if (sample === null) continue;

    let bestIndex = -1;
    let bestArea = Number.POSITIVE_INFINITY;

    for (let index = 0; index < outerEntries.length; index += 1) {
      const candidate = outerEntries[index];
      if (candidate === undefined) continue;
      if (candidate.area >= bestArea) continue;
      if (!boundsContainPoint(candidate.bounds, sample)) continue;
      if (!pointInContour(candidate.contour, sample)) continue;
      bestIndex = index;
      bestArea = candidate.area;
    }

    if (bestIndex < 0) continue;
    groupHoles[bestIndex]?.push(entryFor(hole));
  }

  for (let index = 0; index < groups.length; index += 1) {
    const entries = groupHoles[index];
    const group = groups[index];
    if (entries === undefined || group === undefined) continue;
    entries.sort(compareContours);
    group.holes = entries.map((entry) => entry.contour);
  }

  return groups;
}
