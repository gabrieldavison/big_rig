/**
 * Quadratic and cubic Bézier helpers, plus SVG elliptical-arc conversion.
 *
 * The curve types always use absolute coordinates in SVG user space.
 */

import {
  add,
  distance,
  dot,
  lerp,
  scale,
  subtract,
  type Vec2,
} from './point.js';

export interface CubicBezier {
  p0: Vec2;
  p1: Vec2;
  p2: Vec2;
  p3: Vec2;
}

export interface QuadraticBezier {
  p0: Vec2;
  p1: Vec2;
  p2: Vec2;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function evaluateCubic(curve: CubicBezier, t: number): Vec2 {
  const mt = 1 - t;
  const a = mt * mt * mt;
  const b = 3 * mt * mt * t;
  const c = 3 * mt * t * t;
  const d = t * t * t;

  return {
    x: curve.p0.x * a + curve.p1.x * b + curve.p2.x * c + curve.p3.x * d,
    y: curve.p0.y * a + curve.p1.y * b + curve.p2.y * c + curve.p3.y * d,
  };
}

export function evaluateQuadratic(curve: QuadraticBezier, t: number): Vec2 {
  const mt = 1 - t;
  const a = mt * mt;
  const b = 2 * mt * t;
  const c = t * t;

  return {
    x: curve.p0.x * a + curve.p1.x * b + curve.p2.x * c,
    y: curve.p0.y * a + curve.p1.y * b + curve.p2.y * c,
  };
}

export function derivativeCubic(curve: CubicBezier, t: number): Vec2 {
  const mt = 1 - t;
  return {
    x:
      3 *
      (mt * mt * (curve.p1.x - curve.p0.x) +
        2 * mt * t * (curve.p2.x - curve.p1.x) +
        t * t * (curve.p3.x - curve.p2.x)),
    y:
      3 *
      (mt * mt * (curve.p1.y - curve.p0.y) +
        2 * mt * t * (curve.p2.y - curve.p1.y) +
        t * t * (curve.p3.y - curve.p2.y)),
  };
}

export function derivativeQuadratic(curve: QuadraticBezier, t: number): Vec2 {
  const mt = 1 - t;
  return {
    x: 2 * (mt * (curve.p1.x - curve.p0.x) + t * (curve.p2.x - curve.p1.x)),
    y: 2 * (mt * (curve.p1.y - curve.p0.y) + t * (curve.p2.y - curve.p1.y)),
  };
}

/** Split a cubic at `t` using de Casteljau's algorithm. */
export function splitCubic(curve: CubicBezier, t: number): [CubicBezier, CubicBezier] {
  const p01 = lerp(curve.p0, curve.p1, t);
  const p12 = lerp(curve.p1, curve.p2, t);
  const p23 = lerp(curve.p2, curve.p3, t);
  const p012 = lerp(p01, p12, t);
  const p123 = lerp(p12, p23, t);
  const p0123 = lerp(p012, p123, t);

  return [
    { p0: { ...curve.p0 }, p1: p01, p2: p012, p3: p0123 },
    { p0: p0123, p1: p123, p2: p23, p3: { ...curve.p3 } },
  ];
}

/** Split a quadratic at `t` using de Casteljau's algorithm. */
export function splitQuadratic(
  curve: QuadraticBezier,
  t: number,
): [QuadraticBezier, QuadraticBezier] {
  const p01 = lerp(curve.p0, curve.p1, t);
  const p12 = lerp(curve.p1, curve.p2, t);
  const p012 = lerp(p01, p12, t);

  return [
    { p0: { ...curve.p0 }, p1: p01, p2: p012 },
    { p0: p012, p1: p12, p2: { ...curve.p2 } },
  ];
}

function includePoint(bounds: Bounds, point: Vec2): void {
  if (point.x < bounds.minX) bounds.minX = point.x;
  if (point.y < bounds.minY) bounds.minY = point.y;
  if (point.x > bounds.maxX) bounds.maxX = point.x;
  if (point.y > bounds.maxY) bounds.maxY = point.y;
}

function quadraticRoots(a: number, b: number, c: number): number[] {
  const epsilon = 1e-12;

  if (Math.abs(a) <= epsilon) {
    if (Math.abs(b) <= epsilon) {
      return [];
    }
    return [-c / b];
  }

  const discriminant = b * b - 4 * a * c;

  if (discriminant < 0) {
    return [];
  }

  if (discriminant === 0) {
    return [-b / (2 * a)];
  }

  const root = Math.sqrt(discriminant);
  return [(-b - root) / (2 * a), (-b + root) / (2 * a)];
}

function cubicExtremaParameters(p0: number, p1: number, p2: number, p3: number): number[] {
  // Roots of the derivative of the cubic, expanded as a quadratic in t.
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 2 * (p0 - 2 * p1 + p2);
  const c = p1 - p0;

  return quadraticRoots(a, b, c).filter((t) => t > 0 && t < 1);
}

function quadraticExtremaParameter(p0: number, p1: number, p2: number): number[] {
  const denominator = p0 - 2 * p1 + p2;

  if (Math.abs(denominator) <= 1e-12) {
    return [];
  }

  const t = (p0 - p1) / denominator;
  return t > 0 && t < 1 ? [t] : [];
}

export function cubicBoundingBox(curve: CubicBezier): Bounds {
  const bounds: Bounds = {
    minX: curve.p0.x,
    minY: curve.p0.y,
    maxX: curve.p0.x,
    maxY: curve.p0.y,
  };
  includePoint(bounds, curve.p3);

  const xParameters = cubicExtremaParameters(
    curve.p0.x,
    curve.p1.x,
    curve.p2.x,
    curve.p3.x,
  );
  const yParameters = cubicExtremaParameters(
    curve.p0.y,
    curve.p1.y,
    curve.p2.y,
    curve.p3.y,
  );

  for (const t of xParameters) {
    includePoint(bounds, evaluateCubic(curve, t));
  }
  for (const t of yParameters) {
    includePoint(bounds, evaluateCubic(curve, t));
  }

  return bounds;
}

export function quadraticBoundingBox(curve: QuadraticBezier): Bounds {
  const bounds: Bounds = {
    minX: curve.p0.x,
    minY: curve.p0.y,
    maxX: curve.p0.x,
    maxY: curve.p0.y,
  };
  includePoint(bounds, curve.p2);

  const xParameters = quadraticExtremaParameter(curve.p0.x, curve.p1.x, curve.p2.x);
  const yParameters = quadraticExtremaParameter(curve.p0.y, curve.p1.y, curve.p2.y);

  for (const t of xParameters) {
    includePoint(bounds, evaluateQuadratic(curve, t));
  }
  for (const t of yParameters) {
    includePoint(bounds, evaluateQuadratic(curve, t));
  }

  return bounds;
}

function distanceToSegment(point: Vec2, start: Vec2, end: Vec2): number {
  const segment = subtract(end, start);
  const lengthSquared = dot(segment, segment);

  if (lengthSquared === 0) {
    return distance(point, start);
  }

  const t = Math.max(0, Math.min(1, dot(subtract(point, start), segment) / lengthSquared));
  return distance(point, add(start, scale(segment, t)));
}

/**
 * Conservative flatness estimate: the largest distance from either interior
 * control point to the chord segment. Distance to a convex set is convex, so the
 * whole curve is within this distance of the chord.
 */
export function cubicFlatness(curve: CubicBezier): number {
  return Math.max(
    distanceToSegment(curve.p1, curve.p0, curve.p3),
    distanceToSegment(curve.p2, curve.p0, curve.p3),
  );
}

/** Conservative flatness estimate for a quadratic curve. */
export function quadraticFlatness(curve: QuadraticBezier): number {
  return distanceToSegment(curve.p1, curve.p0, curve.p2);
}

function vectorAngle(u: Vec2, v: Vec2): number {
  return Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y);
}

/**
 * Convert an SVG elliptical arc to one or more cubic Bézier segments.
 *
 * Follows the SVG implementation notes
 * (https://www.w3.org/TR/SVG/implnote.html#ArcImplementationNotes). The arc is
 * split into pieces of at most 90 degrees. Degenerate arcs with zero radii or
 * coincident endpoints are handled without producing NaN; a zero-radius arc
 * becomes a single straight-line cubic.
 */
export function arcToCubic(
  start: Vec2,
  end: Vec2,
  radiusX: number,
  radiusY: number,
  xAxisRotationDegrees: number,
  largeArc: boolean,
  sweep: boolean,
): CubicBezier[] {
  if (start.x === end.x && start.y === end.y) {
    return [];
  }

  let rx = Math.abs(radiusX);
  let ry = Math.abs(radiusY);

  if (rx === 0 || ry === 0) {
    return [
      {
        p0: { ...start },
        p1: lerp(start, end, 1 / 3),
        p2: lerp(start, end, 2 / 3),
        p3: { ...end },
      },
    ];
  }

  const phi = ((xAxisRotationDegrees % 360) * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx = (start.x - end.x) / 2;
  const dy = (start.y - end.y) / 2;
  const x1Prime = cosPhi * dx + sinPhi * dy;
  const y1Prime = -sinPhi * dx + cosPhi * dy;

  const radiusScale =
    (x1Prime * x1Prime) / (rx * rx) + (y1Prime * y1Prime) / (ry * ry);

  if (radiusScale > 1) {
    const scaleFactor = Math.sqrt(radiusScale);
    rx *= scaleFactor;
    ry *= scaleFactor;
  }

  const rxSquared = rx * rx;
  const rySquared = ry * ry;
  const numerator =
    rxSquared * rySquared - rxSquared * y1Prime * y1Prime - rySquared * x1Prime * x1Prime;
  const denominator = rxSquared * y1Prime * y1Prime + rySquared * x1Prime * x1Prime;
  const sign = largeArc === sweep ? -1 : 1;
  const coefficient =
    denominator === 0
      ? 0
      : sign * Math.sqrt(Math.max(0, numerator / denominator));
  const cxPrime = (coefficient * rx * y1Prime) / ry;
  const cyPrime = (-coefficient * ry * x1Prime) / rx;
  const centerX = cosPhi * cxPrime - sinPhi * cyPrime + (start.x + end.x) / 2;
  const centerY = sinPhi * cxPrime + cosPhi * cyPrime + (start.y + end.y) / 2;

  const startVector = {
    x: (x1Prime - cxPrime) / rx,
    y: (y1Prime - cyPrime) / ry,
  };
  const endVector = {
    x: (-x1Prime - cxPrime) / rx,
    y: (-y1Prime - cyPrime) / ry,
  };
  const startAngle = vectorAngle({ x: 1, y: 0 }, startVector);
  let deltaAngle = vectorAngle(startVector, endVector);

  if (!sweep && deltaAngle > 0) {
    deltaAngle -= 2 * Math.PI;
  } else if (sweep && deltaAngle < 0) {
    deltaAngle += 2 * Math.PI;
  }

  const segmentCount = Math.max(1, Math.ceil(Math.abs(deltaAngle) / (Math.PI / 2)));
  const segmentAngle = deltaAngle / segmentCount;
  const curves: CubicBezier[] = [];
  let previousPoint = { ...start };

  const ellipsePoint = (angle: number): Vec2 => {
    const x = rx * Math.cos(angle);
    const y = ry * Math.sin(angle);
    return {
      x: centerX + cosPhi * x - sinPhi * y,
      y: centerY + sinPhi * x + cosPhi * y,
    };
  };

  for (let i = 0; i < segmentCount; i += 1) {
    const angle1 = startAngle + i * segmentAngle;
    const angle2 = angle1 + segmentAngle;
    const alpha = (4 / 3) * Math.tan((angle2 - angle1) / 4);
    const cos1 = Math.cos(angle1);
    const sin1 = Math.sin(angle1);
    const cos2 = Math.cos(angle2);
    const sin2 = Math.sin(angle2);

    const control1 = {
      x: centerX + cosPhi * rx * (cos1 - alpha * sin1) - sinPhi * ry * (sin1 + alpha * cos1),
      y: centerY + sinPhi * rx * (cos1 - alpha * sin1) + cosPhi * ry * (sin1 + alpha * cos1),
    };
    const control2 = {
      x: centerX + cosPhi * rx * (cos2 + alpha * sin2) - sinPhi * ry * (sin2 - alpha * cos2),
      y: centerY + sinPhi * rx * (cos2 + alpha * sin2) + cosPhi * ry * (sin2 - alpha * cos2),
    };
    const endpoint = i === segmentCount - 1 ? { ...end } : ellipsePoint(angle2);

    curves.push({
      p0: previousPoint,
      p1: control1,
      p2: control2,
      p3: endpoint,
    });
    previousPoint = endpoint;
  }

  return curves;
}
