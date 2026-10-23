/**
 * Simplest possible big_rig animation: load, mount once, animate named groups.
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
  // Group translation is rest-relative, so repeated frames do not accumulate
  // drift. Fixed pins (Torso and Chest) are skipped. If a pin ever belongs to
  // both groups, the last group call wins for that frame.
  session.translateGroup('Hands', Math.sin(t * 2) * 4, Math.cos(t * 2) * 4);
  session.translateGroup('Lower Body', Math.sin(t * 1.3) * 2, Math.cos(t * 1.3) * 2);
  // One warm-started solve step per frame; groups are ordinary pin movement.
  view.render({ mode: 'interactive' });
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
