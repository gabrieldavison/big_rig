/**
 * Deterministic adaptive flattening of normalized paths.
 *
 * A cubic/quadratic section is accepted when the largest distance from its
 * interior control point(s) to the chord *segment* is at most `tolerance`.
 * Distance to a convex set is convex, so every point of the curve is then within
 * that same distance of the chord. Consequently the emitted polyline deviates
 * from the true curve by at most the requested tolerance. Subdivision always
 * splits at t = 0.5, which keeps the result deterministic.
 *
 * Closure convention: `flattenSubPath` returns an open polyline beginning at the
 * subpath's M point. `flattenPath` explicitly closes a closed subpath by
 * repeating its first point as the last point unless the polyline already ends
 * there.
 */

import {
  cubicFlatness,
  quadraticFlatness,
  splitCubic,
  splitQuadratic,
  type CubicBezier,
  type QuadraticBezier,
} from './bezier.js';
import type { NormalizedPath, SubPath } from './pathData.js';
import { approximatelyEqual, type Vec2 } from './point.js';

/**
 * Numerical safety net. For every practical tolerance the flatness test stops
 * first; hitting this cap means the tolerance is below the useful precision of
 * the floating-point curve representation.
 */
const MAX_SUBDIVISION_DEPTH = 64;
const CLOSURE_EPSILON = 1e-12;

function assertTolerance(tolerance: number): void {
  if (!Number.isFinite(tolerance) || tolerance <= 0) {
    throw new RangeError('Flattening tolerance must be a finite positive number.');
  }
}

function flattenCubic(
  curve: CubicBezier,
  tolerance: number,
  output: Vec2[],
  depth: number,
): void {
  if (cubicFlatness(curve) <= tolerance || depth >= MAX_SUBDIVISION_DEPTH) {
    output.push({ ...curve.p3 });
    return;
  }

  const [left, right] = splitCubic(curve, 0.5);
  flattenCubic(left, tolerance, output, depth + 1);
  flattenCubic(right, tolerance, output, depth + 1);
}

function flattenQuadratic(
  curve: QuadraticBezier,
  tolerance: number,
  output: Vec2[],
  depth: number,
): void {
  if (quadraticFlatness(curve) <= tolerance || depth >= MAX_SUBDIVISION_DEPTH) {
    output.push({ ...curve.p2 });
    return;
  }

  const [left, right] = splitQuadratic(curve, 0.5);
  flattenQuadratic(left, tolerance, output, depth + 1);
  flattenQuadratic(right, tolerance, output, depth + 1);
}

/** Flatten one subpath to an open polyline starting at its M point. */
export function flattenSubPath(subpath: SubPath, tolerance: number): Vec2[] {
  assertTolerance(tolerance);

  const points: Vec2[] = [{ ...subpath.move.to }];
  let current = subpath.move.to;

  for (const segment of subpath.segments) {
    switch (segment.type) {
      case 'L':
        points.push({ ...segment.to });
        break;
      case 'C':
        flattenCubic(
          {
            p0: current,
            p1: segment.control1,
            p2: segment.control2,
            p3: segment.to,
          },
          tolerance,
          points,
          0,
        );
        break;
      case 'Q':
        flattenQuadratic(
          {
            p0: current,
            p1: segment.control,
            p2: segment.to,
          },
          tolerance,
          points,
          0,
        );
        break;
    }
    current = segment.to;
  }

  return points;
}

/**
 * Flatten every subpath into one polygon.
 *
 * Closed subpaths repeat their first point as the final point (unless the
 * flattened polyline already ends there); open subpaths are returned as-is.
 */
export function flattenPath(path: NormalizedPath, tolerance: number): Vec2[][] {
  return path.subpaths.map((subpath) => {
    const points = flattenSubPath(subpath, tolerance);
    const first = points[0];
    const last = points[points.length - 1];

    if (
      subpath.closed &&
      first !== undefined &&
      last !== undefined &&
      !approximatelyEqual(first, last, CLOSURE_EPSILON)
    ) {
      points.push({ ...first });
    }

    return points;
  });
}
