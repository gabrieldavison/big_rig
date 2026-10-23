/**
 * Adaptive Bézier reconstruction of deformed SVG path data.
 *
 * The reconstruction pipeline mirrors the plan's export contract:
 *
 *   normalized path-local commands
 *     → map to root viewBox space through the path CTM
 *     → deform with the shared {@link DeformationField}
 *     → adaptively subdivide in posed root space
 *     → inverse-map the emitted control points back to path-local space
 *
 * Curves are checked by transforming their control points individually and
 * comparing that candidate curve with the deformation of on-curve samples at
 * `t = 0.25, 0.5, 0.75`. A candidate is accepted when every check point is
 * within `curveTolerance` of the deformed source curve. Otherwise the source
 * curve is split at `t = 0.5` with de Casteljau and both halves are checked
 * recursively. At `maxSubdivisionDepth` the candidate is emitted anyway, so the
 * cap can reduce accuracy but can never produce malformed or hanging output.
 *
 * The output is always absolute `M/L/C/Q/Z`; arcs and smooth commands are
 * normalized by the task-02 parser before they reach this module. An identity
 * field is an explicit fast path that returns the source `d` byte-for-byte.
 */

import {
  applyToPoint,
  invert,
  type AffineMatrix,
} from '../geometry/affine.js';
import {
  evaluateCubic,
  evaluateQuadratic,
  splitCubic,
  splitQuadratic,
  type CubicBezier,
  type QuadraticBezier,
} from '../geometry/bezier.js';
import {
  transformPath,
  type SubPath,
} from '../geometry/pathData.js';
import {
  distance,
  lerp,
  type Vec2,
} from '../geometry/point.js';
import type { DeformationField } from '../session/field.js';
import type { PathElementRecord } from './document.js';

/** Default decimal places emitted by reconstruction. */
export const RECONSTRUCT_DEFAULT_PRECISION = 3;

/** Default curve error tolerance in root viewBox units. */
export const RECONSTRUCT_DEFAULT_CURVE_TOLERANCE = 0.01;

/** Default maximum de Casteljau split depth. */
export const RECONSTRUCT_DEFAULT_MAX_SUBDIVISION_DEPTH = 8;

/** Smallest source-space distance that still needs an explicit closing curve. */
const CLOSE_EPSILON = 1e-12;

/** Curve sample parameters required by the reconstruction contract. */
const CHECK_PARAMETERS = [0.25, 0.5, 0.75] as const;

/** Options for {@link reconstructSubPath} and {@link computeDeformedPathData}. */
export interface ReconstructOptions {
  /** Decimal places for emitted coordinates; default 3. */
  precision?: number;
  /** Maximum curve-to-candidate deviation in root viewBox units; default 0.01. */
  curveTolerance?: number;
  /** Maximum recursive de Casteljau depth; default 8 (accepted range 0–16). */
  maxSubdivisionDepth?: number;
}

interface ResolvedReconstructOptions {
  precision: number;
  curveTolerance: number;
  maxSubdivisionDepth: number;
}

type OutputCommand =
  | { type: 'M'; point: Vec2 }
  | { type: 'L'; point: Vec2 }
  | { type: 'C'; control1: Vec2; control2: Vec2; to: Vec2 }
  | { type: 'Q'; control: Vec2; to: Vec2 }
  | { type: 'Z' };

type OutputMapper = (point: Vec2) => Vec2;

function resolvePrecision(value: number | undefined): number {
  const precision = value ?? RECONSTRUCT_DEFAULT_PRECISION;
  if (!Number.isInteger(precision) || precision < 0 || precision > 12) {
    throw new RangeError('Reconstruction precision must be an integer between 0 and 12.');
  }
  return precision;
}

function resolveCurveTolerance(value: number | undefined): number {
  const tolerance = value ?? RECONSTRUCT_DEFAULT_CURVE_TOLERANCE;
  if (!Number.isFinite(tolerance) || tolerance <= 0) {
    throw new RangeError('Reconstruction curve tolerance must be a finite positive number.');
  }
  return tolerance;
}

function resolveMaxSubdivisionDepth(value: number | undefined): number {
  const depth = value ?? RECONSTRUCT_DEFAULT_MAX_SUBDIVISION_DEPTH;
  if (!Number.isInteger(depth) || depth < 0 || depth > 16) {
    throw new RangeError(
      'Reconstruction maxSubdivisionDepth must be an integer between 0 and 16.',
    );
  }
  return depth;
}

function resolveOptions(options: ReconstructOptions): ResolvedReconstructOptions {
  return {
    precision: resolvePrecision(options.precision),
    curveTolerance: resolveCurveTolerance(options.curveTolerance),
    maxSubdivisionDepth: resolveMaxSubdivisionDepth(options.maxSubdivisionDepth),
  };
}

/**
 * Powers of ten used by the coordinate formatter. Precision is validated to
 * 0–12 by {@link resolvePrecision}, so every scale is an exact integer below
 * 2^53.
 */
const COORDINATE_SCALES = [
  1,
  1e1,
  1e2,
  1e3,
  1e4,
  1e5,
  1e6,
  1e7,
  1e8,
  1e9,
  1e10,
  1e11,
  1e12,
] as const;

/**
 * Largest scaled magnitude handled by the integer fast path.
 *
 * At or below 1e15 the rounded integer has at most 16 decimal digits, and the
 * only 16-digit value admitted is 1e15 itself (whose trailing zeros drop).
 * The resulting decimal therefore has at most 15 significant digits, which is
 * short enough that its trimmed form is also the shortest round-tripping
 * rendering chosen by `String()`. Above this limit the decimal and binary
 * lattices are close enough for `String()` to pick a neighbouring
 * representation, so the reference path is used instead.
 */
const COORDINATE_FAST_LIMIT = 1e15;

/**
 * Reference coordinate formatting.
 *
 * `toFixed` rounds the exact binary value half away from zero, then `Number`
 * and `String` produce the shortest round-tripping decimal (including
 * exponential form for very small/large magnitudes and `"0"` for negative
 * zero). This is the parity oracle for the fast path below.
 */
function formatCoordinateReference(value: number, precision: number): string {
  const rounded = Number(value.toFixed(precision));
  if (!Number.isFinite(rounded)) {
    throw new RangeError(
      `Cannot serialize non-finite reconstructed coordinate ${String(value)}.`,
    );
  }
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

/**
 * Format one reconstructed coordinate without `toFixed`/`Number`/`String`
 * round-trips on the common path.
 *
 * The fast path scales by `10^precision`, rounds the magnitude half away from
 * zero in integer space, and prints the resulting decimal directly. It is only
 * entered when the scaled magnitude stays inside {@link COORDINATE_FAST_LIMIT}
 * and the scaled fraction is more than one floating-point rounding error away
 * from a `.5` tie. Ties, near-ties, large magnitudes, and results that `String`
 * would render exponentially all defer to {@link formatCoordinateReference},
 * so the emitted bytes are identical to the original implementation.
 */
export function formatCoordinate(value: number, precision: number): string {
  if (!Number.isFinite(value)) {
    throw new RangeError(
      `Cannot serialize non-finite reconstructed coordinate ${String(value)}.`,
    );
  }

  const scale = COORDINATE_SCALES[precision]!;
  const magnitude = Math.abs(value);
  const scaled = magnitude * scale;

  // Large magnitudes can lose integer precision, and a .5 tie (or a value
  // within multiplication error of one) needs `toFixed`'s exact tie rule.
  if (
    !(scaled < COORDINATE_FAST_LIMIT) ||
    Math.abs(scaled - Math.floor(scaled) - 0.5) <= scaled * Number.EPSILON
  ) {
    return formatCoordinateReference(value, precision);
  }

  const rounded = Math.floor(scaled + 0.5);
  if (rounded === 0) return '0';

  // `String()` switches to exponential form below 1e-6; defer those rare
  // high-precision cases rather than reproducing its exponent formatting.
  if (precision > 6 && rounded < COORDINATE_SCALES[precision - 6]!) {
    return formatCoordinateReference(value, precision);
  }

  let digits = String(rounded);
  if (precision === 0) {
    return value < 0 ? `-${digits}` : digits;
  }

  if (digits.length <= precision) {
    digits = `0.${'0'.repeat(precision - digits.length)}${digits}`;
  } else {
    const split = digits.length - precision;
    digits = `${digits.slice(0, split)}.${digits.slice(split)}`;
  }

  let end = digits.length;
  while (digits.charCodeAt(end - 1) === 48) end -= 1;
  if (digits.charCodeAt(end - 1) === 46) end -= 1;
  const rendered = digits.slice(0, end);
  return value < 0 ? `-${rendered}` : rendered;
}

function serializeCommands(
  commands: readonly OutputCommand[],
  precision: number,
): string {
  const parts: string[] = [];

  for (const command of commands) {
    switch (command.type) {
      case 'M':
        parts.push(
          'M',
          formatCoordinate(command.point.x, precision),
          formatCoordinate(command.point.y, precision),
        );
        break;
      case 'L':
        parts.push(
          'L',
          formatCoordinate(command.point.x, precision),
          formatCoordinate(command.point.y, precision),
        );
        break;
      case 'C':
        parts.push(
          'C',
          formatCoordinate(command.control1.x, precision),
          formatCoordinate(command.control1.y, precision),
          formatCoordinate(command.control2.x, precision),
          formatCoordinate(command.control2.y, precision),
          formatCoordinate(command.to.x, precision),
          formatCoordinate(command.to.y, precision),
        );
        break;
      case 'Q':
        parts.push(
          'Q',
          formatCoordinate(command.control.x, precision),
          formatCoordinate(command.control.y, precision),
          formatCoordinate(command.to.x, precision),
          formatCoordinate(command.to.y, precision),
        );
        break;
      case 'Z':
        parts.push('Z');
        break;
    }
  }

  return parts.join(' ');
}

function transformPoint(field: DeformationField, point: Vec2): Vec2 {
  const mapped = field.transformPoint(point.x, point.y);
  if (!Number.isFinite(mapped.x) || !Number.isFinite(mapped.y)) {
    throw new RangeError(
      `Deformation field produced a non-finite point (${String(mapped.x)}, ${String(mapped.y)}).`,
    );
  }
  return mapped;
}

function distanceToSegment(point: Vec2, start: Vec2, end: Vec2): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared === 0) return distance(point, start);

  const t = Math.max(
    0,
    Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared),
  );
  return distance(point, { x: start.x + dx * t, y: start.y + dy * t });
}

function lineToCubic(from: Vec2, to: Vec2): CubicBezier {
  return {
    p0: { ...from },
    p1: lerp(from, to, 1 / 3),
    p2: lerp(from, to, 2 / 3),
    p3: { ...to },
  };
}

function mapCubic(curve: CubicBezier, field: DeformationField): CubicBezier {
  return {
    p0: transformPoint(field, curve.p0),
    p1: transformPoint(field, curve.p1),
    p2: transformPoint(field, curve.p2),
    p3: transformPoint(field, curve.p3),
  };
}

function mapQuadratic(
  curve: QuadraticBezier,
  field: DeformationField,
): QuadraticBezier {
  return {
    p0: transformPoint(field, curve.p0),
    p1: transformPoint(field, curve.p1),
    p2: transformPoint(field, curve.p2),
  };
}

function cubicError(
  curve: CubicBezier,
  candidate: CubicBezier,
  field: DeformationField,
): number {
  let error = 0;

  for (const t of CHECK_PARAMETERS) {
    const expected = transformPoint(field, evaluateCubic(curve, t));
    const actual = evaluateCubic(candidate, t);
    error = Math.max(error, distance(expected, actual));
  }

  return error;
}

function quadraticError(
  curve: QuadraticBezier,
  candidate: QuadraticBezier,
  field: DeformationField,
): number {
  let error = 0;

  for (const t of CHECK_PARAMETERS) {
    const expected = transformPoint(field, evaluateQuadratic(curve, t));
    const actual = evaluateQuadratic(candidate, t);
    error = Math.max(error, distance(expected, actual));
  }

  return error;
}

function emitCubic(
  output: OutputCommand[],
  candidate: CubicBezier,
  mapOutput: OutputMapper,
): void {
  output.push({
    type: 'C',
    control1: mapOutput(candidate.p1),
    control2: mapOutput(candidate.p2),
    to: mapOutput(candidate.p3),
  });
}

function reconstructCubic(
  curve: CubicBezier,
  field: DeformationField,
  options: ResolvedReconstructOptions,
  depth: number,
  output: OutputCommand[],
  mapOutput: OutputMapper,
): void {
  const candidate = mapCubic(curve, field);

  if (
    cubicError(curve, candidate, field) <= options.curveTolerance ||
    depth >= options.maxSubdivisionDepth
  ) {
    emitCubic(output, candidate, mapOutput);
    return;
  }

  const [left, right] = splitCubic(curve, 0.5);
  reconstructCubic(left, field, options, depth + 1, output, mapOutput);
  reconstructCubic(right, field, options, depth + 1, output, mapOutput);
}

function reconstructQuadratic(
  curve: QuadraticBezier,
  field: DeformationField,
  options: ResolvedReconstructOptions,
  depth: number,
  output: OutputCommand[],
  mapOutput: OutputMapper,
): void {
  const candidate = mapQuadratic(curve, field);

  if (
    quadraticError(curve, candidate, field) <= options.curveTolerance ||
    depth >= options.maxSubdivisionDepth
  ) {
    output.push({
      type: 'Q',
      control: mapOutput(candidate.p1),
      to: mapOutput(candidate.p2),
    });
    return;
  }

  const [left, right] = splitQuadratic(curve, 0.5);
  reconstructQuadratic(left, field, options, depth + 1, output, mapOutput);
  reconstructQuadratic(right, field, options, depth + 1, output, mapOutput);
}

function reconstructLine(
  from: Vec2,
  to: Vec2,
  field: DeformationField,
  options: ResolvedReconstructOptions,
  depth: number,
  output: OutputCommand[],
  mapOutput: OutputMapper,
): void {
  const start = transformPoint(field, from);
  const end = transformPoint(field, to);
  const expectedMidpoint = transformPoint(field, lerp(from, to, 0.5));

  if (distanceToSegment(expectedMidpoint, start, end) <= options.curveTolerance) {
    output.push({ type: 'L', point: mapOutput(end) });
    return;
  }

  // A line that is bent by the field is reconstructed as a cubic so adaptive
  // subdivision can follow the deformation. Line-cubic controls at 1/3 and 2/3
  // reproduce the source line exactly for any affine field.
  const cubic = lineToCubic(from, to);
  if (depth >= options.maxSubdivisionDepth) {
    emitCubic(output, mapCubic(cubic, field), mapOutput);
    return;
  }

  reconstructCubic(cubic, field, options, depth, output, mapOutput);
}

function collectCommands(
  subpath: SubPath,
  field: DeformationField,
  options: ResolvedReconstructOptions,
  mapOutput: OutputMapper,
): OutputCommand[] {
  const commands: OutputCommand[] = [];
  let current = subpath.move.to;

  commands.push({
    type: 'M',
    point: mapOutput(transformPoint(field, current)),
  });

  for (const segment of subpath.segments) {
    switch (segment.type) {
      case 'L':
        reconstructLine(
          current,
          segment.to,
          field,
          options,
          0,
          commands,
          mapOutput,
        );
        break;
      case 'C':
        reconstructCubic(
          {
            p0: current,
            p1: segment.control1,
            p2: segment.control2,
            p3: segment.to,
          },
          field,
          options,
          0,
          commands,
          mapOutput,
        );
        break;
      case 'Q':
        reconstructQuadratic(
          { p0: current, p1: segment.control, p2: segment.to },
          field,
          options,
          0,
          commands,
          mapOutput,
        );
        break;
    }
    current = segment.to;
  }

  if (subpath.closed) {
    // Z is a straight closing line in the output's local space. Reconstruct
    // the source closing line too so a nonlinear field cannot shortcut it.
    if (distance(current, subpath.move.to) > CLOSE_EPSILON) {
      reconstructLine(
        current,
        subpath.move.to,
        field,
        options,
        0,
        commands,
        mapOutput,
      );
    }
    commands.push({ type: 'Z' });
  }

  return commands;
}

/**
 * Reconstruct one subpath in **root/rest** coordinates.
 *
 * `subpath` is assumed to already be in the deformation field's root viewBox
 * space; use {@link computeDeformedPathData} when the source is path-local.
 * The returned `d` is absolute `M/L/C/Q/Z` in the same root space. An identity
 * field still emits normalized geometry here because a bare subpath has no
 * original `d` string to preserve; document records use the exact fast path in
 * {@link computeDeformedPathData}.
 */
export function reconstructSubPath(
  subpath: SubPath,
  field: DeformationField,
  options: ReconstructOptions = {},
): string {
  const resolved = resolveOptions(options);
  const commands = collectCommands(subpath, field, resolved, (point) => point);
  return serializeCommands(commands, resolved.precision);
}

/**
 * Compute deformed, export-quality path data for one path record.
 *
 * Returns `record.originalPathData` unchanged when the field is the identity.
 * Otherwise the path is mapped from local to root space with `record.ctm`,
 * reconstructed adaptively in posed root space, then inverse-mapped into local
 * space so the element's original transform and styles remain valid. The
 * identity fast path is byte-exact, which keeps reset/no-op output exact.
 *
 * Throws `RangeError` for invalid options, a singular CTM, or a non-finite
 * produced coordinate. The maximum subdivision depth is a hard cap: curved
 * geometry is emitted at the cap rather than looping or returning invalid data.
 */
export function computeDeformedPathData(
  record: PathElementRecord,
  field: DeformationField,
  options: ReconstructOptions = {},
): string {
  // Identity is the exact fast path: never rewrite source geometry.
  if (field.isIdentity) return record.originalPathData;
  if (record.path.subpaths.length === 0) return record.originalPathData;

  const resolved = resolveOptions(options);
  const inverseCtm: AffineMatrix = invert(record.ctm);
  const rootPath = transformPath(record.path, record.ctm);
  const mapOutput: OutputMapper = (point) => applyToPoint(inverseCtm, point);
  const commands: OutputCommand[] = [];

  for (const subpath of rootPath.subpaths) {
    commands.push(...collectCommands(subpath, field, resolved, mapOutput));
  }

  return serializeCommands(commands, resolved.precision);
}
