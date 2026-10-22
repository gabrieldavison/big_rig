/**
 * Pin overlay for the animation demo.
 *
 * Mounting, sanitizing, and path pairing now live in `@big-rig/view`; this
 * module only adds the rest ghosts and live pin markers on top of the mounted
 * artwork root.
 */

import type { Pin } from '@big-rig/core';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/** Pin overlay plus its per-frame update hook. */
export interface PinOverlay {
  readonly group: SVGGElement;
  update(pins: readonly Pin[]): void;
}

/** Add rest ghosts and live pin markers on top of the artwork. */
export function createPinOverlay(root: SVGSVGElement, pins: readonly Pin[]): PinOverlay {
  const group = document.createElementNS(SVG_NAMESPACE, 'g') as SVGGElement;
  group.setAttribute('class', 'pin-overlay');
  group.setAttribute('aria-hidden', 'true');

  const currentMarkers = new Map<string, SVGCircleElement>();

  for (const pin of pins) {
    const rest = document.createElementNS(SVG_NAMESPACE, 'circle') as SVGCircleElement;
    rest.setAttribute('class', `pin-rest${pin.fixed ? ' pin-rest--fixed' : ''}`);
    rest.setAttribute('r', '1.15');
    rest.setAttribute('cx', String(pin.rest.x));
    rest.setAttribute('cy', String(pin.rest.y));

    const current = document.createElementNS(SVG_NAMESPACE, 'circle') as SVGCircleElement;
    current.setAttribute('class', `pin-current${pin.fixed ? ' pin-current--fixed' : ''}`);
    current.setAttribute('r', '0.7');
    current.setAttribute('cx', String(pin.position.x));
    current.setAttribute('cy', String(pin.position.y));

    const title = document.createElementNS(SVG_NAMESPACE, 'title');
    title.textContent = `${pin.name} (${pin.id})${pin.fixed ? ' — fixed' : ''}`;
    current.appendChild(title);

    group.append(rest, current);
    currentMarkers.set(pin.id, current);
  }

  root.append(group);

  return {
    group,
    update(nextPins: readonly Pin[]): void {
      for (const pin of nextPins) {
        const marker = currentMarkers.get(pin.id);
        if (marker === undefined) continue;
        marker.setAttribute('cx', String(pin.position.x));
        marker.setAttribute('cy', String(pin.position.y));
      }
    },
  };
}
