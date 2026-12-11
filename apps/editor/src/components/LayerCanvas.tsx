import { useEffect, useMemo, useRef } from 'react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';

import type { Pin } from '@big-rig/core';

import { meshWireframePath } from '../artboard/meshPath';
import { clearArtwork, mountArtwork } from '../import/mountArtwork';
import { placementTransform } from '../state/placement';
import type { ArtboardLayer } from './Artboard';
import { PinLayer } from './PinLayer';

interface LayerCanvasProps {
  layer: ArtboardLayer;
  isActive: boolean;
  /** Previous frame's preview paths for this layer, or `null` without a ghost. */
  ghostPaths: readonly (string | null)[] | null;
  meshVisible: boolean;
  uiHidden: boolean;
  pinZoom: number;
  interactive: boolean;
  draggingPinId: string | null;
  registerGroup: (element: SVGGElement | null) => void;
  onMountError: (layerId: string, message: string) => void;
  onPinPointerDown(event: ReactPointerEvent<SVGGElement>, pin: Pin): void;
  onPinPointerMove(event: ReactPointerEvent<SVGGElement>, pin: Pin): void;
  onPinPointerEnd(event: ReactPointerEvent<SVGGElement>, pin: Pin): void;
  onPinKeyDown(event: ReactKeyboardEvent<SVGGElement>, pin: Pin): void;
}

/**
 * One layer's placement group: mounted artwork, active-only mesh overlay, and
 * active-only pins. Mount/preview effects live here so hook counts stay stable
 * as the number of layers changes.
 */
export function LayerCanvas({
  layer,
  isActive,
  ghostPaths,
  meshVisible,
  uiHidden,
  pinZoom,
  interactive,
  draggingPinId,
  registerGroup,
  onMountError,
  onPinPointerDown,
  onPinPointerMove,
  onPinPointerEnd,
  onPinKeyDown,
}: LayerCanvasProps) {
  const hostRef = useRef<SVGGElement>(null);
  const mountedRootRef = useRef<SVGSVGElement | null>(null);
  const mountedPathsRef = useRef<SVGPathElement[]>([]);
  const ghostHostRef = useRef<SVGGElement>(null);
  const ghostMountedPathsRef = useRef<SVGPathElement[]>([]);
  const hasGhost = ghostPaths !== null;

  const displayMesh = layer.rig?.session.mesh ?? layer.artwork?.mesh ?? null;
  const wireframePath = useMemo(
    () => (displayMesh === null ? '' : meshWireframePath(displayMesh)),
    [displayMesh],
  );

  useEffect(() => {
    const host = hostRef.current;
    if (layer.artwork === null || host === null) {
      mountedPathsRef.current = [];
      mountedRootRef.current = null;
      return;
    }

    try {
      const mounted = mountArtwork(host, layer.artwork, {
        testId: `artwork-root-${layer.id}`,
      });
      mountedRootRef.current = mounted;
      mounted.setAttribute('data-active', String(isActive));
      mountedPathsRef.current = Array.from(
        mounted.querySelectorAll<SVGPathElement>('path'),
      );
    } catch (error) {
      mountedPathsRef.current = [];
      mountedRootRef.current = null;
      const detail = error instanceof Error ? error.message : String(error);
      onMountError(layer.id, `Layer “${layer.name}” could not be mounted: ${detail}`);
      return;
    }

    return () => {
      mountedPathsRef.current = [];
      mountedRootRef.current = null;
      clearArtwork(host);
    };
  }, [layer.artwork, layer.id, onMountError]);

  useEffect(() => {
    mountedRootRef.current?.setAttribute('data-active', String(isActive));
  }, [isActive]);

  // A second, faint copy of the artwork renders the previous frame's pose. It is
  // mounted only while a ghost exists and is never interactive.
  useEffect(() => {
    const host = ghostHostRef.current;
    if (!hasGhost || layer.artwork === null || host === null) {
      ghostMountedPathsRef.current = [];
      return;
    }
    try {
      const mounted = mountArtwork(host, layer.artwork, {
        testId: `ghost-artwork-root-${layer.id}`,
      });
      ghostMountedPathsRef.current = Array.from(
        mounted.querySelectorAll<SVGPathElement>('path'),
      );
    } catch {
      ghostMountedPathsRef.current = [];
      return;
    }

    return () => {
      ghostMountedPathsRef.current = [];
      clearArtwork(host);
    };
  }, [hasGhost, layer.artwork, layer.id]);

  // Preview `d` is written onto the already-mounted DOM paths (not through
  // React) because the imported artwork is a nested SVG tree.
  useEffect(() => {
    const records = layer.artwork?.parsed.paths;
    const paths = mountedPathsRef.current;
    if (layer.artwork === null || records === undefined || paths.length === 0) return;

    records.forEach((record, index) => {
      const ordinal = layer.artwork?.pathOrdinals[index];
      if (ordinal === undefined || ordinal < 0) return;
      const element = paths[ordinal];
      if (element === undefined) return;
      const next = layer.rig?.previewPaths[index] ?? record.originalPathData;
      if (element.getAttribute('d') !== next) element.setAttribute('d', next);
    });
  }, [layer.artwork, layer.rig?.previewPaths]);

  useEffect(() => {
    const records = layer.artwork?.parsed.paths;
    const paths = ghostMountedPathsRef.current;
    if (ghostPaths === null || layer.artwork === null || records === undefined) return;
    if (paths.length === 0) return;

    records.forEach((record, index) => {
      const ordinal = layer.artwork?.pathOrdinals[index];
      if (ordinal === undefined || ordinal < 0) return;
      const element = paths[ordinal];
      if (element === undefined) return;
      const next = ghostPaths[index] ?? record.originalPathData;
      if (element.getAttribute('d') !== next) element.setAttribute('d', next);
    });
  }, [ghostPaths, layer.artwork]);

  return (
    <g
      data-layer-id={layer.id}
      data-layer-name={layer.name}
      data-testid={`layer-group-${layer.id}`}
      data-visible={layer.visible}
      transform={placementTransform(layer.placement)}
      display={layer.visible ? undefined : 'none'}
      style={{ pointerEvents: isActive ? undefined : 'none' }}
      ref={registerGroup}
    >
      {hasGhost && (
        <g
          ref={ghostHostRef}
          className="ghost-layer"
          data-testid={`ghost-layer-${layer.id}`}
          aria-hidden="true"
          opacity="0.3"
          style={{ pointerEvents: 'none' }}
        />
      )}
      <g
        className="artwork-layer"
        data-testid={`artwork-layer-${layer.id}`}
        aria-label={`Artwork layer ${layer.name}`}
        ref={hostRef}
      />
      {isActive && layer.visible && !uiHidden && meshVisible && displayMesh !== null && (
        <g className="mesh-overlay" data-testid="mesh-overlay" aria-hidden="true">
          <path
            className="mesh-wireframe"
            data-testid="mesh-wireframe"
            d={wireframePath}
            vectorEffect="non-scaling-stroke"
          />
        </g>
      )}
      {isActive && layer.visible && !uiHidden && layer.rig !== null && (
        <PinLayer
          pins={layer.rig.session.pins}
          selectedPinIds={layer.rig.selectedPinIds}
          zoom={pinZoom}
          interactive={interactive}
          draggingPinId={draggingPinId}
          onPinPointerDown={onPinPointerDown}
          onPinPointerMove={onPinPointerMove}
          onPinPointerEnd={onPinPointerEnd}
          onPinKeyDown={onPinKeyDown}
        />
      )}
    </g>
  );
}
