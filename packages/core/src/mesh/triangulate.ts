/**
 * Triangulator adapter for constrained Delaunay triangulation with holes.
 *
 * The public mesh API only knows `Vec2` arrays and index triples. This module
 * owns the one library-specific dependency (`poly2tri`) so it can be replaced by
 * another constrained triangulator without changing `MeshData` or callers.
 *
 * poly2tri expects a simple counter-clockwise outer loop in standard Cartesian
 * coordinates (positive shoelace area) and clockwise holes (negative area). That
 * is exactly the orientation produced by {@link import('./contours.js').extractContours}
 * in y-down viewBox space, but the adapter still normalizes and cleans loops
 * because hostile or hand-authored input may not follow the convention.
 *
 * Loop cleaning removes repeated closing points, consecutive duplicates, and
 * exactly collinear interior points. It rejects loops that remain degenerate,
 * contain a repeated non-consecutive vertex, or would change area sign. The
 * caller can then skip that component with a warning instead of emitting an
 * invalid mesh. Failures inside the third-party sweep are wrapped in
 * {@link TriangulationError}; no library point/triangle type escapes.
 */

import { SweepContext } from 'poly2tri';

import type { Vec2 } from '../geometry/point.js';

/** Input for one connected polygon with optional holes and Steiner points. */
export interface TriangulationInput {
  /** Outer boundary; orientation is normalized to positive area. */
  outer: readonly Vec2[];
  /** Hole boundaries; orientation is normalized to negative area. */
  holes?: readonly (readonly Vec2[])[];
  /** Interior refinement points. */
  steinerPoints?: readonly Vec2[];
}

/** A triangulation in local coordinates: vertex array plus index triples. */
export interface TriangulationResult {
  vertices: Vec2[];
  triangles: [number, number, number][];
}

/** Minimal triangulator contract; implementations never expose library types. */
export interface Triangulator {
  /** Stable generator identifier, e.g. `poly2tri`. */
  readonly name: string;
  /** Adapter/generator version persisted in mesh metadata. */
  readonly version: number;
  triangulate(input: TriangulationInput): TriangulationResult;
}

/** Thrown when a loop cannot be cleaned or the underlying sweep fails. */
export class TriangulationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TriangulationError';
  }
}

const LOOP_EPSILON = 1e-12;

function pointKey(point: Vec2): string {
  return `${point.x},${point.y}`;
}

function loopArea(points: readonly Vec2[]): number {
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    if (current === undefined || next === undefined) continue;
    sum += current.x * next.y - next.x * current.y;
  }
  return sum / 2;
}

function dedupeConsecutive(points: readonly Vec2[]): Vec2[] {
  const result: Vec2[] = [];
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const previous = result[result.length - 1];
    if (previous !== undefined && previous.x === point.x && previous.y === point.y) continue;
    result.push({ x: point.x, y: point.y });
  }

  const first = result[0];
  const last = result[result.length - 1];
  if (result.length > 1 && first !== undefined && last !== undefined) {
    if (first.x === last.x && first.y === last.y) result.pop();
  }
  return result;
}

function withoutCollinearPoints(points: readonly Vec2[]): Vec2[] {
  let current = [...points];

  for (;;) {
    if (current.length <= 3) return current;
    const kept: Vec2[] = [];
    let removed = false;

    for (let index = 0; index < current.length; index += 1) {
      const previous = current[(index + current.length - 1) % current.length];
      const point = current[index];
      const next = current[(index + 1) % current.length];
      if (previous === undefined || point === undefined || next === undefined) continue;

      const ax = point.x - previous.x;
      const ay = point.y - previous.y;
      const bx = next.x - point.x;
      const by = next.y - point.y;
      const cross = ax * by - ay * bx;
      const dot = ax * bx + ay * by;

      // Exact collinearity only; a spike (dot < 0) carries shape information.
      if (cross === 0 && dot > 0) {
        removed = true;
        continue;
      }
      kept.push(point);
    }

    if (!removed) return kept;
    if (kept.length < 3) return kept;
    current = kept;
  }
}

/**
 * Normalize one polygon loop for constrained triangulation.
 *
 * Returns `null` for loops that cannot be represented safely. A returned loop is
 * a copy, has finite coordinates, no repeated consecutive or closing point, no
 * exactly collinear interior point, at least three distinct vertices, non-zero
 * area, and the requested orientation.
 */
export function cleanTriangulationLoop(
  points: readonly Vec2[],
  orientation: 'outer' | 'hole',
): Vec2[] | null {
  if (points.length < 3) return null;

  const deduped = dedupeConsecutive(points);
  if (deduped.length < 3) return null;

  const seen = new Set<string>();
  for (const point of deduped) {
    const key = pointKey(point);
    if (seen.has(key)) return null;
    seen.add(key);
  }

  const cleaned = withoutCollinearPoints(deduped);
  if (cleaned.length < 3) return null;

  // Removing collinear points cannot introduce duplicates, but retain the check
  // so the contract is explicit even if cleaning changes later.
  const cleanSeen = new Set<string>();
  for (const point of cleaned) {
    const key = pointKey(point);
    if (cleanSeen.has(key)) return null;
    cleanSeen.add(key);
  }

  const area = loopArea(cleaned);
  if (!Number.isFinite(area) || Math.abs(area) <= LOOP_EPSILON) return null;

  const wantsPositive = orientation === 'outer';
  if ((area > 0) !== wantsPositive) cleaned.reverse();
  return cleaned;
}

function toPoly2TriPoint(point: Vec2): { x: number; y: number } {
  return { x: point.x, y: point.y };
}

/**
 * poly2tri-backed constrained Delaunay triangulator.
 *
 * The adapter is a stable singleton so callers can compare `name`/`version`
 * without importing the library themselves. It supports holes and Steiner
 * points; no point or triangle objects from poly2tri are returned.
 */
export const poly2TriTriangulator: Triangulator = {
  name: 'poly2tri',
  version: 1,

  triangulate(input: TriangulationInput): TriangulationResult {
    const outer = cleanTriangulationLoop(input.outer, 'outer');
    if (outer === null) {
      throw new TriangulationError('Outer contour is degenerate or self-touching.');
    }

    const holes: Vec2[][] = [];
    for (let index = 0; index < (input.holes?.length ?? 0); index += 1) {
      const raw = input.holes?.[index];
      if (raw === undefined) continue;
      const hole = cleanTriangulationLoop(raw, 'hole');
      if (hole === null) {
        throw new TriangulationError(`Hole ${index + 1} is degenerate or self-touching.`);
      }
      holes.push(hole);
    }

    // poly2tri throws on duplicate points anywhere in the sweep, including a
    // hole that touches the outer boundary. Reject those inputs up front with a
    // clear adapter error rather than relying on library internals.
    const allConstraintKeys = new Set<string>();
    for (const loop of [outer, ...holes]) {
      for (const point of loop) {
        const key = pointKey(point);
        if (allConstraintKeys.has(key)) {
          throw new TriangulationError('Constraint loops share a vertex.');
        }
        allConstraintKeys.add(key);
      }
    }

    const steinerPoints: Vec2[] = [];
    for (const raw of input.steinerPoints ?? []) {
      if (!Number.isFinite(raw.x) || !Number.isFinite(raw.y)) continue;
      const key = pointKey(raw);
      if (allConstraintKeys.has(key)) continue;
      allConstraintKeys.add(key);
      steinerPoints.push({ x: raw.x, y: raw.y });
    }

    let sweep: SweepContext;
    try {
      sweep = new SweepContext(outer.map(toPoly2TriPoint));
      for (const hole of holes) {
        sweep.addHole(hole.map(toPoly2TriPoint));
      }
      for (const point of steinerPoints) {
        sweep.addPoint(toPoly2TriPoint(point));
      }
      sweep.triangulate();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new TriangulationError(`poly2tri failed: ${message}`);
    }

    const vertices: Vec2[] = [];
    const triangleList: [number, number, number][] = [];
    const indexByKey = new Map<string, number>();
    const triangleKeys = new Set<string>();

    const indexOf = (point: { x: number; y: number }): number => {
      const key = pointKey(point);
      const existing = indexByKey.get(key);
      if (existing !== undefined) return existing;
      const index = vertices.length;
      indexByKey.set(key, index);
      vertices.push({ x: point.x, y: point.y });
      return index;
    };

    for (const triangle of sweep.getTriangles()) {
      let ia = indexOf(triangle.getPoint(0));
      let ib = indexOf(triangle.getPoint(1));
      let ic = indexOf(triangle.getPoint(2));
      if (ia === ib || ib === ic || ia === ic) continue;

      const a = vertices[ia];
      const b = vertices[ib];
      const c = vertices[ic];
      if (a === undefined || b === undefined || c === undefined) continue;

      const area = ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
      if (!Number.isFinite(area) || area === 0) continue;
      if (area < 0) {
        const swap = ib;
        ib = ic;
        ic = swap;
      }

      const sorted = [ia, ib, ic].sort((first, second) => first - second);
      const key = `${sorted[0]},${sorted[1]},${sorted[2]}`;
      if (triangleKeys.has(key)) continue;
      triangleKeys.add(key);
      triangleList.push([ia, ib, ic]);
    }

    return { vertices, triangles: triangleList };
  },
};

/** Alias used by the mesh generator; keeps the adapter choice in one place. */
export const defaultTriangulator: Triangulator = poly2TriTriangulator;
