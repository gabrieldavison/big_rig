/// <reference types="node" />

/**
 * Deterministic raster comparison helpers for the M3 visual review gate.
 *
 * Both images in a comparison must be rendered by the same renderer
 * (`@resvg/resvg-js`) at the same width, against the same opaque background,
 * with system-font loading disabled. That makes the no-op, pose, hole, and
 * preview-vs-export pixel comparisons reproducible in headless Node.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { Resvg } from '@resvg/resvg-js';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

/** Opaque white background used by every review raster. */
export const RASTER_BACKGROUND = '#ffffff';

/** Default render width for fixture-scale comparisons (aspect-preserving height). */
export const RASTER_WIDTH = 480;

export interface RasterOptions {
  /** Output width in pixels; height follows the SVG viewBox aspect ratio. */
  width: number;
  /** Opaque background behind transparent SVG content; default white. */
  background?: string;
}

export interface RasterResult {
  png: PNG;
  width: number;
  height: number;
}

export interface RasterDiffOptions {
  /** pixelmatch OKLab threshold; default 0.1. */
  threshold?: number;
  /**
   * Count anti-aliased edge pixels as differences; default false so the
   * comparison is an anti-aliasing-tolerant one.
   */
  includeAA?: boolean;
}

export interface RasterDiffResult {
  changedPixels: number;
  totalPixels: number;
  /** changedPixels / totalPixels in the inclusive range 0–1. */
  ratio: number;
  /** Diff visualization: unchanged pixels faded, changed pixels red. */
  diff: PNG;
}

export interface InkStats {
  inkPixels: number;
  centroidX: number;
  centroidY: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface RgbaPixel {
  r: number;
  g: number;
  b: number;
  a: number;
}

function assertPositiveWidth(width: number): void {
  if (!Number.isFinite(width) || width <= 0) {
    throw new RangeError(`Raster width must be a finite positive number, received ${width}.`);
  }
}

/**
 * Rasterize SVG text at a fixed width and opaque background.
 *
 * Height is derived from the root viewBox/aspect ratio. Callers comparing two
 * images should assert `width`/`height` equality via {@link compareRasters}
 * (which rejects mismatched dimensions) instead of assuming it.
 */
export function rasterizeSvg(svg: string, options: RasterOptions): RasterResult {
  assertPositiveWidth(options.width);
  const rendered = new Resvg(svg, {
    background: options.background ?? RASTER_BACKGROUND,
    fitTo: { mode: 'width', value: options.width },
    font: { loadSystemFonts: false },
    logLevel: 'off',
  }).render();
  const png = PNG.sync.read(rendered.asPng());

  return { png, width: png.width, height: png.height };
}

/** Compare two equal-sized PNGs with pixelmatch. */
export function compareRasters(
  first: PNG,
  second: PNG,
  options: RasterDiffOptions = {},
): RasterDiffResult {
  if (first.width !== second.width || first.height !== second.height) {
    throw new RangeError(
      `Cannot compare rasters of different sizes: ${first.width}x${first.height} vs ${second.width}x${second.height}.`,
    );
  }

  const diff = new PNG({ width: first.width, height: first.height });
  const changedPixels = pixelmatch(
    first.data,
    second.data,
    diff.data,
    first.width,
    first.height,
    {
      threshold: options.threshold ?? 0.1,
      includeAA: options.includeAA ?? false,
    },
  );
  const totalPixels = first.width * first.height;

  return {
    changedPixels,
    totalPixels,
    ratio: totalPixels === 0 ? 0 : changedPixels / totalPixels,
    diff,
  };
}

/**
 * Ink statistics against a background color. Pixels whose maximum channel
 * distance from the background exceeds `tolerance` count as ink.
 */
export function inkStats(
  png: PNG,
  background: RgbaPixel = { r: 255, g: 255, b: 255, a: 255 },
  tolerance = 8,
): InkStats {
  let inkPixels = 0;
  let sumX = 0;
  let sumY = 0;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (let y = 0; y < png.height; y += 1) {
    for (let x = 0; x < png.width; x += 1) {
      const index = (y * png.width + x) * 4;
      const r = png.data[index] ?? 0;
      const g = png.data[index + 1] ?? 0;
      const b = png.data[index + 2] ?? 0;
      const a = png.data[index + 3] ?? 0;
      const isInk =
        Math.abs(r - background.r) > tolerance ||
        Math.abs(g - background.g) > tolerance ||
        Math.abs(b - background.b) > tolerance ||
        Math.abs(a - background.a) > tolerance;

      if (!isInk) continue;
      inkPixels += 1;
      sumX += x;
      sumY += y;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }

  return {
    inkPixels,
    centroidX: inkPixels === 0 ? Number.NaN : sumX / inkPixels,
    centroidY: inkPixels === 0 ? Number.NaN : sumY / inkPixels,
    minX,
    minY,
    maxX,
    maxY,
  };
}

/** Read one pixel; out-of-range coordinates throw rather than clamping. */
export function pixelAt(png: PNG, x: number, y: number): RgbaPixel {
  if (!Number.isInteger(x) || !Number.isInteger(y)) {
    throw new RangeError(`Pixel coordinates must be integers, received (${x}, ${y}).`);
  }
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) {
    throw new RangeError(`Pixel (${x}, ${y}) is outside the ${png.width}x${png.height} raster.`);
  }
  const index = (y * png.width + x) * 4;
  return {
    r: png.data[index] ?? 0,
    g: png.data[index + 1] ?? 0,
    b: png.data[index + 2] ?? 0,
    a: png.data[index + 3] ?? 0,
  };
}

/** True when a pixel is within `tolerance` of the opaque white background. */
export function isBackgroundPixel(pixel: RgbaPixel, tolerance = 8): boolean {
  return (
    Math.abs(pixel.r - 255) <= tolerance &&
    Math.abs(pixel.g - 255) <= tolerance &&
    Math.abs(pixel.b - 255) <= tolerance &&
    pixel.a === 255
  );
}

/** Write an evidence PNG under `reviews/assets` (or any explicit path). */
export function writePng(path: string, png: PNG): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, PNG.sync.write(png));
}
