import { RECONSTRUCT_DEFAULT_CURVE_TOLERANCE } from '@big-rig/core';

/** Export/full-solve reconstruction tolerance (core default). */
export const CURVE_TOLERANCE = RECONSTRUCT_DEFAULT_CURVE_TOLERANCE; // 0.01
/** Interactive preview tolerance: looser, preview-only. */
export const PREVIEW_CURVE_TOLERANCE = 0.05;

export type SolveMode = 'full' | 'interactive';

/**
 * Resolve the curve tolerance for a solved frame.
 *
 * A full solve always uses the deterministic export tolerance; an interactive
 * frame uses the mount tolerance. An explicit value wins in both modes.
 */
export function renderTolerance(
  mode: SolveMode,
  explicit: number | undefined,
  mountTolerance: number,
): number {
  if (explicit !== undefined) return explicit;
  return mode === 'full' ? CURVE_TOLERANCE : mountTolerance;
}

/** Resolve the curve tolerance for painting an already-solved field. */
export function paintTolerance(
  explicit: number | undefined,
  mountTolerance: number,
): number {
  return explicit ?? mountTolerance;
}
