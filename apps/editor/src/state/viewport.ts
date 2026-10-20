import type { ViewBox } from '@big-rig/core';

/**
 * Editor-only viewport state. `zoom` is screen CSS pixels per SVG user unit;
 * `centerX`/`centerY` are in source viewBox user coordinates. Viewport state is
 * never serialized into a rig.
 */
export interface ViewportState {
  zoom: number;
  centerX: number;
  centerY: number;
  /**
   * True while the view follows the fit-to-view camera. The artboard recomputes
   * the fit when its size or the artwork changes, and clears this on user pan/zoom.
   */
  fitted: boolean;
}

export const MIN_ZOOM = 0.01;
export const MAX_ZOOM = 400;
export const FIT_PADDING_PX = 28;

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** Fit a viewBox into a pixel viewport with a small margin. */
export function fitViewport(
  viewBox: ViewBox,
  viewportWidth: number,
  viewportHeight: number,
  padding: number = FIT_PADDING_PX,
): ViewportState {
  const width = Math.max(1, viewportWidth - padding * 2);
  const height = Math.max(1, viewportHeight - padding * 2);
  const zoom = clampZoom(Math.min(width / viewBox.width, height / viewBox.height));

  return {
    zoom,
    centerX: viewBox.x + viewBox.width / 2,
    centerY: viewBox.y + viewBox.height / 2,
    fitted: true,
  };
}

/** Convert the camera state into the outer SVG's `viewBox`. */
export function cameraRect(
  viewport: ViewportState,
  viewportWidth: number,
  viewportHeight: number,
): ViewBox {
  const width = Math.max(1, viewportWidth);
  const height = Math.max(1, viewportHeight);
  const zoom = clampZoom(viewport.zoom);
  const cameraWidth = width / zoom;
  const cameraHeight = height / zoom;

  return {
    x: viewport.centerX - cameraWidth / 2,
    y: viewport.centerY - cameraHeight / 2,
    width: cameraWidth,
    height: cameraHeight,
  };
}

/** Multiply zoom around the viewport center, keeping the center fixed. */
export function zoomBy(viewport: ViewportState, factor: number): ViewportState {
  return {
    ...viewport,
    zoom: clampZoom(viewport.zoom * factor),
    fitted: false,
  };
}

/**
 * Zoom around a pointer location. `anchorX`/`anchorY` are CSS pixels from the
 * top-left of the artboard viewport.
 */
export function zoomAtPoint(
  viewport: ViewportState,
  factor: number,
  anchorX: number,
  anchorY: number,
  viewportWidth: number,
  viewportHeight: number,
): ViewportState {
  const camera = cameraRect(viewport, viewportWidth, viewportHeight);
  const userX = camera.x + anchorX / viewport.zoom;
  const userY = camera.y + anchorY / viewport.zoom;
  const zoom = clampZoom(viewport.zoom * factor);
  const width = Math.max(1, viewportWidth);
  const height = Math.max(1, viewportHeight);

  return {
    zoom,
    centerX: userX + (width / 2 - anchorX) / zoom,
    centerY: userY + (height / 2 - anchorY) / zoom,
    fitted: false,
  };
}

/** Pan by a screen-pixel delta. */
export function panBy(
  viewport: ViewportState,
  deltaX: number,
  deltaY: number,
): ViewportState {
  return {
    ...viewport,
    centerX: viewport.centerX - deltaX / viewport.zoom,
    centerY: viewport.centerY - deltaY / viewport.zoom,
    fitted: false,
  };
}

export function viewportEquals(first: ViewportState, second: ViewportState): boolean {
  const epsilon = 1e-9;
  return (
    Math.abs(first.zoom - second.zoom) <= epsilon &&
    Math.abs(first.centerX - second.centerX) <= epsilon &&
    Math.abs(first.centerY - second.centerY) <= epsilon &&
    first.fitted === second.fitted
  );
}
