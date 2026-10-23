/**
 * Internal copy-on-write helpers for the session.
 *
 * Mesh and pin arrays are treated as immutable values: every edit clones the
 * arrays it changes and freezes the result. Snapshots therefore never share
 * mutable arrays with the live session, and an insertion cannot mutate a mesh
 * held by an earlier snapshot.
 */

import type { Vec2 } from '../geometry/point.js';
import type { MeshData } from '../mesh/generate.js';
import type { Triangle } from '../mesh/quality.js';
import type {
  Pin,
  PinGroup,
  Pose,
  ResolvedSolverOptions,
  SessionSnapshot,
  SourceMetadata,
} from '../rig/types.js';
import type { Warning } from '../types.js';

export function cloneVec2(point: Vec2): Vec2 {
  return { x: point.x, y: point.y };
}

export function cloneWarning(warning: Warning): Warning {
  return {
    code: warning.code,
    message: warning.message,
    ...(warning.severity === undefined ? {} : { severity: warning.severity }),
  };
}

export function cloneTriangle(triangle: readonly [number, number, number]): Triangle {
  return [triangle[0], triangle[1], triangle[2]];
}

export function cloneMeshData(mesh: MeshData): MeshData {
  return {
    vertices: mesh.vertices.map(cloneVec2),
    triangles: mesh.triangles.map(cloneTriangle),
    generator: {
      name: mesh.generator.name,
      version: mesh.generator.version,
      options: { ...mesh.generator.options },
    },
    stats: {
      vertexCount: mesh.stats.vertexCount,
      triangleCount: mesh.stats.triangleCount,
      bbox: { ...mesh.stats.bbox },
      components: mesh.stats.components,
    },
    warnings: mesh.warnings.map(cloneWarning),
  };
}

export function clonePin(pin: Pin): Pin {
  return {
    id: pin.id,
    name: pin.name,
    rest: cloneVec2(pin.rest),
    position: cloneVec2(pin.position),
    fixed: pin.fixed,
    strength: pin.strength,
    meshVertex: pin.meshVertex,
  };
}

export function cloneSource(source: SourceMetadata): SourceMetadata {
  return {
    fileName: source.fileName,
    sha256: source.sha256,
    viewBox:
      source.viewBox === null
        ? null
        : [source.viewBox[0], source.viewBox[1], source.viewBox[2], source.viewBox[3]],
    embeddedSvg: source.embeddedSvg,
  };
}

export function cloneSolverOptions(
  options: Readonly<ResolvedSolverOptions>,
): ResolvedSolverOptions {
  return {
    maxIterations: options.maxIterations,
    tolerance: options.tolerance,
    weights: options.weights,
    influenceRadius: options.influenceRadius,
    influence: options.influence,
  };
}

export function cloneGroup(group: PinGroup): PinGroup {
  return {
    id: group.id,
    name: group.name,
    pinIds: [...group.pinIds],
  };
}

export function clonePose(pose: Pose): Pose {
  const positions: Record<string, readonly [number, number]> = {};
  for (const id of Object.keys(pose.positions)) {
    const position = pose.positions[id];
    if (position === undefined) continue;
    positions[id] = [position[0], position[1]];
  }
  return { id: pose.id, name: pose.name, positions };
}

/**
 * Recursively freeze a plain data value and return it.
 *
 * `Warning`, `Vec2`, mesh, pin, and pose values are all plain objects/arrays, so
 * freezing them is enough to make a snapshot immutable at runtime.
 */
export function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  Object.freeze(value);
  for (const key of Object.keys(value as object)) {
    deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

/** Clone and freeze a snapshot so it has no mutable aliases to session state. */
export function cloneSnapshot(snapshot: SessionSnapshot): SessionSnapshot {
  const cloned: SessionSnapshot = {
    source: cloneSource(snapshot.source),
    mesh: cloneMeshData(snapshot.mesh),
    pins: snapshot.pins.map(clonePin),
    solver: cloneSolverOptions(snapshot.solver),
    poses: (snapshot.poses ?? []).map(clonePose),
    groups: (snapshot.groups ?? []).map(cloneGroup),
    warnings: snapshot.warnings.map(cloneWarning),
  };
  return deepFreeze(cloned);
}
