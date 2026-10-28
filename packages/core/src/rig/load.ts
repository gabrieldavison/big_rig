/**
 * Load a v3 `big-rig` project into an in-memory `RigProject`.
 *
 * Loading never regenerates a mesh: each layer's stored rest mesh (vertices +
 * triangles) is validated and reused so a saved pose reproduces exactly. Each
 * layer's embedded source is sanitized through the SVG sanitizer, and its
 * canonical text is hashed for the source-identity check.
 *
 * Warnings are per layer and live on that layer's session (`rig-names-
 * disambiguated`, `rig-source-hash-mismatch`, `rig-viewbox-mismatch`). The loader
 * reads only each layer's embedded source: there is no paired-SVG input, no
 * mismatch override, and no warning outside a layer's session.
 *
 * Name normalization happens on a copy of the raw document **before** schema
 * validation: the schema rejects duplicate/blank pin and group names, but D5
 * keeps the historical load-time repair (renaming duplicates and blank names,
 * reported as `rig-names-disambiguated`). Each layer is normalized
 * independently, so a duplicate in one layer never touches another layer.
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
import { RigError, RigValidationError } from './errors.js';
import { hashCanonicalSource } from './hash.js';
import { normalizeRigLayerNames, type RigNameChange } from './names.js';
import { createRigProject, type ProjectLayer, type RigProject } from './project.js';
import {
  assertRigEnvelope,
  parseRigDocument,
  validateRigMesh,
  type RigLayerDocument,
  type RigMesh,
} from './schema.js';

/** Stable warning code emitted when a layer's SVG hash differs from its source hash. */
export const RIG_SOURCE_HASH_MISMATCH_WARNING_CODE = 'rig-source-hash-mismatch';
/** Stable warning code emitted when a layer's recorded and parsed viewBoxes disagree. */
export const RIG_VIEWBOX_MISMATCH_WARNING_CODE = 'rig-viewbox-mismatch';

export interface LoadProjectOptions {
  /** Parsed v3 document, JSON text, or a plain object. */
  rig: unknown;
}

function asRecord(raw: unknown): Record<string, unknown> {
  let value: unknown = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new RigError(
        'invalid-json',
        `The rig text is not valid JSON (${detail}). Provide the contents of a .rig.json file or a parsed rig object.`,
      );
    }
  }

  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new RigError(
      'invalid-json',
      'A big-rig document must be a JSON object (not null, an array, or a primitive value).',
    );
  }

  return value as Record<string, unknown>;
}

function describeNameChanges(changes: readonly RigNameChange[]): string {
  return (
    changes
      .slice(0, 5)
      .map((change) => `${change.kind} “${change.from}” → “${change.to}”`)
      .join(', ') +
    (changes.length > 5 ? ` (+${changes.length - 5} more)` : '')
  );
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

function pinsFromRig(layer: RigLayerDocument): Pin[] {
  return layer.pins.map((pin) => ({
    id: pin.id,
    name: pin.name,
    rest: { x: pin.rest[0], y: pin.rest[1] },
    position: { x: pin.position[0], y: pin.position[1] },
    fixed: pin.fixed,
    strength: pin.strength,
    meshVertex: pin.meshVertex,
  }));
}

function groupsFromRig(layer: RigLayerDocument): PinGroup[] {
  return (layer.groups ?? []).map((group) => ({
    id: group.id,
    name: group.name,
    pinIds: [...group.pinIds],
  }));
}

function posesFromRig(layer: RigLayerDocument): Pose[] {
  return (layer.poses ?? []).map((pose) => {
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

function viewBoxMismatch(layer: RigLayerDocument, parsed: ParsedSvg): Warning | null {
  const parsedViewBox = parsed.viewBox;
  if (parsedViewBox === null) return null;
  const [x, y, width, height] = layer.source.viewBox;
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
      `The layer "${layer.name}" records viewBox [${x}, ${y}, ${width}, ${height}] but the embedded SVG has ` +
      `[${parsedViewBox.x}, ${parsedViewBox.y}, ${parsedViewBox.width}, ${parsedViewBox.height}]. ` +
      'Pins and mesh vertices use the recorded viewBox; check that this is the intended coordinate space.',
    severity: 'warning',
  };
}

function layerLabel(layer: RigLayerDocument): string {
  return `layer "${layer.id}" (“${layer.name}”)`;
}

async function loadLayerSession(
  layer: RigLayerDocument,
  changes: readonly RigNameChange[],
): Promise<RigSession> {
  const warnings: Warning[] = [];

  if (changes.length > 0) {
    warnings.push({
      code: 'rig-names-disambiguated',
      message: `Renamed duplicate or empty pin/group names in layer "${layer.name}": ${describeNameChanges(changes)}.`,
      severity: 'warning',
    });
  }

  try {
    validateRigMesh(layer.mesh);
  } catch (error) {
    if (error instanceof RigValidationError && error.code === 'invalid-mesh') {
      throw new RigValidationError(
        'invalid-mesh',
        `The mesh of ${layerLabel(layer)} cannot be reused: ${error.message}`,
        error.issues,
      );
    }
    throw error;
  }

  let parsed: ParsedSvg;
  try {
    parsed = parseSvg(layer.source.embeddedSvg);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new RigValidationError(
      'invalid-schema',
      `The embedded SVG of ${layerLabel(layer)} could not be parsed: ${detail}`,
    );
  }

  const actualHash = await hashCanonicalSource(parsed.svgText);
  if (actualHash !== layer.source.sha256) {
    warnings.push({
      code: RIG_SOURCE_HASH_MISMATCH_WARNING_CODE,
      message: `The embedded SVG for layer "${layer.name}" does not match the recorded SHA-256; pin positions may not fit this artwork.`,
      severity: 'warning',
    });
  }

  const viewBoxWarning = viewBoxMismatch(layer, parsed);
  if (viewBoxWarning !== null) warnings.push(viewBoxWarning);

  return createSessionFromParsed(parsed, {
    source: {
      fileName: layer.source.fileName,
      sha256: layer.source.sha256,
      viewBox: layer.source.viewBox,
      embeddedSvg: layer.source.embeddedSvg,
    },
    mesh: meshFromRig(layer.mesh),
    pins: pinsFromRig(layer),
    solver: {
      ...layer.solver.options,
    },
    poses: posesFromRig(layer),
    groups: groupsFromRig(layer),
    warnings,
  });
}

/**
 * Load a v3 project: validate the envelope and schema, then build one
 * independent session per layer from its stored mesh and embedded source.
 *
 * The input object is never mutated. Name normalization and warnings are
 * per layer.
 */
export async function loadProject(options: LoadProjectOptions): Promise<RigProject> {
  const record = asRecord(options.rig);

  // Envelope/version check before schema validation (task 01 policy).
  assertRigEnvelope(record);

  // Normalize each raw layer's pin/group names before schema validation so the
  // historical load-time repair keeps working (D5) without weakening the schema.
  const rawLayers = Array.isArray(record['layers']) ? record['layers'] : [];
  const normalizedLayers = rawLayers.map((rawLayer) => normalizeRigLayerNames(rawLayer));
  const document = parseRigDocument({
    ...record,
    layers: normalizedLayers.map((entry) => entry.layer),
  });

  const layers: ProjectLayer[] = [];
  for (let index = 0; index < document.layers.length; index += 1) {
    const layer = document.layers[index];
    if (layer === undefined) continue;
    const changes = normalizedLayers[index]?.changes ?? [];
    const session = await loadLayerSession(layer, changes);
    const [x, y, width, height] = layer.source.viewBox;
    layers.push({
      id: layer.id,
      name: layer.name,
      visible: layer.visible,
      placement: { ...layer.placement },
      fileName: layer.source.fileName,
      viewBox: { x, y, width, height },
      session,
    });
  }

  const [ax, ay, aw, ah] = document.artboard.viewBox;
  return createRigProject({
    artboard: { x: ax, y: ay, width: aw, height: ah },
    layers,
  });
}
