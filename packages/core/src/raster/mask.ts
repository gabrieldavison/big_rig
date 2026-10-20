/**
 * Binary raster mask geometry and allocation.
 *
 * A mask covers an axis-aligned viewBox rectangle. Pixel `(x, y)` is sampled at
 * its center, `origin.x + (x + 0.5) * pixelSize` / `origin.y + (y + 0.5) *
 * pixelSize`. The longest side of the bounds maps to `resolution` pixels (the
 * default), with a hard cap that keeps pathological inputs bounded.
 *
 * Masks store one byte per pixel: `1` is ink, `0` is background. There is no
 * anti-aliasing or alpha channel; coverage decisions are binary samples.
 */

import type { Bounds } from '../geometry/bezier.js';

/** Working raster resolution from the plan (longest side, in pixels). */
export const DEFAULT_RASTER_RESOLUTION = 2048;

/** Hard upper bound for a requested raster resolution. */
export const MAX_RASTER_RESOLUTION = 4096;

/** ViewBox-style rectangle covered by a mask. */
export interface MaskOrigin {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RasterMask {
  /** Mask width in pixels (always at least 1). */
  width: number;
  /** Mask height in pixels (always at least 1). */
  height: number;
  /** ViewBox/user-space rectangle covered by the mask. */
  origin: MaskOrigin;
  /** ViewBox/user-space size of one pixel. Always finite and positive. */
  pixelSize: number;
  /** Row-major pixels; `1` means ink, `0` means background. */
  data: Uint8Array;
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Clamp a requested longest-side pixel count to `[1, MAX_RASTER_RESOLUTION]`.
 * Missing or non-finite values fall back to the documented default.
 */
export function normalizeResolution(resolution: number = DEFAULT_RASTER_RESOLUTION): number {
  if (!Number.isFinite(resolution)) return DEFAULT_RASTER_RESOLUTION;
  return Math.min(MAX_RASTER_RESOLUTION, Math.max(1, Math.floor(resolution)));
}

/**
 * Allocate an empty mask covering `bounds`.
 *
 * Degenerate/empty bounds still produce a finite 1x1 mask (with `pixelSize` 1)
 * rather than `NaN` dimensions. Non-finite bound components fall back to zero.
 */
export function createMask(
  bounds: Bounds,
  resolution: number = DEFAULT_RASTER_RESOLUTION,
): RasterMask {
  const pixels = normalizeResolution(resolution);

  const minX = finiteOr(bounds.minX, 0);
  const minY = finiteOr(bounds.minY, 0);
  const maxX = finiteOr(bounds.maxX, minX);
  const maxY = finiteOr(bounds.maxY, minY);
  const widthUnits = Math.max(0, maxX - minX);
  const heightUnits = Math.max(0, maxY - minY);
  const origin: MaskOrigin = {
    x: minX,
    y: minY,
    width: widthUnits,
    height: heightUnits,
  };

  const longest = Math.max(widthUnits, heightUnits);
  if (!(longest > 0)) {
    return {
      width: 1,
      height: 1,
      origin,
      pixelSize: 1,
      data: new Uint8Array(1),
    };
  }

  const pixelSize = longest / pixels;
  let width: number;
  let height: number;

  if (widthUnits >= heightUnits) {
    width = pixels;
    height = Math.max(1, Math.ceil(heightUnits / pixelSize));
  } else {
    height = pixels;
    width = Math.max(1, Math.ceil(widthUnits / pixelSize));
  }

  return {
    width,
    height,
    origin,
    pixelSize,
    data: new Uint8Array(width * height),
  };
}

/** Copy a mask so callers cannot mutate the source through the result. */
export function cloneMask(mask: RasterMask): RasterMask {
  return {
    width: mask.width,
    height: mask.height,
    origin: { ...mask.origin },
    pixelSize: mask.pixelSize,
    data: new Uint8Array(mask.data),
  };
}
