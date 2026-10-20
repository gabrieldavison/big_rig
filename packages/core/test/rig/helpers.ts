/**
 * Shared fixtures for the task-18 rig persistence tests.
 *
 * Synthetic geometry is used where exact vertex counts matter (proving a loaded
 * mesh is reused verbatim) and a generated square mesh is used where the tests
 * exercise the real serializer against a real session.
 */

import {
  createSession,
  createSessionFromParsed,
  DEFAULT_MESH_OPTIONS,
  meshBounds,
  parseSvg,
  type MeshData,
  type RigSession,
  type Vec2,
} from '../../src/index';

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
