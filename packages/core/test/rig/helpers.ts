/**
 * Shared fixtures for the task-18 rig persistence tests.
 *
 * Synthetic geometry is used where exact vertex counts matter (proving a loaded
 * mesh is reused verbatim) and a generated square mesh is used where the tests
 * exercise the real serializer against a real session.
 */

import {
  createRigProject,
  createSession,
  createSessionFromParsed,
  DEFAULT_MESH_OPTIONS,
  meshBounds,
  parseSvg,
  type MeshData,
  type ProjectLayer,
  type RigDocument,
  type RigLayerDocument,
  type RigProject,
  type RigSession,
  type Vec2,
} from '../../src/index';
import type { ViewBox } from '../../src/svg/units.js';

export const SQUARE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M0 0 H10 V10 H0 Z" fill="#000"/></svg>';

/** Raw SVG whose sanitized form differs (script/event handler removed). */
export const HOSTILE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="alert(1)">' +
  '<script>alert(1)</script>' +
  '<path d="M0 0 H10 V10 H0 Z" fill="#000"/></svg>';

/** Fixed timestamp so serialized documents are byte-comparable. */
export const FIXED_TIME = '2026-10-20T00:00:00.000Z';

/** A synthetic two-triangle square so split counts and round-trips are exact. */
export function syntheticMesh(): MeshData {
  const vertices: Vec2[] = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];
  const triangles: [number, number, number][] = [
    [0, 1, 2],
    [0, 2, 3],
  ];
  return {
    vertices,
    triangles,
    generator: {
      name: 'synthetic',
      version: 1,
      options: { ...DEFAULT_MESH_OPTIONS },
    },
    stats: {
      vertexCount: vertices.length,
      triangleCount: triangles.length,
      bbox: meshBounds(vertices),
      components: 1,
    },
    warnings: [],
  };
}

/** Session over `SQUARE_SVG` with the hand-authored four-vertex mesh. */
export function syntheticSession(): RigSession {
  return createSessionFromParsed(parseSvg(SQUARE_SVG), {
    source: { fileName: 'square.svg' },
    mesh: syntheticMesh(),
  });
}

/** Session over `SQUARE_SVG` with a genuinely generated mesh. */
export async function generatedSession(): Promise<RigSession> {
  return createSession({
    svg: SQUARE_SVG,
    source: { fileName: 'square.svg' },
    mesh: {
      rasterResolution: 32,
      dilation: 0.25,
      simplifyTolerance: 0.05,
      targetEdgeLength: 2,
      minHoleArea: 0.02,
      maxComponents: 8,
    },
  });
}

/** Resolve a session source viewBox as a mutable `ViewBox` object. */
export function sourceViewBox(session: RigSession): ViewBox {
  const tuple = session.source.viewBox;
  if (tuple === null) throw new Error('session source has no viewBox');
  return { x: tuple[0], y: tuple[1], width: tuple[2], height: tuple[3] };
}

interface ProjectLayerOverrides {
  id?: string;
  name?: string;
  visible?: boolean;
  placement?: ProjectLayer['placement'];
  fileName?: string;
  viewBox?: ViewBox;
}

/** Build a `ProjectLayer` from a live session (for project persistence tests). */
export function projectLayerFromSession(
  session: RigSession,
  overrides: ProjectLayerOverrides = {},
): ProjectLayer {
  return {
    id: overrides.id ?? 'layer-1',
    name: overrides.name ?? 'body',
    visible: overrides.visible ?? true,
    placement: overrides.placement ?? { x: 0, y: 0, scale: 1 },
    fileName: overrides.fileName ?? session.source.fileName ?? 'square.svg',
    viewBox: overrides.viewBox ?? sourceViewBox(session),
    session,
  };
}

/** Build a one-layer project around a session. */
export function singleLayerProject(
  session: RigSession,
  overrides: ProjectLayerOverrides = {},
): RigProject {
  const layer = projectLayerFromSession(session, overrides);
  return createRigProject({ artboard: layer.viewBox, layers: [layer] });
}

/** Convenience project for tests that need a loaded synthetic session. */
export function syntheticProject(
  session: RigSession = syntheticSession(),
  overrides: ProjectLayerOverrides = {},
): RigProject {
  return singleLayerProject(session, overrides);
}

function meshDocument(mesh: MeshData): RigLayerDocument['mesh'] {
  return {
    generator: {
      name: mesh.generator.name,
      version: mesh.generator.version,
      options: { ...mesh.generator.options },
    },
    vertices: mesh.vertices.map((vertex) => [vertex.x, vertex.y] as [number, number]),
    triangles: mesh.triangles.map(
      (triangle) => [triangle[0], triangle[1], triangle[2]] as [number, number, number],
    ),
  };
}

/** A valid raw v3 layer document for schema-level tests. */
export function sampleLayerDocument(
  overrides: Partial<RigLayerDocument> = {},
): RigLayerDocument {
  const session = syntheticSession();
  session.addPin({ x: 7, y: 3, name: 'Hand' });
  const viewBox = sourceViewBox(session);
  return {
    id: 'layer-1',
    name: 'body',
    visible: true,
    placement: { x: 0, y: 0, scale: 1 },
    source: {
      fileName: session.source.fileName ?? 'square.svg',
      sha256: 'a'.repeat(64),
      viewBox: [viewBox.x, viewBox.y, viewBox.width, viewBox.height],
      embeddedSvg: session.parsed.svgText,
    },
    mesh: meshDocument(session.mesh),
    pins: session.pins.map((pin) => ({
      id: pin.id,
      name: pin.name,
      rest: [pin.rest.x, pin.rest.y],
      position: [pin.position.x, pin.position.y],
      fixed: pin.fixed,
      strength: pin.strength,
      meshVertex: pin.meshVertex,
    })),
    solver: {
      options: {
        maxIterations: 400,
        tolerance: 1e-4,
        weights: 'uniform',
      },
    },
    ...overrides,
  };
}

/** A valid raw v3 project document for schema/envelope tests. */
export function sampleProjectDocument(
  layers: readonly RigLayerDocument[] = [sampleLayerDocument()],
  overrides: Partial<RigDocument> = {},
): RigDocument {
  return {
    format: 'big-rig',
    version: 3,
    artboard: { viewBox: [0, 0, 10, 10] },
    layers: [...layers],
    meta: { createdAt: FIXED_TIME, appVersion: '0.1.0' },
    ...overrides,
  };
}
