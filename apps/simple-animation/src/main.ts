/**
 * Simplest possible big_rig animation: load, mount once, animate named groups.
 */

import { loadRig } from "@big-rig/core";
import { mountRig } from "@big-rig/view";

import svgText1 from "../../../fixtures/simple/first.svg?raw";
import rigJson1 from "../../../fixtures/simple/first.rig.json?raw";

import svgText2 from "../../../fixtures/simple/tree.svg?raw";
import rigJson2 from "../../../fixtures/simple/tree.rig.json?raw";

const stage = document.querySelector<HTMLElement>("#stage");
if (stage === null) {
  throw new Error(
    'Simple animation root element "#stage" is missing from index.html.',
  );
}

const session1 = await loadRig({ svg: svgText1, rig: rigJson1 });
const view1 = mountRig({ session: session1, container: stage });

const session2 = await loadRig({ svg: svgText2, rig: rigJson2 });
const view2 = await mountRig({ session: session2, container: stage });

// Start from the converged rest pose so the first visible frame is deterministic.
session1.resetPose();
view1.render();

session2.resetPose();
view2.render();

const startedAt = performance.now();

function frame(now: number): void {
  const t = (now - startedAt) / 1000;
  // Group translation is rest-relative, so repeated frames do not accumulate
  // drift. Fixed pins (Torso and Chest) are skipped. If a pin ever belongs to
  // both groups, the last group call wins for that frame.
  // session.translateGroup('Hands', Math.sin(t * 2) * 4, Math.cos(t * 2) * 4);
  // session.translateGroup('Lower Body', Math.sin(t * 1.3) * 2, Math.cos(t * 1.3) * 2);
  // One warm-started solve step per frame; groups are ordinary pin movement.

  session1.translateGroup(
    "left_wall",
    Math.sin(t * 2) * 40,
    Math.cos(t * 2) * 40,
  );
  session1.translateGroup(
    "right_wall",
    Math.sin(t * 1.3) * 100,
    Math.cos(t * 1.3) * 100,
  );

  session1.translateGroup("horizon_line", 0, -1000);
  view1.render({ mode: "interactive" });
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
