/**
 * Influence-radius resolution for localised pin influence (feature 004 phase 2).
 *
 * The radius is the single source of truth for locality: this module turns the
 * `influenceRadius` solver option into an absolute viewBox length and derives
 * the smooth falloff band from it. ARAP consumes both when preparing its
 * influence region.
 *
 * `'auto'` scales with the cage density recorded on the rest mesh
 * (`MeshData.generator.options.targetEdgeLength`), so a coarse outer cage gets a
 * larger radius than a dense ink cage without any per-artwork tuning:
 * 3.0-unit outer cage → 12 units, 1.0-unit ink cage → 4 units.
 *
 * DOM-free and deterministic: the result depends only on the options and the
 * recorded mesh generator metadata, never on pin positions or view transforms.
 */

import type { MeshData } from '../mesh/generate.js';
import type { Pin, ResolvedSolverOptions, SolverOptions } from '../rig/types.js';

/** Multiplier applied to the rest mesh `targetEdgeLength` when the radius is `'auto'`. */
export const INFLUENCE_RADIUS_EDGE_MULTIPLIER = 4;

/** Falloff band width as a fraction of the resolved radius (`0.35` → outer 35%). */
export const INFLUENCE_FALLOFF_BAND_RATIO = 0.35;

/** Fallback radius used when the rest mesh records no usable `targetEdgeLength`. */
export const DEFAULT_INFLUENCE_RADIUS = 12;

/**
 * Resolve `options.influenceRadius` to an absolute radius in viewBox units.
 *
 * An explicit finite, positive `influenceRadius` wins and is returned unchanged.
 * `'auto'` (or an absent field) becomes
 * `INFLUENCE_RADIUS_EDGE_MULTIPLIER × restMesh.generator.options.targetEdgeLength`
 * when that product is finite and positive, and `DEFAULT_INFLUENCE_RADIUS`
 * otherwise. The returned value is always finite and positive; an explicitly
 * supplied invalid value throws rather than being silently replaced.
 */
export function resolveInfluenceRadius(
  options: SolverOptions | ResolvedSolverOptions,
  restMesh: MeshData,
): number {
  const explicit = options.influenceRadius;
  if (typeof explicit === 'number') {
    if (!Number.isFinite(explicit) || explicit <= 0) {
      throw new RangeError(
        `Influence radius must be a finite, positive number, received "${String(explicit)}".`,
      );
    }
    return explicit;
  }
  if (explicit !== undefined && explicit !== 'auto') {
    throw new RangeError(
      `Influence radius must be "auto" or a finite, positive number, received "${String(explicit)}".`,
    );
  }

  const targetEdgeLength = restMesh.generator.options.targetEdgeLength;
  const derived = INFLUENCE_RADIUS_EDGE_MULTIPLIER * targetEdgeLength;
  return Number.isFinite(derived) && derived > 0 ? derived : DEFAULT_INFLUENCE_RADIUS;
}

/**
 * Inner edge of the smooth falloff band for a resolved `radius`.
 *
 * Vertices between this distance and `radius` from a posed pin are inside the
 * band, where influence ramps down to zero at the outer edge.
 */
export function influenceBandInnerRadius(radius: number): number {
  if (!Number.isFinite(radius) || radius <= 0) {
    throw new RangeError(
      `Influence radius must be a finite, positive number, received "${String(radius)}".`,
    );
  }
  return radius * (1 - INFLUENCE_FALLOFF_BAND_RATIO);
}

/**
 * True when a pin owns an influence region.
 *
 * Region ownership is deliberately independent of the pin's current
 * `position` in the key: only whether it is posed (moved off its rest position)
 * participates. `strength === 0` pins have no influence and fixed pins are
 * anchors, so neither owns a region.
 */
export function isPosedPin(pin: Pin): boolean {
  return (
    pin.strength > 0 &&
    !pin.fixed &&
    (pin.position.x !== pin.rest.x || pin.position.y !== pin.rest.y)
  );
}
