/**
 * Simplest possible big_rig project animation: load two v3 projects, mount every
 * visible layer into its own placement group, and animate named groups.
 *
 * The outer SVG uses the first project's artboard. A project with a different
 * artboard is rendered inside its own nested artboard `<svg>` instead of being
 * silently scaled into the first one.
 */

import {
  loadProject,
  type ProjectLayer,
  type RigProject,
  type RigSession,
  type ViewBox,
} from "@big-rig/core";
import { mountRig, type RigView } from "@big-rig/view";

import firstProjectJson from "../../../fixtures/simple/first.rig.json";
import treeProjectJson from "../../../fixtures/simple/tree.rig.json";

const SVG_NS = "http://www.w3.org/2000/svg";

const stage = document.querySelector<HTMLElement>("#stage");
if (stage === null) {
  throw new Error(
    'Simple animation root element "#stage" is missing from index.html.',
  );
}

const firstProject = await loadProject({ rig: firstProjectJson });
const treeProject = await loadProject({ rig: treeProjectJson });

interface MountedLayer {
  readonly layer: ProjectLayer;
  readonly view: RigView;
}

function viewBoxAttribute(viewBox: ViewBox): string {
  return `${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`;
}

function sameArtboard(a: ViewBox, b: ViewBox): boolean {
  return (
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height
  );
}

function createArtboardSvg(project: RigProject): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", viewBoxAttribute(project.artboard));
  svg.setAttribute("x", "0");
  svg.setAttribute("y", "0");
  svg.setAttribute("width", String(project.artboard.width));
  svg.setAttribute("height", String(project.artboard.height));
  svg.setAttribute("overflow", "visible");
  return svg;
}

function mountProject(
  project: RigProject,
  container: Element,
): readonly MountedLayer[] {
  const mounted: MountedLayer[] = [];

  for (const layer of project.layers) {
    if (!layer.visible) continue;

    const group = document.createElementNS(SVG_NS, "g");
    group.setAttribute("data-layer-id", layer.id);
    group.setAttribute("data-layer-name", layer.name);
    group.setAttribute(
      "transform",
      `translate(${layer.placement.x} ${layer.placement.y}) scale(${layer.placement.scale})`,
    );
    container.appendChild(group);

    const view = mountRig({ session: layer.session, container: group });
    const root = view.root;
    root.setAttribute("viewBox", viewBoxAttribute(layer.viewBox));
    root.setAttribute("x", String(layer.viewBox.x));
    root.setAttribute("y", String(layer.viewBox.y));
    root.setAttribute("width", String(layer.viewBox.width));
    root.setAttribute("height", String(layer.viewBox.height));
    root.setAttribute("overflow", "visible");
    root.style.overflow = "visible";

    // A deterministic first frame: paint the converged rest pose once.
    layer.session.resetPose();
    view.render();
    mounted.push({ layer, view });
  }

  return mounted;
}

const outer = document.createElementNS(SVG_NS, "svg");
outer.setAttribute("xmlns", SVG_NS);
outer.setAttribute("viewBox", viewBoxAttribute(firstProject.artboard));
outer.setAttribute("preserveAspectRatio", "xMidYMid meet");
outer.setAttribute("overflow", "visible");
stage.replaceChildren(outer);

const firstLayers = mountProject(firstProject, outer);
const treeContainer = sameArtboard(
  firstProject.artboard,
  treeProject.artboard,
)
  ? outer
  : createArtboardSvg(treeProject);
if (treeContainer !== outer) outer.appendChild(treeContainer);
const treeLayers = mountProject(treeProject, treeContainer);
const allLayers = [...firstLayers, ...treeLayers];

function translateIfPresent(
  session: RigSession,
  name: string,
  dx: number,
  dy: number,
): void {
  if (session.getGroup(name) === undefined) return;
  session.translateGroup(name, dx, dy);
}

const startedAt = performance.now();

function frame(now: number): void {
  const t = (now - startedAt) / 1000;

  for (const { layer } of firstLayers) {
    translateIfPresent(
      layer.session,
      "left_wall",
      Math.sin(t * 2) * 40,
      Math.cos(t * 2) * 40,
    );
    translateIfPresent(
      layer.session,
      "right_wall",
      Math.sin(t * 1.3) * 100,
      Math.cos(t * 1.3) * 100,
    );
    translateIfPresent(layer.session, "horizon_line", 0, -1000);
  }

  for (const { layer } of treeLayers) {
    translateIfPresent(
      layer.session,
      "treetop",
      Math.sin(t * 1.7) * 35,
      Math.cos(t * 1.7) * 20,
    );
    translateIfPresent(layer.session, "ground", 0, Math.sin(t * 0.9) * 10);
  }

  // One warm-started solve/paint per mounted layer per frame (two fixtures).
  for (const { view } of allLayers) view.render({ mode: "interactive" });
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
