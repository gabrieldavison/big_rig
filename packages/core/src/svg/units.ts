/**
 * SVG length, viewBox, and preserveAspectRatio helpers.
 *
 * All numbers are in SVG user units. CSS absolute units are converted using the
 * CSS px reference (96 px per inch). Relative/font units cannot be resolved
 * headlessly without a viewport and are reported as `null`, allowing callers to
 * preserve the document and apply a documented fallback.
 */

import {
  identity,
  multiply,
  type AffineMatrix,
} from '../geometry/affine.js';

export interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface ViewportRect extends ViewBox {}

export type PreserveAspectRatioAlign =
  | 'none'
  | 'xMinYMin'
  | 'xMidYMin'
  | 'xMaxYMin'
  | 'xMinYMid'
  | 'xMidYMid'
  | 'xMaxYMid'
  | 'xMinYMax'
  | 'xMidYMax'
  | 'xMaxYMax';

export interface PreserveAspectRatio {
  align: PreserveAspectRatioAlign;
  meetOrSlice: 'meet' | 'slice';
}

const NUMBER = '[+-]?(?:(?:\\d+\\.?\\d*)|(?:\\.\\d+))(?:[eE][+-]?\\d+)?';
const NUMBER_ONLY = new RegExp(`^${NUMBER}$`);
const LENGTH = new RegExp(`^(${NUMBER})\\s*([a-zA-Z%]*)$`);
const ALIGN_VALUES = new Set<string>([
  'none',
  'xMinYMin',
  'xMidYMin',
  'xMaxYMin',
  'xMinYMid',
  'xMidYMid',
  'xMaxYMid',
  'xMinYMax',
  'xMidYMax',
  'xMaxYMax',
]);

function translation(x: number, y: number): AffineMatrix {
  return { a: 1, b: 0, c: 0, d: 1, e: x, f: y };
}

/** Parse a viewBox attribute. Returns `null` for missing or invalid values. */
export function parseViewBox(value: string | null): ViewBox | null {
  if (value === null || value.trim() === '') return null;

  const tokens = value.trim().split(/[\s,]+/);
  if (tokens.length !== 4) return null;

  const numbers: number[] = [];
  for (const token of tokens) {
    if (!NUMBER_ONLY.test(token)) return null;
    const number = Number(token);
    if (!Number.isFinite(number)) return null;
    numbers.push(number);
  }

  const [x, y, width, height] = numbers as [number, number, number, number];
  if (width <= 0 || height <= 0) return null;

  return { x, y, width, height };
}

/**
 * Parse an SVG/CSS length using an optional reference size for percentages.
 *
 * Unitless values, `px`, and absolute CSS units are supported. `%` requires a
 * reference; font/viewport-relative units intentionally return `null`.
 */
export function parseSvgLength(value: string | null, reference?: number): number | null {
  if (value === null) return null;
  const match = LENGTH.exec(value.trim());
  if (match === null) return null;

  const number = Number(match[1]);
  if (!Number.isFinite(number)) return null;

  const unit = (match[2] ?? '').toLowerCase();
  switch (unit) {
    case '':
    case 'px':
      return number;
    case '%':
      return reference === undefined ? null : (number / 100) * reference;
    case 'in':
      return number * 96;
    case 'cm':
      return (number * 96) / 2.54;
    case 'mm':
      return (number * 96) / 25.4;
    case 'q':
      return (number * 96) / 101.6;
    case 'pt':
      return (number * 96) / 72;
    case 'pc':
      return number * 16;
    default:
      return null;
  }
}

export function parsePreserveAspectRatio(value: string | null): PreserveAspectRatio {
  const fallback: PreserveAspectRatio = { align: 'xMidYMid', meetOrSlice: 'meet' };
  if (value === null || value.trim() === '') return fallback;

  const tokens = value.trim().split(/\s+/);
  let index = 0;
  if (tokens[index]?.toLowerCase() === 'defer') index += 1;

  const alignToken = tokens[index] ?? '';
  const align = ALIGN_VALUES.has(alignToken)
    ? (alignToken as PreserveAspectRatioAlign)
    : fallback.align;
  const meetToken = tokens[index + 1]?.toLowerCase();
  const meetOrSlice = meetToken === 'slice' ? 'slice' : 'meet';

  return { align, meetOrSlice };
}

/**
 * Map a viewBox coordinate system into a viewport rectangle.
 *
 * `align: 'none'` stretches, otherwise `meet`/`slice` uses a uniform scale plus
 * the requested x/y alignment (the SVG 1.1/2 default is `xMidYMid meet`).
 */
export function viewBoxToViewportTransform(
  viewBox: ViewBox,
  viewport: ViewportRect,
  preserveAspectRatio: PreserveAspectRatio,
): AffineMatrix {
  if (
    viewBox.width <= 0 ||
    viewBox.height <= 0 ||
    viewport.width < 0 ||
    viewport.height < 0 ||
    !Number.isFinite(viewBox.width) ||
    !Number.isFinite(viewBox.height) ||
    !Number.isFinite(viewport.width) ||
    !Number.isFinite(viewport.height)
  ) {
    return { ...identity };
  }

  const scaleX = viewport.width / viewBox.width;
  const scaleY = viewport.height / viewBox.height;
  let resolvedScaleX = scaleX;
  let resolvedScaleY = scaleY;
  let offsetX = 0;
  let offsetY = 0;

  if (preserveAspectRatio.align !== 'none') {
    const scale =
      preserveAspectRatio.meetOrSlice === 'slice'
        ? Math.max(scaleX, scaleY)
        : Math.min(scaleX, scaleY);
    resolvedScaleX = scale;
    resolvedScaleY = scale;

    const extraX = viewport.width - viewBox.width * scale;
    const extraY = viewport.height - viewBox.height * scale;
    const align = preserveAspectRatio.align;

    if (align.startsWith('xMid')) offsetX = extraX / 2;
    else if (align.startsWith('xMax')) offsetX = extraX;

    if (align.includes('YMid')) offsetY = extraY / 2;
    else if (align.includes('YMax')) offsetY = extraY;
  }

  return multiply(
    multiply(
      translation(viewport.x + offsetX, viewport.y + offsetY),
      { a: resolvedScaleX, b: 0, c: 0, d: resolvedScaleY, e: 0, f: 0 },
    ),
    translation(-viewBox.x, -viewBox.y),
  );
}
