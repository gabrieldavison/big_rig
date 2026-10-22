/**
 * Animation demo entry point.
 *
 * Loads the canonical paired fixtures through the public core API, applies the
 * editor's fresh-import mesh and solver defaults, resets the session to rest,
 * mounts the artwork once through the shared view layer, and starts a small
 * timeline that animates pin offsets.
 */

import {
  DEFAULT_MESH_OPTIONS,
  DEFAULT_SOLVER_OPTIONS,
  loadRig,
  type RigSession,
} from '@big-rig/core';
import { mountRig, type RigView } from '@big-rig/view';

import { createPinOverlay } from './artwork';
import { buildClips } from './clips';
import { AnimationDemo } from './demo';
import {
  FIXTURE_RIG_JSON,
  FIXTURE_SOURCE_SVG,
} from './fixtures';
import { createShell, type DemoShell } from './ui';
import type { PinOffset } from './animation';

import './styles.css';

declare global {
  interface Window { bigRigView?: RigView }
}

const app = document.querySelector<HTMLElement>('#app');
if (app === null) {
  throw new Error('Animation demo root element "#app" is missing from index.html.');
}

const shell = createShell(app);
void bootstrap(shell);

function formatError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/** Read the rig's stored pose as offsets from each pin's rest position. */
function savedPoseOffsets(session: RigSession): Record<string, PinOffset> {
  const offsets: Record<string, PinOffset> = {};
  for (const pin of session.pins) {
    if (pin.fixed) continue;
    offsets[pin.id] = [
      pin.position.x - pin.rest.x,
      pin.position.y - pin.rest.y,
    ];
  }
  return offsets;
}

async function bootstrap(demoShell: DemoShell): Promise<void> {
  try {
    const session = await loadRig({
      svg: FIXTURE_SOURCE_SVG,
      rig: FIXTURE_RIG_JSON,
      allowSourceMismatch: false,
    });

    // Match the editor's fresh-import defaults instead of the rig's stored mesh
    // and solver. The rebuild preserves the stored pins and saved pose.
    session.rebuildMesh(DEFAULT_MESH_OPTIONS);
    session.setSolverOptions(DEFAULT_SOLVER_OPTIONS);

    // The rig stores a static pose. Capture it as a reusable clip, then start
    // the animation from the true rest pose.
    const saved = savedPoseOffsets(session);
    session.resetPose();

    const view = mountRig({ session, container: demoShell.stage });
    if (view.pathCount === 0) {
      throw new Error(
        'The loaded artwork had no rendered paths that could be mapped to the engine.',
      );
    }

    const overlay = createPinOverlay(view.root, session.pins);
    const clips = buildClips(saved);

    demoShell.setBadges({
      solver: `${session.solver.type.toUpperCase()} · ${session.pins.length} pins`,
      mesh: `${session.mesh.vertices.length} verts · ${session.mesh.triangles.length} tris`,
      paths: `${view.pathCount} paths patched`,
    });

    // Demo-only automation surface for the browser contract suite (task 09),
    // like `window.bigRig` in the runtime example. `RigView` exposes its
    // session by contract; this hook is not part of a public host API.
    window.bigRigView = view;

    const demo = new AnimationDemo({ session, clips, shell: demoShell, view, overlay });
    demo.start();
    demoShell.showReady();
  } catch (error) {
    demoShell.showError(formatError(error));
  }
}
