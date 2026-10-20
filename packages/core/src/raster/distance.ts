/**
 * Deterministic two-pass chamfer distance transform.
 *
 * Every pixel stores an approximate Euclidean distance in pixels to the nearest
 * ink pixel (0 inside ink). The metric uses cost 1 for horizontal/vertical steps
 * and `sqrt(2)` for diagonal steps. A forward (top-left to bottom-right) pass
 * relaxes from the top/left neighbors; a backward pass relaxes from the
 * bottom/right neighbors. This is not an exact Euclidean distance transform, but
 * it is deterministic, separable, and accurate enough for pixel-space dilation.
 */

import type { RasterMask } from './mask.js';

export const CHAMFER_ORTHOGONAL_COST = 1;
export const CHAMFER_DIAGONAL_COST = Math.SQRT2;

/**
 * Return the distance from each mask pixel to the nearest ink pixel, in pixels.
 * Background pixels in an empty mask retain positive infinity.
 */
export function distanceTransform(mask: RasterMask): Float32Array {
  const { width, height, data } = mask;
  const distance = new Float32Array(width * height);
  const diagonal = CHAMFER_DIAGONAL_COST;
  const orthogonal = CHAMFER_ORTHOGONAL_COST;

  for (let index = 0; index < data.length; index += 1) {
    distance[index] = data[index] === 1 ? 0 : Number.POSITIVE_INFINITY;
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      if (data[index] === 1) continue;

      let best = distance[index] ?? Number.POSITIVE_INFINITY;
      if (x > 0) {
        const candidate = (distance[index - 1] ?? best) + orthogonal;
        if (candidate < best) best = candidate;
      }
      if (y > 0) {
        const up = index - width;
        let candidate = (distance[up] ?? best) + orthogonal;
        if (candidate < best) best = candidate;
        if (x > 0) {
          candidate = (distance[up - 1] ?? best) + diagonal;
          if (candidate < best) best = candidate;
        }
        if (x + 1 < width) {
          candidate = (distance[up + 1] ?? best) + diagonal;
          if (candidate < best) best = candidate;
        }
      }
      distance[index] = best;
    }
  }

  for (let y = height - 1; y >= 0; y -= 1) {
    for (let x = width - 1; x >= 0; x -= 1) {
      const index = y * width + x;
      if (data[index] === 1) continue;

      let best = distance[index] ?? Number.POSITIVE_INFINITY;
      if (x + 1 < width) {
        const candidate = (distance[index + 1] ?? best) + orthogonal;
        if (candidate < best) best = candidate;
      }
      if (y + 1 < height) {
        const down = index + width;
        let candidate = (distance[down] ?? best) + orthogonal;
        if (candidate < best) best = candidate;
        if (x > 0) {
          candidate = (distance[down - 1] ?? best) + diagonal;
          if (candidate < best) best = candidate;
        }
        if (x + 1 < width) {
          candidate = (distance[down + 1] ?? best) + diagonal;
          if (candidate < best) best = candidate;
        }
      }
      distance[index] = best;
    }
  }

  return distance;
}
