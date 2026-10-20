/**
 * Two-dimensional points and vectors.
 *
 * Coordinates use the source-SVG user space convention: `y` grows downwards.
 * The helpers are pure and allocation-based; no caller-owned point is mutated.
 */

export interface Vec2 {
  x: number;
  y: number;
}

export function add(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function subtract(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function scale(v: Vec2, scalar: number): Vec2 {
  return { x: v.x * scalar, y: v.y * scalar };
}

export function dot(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.y * b.y;
}

/** Two-dimensional cross product (the signed z component). */
export function cross(a: Vec2, b: Vec2): number {
  return a.x * b.y - a.y * b.x;
}

export function length(v: Vec2): number {
  return Math.hypot(v.x, v.y);
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function lerp(a: Vec2, b: Vec2, t: number): Vec2 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  };
}

/**
 * Rotate `v` by `radians` around `center` (origin by default).
 * Positive angles rotate from +x towards +y in this y-down coordinate space.
 */
export function rotate(v: Vec2, radians: number, center: Vec2 = { x: 0, y: 0 }): Vec2 {
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const dx = v.x - center.x;
  const dy = v.y - center.y;

  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

export function approximatelyEqual(a: Vec2, b: Vec2, epsilon = 1e-9): boolean {
  return Math.abs(a.x - b.x) <= epsilon && Math.abs(a.y - b.y) <= epsilon;
}
