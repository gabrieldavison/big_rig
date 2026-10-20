/**
 * SVG path-data parsing, normalization, serialization, and affine mapping.
 *
 * `svg-pathdata` is used only for tokenizing the `d` grammar and resolving
 * implicit/repeated commands. Its command objects never leave this module: the
 * public model below is independent and always absolute.
 */

import { SVGPathData } from 'svg-pathdata';

import { applyToPoint, type AffineMatrix } from './affine.js';
import {
  arcToCubic,
  cubicBoundingBox,
  quadraticBoundingBox,
  type Bounds,
  type CubicBezier,
  type QuadraticBezier,
} from './bezier.js';
import type { Vec2 } from './point.js';

export type CommandType = 'M' | 'L' | 'C' | 'Q' | 'Z';

export interface MoveSegment {
  type: 'M';
  to: Vec2;
}

export interface LineSegment {
  type: 'L';
  to: Vec2;
}

export interface CubicSegment {
  type: 'C';
  control1: Vec2;
  control2: Vec2;
  to: Vec2;
}

export interface QuadraticSegment {
  type: 'Q';
  control: Vec2;
  to: Vec2;
}

export interface CloseSegment {
  type: 'Z';
}

export type DrawingSegment = LineSegment | CubicSegment | QuadraticSegment;
export type PathSegment = MoveSegment | DrawingSegment | CloseSegment;

export interface SubPath {
  /** The initial absolute moveto command. */
  move: MoveSegment;
  /** Absolute L/C/Q commands in source order; M and Z are not included. */
  segments: DrawingSegment[];
  /** True when the subpath ends with Z. */
  closed: boolean;
}

export interface NormalizedPath {
  subpaths: SubPath[];
  /** The exact source `d` string supplied to `parsePathData`. */
  original: string;
}

function copyPoint(point: Vec2): Vec2 {
  return { x: point.x, y: point.y };
}

function addPoint(point: Vec2, offset: Vec2): Vec2 {
  return { x: point.x + offset.x, y: point.y + offset.y };
}

/**
 * Parse an SVG `d` string into absolute M/L/C/Q/Z subpaths.
 *
 * H/V become L, S/T are expanded using the SVG reflection rules, and arcs are
 * split into cubics of at most 90 degrees. Subpath boundaries and Z state are
 * preserved, including a drawing command that follows Z (it starts a new
 * subpath at the previous subpath's initial point, as SVG requires).
 */
export function parsePathData(d: string): NormalizedPath {
  const commands = SVGPathData.parse(d);
  const subpaths: SubPath[] = [];

  let currentSubpath: SubPath | null = null;
  let current: Vec2 = { x: 0, y: 0 };
  let subpathStart: Vec2 = { x: 0, y: 0 };
  let lastType: CommandType | null = null;
  let lastCubicControl: Vec2 | null = null;
  let lastQuadraticControl: Vec2 | null = null;

  const finishSubpath = (): void => {
    if (currentSubpath !== null) {
      subpaths.push(currentSubpath);
      currentSubpath = null;
    }
  };

  const ensureSubpath = (): SubPath => {
    if (currentSubpath === null) {
      currentSubpath = {
        move: { type: 'M', to: copyPoint(subpathStart) },
        segments: [],
        closed: false,
      };
      current = copyPoint(subpathStart);
    }
    return currentSubpath;
  };

  for (const command of commands) {
    switch (command.type) {
      case SVGPathData.MOVE_TO: {
        finishSubpath();
        const target = command.relative ? addPoint(current, command) : { x: command.x, y: command.y };
        current = target;
        subpathStart = copyPoint(target);
        currentSubpath = {
          move: { type: 'M', to: copyPoint(target) },
          segments: [],
          closed: false,
        };
        lastType = 'M';
        lastCubicControl = null;
        lastQuadraticControl = null;
        break;
      }
      case SVGPathData.LINE_TO: {
        const subpath = ensureSubpath();
        const target = command.relative ? addPoint(current, command) : { x: command.x, y: command.y };
        subpath.segments.push({ type: 'L', to: target });
        current = target;
        lastType = 'L';
        lastCubicControl = null;
        lastQuadraticControl = null;
        break;
      }
      case SVGPathData.HORIZ_LINE_TO: {
        const subpath = ensureSubpath();
        const target = {
          x: command.relative ? current.x + command.x : command.x,
          y: current.y,
        };
        subpath.segments.push({ type: 'L', to: target });
        current = target;
        lastType = 'L';
        lastCubicControl = null;
        lastQuadraticControl = null;
        break;
      }
      case SVGPathData.VERT_LINE_TO: {
        const subpath = ensureSubpath();
        const target = {
          x: current.x,
          y: command.relative ? current.y + command.y : command.y,
        };
        subpath.segments.push({ type: 'L', to: target });
        current = target;
        lastType = 'L';
        lastCubicControl = null;
        lastQuadraticControl = null;
        break;
      }
      case SVGPathData.CURVE_TO: {
        const subpath = ensureSubpath();
        const control1 = command.relative
          ? addPoint(current, { x: command.x1, y: command.y1 })
          : { x: command.x1, y: command.y1 };
        const control2 = command.relative
          ? addPoint(current, { x: command.x2, y: command.y2 })
          : { x: command.x2, y: command.y2 };
        const target = command.relative
          ? addPoint(current, { x: command.x, y: command.y })
          : { x: command.x, y: command.y };
        subpath.segments.push({
          type: 'C',
          control1,
          control2,
          to: target,
        });
        current = target;
        lastType = 'C';
        lastCubicControl = copyPoint(control2);
        lastQuadraticControl = null;
        break;
      }
      case SVGPathData.SMOOTH_CURVE_TO: {
        const subpath = ensureSubpath();
        const control1 =
          lastType === 'C' && lastCubicControl !== null
            ? {
                x: 2 * current.x - lastCubicControl.x,
                y: 2 * current.y - lastCubicControl.y,
              }
            : copyPoint(current);
        const control2 = command.relative
          ? addPoint(current, { x: command.x2, y: command.y2 })
          : { x: command.x2, y: command.y2 };
        const target = command.relative
          ? addPoint(current, { x: command.x, y: command.y })
          : { x: command.x, y: command.y };
        subpath.segments.push({
          type: 'C',
          control1,
          control2,
          to: target,
        });
        current = target;
        lastType = 'C';
        lastCubicControl = copyPoint(control2);
        lastQuadraticControl = null;
        break;
      }
      case SVGPathData.QUAD_TO: {
        const subpath = ensureSubpath();
        const control = command.relative
          ? addPoint(current, { x: command.x1, y: command.y1 })
          : { x: command.x1, y: command.y1 };
        const target = command.relative
          ? addPoint(current, { x: command.x, y: command.y })
          : { x: command.x, y: command.y };
        subpath.segments.push({ type: 'Q', control, to: target });
        current = target;
        lastType = 'Q';
        lastCubicControl = null;
        lastQuadraticControl = copyPoint(control);
        break;
      }
      case SVGPathData.SMOOTH_QUAD_TO: {
        const subpath = ensureSubpath();
        const control =
          lastType === 'Q' && lastQuadraticControl !== null
            ? {
                x: 2 * current.x - lastQuadraticControl.x,
                y: 2 * current.y - lastQuadraticControl.y,
              }
            : copyPoint(current);
        const target = command.relative
          ? addPoint(current, { x: command.x, y: command.y })
          : { x: command.x, y: command.y };
        subpath.segments.push({ type: 'Q', control, to: target });
        current = target;
        lastType = 'Q';
        lastCubicControl = null;
        lastQuadraticControl = copyPoint(control);
        break;
      }
      case SVGPathData.ARC: {
        const subpath = ensureSubpath();
        const target = command.relative
          ? addPoint(current, { x: command.x, y: command.y })
          : { x: command.x, y: command.y };
        const curves = arcToCubic(
          current,
          target,
          command.rX,
          command.rY,
          command.xRot,
          command.lArcFlag === 1,
          command.sweepFlag === 1,
        );

        for (const curve of curves) {
          subpath.segments.push({
            type: 'C',
            control1: curve.p1,
            control2: curve.p2,
            to: curve.p3,
          });
        }

        current = target;
        const lastCurve = curves[curves.length - 1];
        if (lastCurve !== undefined) {
          lastType = 'C';
          lastCubicControl = copyPoint(lastCurve.p2);
          lastQuadraticControl = null;
        }
        break;
      }
      case SVGPathData.CLOSE_PATH: {
        if (currentSubpath !== null) {
          currentSubpath.closed = true;
          finishSubpath();
        }
        current = copyPoint(subpathStart);
        lastType = 'Z';
        lastCubicControl = null;
        lastQuadraticControl = null;
        break;
      }
      default: {
        const exhaustiveCheck: never = command;
        throw new Error(`Unsupported SVG path command: ${String(exhaustiveCheck)}`);
      }
    }
  }

  finishSubpath();

  return { subpaths, original: d };
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) {
    throw new Error(`Cannot serialize non-finite path coordinate ${String(value)}.`);
  }
  return Object.is(value, -0) ? '0' : String(value);
}

/** Serialize the normalized model as compact absolute M/L/C/Q/Z path data. */
export function serializePathData(path: NormalizedPath): string {
  const parts: string[] = [];

  for (const subpath of path.subpaths) {
    parts.push('M', formatNumber(subpath.move.to.x), formatNumber(subpath.move.to.y));

    for (const segment of subpath.segments) {
      switch (segment.type) {
        case 'L':
          parts.push('L', formatNumber(segment.to.x), formatNumber(segment.to.y));
          break;
        case 'C':
          parts.push(
            'C',
            formatNumber(segment.control1.x),
            formatNumber(segment.control1.y),
            formatNumber(segment.control2.x),
            formatNumber(segment.control2.y),
            formatNumber(segment.to.x),
            formatNumber(segment.to.y),
          );
          break;
        case 'Q':
          parts.push(
            'Q',
            formatNumber(segment.control.x),
            formatNumber(segment.control.y),
            formatNumber(segment.to.x),
            formatNumber(segment.to.y),
          );
          break;
      }
    }

    if (subpath.closed) {
      parts.push('Z');
    }
  }

  return parts.join(' ');
}

function unionBounds(target: Bounds, source: Bounds): void {
  if (source.minX < target.minX) target.minX = source.minX;
  if (source.minY < target.minY) target.minY = source.minY;
  if (source.maxX > target.maxX) target.maxX = source.maxX;
  if (source.maxY > target.maxY) target.maxY = source.maxY;
}

/**
 * Exact axis-aligned bounds of the normalized path.
 *
 * Curves use their derivative extrema rather than control-point bounds. An
 * empty path returns the zero rectangle at the origin.
 */
export function pathBoundingBox(path: NormalizedPath): Bounds {
  let result: Bounds | null = null;

  const includePoint = (point: Vec2): void => {
    if (result === null) {
      result = { minX: point.x, minY: point.y, maxX: point.x, maxY: point.y };
      return;
    }
    if (point.x < result.minX) result.minX = point.x;
    if (point.y < result.minY) result.minY = point.y;
    if (point.x > result.maxX) result.maxX = point.x;
    if (point.y > result.maxY) result.maxY = point.y;
  };

  for (const subpath of path.subpaths) {
    includePoint(subpath.move.to);
    let current = subpath.move.to;

    for (const segment of subpath.segments) {
      switch (segment.type) {
        case 'L':
          includePoint(segment.to);
          break;
        case 'C': {
          const curve: CubicBezier = {
            p0: current,
            p1: segment.control1,
            p2: segment.control2,
            p3: segment.to,
          };
          const bounds = cubicBoundingBox(curve);
          if (result === null) {
            result = { ...bounds };
          } else {
            unionBounds(result, bounds);
          }
          break;
        }
        case 'Q': {
          const curve: QuadraticBezier = {
            p0: current,
            p1: segment.control,
            p2: segment.to,
          };
          const bounds = quadraticBoundingBox(curve);
          if (result === null) {
            result = { ...bounds };
          } else {
            unionBounds(result, bounds);
          }
          break;
        }
      }
      current = segment.to;
    }
  }

  return result ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 };
}

function transformSegment(segment: DrawingSegment, matrix: AffineMatrix): DrawingSegment {
  switch (segment.type) {
    case 'L':
      return { type: 'L', to: applyToPoint(matrix, segment.to) };
    case 'C':
      return {
        type: 'C',
        control1: applyToPoint(matrix, segment.control1),
        control2: applyToPoint(matrix, segment.control2),
        to: applyToPoint(matrix, segment.to),
      };
    case 'Q':
      return {
        type: 'Q',
        control: applyToPoint(matrix, segment.control),
        to: applyToPoint(matrix, segment.to),
      };
  }
}

/**
 * Apply a transform to every point of a normalized path.
 *
 * `original` is retained as source provenance; use `serializePathData` on the
 * returned path for the transformed `d` string.
 */
export function transformPath(path: NormalizedPath, matrix: AffineMatrix): NormalizedPath {
  return {
    original: path.original,
    subpaths: path.subpaths.map((subpath) => ({
      move: { type: 'M', to: applyToPoint(matrix, subpath.move.to) },
      segments: subpath.segments.map((segment) => transformSegment(segment, matrix)),
      closed: subpath.closed,
    })),
  };
}
