/**
 * SVG-compatible 2D affine transforms.
 *
 * Matrix layout matches SVGMatrix / DOMMatrix:
 *
 *   | a c e |
 *   | b d f |
 *   | 0 0 1 |
 *
 * Points are column vectors, so `applyToPoint(m, p)` computes
 * `x' = a*x + c*y + e`, `y' = b*x + d*y + f`.
 */

import type { Vec2 } from './point.js';

export interface AffineMatrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

/** The identity transform. */
export const identity: AffineMatrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/**
 * Compose two transforms as `first * second`.
 *
 * The returned transform applies `second` to a point first, then `first`.
 * This is ordinary column-vector matrix multiplication.
 */
export function multiply(first: AffineMatrix, second: AffineMatrix): AffineMatrix {
  return {
    a: first.a * second.a + first.c * second.b,
    b: first.b * second.a + first.d * second.b,
    c: first.a * second.c + first.c * second.d,
    d: first.b * second.c + first.d * second.d,
    e: first.a * second.e + first.c * second.f + first.e,
    f: first.b * second.e + first.d * second.f + first.f,
  };
}

export function determinant(m: AffineMatrix): number {
  return m.a * m.d - m.b * m.c;
}

export function invert(m: AffineMatrix): AffineMatrix {
  const det = determinant(m);

  if (det === 0 || !Number.isFinite(det)) {
    throw new Error('Cannot invert a singular affine matrix.');
  }

  return {
    a: m.d / det,
    b: -m.b / det,
    c: -m.c / det,
    d: m.a / det,
    e: (m.c * m.f - m.d * m.e) / det,
    f: (m.b * m.e - m.a * m.f) / det,
  };
}

export function applyToPoint(m: AffineMatrix, point: Vec2): Vec2 {
  return {
    x: m.a * point.x + m.c * point.y + m.e,
    y: m.b * point.x + m.d * point.y + m.f,
  };
}

/** Apply the linear part only (translation is ignored). */
export function applyToVector(m: AffineMatrix, vector: Vec2): Vec2 {
  return {
    x: m.a * vector.x + m.c * vector.y,
    y: m.b * vector.x + m.d * vector.y,
  };
}

const NUMBER_PATTERN = /[+-]?(?:(?:\d+\.\d*)|(?:\.\d+)|(?:\d+))(?:[eE][+-]?\d+)?/g;
const TRANSFORM_PATTERN = /([a-zA-Z]+)\s*\(([^()]*)\)/g;
const SEPARATOR_PATTERN = /^[\s,]*$/;

function isSeparator(text: string): boolean {
  return SEPARATOR_PATTERN.test(text);
}

function parseNumbers(text: string, functionName: string): number[] {
  const numbers: number[] = [];
  const pattern = new RegExp(NUMBER_PATTERN.source, 'g');
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (!isSeparator(text.slice(lastIndex, match.index))) {
      throw new SyntaxError(`Invalid number list in ${functionName}().`);
    }
    numbers.push(Number(match[0]));
    lastIndex = pattern.lastIndex;
  }

  if (!isSeparator(text.slice(lastIndex))) {
    throw new SyntaxError(`Invalid number list in ${functionName}().`);
  }

  return numbers;
}

function translation(tx: number, ty: number): AffineMatrix {
  return { a: 1, b: 0, c: 0, d: 1, e: tx, f: ty };
}

function rotation(radians: number): AffineMatrix {
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 };
}

function parseTransformFunction(name: string, args: number[]): AffineMatrix {
  switch (name) {
    case 'matrix': {
      if (args.length !== 6) {
        throw new SyntaxError('matrix() expects 6 numbers.');
      }
      const [a, b, c, d, e, f] = args as [number, number, number, number, number, number];
      return { a, b, c, d, e, f };
    }
    case 'translate': {
      if (args.length !== 1 && args.length !== 2) {
        throw new SyntaxError('translate() expects 1 or 2 numbers.');
      }
      return translation(args[0] as number, args[1] ?? 0);
    }
    case 'scale': {
      if (args.length !== 1 && args.length !== 2) {
        throw new SyntaxError('scale() expects 1 or 2 numbers.');
      }
      const sx = args[0] as number;
      return { a: sx, b: 0, c: 0, d: args[1] ?? sx, e: 0, f: 0 };
    }
    case 'rotate': {
      if (args.length !== 1 && args.length !== 3) {
        throw new SyntaxError('rotate() expects 1 or 3 numbers.');
      }
      const radians = ((args[0] as number) * Math.PI) / 180;
      const rotationMatrix = rotation(radians);

      if (args.length === 1) {
        return rotationMatrix;
      }

      const cx = args[1] as number;
      const cy = args[2] as number;
      return multiply(
        multiply(translation(cx, cy), rotationMatrix),
        translation(-cx, -cy),
      );
    }
    case 'skewX': {
      if (args.length !== 1) {
        throw new SyntaxError('skewX() expects 1 number.');
      }
      return {
        a: 1,
        b: 0,
        c: Math.tan(((args[0] as number) * Math.PI) / 180),
        d: 1,
        e: 0,
        f: 0,
      };
    }
    case 'skewY': {
      if (args.length !== 1) {
        throw new SyntaxError('skewY() expects 1 number.');
      }
      return {
        a: 1,
        b: Math.tan(((args[0] as number) * Math.PI) / 180),
        c: 0,
        d: 1,
        e: 0,
        f: 0,
      };
    }
    default:
      throw new SyntaxError(`Unsupported SVG transform function "${name}".`);
  }
}

/**
 * Parse an SVG `transform` attribute value.
 *
 * Composition convention (verified empirically against Chromium 156
 * `SVGElement.getCTM()` on 2026-10-20): transform functions are multiplied in
 * source order from left to right, so the *rightmost* function is applied to a
 * point first. For example `translate(10 20) scale(2)` is `T * S` and maps
 * `(1, 1)` to `(12, 22)`; reversing the list maps it to `(22, 42)`.
 * `rotate(angle cx cy)` is `T(cx,cy) * R(angle) * T(-cx,-cy)`.
 */
export function parseTransformList(text: string): AffineMatrix {
  let result: AffineMatrix = { ...identity };
  let lastIndex = 0;
  const pattern = new RegExp(TRANSFORM_PATTERN.source, 'g');
  let match: RegExpExecArray | null;
  let foundFunction = false;

  while ((match = pattern.exec(text)) !== null) {
    if (!isSeparator(text.slice(lastIndex, match.index))) {
      throw new SyntaxError(`Invalid SVG transform list near "${match[0]}".`);
    }

    const name = match[1] as string;
    const args = parseNumbers(match[2] as string, name);
    result = multiply(result, parseTransformFunction(name, args));
    lastIndex = pattern.lastIndex;
    foundFunction = true;
  }

  if (!isSeparator(text.slice(lastIndex))) {
    throw new SyntaxError('Invalid SVG transform list.');
  }

  if (!foundFunction && text.trim() !== '') {
    throw new SyntaxError('Invalid SVG transform list.');
  }

  return result;
}
