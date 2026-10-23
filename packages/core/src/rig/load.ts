/**
 * Load a versioned `big-rig` document back into a live `RigSession`.
 *
 * Loading never regenerates the mesh: the stored rest mesh (vertices + triangles)
 * is validated and reused so a saved pose reproduces exactly. The paired SVG is
 * sanitized through the task-03 sanitizer, and its canonical text is hashed for
 * the source-identity check.
 *
 * Source hash mismatch policy (three-state, so callers cannot silently ignore a
 * different artwork):
 *   - `allowSourceMismatch` omitted (default): load with a `rig-source-mismatch`
 *     warning on the session.
 *   - `allowSourceMismatch: true`: same warning; the caller confirmed the intent.
 *   - `allowSourceMismatch: false`: throw `RigSourceMismatchError`.
 */

import type { Vec2 } from '../geometry/point.js';
import type { MeshData, MeshOptions } from '../mesh/generate.js';
import { DEFAULT_MESH_OPTIONS } from '../mesh/generate.js';
import { meshBounds, type Triangle } from '../mesh/quality.js';
import type { Pin, PinGroup, Pose } from '../rig/types.js';
import {
  createSessionFromParsed,
  type RigSession,
} from '../session/session.js';
import { parseSvg } from '../svg/document.js';
import type { ParsedSvg } from '../svg/document.js';
import type { Warning } from '../types.js';
import { RigError, RigSourceMismatchError } from './errors.js';
import { hashCanonicalSource } from './hash.js';
import { migrateRig } from './migrate.js';
import { normalizeRigNames } from './names.js';
import type { RigDocument, RigMesh } from './schema.js';

/** Stable warning code emitted when the SVG hash differs from the rig's. */
export const RIG_SOURCE_MISMATCH_WARNING_CODE = 'rig-source-mismatch';
/** Stable warning code emitted when the rig and SVG disagree on the viewBox. */
export const RIG_VIEWBOX_MISMATCH_WARNING_CODE = 'rig-viewbox-mismatch';

export interface LoadRigOptions {
  /** Paired source SVG text. When omitted, `rig.source.embeddedSvg` is used. */
  svg?: string;
  /** Parsed rig document or its JSON text. */
  rig: unknown;
  /**
   * Controls a source-hash mismatch. Omitted/true keep loading with a warning;
   * `false` rejects the load. The hash itself is always checked.
   */
  allowSourceMismatch?: boolean;
}

function resolvedGeneratorOptions(options: RigMesh['generator']['options']): Required<MeshOptions> {
  return {
    rasterResolution: options.rasterResolution,
    dilation: options.dilation,
    simplifyTolerance: options.simplifyTolerance,
    targetEdgeLength: options.targetEdgeLength,
    minHoleArea: options.minHoleArea,
    maxComponents: options.maxComponents ?? DEFAULT_MESH_OPTIONS.maxComponents,
    cage: options.cage ?? 'ink',
  };
}

/**
 * Count connected components of the triangle graph.
 *
 * The rig schema does not persist `MeshData.stats` (it is derived data), so the
 * loader recomputes bounds and a connectivity-based component count. For
 * generator output this equals the silhouette-group count; it is an approximation
 * only if a hand-authored mesh stores components that are geometrically separate
 * but share vertices.
 */
function countMeshComponents(vertexCount: number, triangles: readonly Triangle[]): number {
  if (triangles.length === 0) return 0;

  const parent = new Int32Array(vertexCount);
  for (let index = 0; index < vertexCount; index += 1) parent[index] = index;

  const find = (start: number): number => {
    let root = start;
    while (parent[root] !== root) root = parent[root] as number;
    let current = start;
    while (parent[current] !== current) {
      const next = parent[current] as number;
      parent[current] = root;
      current = next;
    }
    return root;
  };
  const union = (a: number, b: number): void => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent[rootB] = rootA;
  };

  const used = new Set<number>();
  for (const triangle of triangles) {
    const [a, b, c] = triangle;
    used.add(a);
    used.add(b);
    used.add(c);
    union(a, b);
    union(b, c);
  }

  const roots = new Set<number>();
  for (const vertex of used) roots.add(find(vertex));
  return roots.size;
}

function meshFromRig(mesh: RigMesh): MeshData {
  const vertices: Vec2[] = mesh.vertices.map(([x, y]) => ({ x, y }));
  const triangles: Triangle[] = mesh.triangles.map(
    ([a, b, c]) => [a, b, c] as Triangle,
  );

  return {
    vertices,
    triangles,
    generator: {
      name: mesh.generator.name,
      version: mesh.generator.version,
      options: resolvedGeneratorOptions(mesh.generator.options),
    },
    stats: {
      vertexCount: vertices.length,
      triangleCount: triangles.length,
      bbox: meshBounds(vertices),
      components: countMeshComponents(vertices.length, triangles),
    },
    // Mesh-generation warnings are diagnostics of the original session and are
    // not part of the persisted shape; the rig loader has no regeneration step
    // that could produce new ones.
    warnings: [],
  };
}

function pinsFromRig(document: RigDocument): Pin[] {
  return document.pins.map((pin) => ({
    id: pin.id,
    name: pin.name,
    rest: { x: pin.rest[0], y: pin.rest[1] },
    position: { x: pin.position[0], y: pin.position[1] },
    fixed: pin.fixed,
    strength: pin.strength,
    meshVertex: pin.meshVertex,
  }));
}

function groupsFromRig(document: RigDocument): PinGroup[] {
  return (document.groups ?? []).map((group) => ({
    id: group.id,
    name: group.name,
    pinIds: [...group.pinIds],
  }));
}

function posesFromRig(document: RigDocument): Pose[] {
  return (document.poses ?? []).map((pose) => {
    const positions: Record<string, readonly [number, number]> = {};
    for (const pinId of Object.keys(pose.positions)) {
      const position = pose.positions[pinId];
      if (position === undefined) continue;
      positions[pinId] = [position[0], position[1]];
    }
    return { id: pose.id, name: pose.name, positions };
  });
}

function approximatelyEqual(a: number, b: number): boolean {
  const scale = Math.max(1, Math.abs(a), Math.abs(b));
  return Math.abs(a - b) <= 1e-9 * scale;
}

function viewBoxMismatch(rig: RigDocument, parsed: ParsedSvg): Warning | null {
  const parsedViewBox = parsed.viewBox;
  if (parsedViewBox === null) return null;
  const [x, y, width, height] = rig.source.viewBox;
  if (
    approximatelyEqual(x, parsedViewBox.x) &&
    approximatelyEqual(y, parsedViewBox.y) &&
    approximatelyEqual(width, parsedViewBox.width) &&
    approximatelyEqual(height, parsedViewBox.height)
  ) {
    return null;
  }
  return {
    code: RIG_VIEWBOX_MISMATCH_WARNING_CODE,
    message:
      `The rig records viewBox [${x}, ${y}, ${width}, ${height}] but the SVG has ` +
      `[${parsedViewBox.x}, ${parsedViewBox.y}, ${parsedViewBox.width}, ${parsedViewBox.height}]. ` +
      'Pins and mesh vertices use the rig viewBox; check that this is the intended coordinate space.',
    severity: 'warning',
  };
}

/**
 * Load a rig into a session, using the paired SVG or the embedded canonical
 * source. Restores mesh, pins, pin positions, solver settings, and poses.
 */
export async function loadRig(options: LoadRigOptions): Promise<RigSession> {
  const normalized = normalizeRigNames(options.rig);
  const document = migrateRig(normalized.document);

  const pairedSvg = options.svg;
  const embeddedSvg = document.source.embeddedSvg;
  const sourceText = pairedSvg ?? embeddedSvg;
  if (sourceText === null) {
    throw new RigError(
      'missing-source',
      'This rig has no embedded SVG. Load it together with its paired SVG, or save it with `embedSource: true`.',
    );
  }

  // `parseSvg` always sanitizes first, so `parsed.svgText` is the canonical
  // source for both geometry and hashing.
  const parsed = parseSvg(sourceText);
  const canonicalSvg = parsed.svgText;
  const actualHash = await hashCanonicalSource(canonicalSvg);
  const expectedHash = document.source.sha256;

  const warnings: Warning[] = [];
  if (normalized.changes.length > 0) {
    warnings.push({
      code: 'rig-names-disambiguated',
      message:
        `Renamed duplicate or empty pin/group names while loading: ` +
        `${normalized.changes
          .slice(0, 5)
          .map((change) => `${change.kind} “${change.from}” → “${change.to}”`)
          .join(', ')}` +
        `${normalized.changes.length > 5 ? ` (+${normalized.changes.length - 5} more)` : ''}.`,
      severity: 'warning',
    });
  }
  if (actualHash !== expectedHash) {
    const message =
      `The SVG source does not match this rig: the rig records SHA-256 ${expectedHash}, ` +
      `but the canonical sanitized source ${pairedSvg === undefined ? 'embedded in the rig' : 'you supplied'} ` +
      `hashes to ${actualHash}. The pin positions may not fit this artwork.`;
    if (options.allowSourceMismatch === false) {
      throw new RigSourceMismatchError(
        expectedHash,
        actualHash,
        document.source.fileName,
        `${message} Load the matching SVG, or pass allowSourceMismatch: true if the difference is intentional.`,
      );
    }
    warnings.push({
      code: RIG_SOURCE_MISMATCH_WARNING_CODE,
      message: `${message} The rig was loaded anyway.`,
      severity: 'warning',
    });
  }

  const viewBoxWarning = viewBoxMismatch(document, parsed);
  if (viewBoxWarning !== null) warnings.push(viewBoxWarning);

  return createSessionFromParsed(parsed, {
    source: {
      fileName: document.source.fileName,
      sha256: document.source.sha256,
      viewBox: document.source.viewBox,
      embeddedSvg: document.source.embeddedSvg,
    },
    mesh: meshFromRig(document.mesh),
    pins: pinsFromRig(document),
    solver: {
      ...document.solver.options,
    },
    poses: posesFromRig(document),
    groups: groupsFromRig(document),
    warnings,
  });
}
