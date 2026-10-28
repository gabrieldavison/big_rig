import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

import type { Pin, Vec2 } from '@big-rig/core';

import { meshWireframePath } from '../artboard/meshPath';
import { clearArtwork, mountArtwork } from '../import/mountArtwork';
import type {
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
  meshVisible: boolean;
  viewport: ViewportState;
  rig: RigEditorState | null;
  onViewportChange: (viewport: ViewportState) => void;
  onMountError: (message: string) => void;
  onOpenSvg: () => void;
  onLoadRig: () => void;
  onDragReadout: (point: Vec2 | null) => void;
  onSelectPin: (id: string | null) => void;
  onSelectPins: (ids: readonly string[]) => void;
  onTogglePinSelection: (id: string) => void;
  onAddPin: (x: number, y: number) => void;
  onBeginPinDrag: (id: string) => void;
  /** Move every selected movable pin by the same root-coordinate pose. */
  onMovePins: (positions: Readonly<Record<string, readonly [number, number]>>) => void;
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
  /** Pointer position at pointer-down, in root coordinates. */
  startPoint: Vec2;
  /** Drag-start positions of every movable pin in the dragged group. */
  startPositions: ReadonlyMap<string, Vec2>;
  /** Selection size at pointer-down (including fixed pins). */
  groupSize: number;
  /** True once any pointer move produced a non-zero delta. */
  moved: boolean;
}

interface MarqueeDrag {
  pointerId: number;
  /** Root-space start/current points used for the final pin hit test. */
  start: Vec2;
  current: Vec2;
  /** Surface-local CSS-pixel points used to draw the HTML overlay. */
  startClient: Vec2;
  currentClient: Vec2;
  surfaceLeft: number;
  surfaceTop: number;
  /** Cached screen→root transform; valid only for {@link viewportKey}. */
  inverseMatrix: DOMMatrix | null;
  /** Camera signature at drag start, so a mid-drag pan/zoom cancels safely. */
  viewportKey: string;
}

interface MarqueeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function marqueeRect(start: Vec2, end: Vec2): MarqueeRect {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  };
}

function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest('input, textarea, select, button, a, [contenteditable="true"]') !== null
  );
}

/** Text entry keeps every keystroke; Space belongs to the caret there. */
function isTextEntryTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest('input, textarea, select, [contenteditable="true"]') !== null
  );
}

export function Artboard({
  artwork,
  phase,
  errorMessage,
  meshVisible,
  viewport,
  rig,
  onViewportChange,
  onMountError,
  onOpenSvg,
  onLoadRig,
  onDragReadout,
  onSelectPin,
  onSelectPins,
  onTogglePinSelection,
  onAddPin,
  onBeginPinDrag,
  onMovePins,
  onEndPinDrag,
  onCancelPinDrag,
}: ArtboardProps) {
  const mainRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<SVGSVGElement>(null);
  const artworkHostRef = useRef<SVGGElement>(null);
  const mountedPathsRef = useRef<SVGPathElement[]>([]);
  const dragRef = useRef<PanDrag | null>(null);
  const pinDragRef = useRef<PinDrag | null>(null);
  const marqueeRef = useRef<MarqueeDrag | null>(null);
  const marqueeRectRef = useRef<HTMLDivElement>(null);
  const marqueeFrameRef = useRef<number | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [dragging, setDragging] = useState(false);
  const [pinDragging, setPinDragging] = useState<string | null>(null);
  const [marqueeVisible, setMarqueeVisible] = useState(false);
  /**
   * Space held: the artboard is in temporary pan mode (grab cursor, pin layer
   * non-interactive) so a Space+left-drag pans instead of editing pins.
   */
  const [spacePan, setSpacePan] = useState(false);
  /** True while the pointer is over the artboard, so Space can mean pan there. */
  const pointerOverRef = useRef(false);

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
      if (event.code !== 'Space') return;
      // Text fields keep Space for the caret. A focused button/link keeps Space
      // too, unless the pointer is over the artboard: then the user is aiming at
      // the canvas, so Space arms pan instead of re-activating that control.
      if (isTextEntryTarget(event.target)) return;
      if (!pointerOverRef.current && isEditableTarget(event.target)) return;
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

  // Keep the latest camera and callback reachable from the native wheel
  // listener, which is attached once per artwork rather than re-created on
  // every viewport change.
  const wheelStateRef = useRef({ viewport: effectiveViewport, onViewportChange });
  wheelStateRef.current = { viewport: effectiveViewport, onViewportChange };

  useEffect(() => {
    const surface = surfaceRef.current;
    if (artwork === null || surface === null) return;

    const onWheel = (event: WheelEvent): void => {
      const state = wheelStateRef.current;
      const rect = surface.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      let deltaX = event.deltaX;
      let deltaY = event.deltaY;
      if (event.deltaMode === 1) {
        // WheelEvent.DOM_DELTA_LINE
        deltaX *= 16;
        deltaY *= 16;
      } else if (event.deltaMode === 2) {
        // WheelEvent.DOM_DELTA_PAGE
        deltaX *= rect.width;
        deltaY *= rect.height;
      }
      if (deltaX === 0 && deltaY === 0) return;

      // Browsers synthesize ctrlKey=true for trackpad pinch, so ctrl/meta
      // wheel is the zoom gesture; a plain wheel pans the artboard. Pinch
      // deltas are much smaller than wheel notches, so use a higher
      // sensitivity and clamp each event to avoid jumps.
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        if (deltaY === 0) return;
        const factor = Math.min(1.3, Math.max(1 / 1.3, Math.exp(-deltaY * 0.01)));
        state.onViewportChange(
          zoomAtPoint(
            state.viewport,
            factor,
            event.clientX - rect.left,
            event.clientY - rect.top,
            rect.width,
            rect.height,
          ),
        );
        return;
      }

      event.preventDefault();
      // Negative deltas make the camera follow the fingers: scrolling down
      // moves the artwork up, matching natural trackpad scrolling.
      state.onViewportChange(panBy(state.viewport, -deltaX, -deltaY));
    };

    // React 19 delegates onWheel as passive, so preventDefault would be a no-op
    // there. A native non-passive listener keeps page scroll/browser zoom off.
    surface.addEventListener('wheel', onWheel, { passive: false });
    return () => surface.removeEventListener('wheel', onWheel);
  }, [artwork]);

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

  // Escape cancels a pin drag by restoring the drag-start position, and cancels
  // an in-progress selection marquee. Capture on window so this runs before the
  // app-level Escape (clear selection) handler.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      if (marqueeRef.current !== null) {
        marqueeRef.current = null;
        cancelMarqueeFrame();
        setMarqueeVisible(false);
        event.preventDefault();
        event.stopPropagation();
        return;
      }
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

  const onPinKeyDown = (
    event: ReactKeyboardEvent<SVGGElement>,
    pin: Pin,
  ): void => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.shiftKey) {
      onTogglePinSelection(pin.id);
      return;
    }
    onSelectPin(pin.id);
  };

  const beginPinDrag = (
    event: ReactPointerEvent<SVGGElement>,
    pin: Pin,
  ): void => {
    // Temporary pan: let the event bubble to the surface so the gesture pans
    // the artboard instead of grabbing the pin.
    if (event.button !== 0 || spacePan) return;
    event.preventDefault();
    event.stopPropagation();

    const selectedIds = rig?.selectedPinIds ?? [];
    // Shift+click toggles the pin in/out of the selection; it never starts a
    // drag.
    if (event.shiftKey) {
      onTogglePinSelection(pin.id);
      return;
    }

    const alreadySelected = selectedIds.includes(pin.id);
    // Fixed pins cannot be dragged, so a plain click always selects just them.
    if (pin.fixed) {
      onSelectPin(pin.id);
      return;
    }
    // Pointer-down on an unselected pin starts a fresh single selection;
    // pointer-down on an already-selected pin keeps the group for a group drag.
    if (!alreadySelected) onSelectPin(pin.id);

    const startPoint = screenToRoot(event.clientX, event.clientY);
    if (startPoint === null) return;

    const groupIds = alreadySelected ? selectedIds : [pin.id];
    const startPositions = new Map<string, Vec2>();
    for (const candidate of rig?.session.pins ?? []) {
      if (candidate.fixed || !groupIds.includes(candidate.id)) continue;
      startPositions.set(candidate.id, {
        x: candidate.position.x,
        y: candidate.position.y,
      });
    }
    if (!startPositions.has(pin.id)) {
      startPositions.set(pin.id, { x: pin.position.x, y: pin.position.y });
    }

    onBeginPinDrag(pin.id);
    event.currentTarget.setPointerCapture(event.pointerId);
    pinDragRef.current = {
      pointerId: event.pointerId,
      pinId: pin.id,
      startPoint,
      startPositions,
      groupSize: groupIds.length,
      moved: false,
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
    const dx = point.x - drag.startPoint.x;
    const dy = point.y - drag.startPoint.y;
    if (!drag.moved && dx === 0 && dy === 0) return;
    drag.moved = true;

    const positions: Record<string, [number, number]> = {};
    for (const [id, start] of drag.startPositions) {
      positions[id] = [start.x + dx, start.y + dy];
    }
    onDragReadout(point);
    onMovePins(positions);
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
    // A press without movement on an already-selected pin collapses the group
    // to that single pin (the group is only kept so it can be dragged).
    if (!drag.moved && drag.groupSize > 1) onSelectPin(drag.pinId);
    onEndPinDrag();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  /**
   * The marquee is an HTML overlay, not an SVG child. Mutating a rect inside the
   * artwork SVG invalidates the whole SVG tree; on heavy imported artwork that
   * made dragging visibly slow. Updates are also coalesced to one per frame.
   */
  const applyMarqueeOverlay = (drag: MarqueeDrag): void => {
    const element = marqueeRectRef.current;
    if (element === null) return;
    const x = Math.min(drag.startClient.x, drag.currentClient.x);
    const y = Math.min(drag.startClient.y, drag.currentClient.y);
    const width = Math.abs(drag.currentClient.x - drag.startClient.x);
    const height = Math.abs(drag.currentClient.y - drag.startClient.y);
    element.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    element.style.width = `${width}px`;
    element.style.height = `${height}px`;
  };

  const cancelMarqueeFrame = (): void => {
    if (marqueeFrameRef.current === null) return;
    cancelAnimationFrame(marqueeFrameRef.current);
    marqueeFrameRef.current = null;
  };

  const scheduleMarqueeOverlay = (): void => {
    if (marqueeFrameRef.current !== null) return;
    marqueeFrameRef.current = requestAnimationFrame(() => {
      marqueeFrameRef.current = null;
      const drag = marqueeRef.current;
      if (drag !== null) applyMarqueeOverlay(drag);
    });
  };

  useEffect(() => cancelMarqueeFrame, []);

  const rootPointForClient = (
    drag: MarqueeDrag,
    clientX: number,
    clientY: number,
  ): Vec2 | null => {
    const point =
      drag.inverseMatrix === null
        ? screenToRoot(clientX, clientY)
        : new DOMPoint(clientX, clientY).matrixTransform(drag.inverseMatrix);
    if (point === null || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      return null;
    }
    return { x: point.x, y: point.y };
  };

  const marqueeViewportKey = `${camera.x}|${camera.y}|${camera.width}|${camera.height}|${effectiveViewport.zoom}`;

  const beginMarquee = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const point = screenToRoot(event.clientX, event.clientY);
    if (point === null) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const surfaceRect = event.currentTarget.getBoundingClientRect();
    const clientPoint = {
      x: event.clientX - surfaceRect.left,
      y: event.clientY - surfaceRect.top,
    };
    const screenMatrix = canvasRef.current?.getScreenCTM() ?? null;
    marqueeRef.current = {
      pointerId: event.pointerId,
      start: point,
      current: point,
      startClient: clientPoint,
      currentClient: clientPoint,
      surfaceLeft: surfaceRect.left,
      surfaceTop: surfaceRect.top,
      inverseMatrix: screenMatrix === null ? null : screenMatrix.inverse(),
      viewportKey: marqueeViewportKey,
    };
    setMarqueeVisible(true);
  };

  const marqueeViewportChanged = (drag: MarqueeDrag): boolean =>
    drag.viewportKey !== marqueeViewportKey;

  const updateMarquee = (event: ReactPointerEvent<HTMLDivElement>): boolean => {
    const drag = marqueeRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return false;
    // A wheel/keyboard zoom, fit, or resize changes the screen→root mapping.
    // Discard the marquee rather than mixing coordinate spaces.
    if (marqueeViewportChanged(drag)) {
      marqueeRef.current = null;
      cancelMarqueeFrame();
      setMarqueeVisible(false);
      return true;
    }
    const point = rootPointForClient(drag, event.clientX, event.clientY);
    if (point === null) return true;
    drag.current = point;
    drag.currentClient = {
      x: event.clientX - drag.surfaceLeft,
      y: event.clientY - drag.surfaceTop,
    };
    scheduleMarqueeOverlay();
    return true;
  };

  /** Add every pin whose centre falls inside the marquee to the selection. */
  const finishMarquee = (drag: MarqueeDrag): void => {
    if (rig === null) return;
    const { x, y, width, height } = marqueeRect(drag.start, drag.current);
    const inside = rig.session.pins
      .filter(
        (pin) =>
          pin.position.x >= x &&
          pin.position.x <= x + width &&
          pin.position.y >= y &&
          pin.position.y <= y + height,
      )
      .map((pin) => pin.id);
    if (inside.length === 0) return;
    const next = [...rig.selectedPinIds];
    for (const id of inside) {
      if (!next.includes(id)) next.push(id);
    }
    onSelectPins(next);
  };

  const endMarquee = (event: ReactPointerEvent<HTMLDivElement>): boolean => {
    const drag = marqueeRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return false;
    const point = rootPointForClient(drag, event.clientX, event.clientY);
    if (point !== null) drag.current = point;
    marqueeRef.current = null;
    cancelMarqueeFrame();
    setMarqueeVisible(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (!marqueeViewportChanged(drag)) finishMarquee(drag);
    return true;
  };

  /** Pointer cancellation discards the marquee instead of committing it. */
  const cancelMarquee = (event: ReactPointerEvent<HTMLDivElement>): boolean => {
    const drag = marqueeRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return false;
    marqueeRef.current = null;
    cancelMarqueeFrame();
    setMarqueeVisible(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    return true;
  };

  /**
   * One predicate for pan intent: middle-drag, right-drag, or a left-drag with
   * Space held for temporary pan.
   */
  const wantsPanGesture = (
    event: ReactPointerEvent<HTMLDivElement>,
  ): boolean =>
    event.button === 1 || event.button === 2 || (event.button === 0 && spacePan);

  const beginPan = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (artwork === null || !wantsPanGesture(event)) return;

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
    // Space is the temporary-pan key, but it also activates a focused button.
    // Pressing the artwork is an explicit move to the canvas, so drop focus from
    // a focused control first; text fields keep their focus and caret.
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest('button, a') !== null) {
      active.blur();
    }
    if (wantsPanGesture(event)) {
      beginPan(event);
      return;
    }
    if (event.button !== 0 || artwork === null) return;
    // A second button pressed during an active pan must not deselect or start a
    // marquee (`buttons` counts every button still held, not just this one).
    if (event.buttons !== 1) return;

    // Shift+drag on empty canvas draws a marquee that adds to the selection.
    if (event.shiftKey) {
      beginMarquee(event);
      return;
    }
    onSelectPin(null);
  };

  /**
   * Double-clicking the artwork inserts a pin at the inverse-mapped root point,
   * so a posed insertion still preserves the current pose. A double-click on an
   * existing pin, while Space arms temporary pan, with a modifier held, with no
   * artwork, or during any drag is ignored.
   */
  const onSurfaceDoubleClick = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (artwork === null || spacePan) return;
    if (event.altKey || event.shiftKey) return;
    if (
      event.target instanceof Element &&
      event.target.closest('[data-pin-id]') !== null
    ) {
      return;
    }
    if (
      dragRef.current !== null ||
      marqueeRef.current !== null ||
      pinDragRef.current !== null
    ) {
      return;
    }
    const point = screenToRoot(event.clientX, event.clientY);
    if (point === null) return;
    onAddPin(point.x, point.y);
  };

  /**
   * Suppress the surface context menu so right-drag panning stays usable;
   * artwork is loaded only while this surface exists.
   */
  const onSurfaceContextMenu = (event: ReactMouseEvent<HTMLDivElement>): void => {
    event.preventDefault();
  };

  /**
   * A right-drag is also a context-menu trigger. Cancel that menu at the
   * document level while a pan is active or temporary pan is armed, so it
   * cannot interrupt the drag even when the event is retargeted away from the
   * surface.
   */
  useEffect(() => {
    const onContextMenu = (event: MouseEvent): void => {
      if (spacePan || dragRef.current !== null) event.preventDefault();
    };
    document.addEventListener('contextmenu', onContextMenu, true);
    return () => document.removeEventListener('contextmenu', onContextMenu, true);
  }, [spacePan]);

  const onSurfacePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (updateMarquee(event)) return;
    movePan(event);
  };

  const onSurfacePointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (endMarquee(event)) return;
    endPan(event);
  };

  const onSurfacePointerCancel = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (cancelMarquee(event)) return;
    endPan(event);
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
    // Keep panning while another button is still held; the final release ends it.
    if (event.buttons !== 0) return;
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const panMode = spacePan;
  const surfaceClass = [
    'artboard-surface',
    panMode ? 'artboard-surface--pan' : '',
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
          ref={surfaceRef}
          onPointerEnter={() => {
            pointerOverRef.current = true;
          }}
          onPointerLeave={() => {
            pointerOverRef.current = false;
          }}
          onPointerDown={onSurfacePointerDown}
          onDoubleClick={onSurfaceDoubleClick}
          onContextMenu={onSurfaceContextMenu}
          onPointerMove={onSurfacePointerMove}
          onPointerUp={onSurfacePointerUp}
          onPointerCancel={onSurfacePointerCancel}
          onLostPointerCapture={onSurfacePointerCancel}
        >
          <svg
            className="artboard-canvas"
            viewBox={`${camera.x} ${camera.y} ${camera.width} ${camera.height}`}
            preserveAspectRatio="xMidYMid meet"
            data-testid="artboard-svg"
            aria-label={`Artboard showing ${artwork.fileName}`}
            ref={canvasRef}
          >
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
                selectedPinIds={rig.selectedPinIds}
                zoom={effectiveViewport.zoom}
                interactive={!spacePan && !dragging}
                draggingPinId={pinDragging}
                onPinPointerDown={beginPinDrag}
                onPinPointerMove={movePinDrag}
                onPinPointerEnd={endPinDrag}
                onPinKeyDown={onPinKeyDown}
              />
            )}
          </svg>
          {marqueeVisible && (
            <div
              ref={(element) => {
                marqueeRectRef.current = element;
                const drag = marqueeRef.current;
                if (element !== null && drag !== null) applyMarqueeOverlay(drag);
              }}
              className="selection-marquee"
              data-testid="selection-marquee"
              aria-hidden="true"
            />
          )}
        </div>
      )}
    </div>
  );
}
