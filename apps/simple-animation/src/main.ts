/**
 * Simplest possible big_rig animation: load, mount once, animate pin offsets.
 */

import { loadRig } from '@big-rig/core';
import { mountRig } from '@big-rig/view';

import svgText from '../../../fixtures/ink-gesture.svg?raw';
import rigJson from '../../../fixtures/ink-gesture.rig.json?raw';

const stage = document.querySelector<HTMLElement>('#stage');
if (stage === null) {
  throw new Error('Simple animation root element "#stage" is missing from index.html.');
}

const session = await loadRig({ svg: svgText, rig: rigJson });
const view = mountRig({ session, container: stage });

// Start from the converged rest pose so the first visible frame is deterministic.
session.resetPose();
view.render();

const startedAt = performance.now();

function frame(now: number): void {
  const t = (now - startedAt) / 1000;
  const positions: Record<string, [number, number]> = {};
  for (const pin of session.pins) {
    if (pin.fixed) continue;
    // Pins are always expressed as absolute positions offset from their rest point.
    positions[pin.id] = [
      pin.rest.x + Math.sin(t * 2) * 4,
      pin.rest.y + Math.cos(t * 2) * 4,
    ];
  }
  // `interactive` is the fast path: one warm-started solve step per frame.
  view.setPins(positions, { mode: 'interactive' });
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
