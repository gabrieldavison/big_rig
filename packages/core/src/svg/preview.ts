/**
 * Deprecated editor preview alias for the shared reconstruction pipeline.
 *
 * Task 12 introduced a dense polyline preview; task 15 replaces it with adaptive
 * Bézier reconstruction and keeps this thin wrapper so existing callers and
 * benchmarks continue to work. The editor uses {@link computeDeformedPathData}
 * directly, and both functions resolve to the same implementation, so preview
 * and export cannot diverge.
 *
 * @deprecated Use `computeDeformedPathData` from `./reconstruct.js` instead.
 */

import type { DeformationField } from '../session/field.js';
import type { PathElementRecord } from './document.js';
import {
  computeDeformedPathData,
  RECONSTRUCT_DEFAULT_CURVE_TOLERANCE,
  RECONSTRUCT_DEFAULT_PRECISION,
  type ReconstructOptions,
} from './reconstruct.js';

/** @deprecated Use `RECONSTRUCT_DEFAULT_PRECISION`. */
export const PREVIEW_COORDINATE_PRECISION = RECONSTRUCT_DEFAULT_PRECISION;

/** @deprecated Use `RECONSTRUCT_DEFAULT_CURVE_TOLERANCE`. */
export const PREVIEW_CURVE_TOLERANCE = RECONSTRUCT_DEFAULT_CURVE_TOLERANCE;

/**
 * @deprecated The preview no longer flattens. This alias points at the shared
 * curve tolerance so old imports keep working; use `curveTolerance`.
 */
export const PREVIEW_FLATTEN_TOLERANCE = RECONSTRUCT_DEFAULT_CURVE_TOLERANCE;

/** @deprecated Use `ReconstructOptions`. */
export type PreviewPathOptions = ReconstructOptions;

/**
 * Compute preview `d` data using the shared reconstruction used for export.
 *
 * @deprecated Use {@link computeDeformedPathData}.
 */
export function computePreviewPathData(
  record: PathElementRecord,
  field: DeformationField,
  options: ReconstructOptions = {},
): string {
  return computeDeformedPathData(record, field, options);
}
