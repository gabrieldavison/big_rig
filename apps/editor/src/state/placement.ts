import type { RigPlacement as Placement, Vec2, ViewBox } from '@big-rig/core';

/**
 * Contain-fit placement: a layer is scaled down (never up) to fit the artboard
 * and centered, accounting for a non-zero viewBox origin.
 */
export function fitPlacement(artboard: ViewBox, viewBox: ViewBox): Placement {
  if (
    !Number.isFinite(artboard.width) ||
    !Number.isFinite(artboard.height) ||
    !Number.isFinite(viewBox.width) ||
    !Number.isFinite(viewBox.height) ||
    artboard.width <= 0 ||
    artboard.height <= 0 ||
    viewBox.width <= 0 ||
    viewBox.height <= 0
  ) {
    return { x: 0, y: 0, scale: 1 };
  }

  const scale = Math.min(
    1,
    Math.min(artboard.width / viewBox.width, artboard.height / viewBox.height),
  );
  const x =
    artboard.x +
    (artboard.width - viewBox.width * scale) / 2 -
    viewBox.x * scale;
  const y =
    artboard.y +
    (artboard.height - viewBox.height * scale) / 2 -
    viewBox.y * scale;
  return { x, y, scale };
}

export function placementIsValid(placement: Placement): boolean {
  return (
    Number.isFinite(placement.x) &&
    Number.isFinite(placement.y) &&
    Number.isFinite(placement.scale) &&
    placement.scale > 0
  );
}

export function placementTransform(placement: Placement): string {
  return `translate(${placement.x} ${placement.y}) scale(${placement.scale})`;
}

/** Map a layer-local point into artboard coordinates. */
export function pointToArtboard(placement: Placement, point: Vec2): Vec2 {
  return {
    x: placement.x + point.x * placement.scale,
    y: placement.y + point.y * placement.scale,
  };
}

/** Map an artboard point back into layer-local coordinates. */
export function pointToLayer(placement: Placement, point: Vec2): Vec2 {
  if (!Number.isFinite(placement.scale) || placement.scale <= 0) {
    return { x: point.x, y: point.y };
  }
  return {
    x: (point.x - placement.x) / placement.scale,
    y: (point.y - placement.y) / placement.scale,
  };
}
