import {
  applyToPoint,
  pathBoundingBox,
  type Bounds,
  type ParsedSvg,
  type ViewBox,
} from '@big-rig/core';

export type ViewBoxDecisionKind = 'source' | 'derived-width-height' | 'derived-path-bounds';

export interface ViewBoxDecision {
  kind: ViewBoxDecisionKind;
  /** Working coordinate space used by the artboard, mesh, and later rig data. */
  workingViewBox: ViewBox;
  /** Human-readable explanation recorded in editor state and shown to the user. */
  message: string | null;
}

function includeBounds(target: Bounds, source: Bounds): void {
  if (source.minX < target.minX) target.minX = source.minX;
  if (source.minY < target.minY) target.minY = source.minY;
  if (source.maxX > target.maxX) target.maxX = source.maxX;
  if (source.maxY > target.maxY) target.maxY = source.maxY;
}

function pathBoundsInRootSpace(parsed: ParsedSvg): Bounds | null {
  let result: Bounds | null = null;

  for (const record of parsed.paths) {
    const local = pathBoundingBox(record.path);
    // Transforming the four local-bounds corners is conservative for affine
    // transforms, including rotation and shear.
    const corners = [
      applyToPoint(record.ctm, { x: local.minX, y: local.minY }),
      applyToPoint(record.ctm, { x: local.maxX, y: local.minY }),
      applyToPoint(record.ctm, { x: local.minX, y: local.maxY }),
      applyToPoint(record.ctm, { x: local.maxX, y: local.maxY }),
    ];

    let transformed: Bounds | null = null;
    for (const corner of corners) {
      if (!Number.isFinite(corner.x) || !Number.isFinite(corner.y)) continue;
      if (transformed === null) {
        transformed = {
          minX: corner.x,
          minY: corner.y,
          maxX: corner.x,
          maxY: corner.y,
        };
      } else {
        includeBounds(transformed, {
          minX: corner.x,
          minY: corner.y,
          maxX: corner.x,
          maxY: corner.y,
        });
      }
    }

    if (transformed === null) continue;
    if (result === null) result = { ...transformed };
    else includeBounds(result, transformed);
  }

  return result;
}

function formatViewBox(viewBox: ViewBox): string {
  return [viewBox.x, viewBox.y, viewBox.width, viewBox.height]
    .map((value) => Number(value.toFixed(6)).toString())
    .join(' ');
}

/**
 * Resolve the coordinate space used for rendering, meshing, and later rig data.
 *
 * The canonical source string is never modified. When the root has no valid
 * viewBox:
 *   1. use numeric width/height as a stable `0 0 width height` working viewBox;
 *   2. otherwise use filled path bounds (in root user space) plus a small
 *      padding so dilation and stroked edges are not clipped.
 *
 * The choice is recorded by the caller (`ViewBoxDecision`) and reported as a
 * warning so later persistence work can see which coordinate space was used.
 */
export function resolveWorkingViewBox(parsed: ParsedSvg): ViewBoxDecision {
  if (parsed.viewBox !== null) {
    return {
      kind: 'source',
      workingViewBox: parsed.viewBox,
      message: null,
    };
  }

  const width = parsed.width;
  const height = parsed.height;
  if (width !== null && height !== null && width > 0 && height > 0) {
    const workingViewBox: ViewBox = { x: 0, y: 0, width, height };
    return {
      kind: 'derived-width-height',
      workingViewBox,
      message: `No usable root viewBox. Derived a working viewBox "${formatViewBox(workingViewBox)}" from numeric width/height. The source SVG was not modified; coordinates remain source user units.`,
    };
  }

  const bounds = pathBoundsInRootSpace(parsed);
  if (bounds === null) {
    throw new Error(
      'The SVG has no viewBox, no numeric width/height, and no filled path geometry to derive a coordinate space from. Add a viewBox or width/height and retry.',
    );
  }

  const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  const padding = Math.max(1, span * 0.01);
  const workingViewBox: ViewBox = {
    x: bounds.minX - padding,
    y: bounds.minY - padding,
    width: Math.max(1e-6, bounds.maxX - bounds.minX + padding * 2),
    height: Math.max(1e-6, bounds.maxY - bounds.minY + padding * 2),
  };

  return {
    kind: 'derived-path-bounds',
    workingViewBox,
    message: `No usable root viewBox or numeric width/height. Derived a working viewBox "${formatViewBox(workingViewBox)}" from filled path bounds plus 1% padding. The source SVG was not modified; coordinates remain source user units.`,
  };
}

export function describeViewBoxDecision(decision: ViewBoxDecision): string {
  switch (decision.kind) {
    case 'source':
      return 'Source root viewBox';
    case 'derived-width-height':
      return 'Derived from numeric width/height (source unchanged)';
    case 'derived-path-bounds':
      return 'Derived from filled path bounds (source unchanged)';
  }
}
