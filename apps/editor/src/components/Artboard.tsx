import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';

import type { Pin, Vec2 } from '@big-rig/core';

import { meshWireframePath } from '../artboard/meshPath';
import { clearArtwork, mountArtwork } from '../import/mountArtwork';
import type {
  EditorTool,
  ImportPhase,
  ImportedArtwork,
  RigEditorState,
} from '../state/editorState';
import {
  cameraRect,
  fitViewport,
  panBy,
  zoomAtPoint,
  type ViewportState,
} from '../state/viewport';
import { PinLayer } from './PinLayer';

export interface ArtboardProps {
  artwork: ImportedArtwork | null;
  phase: ImportPhase;
  errorMessage: string | null;
  tool: EditorTool;
  meshVisible: boolean;
  viewport: ViewportState;
  rig: RigEditorState | null;
  onViewportChange: (viewport: ViewportState) => void;
  onMountError: (message: string) => void;
  onOpenSvg: () => void;
  onLoadRig: () => void;
  onDragReadout: (point: Vec2 | null) => void;
  onSelectPin: (id: string | null) => void;
  onAddPin: (x: number, y: number) => void;
  onBeginPinDrag: (id: string) => void;
  onMovePin: (id: string, x: number, y: number) => void;
  onEndPinDrag: () => void;
  onCancelPinDrag: () => void;
}

interface PanDrag {
  pointerId: number;
  startX: number;
  startY: number;
  startViewport: ViewportState;
}

interface PinDrag {
  pointerId: number;
  pinId: string;
  startPosition: Vec2;
}

function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest('input, textarea, select, button, a, [contenteditable="true"]') !== null
  );
}

export function Artboard({
  artwork,
  phase,
  errorMessage,
  tool,
  meshVisible,
  viewport,
  rig,
  onViewportChange,
  onMountError,
  onOpenSvg,
  onLoadRig,
  onDragReadout,
  onSelectPin,
  onAddPin,
  onBeginPinDrag,
  onMovePin,
  onEndPinDrag,
  onCancelPinDrag,
}: ArtboardProps) {
  const mainRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<SVGSVGElement>(null);
  const artworkHostRef = useRef<SVGGElement>(null);
  const mountedPathsRef = useRef<SVGPathElement[]>([]);
  const dragRef = useRef<PanDrag | null>(null);
  const pinDragRef = useRef<PinDrag | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [dragging, setDragging] = useState(false);
  const [pinDragging, setPinDragging] = useState<string | null>(null);
  const [spacePan, setSpacePan] = useState(false);

  useEffect(() => {
    const element = mainRef.current;
    if (element === null) return;

    const update = (): void => {
      setSize({ width: element.clientWidth, height: element.clientHeight });
    };
    update();

    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.code !== 'Space' || isEditableTarget(event.target)) return;
      event.preventDefault();
      setSpacePan(true);
    };
    const onKeyUp = (event: KeyboardEvent): void => {
      if (event.code !== 'Space') return;
      setSpacePan(false);
    };
    const onBlur = (): void => setSpacePan(false);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const availableWidth = size.width > 0 ? size.width : 800;
  const availableHeight = size.height > 0 ? size.height : 600;
  const effectiveViewport =
    artwork !== null && viewport.fitted
      ? fitViewport(artwork.workingViewBox, availableWidth, availableHeight)
      : viewport;
  const camera = cameraRect(effectiveViewport, availableWidth, availableHeight);

  useEffect(() => {
    if (artwork === null || !viewport.fitted || size.width <= 0 || size.height <= 0) return;
    onViewportChange(fitViewport(artwork.workingViewBox, size.width, size.height));
  }, [artwork, onViewportChange, size.height, size.width, viewport.fitted]);

  useEffect(() => {
    const host = artworkHostRef.current;
    if (artwork === null || host === null) return;

    try {
      const mounted = mountArtwork(host, artwork);
      mountedPathsRef.current = Array.from(
        mounted.querySelectorAll<SVGPathElement>('path'),
      );
    } catch (error) {
      mountedPathsRef.current = [];
      onMountError(error instanceof Error ? error.message : String(error));
      return;
    }

    return () => {
      mountedPathsRef.current = [];
      clearArtwork(host);
    };
  }, [artwork, onMountError]);

  // Preview `d` is written onto the already-mounted DOM paths (not through React)
  // because the imported artwork is a nested SVG tree. A `null` entry restores
  // the parsed original `d` byte-for-byte, which is the reset contract.
  useEffect(() => {
    const records = artwork?.parsed.paths;
    const paths = mountedPathsRef.current;
    if (artwork === null || records === undefined || paths.length === 0) return;

    records.forEach((record, index) => {
      const ordinal = artwork.pathOrdinals[index];
      if (ordinal === undefined || ordinal < 0) return;
      const element = paths[ordinal];
      if (element === undefined) return;
      const next = rig?.previewPaths[index] ?? record.originalPathData;
      if (element.getAttribute('d') !== next) element.setAttribute('d', next);
    });
  }, [artwork, rig?.previewPaths]);

  // Escape cancels a pin drag by restoring the drag-start position. Capture on
  // window so this runs before the app-level Escape (clear selection) handler.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      const drag = pinDragRef.current;
      if (drag === null) return;
      pinDragRef.current = null;
      setPinDragging(null);
      onDragReadout(null);
      onCancelPinDrag();
      event.preventDefault();
      event.stopPropagation();
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onCancelPinDrag, onDragReadout]);

  const displayMesh = rig?.session.mesh ?? artwork?.mesh ?? null;
  const wireframePath = useMemo(
    () => (displayMesh === null ? '' : meshWireframePath(displayMesh)),
    [displayMesh],
  );

  /** Convert client/CSS pixels to root viewBox user coordinates. */
  const screenToRoot = (clientX: number, clientY: number): Vec2 | null => {
    const svg = canvasRef.current;
    if (svg === null) return null;

    const matrix = svg.getScreenCTM();
    if (matrix !== null) {
      const point = svg.createSVGPoint();
      point.x = clientX;
      point.y = clientY;
      const root = point.matrixTransform(matrix.inverse());
      if (Number.isFinite(root.x) && Number.isFinite(root.y)) {
        return { x: root.x, y: root.y };
      }
    }

    // Fallback for environments without a screen CTM: the camera rect maps
    // 1:1 to the artboard surface because the viewBox aspect ratio matches it.
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: camera.x + (clientX - rect.left) / effectiveViewport.zoom,
      y: camera.y + (clientY - rect.top) / effectiveViewport.zoom,
    };
  };

  const beginPinDrag = (
    event: ReactPointerEvent<SVGGElement>,
    pin: Pin,
  ): void => {
    if (event.button !== 0 || tool === 'pan' || spacePan) return;
    event.preventDefault();
    event.stopPropagation();
    onSelectPin(pin.id);
    if (pin.fixed) return;

    onBeginPinDrag(pin.id);
    event.currentTarget.setPointerCapture(event.pointerId);
    pinDragRef.current = {
      pointerId: event.pointerId,
      pinId: pin.id,
      startPosition: { x: pin.position.x, y: pin.position.y },
    };
    onDragReadout({ x: pin.position.x, y: pin.position.y });
    setPinDragging(pin.id);
  };

  const movePinDrag = (
    event: ReactPointerEvent<SVGGElement>,
    pin: Pin,
  ): void => {
    const drag = pinDragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId || drag.pinId !== pin.id) return;
    const point = screenToRoot(event.clientX, event.clientY);
    if (point === null) return;
    onDragReadout(point);
    onMovePin(drag.pinId, point.x, point.y);
  };

  const endPinDrag = (
    event: ReactPointerEvent<SVGGElement>,
    pin: Pin,
  ): void => {
    const drag = pinDragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId || drag.pinId !== pin.id) return;
    pinDragRef.current = null;
    setPinDragging(null);
    onDragReadout(null);
    onEndPinDrag();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const beginPan = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const wantsPan = event.button === 1 || (event.button === 0 && (tool === 'pan' || spacePan));
    if (artwork === null || !wantsPan) return;

    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startViewport: effectiveViewport,
    };
    setDragging(true);
  };

  const onSurfacePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const wantsPan = event.button === 1 || (event.button === 0 && (tool === 'pan' || spacePan));
    if (wantsPan) {
      beginPan(event);
      return;
    }
    if (event.button !== 0 || artwork === null) return;

    if (tool === 'add-pin') {
      event.preventDefault();
      const point = screenToRoot(event.clientX, event.clientY);
      if (point !== null) onAddPin(point.x, point.y);
      return;
    }

    if (tool === 'select') onSelectPin(null);
  };

  const movePan = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;

    onViewportChange(
      panBy(drag.startViewport, event.clientX - drag.startX, event.clientY - drag.startY),
    );
  };

  const endPan = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const wheelZoom = (event: ReactWheelEvent<HTMLDivElement>): void => {
    if (artwork === null) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const factor = Math.exp(-event.deltaY * 0.0015);
    onViewportChange(
      zoomAtPoint(
        effectiveViewport,
        factor,
        event.clientX - rect.left,
        event.clientY - rect.top,
        rect.width,
        rect.height,
      ),
    );
  };

  const panMode = artwork !== null && (tool === 'pan' || spacePan);
  const surfaceClass = [
    'artboard-surface',
    panMode ? 'artboard-surface--pan' : '',
    tool === 'add-pin' && !panMode ? 'artboard-surface--add-pin' : '',
    dragging ? 'artboard-surface--dragging' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="artboard-host" ref={mainRef}>
      {artwork === null ? (
        <div className="artboard-empty" data-testid="artboard-empty">
          {phase === 'loading' ? (
            <div className="artboard-loading" data-testid="import-loading" role="status">
              <span className="artboard-loading__mark" aria-hidden="true" />
              <p>Importing and meshing…</p>
              <p className="panel__hint">Sanitizing, parsing, then generating the shape-following mesh.</p>
            </div>
          ) : phase === 'error' ? (
            <div className="artboard-error" data-testid="import-error" role="alert">
              <h2>Import failed</h2>
              <p>{errorMessage ?? 'The SVG could not be imported.'}</p>
              <p className="panel__hint">Fix the file and import again, or choose another SVG.</p>
              <div className="artboard-error__actions">
                <button
                  type="button"
                  className="ui-button ui-button--primary"
                  onClick={onOpenSvg}
                  data-testid="error-open-svg"
                >
                  Choose another SVG…
                </button>
              </div>
            </div>
          ) : (
            <div className="artboard-intro">
              <h2>No artwork loaded</h2>
              <div
                className="artboard-intro__actions"
                role="group"
                aria-label="Start a document"
              >
                <button
                  type="button"
                  className="ui-button ui-button--primary"
                  onClick={onOpenSvg}
                  data-testid="empty-open-svg"
                >
                  Open SVG…
                </button>
                <button
                  type="button"
                  className="ui-button"
                  onClick={onLoadRig}
                  data-testid="empty-load-rig"
                >
                  Load Rig…
                </button>
              </div>
              <p className="artboard-intro__hint">or drop an .svg file anywhere</p>
            </div>
          )}
        </div>
      ) : (
        <div
          className={surfaceClass}
          data-testid="artboard-surface"
          onPointerDown={onSurfacePointerDown}
          onPointerMove={movePan}
          onPointerUp={endPan}
          onPointerCancel={endPan}
          onLostPointerCapture={endPan}
          onWheel={wheelZoom}
        >
          <svg
            className="artboard-canvas"
            viewBox={`${camera.x} ${camera.y} ${camera.width} ${camera.height}`}
            preserveAspectRatio="xMidYMid meet"
            data-testid="artboard-svg"
            aria-label={`Artboard showing ${artwork.fileName}`}
            ref={canvasRef}
          >
            <rect
              className="artboard-page"
              data-testid="artboard-page"
              x={artwork.workingViewBox.x}
              y={artwork.workingViewBox.y}
              width={artwork.workingViewBox.width}
              height={artwork.workingViewBox.height}
              vectorEffect="non-scaling-stroke"
            />
            <g
              className="artwork-layer"
              data-testid="artwork-layer"
              aria-label="Imported artwork"
              ref={artworkHostRef}
            />
            {meshVisible && (
              <g className="mesh-overlay" data-testid="mesh-overlay" aria-hidden="true">
                <path
                  className="mesh-wireframe"
                  data-testid="mesh-wireframe"
                  d={wireframePath}
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            )}
            {rig !== null && (
              <PinLayer
                pins={rig.session.pins}
                selectedPinId={rig.selectedPinId}
                zoom={effectiveViewport.zoom}
                interactive={!panMode}
                draggingPinId={pinDragging}
                onPinPointerDown={beginPinDrag}
                onPinPointerMove={movePinDrag}
                onPinPointerEnd={endPinDrag}
              />
            )}
          </svg>

        </div>
      )}
    </div>
  );
}
