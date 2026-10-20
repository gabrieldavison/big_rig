/**
 * Binary dilation in pixel space, driven by the chamfer distance transform.
 *
 * The editor setting is expressed in viewBox units; `dilationInPixels` converts
 * it with the mask's `pixelSize`. The default remains 0.5 viewBox units, and 0
 * is a valid no-op setting.
 */

import { distanceTransform } from './distance.js';
import { cloneMask, type RasterMask } from './mask.js';

/** Working default from the plan, in viewBox user units. */
export const DEFAULT_DILATION_VIEWBOX_UNITS = 0.5;

/**
 * Convert a viewBox-unit dilation to a pixel radius for this mask.
 *
 * Negative or non-finite values are rejected. A malformed mask pixel size
 * produces 0 rather than `NaN`.
 */
export function dilationInPixels(
  dilationViewBoxUnits: number = DEFAULT_DILATION_VIEWBOX_UNITS,
  mask: RasterMask,
): number {
  if (!Number.isFinite(dilationViewBoxUnits) || dilationViewBoxUnits < 0) {
    throw new RangeError('Dilation must be a finite, non-negative number of viewBox units.');
  }
  if (!Number.isFinite(mask.pixelSize) || mask.pixelSize <= 0) return 0;
  return dilationViewBoxUnits / mask.pixelSize;
}

/**
 * Expand ink by `radiusPx` using the approximated distance-to-ink field.
 *
 * Returns a new mask; the input is never mutated. A radius of 0 returns an
 * identical copy. Background pixels whose chamfer distance is within the radius
 * become ink.
 */
export function dilateMask(mask: RasterMask, radiusPx: number): RasterMask {
  if (!Number.isFinite(radiusPx) || radiusPx < 0) {
    throw new RangeError('Dilation radius must be a finite, non-negative number of pixels.');
  }

  const result = cloneMask(mask);
  if (radiusPx === 0) return result;

  const distance = distanceTransform(mask);
  for (let index = 0; index < result.data.length; index += 1) {
    result.data[index] = (distance[index] ?? Number.POSITIVE_INFINITY) <= radiusPx ? 1 : 0;
  }

  return result;
}
