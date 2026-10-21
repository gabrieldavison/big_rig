import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';

import type { Pin } from '@big-rig/core';

/** Pin hit/visual sizes in screen pixels; converted to user units with `zoom`. */
export const PIN_RADIUS_PX = 7;
export const PIN_HIT_RADIUS_PX = 13;

interface PinLayerProps {
  pins: readonly Pin[];
  /** Every selected pin id (multi-selection aware). */
  selectedPinIds: readonly string[];
  /** Current screen pixels per root viewBox unit. */
  zoom: number;
  /** False in pan mode so the layer does not steal background drags. */
  interactive: boolean;
  draggingPinId: string | null;
  onPinPointerDown(event: ReactPointerEvent<SVGGElement>, pin: Pin): void;
  onPinPointerMove(event: ReactPointerEvent<SVGGElement>, pin: Pin): void;
  onPinPointerEnd(event: ReactPointerEvent<SVGGElement>, pin: Pin): void;
  onPinKeyDown(event: ReactKeyboardEvent<SVGGElement>, pin: Pin): void;
}

/**
 * Pins in artboard/root coordinate space.
 *
 * Radii are divided by the viewport zoom so the targets stay the same visual
 * size at every zoom level; strokes also use `vector-effect: non-scaling-stroke`.
 * Movable pins are circles/target rings, fixed pins are squares with a cross so
 * state is conveyed by shape as well as color. Every selected pin gets an outer
 * focus ring and `data-pin-selected`.
 */
export function PinLayer({
  pins,
  selectedPinIds,
  zoom,
  interactive,
  draggingPinId,
  onPinPointerDown,
  onPinPointerMove,
  onPinPointerEnd,
  onPinKeyDown,
}: PinLayerProps) {
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const radius = PIN_RADIUS_PX / safeZoom;
  const hitRadius = PIN_HIT_RADIUS_PX / safeZoom;
  const focusRadius = radius * 1.85;
  const mark = radius * 0.55;

  return (
    <g
      className="pin-layer"
      data-testid="pin-layer"
      aria-label="Pins"
      style={{ pointerEvents: interactive ? 'auto' : 'none' }}
    >
      {pins.map((pin) => {
        const selected = selectedPinIds.includes(pin.id);
        const dragging = pin.id === draggingPinId;
        const className = [
          'pin',
          pin.fixed ? 'pin--fixed' : 'pin--movable',
          selected ? 'pin--selected' : '',
          dragging ? 'pin--dragging' : '',
        ]
          .filter(Boolean)
          .join(' ');

        return (
          <g
            key={pin.id}
            className={className}
            data-testid={`pin-${pin.id}`}
            data-pin-id={pin.id}
            data-pin-fixed={pin.fixed}
            data-pin-selected={selected}
            transform={`translate(${pin.position.x} ${pin.position.y})`}
            role="button"
            tabIndex={0}
            aria-label={`${pin.name} (${pin.fixed ? 'fixed' : 'movable'})`}
            aria-pressed={selected}
            onKeyDown={(event) => onPinKeyDown(event, pin)}
            onPointerDown={(event) => onPinPointerDown(event, pin)}
            onPointerMove={(event) => onPinPointerMove(event, pin)}
            onPointerUp={(event) => onPinPointerEnd(event, pin)}
            onPointerCancel={(event) => onPinPointerEnd(event, pin)}
            onLostPointerCapture={(event) => onPinPointerEnd(event, pin)}
          >
            {selected &&
              (pin.fixed ? (
                <rect
                  className="pin__focus"
                  x={-focusRadius}
                  y={-focusRadius}
                  width={focusRadius * 2}
                  height={focusRadius * 2}
                  vectorEffect="non-scaling-stroke"
                />
              ) : (
                <circle
                  className="pin__focus"
                  r={focusRadius}
                  vectorEffect="non-scaling-stroke"
                />
              ))}

            {pin.fixed ? (
              <>
                <rect
                  className="pin__hit"
                  x={-hitRadius}
                  y={-hitRadius}
                  width={hitRadius * 2}
                  height={hitRadius * 2}
                />
                <rect
                  className="pin__anchor"
                  x={-radius}
                  y={-radius}
                  width={radius * 2}
                  height={radius * 2}
                  vectorEffect="non-scaling-stroke"
                />
                <path
                  className="pin__anchor-mark"
                  d={`M${-mark} 0H${mark}M0 ${-mark}V${mark}`}
                  vectorEffect="non-scaling-stroke"
                />
              </>
            ) : (
              <>
                <circle className="pin__hit" r={hitRadius} />
                <circle
                  className="pin__ring"
                  r={radius}
                  vectorEffect="non-scaling-stroke"
                />
                <circle className="pin__dot" r={radius * 0.32} />
              </>
            )}
          </g>
        );
      })}
    </g>
  );
}
