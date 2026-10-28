/**
 * Serialize an in-memory `RigProject` into a `big-rig` v3 project document.
 *
 * Every layer source is **always** embedded: the canonical sanitized SVG is
 * stored inline and `source.sha256` is recomputed from it (never copied blindly
 * from the session). The layer's file name and working viewBox come from
 * `ProjectLayer`, because an imported session may have null source metadata.
 *
 * **Hash target:** `source.sha256` is the SHA-256 of the canonical source — the
 * sanitizer output for the session's SVG text (a session created through
 * `parseSvg` already holds that exact text, and re-sanitizing is idempotent).
 *
 * Output is deterministic for identical project state plus a fixed `createdAt`:
 * keys are written in schema order, layer/pin/group order is preserved, and pose
 * position keys are sorted. `meta.createdAt` is the only nondeterministic field.
 */

import type { MeshData } from '../mesh/generate.js';
import { validateMesh } from '../mesh/quality.js';
import type { RigSession } from '../session/session.js';
import { CORE_VERSION } from '../version.js';
import { RigSerializationError } from './errors.js';
import { canonicalRigSource, hashCanonicalSource } from './hash.js';
import type { ProjectLayer, RigProject } from './project.js';
import {
  RIG_FORMAT,
  RIG_VERSION,
  parseRigDocument,
  rigMetaSchema,
  type RigDocument,
  type RigGroup,
  type RigLayerDocument,
  type RigPose,
} from './schema.js';

export interface SerializeProjectOptions {
  /** ISO-8601 timestamp; defaults to now. */
  createdAt?: string;
  /** Recorded in `meta.appVersion`; defaults to the core package version. */
  appVersion?: string;
}

function layerLabel(layer: ProjectLayer): string {
  return `layer "${layer.id}" (${layer.name})`;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isValidViewBox(viewBox: ProjectLayer['viewBox']): boolean {
  return (
    viewBox !== null &&
    typeof viewBox === 'object' &&
    isFiniteNumber(viewBox.x) &&
    isFiniteNumber(viewBox.y) &&
    isFiniteNumber(viewBox.width) &&
    isFiniteNumber(viewBox.height) &&
    viewBox.width > 0 &&
    viewBox.height > 0
  );
}

function sessionIssues(session: RigSession): string[] {
  const issues: string[] = [];
  const vertexCount = session.mesh.vertices.length;

  const meshValidation = validateMesh(session.mesh.vertices, session.mesh.triangles);
  for (const issue of meshValidation.issues) {
    issues.push(`mesh ${issue.code}: ${issue.message}`);
  }

  const pinIds = new Set<string>();
  const pinNames = new Set<string>();
  for (const pin of session.pins) {
    if (pinIds.has(pin.id)) {
      issues.push(`pins: duplicate pin ID "${pin.id}".`);
    } else {
      pinIds.add(pin.id);
    }
    if (pin.name.trim() === '') {
      issues.push(`pins: pin "${pin.id}" has an empty name.`);
    } else if (pinNames.has(pin.name)) {
      issues.push(`pins: duplicate pin name "${pin.name}".`);
    } else {
      pinNames.add(pin.name);
    }
    if (!Number.isInteger(pin.meshVertex) || pin.meshVertex < 0 || pin.meshVertex >= vertexCount) {
      issues.push(
        `pins: pin "${pin.id}" references meshVertex ${pin.meshVertex}, but the session mesh has ${vertexCount} vertices.`,
      );
    }
    for (const [axis, value] of [
      ['x', pin.rest.x],
      ['y', pin.rest.y],
      ['x', pin.position.x],
      ['y', pin.position.y],
    ] as const) {
      if (!Number.isFinite(value)) {
        issues.push(`pins: pin "${pin.id}" has a non-finite ${axis} coordinate.`);
      }
    }
    if (!Number.isFinite(pin.strength) || pin.strength < 0 || pin.strength > 1) {
      issues.push(`pins: pin "${pin.id}" strength must be between 0 and 1.`);
    }
  }

  const groupIds = new Set<string>();
  const groupNames = new Set<string>();
  for (const group of session.groups) {
    if (groupIds.has(group.id)) {
      issues.push(`groups: duplicate group ID "${group.id}".`);
    } else {
      groupIds.add(group.id);
    }
    if (group.name.trim() === '') {
      issues.push(`groups: group "${group.id}" has an empty name.`);
    } else if (groupNames.has(group.name)) {
      issues.push(`groups: duplicate group name "${group.name}".`);
    } else {
      groupNames.add(group.name);
    }

    const members = new Set<string>();
    for (const pinId of group.pinIds) {
      if (!pinIds.has(pinId)) {
        issues.push(
          `groups: group "${group.name}" references pin "${pinId}", which does not exist in the session.`,
        );
      }
      if (members.has(pinId)) {
        issues.push(`groups: group "${group.name}" lists pin "${pinId}" more than once.`);
      } else {
        members.add(pinId);
      }
    }
  }

  return issues;
}

/**
 * Serialize poses for the pins that still exist.
 *
 * A named pose can outlive a deleted pin; stale entries are dropped rather than
 * written as dangling references (the schema rejects unknown pose pin IDs).
 * Positions are sorted by pin ID for deterministic output.
 */
function serializePoses(session: RigSession): RigPose[] {
  const pinIds = new Set(session.pins.map((pin) => pin.id));
  return session.poses.map((pose) => {
    const positions: Record<string, [number, number]> = {};
    for (const pinId of Object.keys(pose.positions).sort()) {
      if (!pinIds.has(pinId)) continue;
      const position = pose.positions[pinId];
      if (position === undefined) continue;
      positions[pinId] = [position[0], position[1]];
    }
    return { id: pose.id, name: pose.name, positions };
  });
}

function serializeGroups(session: RigSession): RigGroup[] {
  return session.groups.map((group) => ({
    id: group.id,
    name: group.name,
    pinIds: [...group.pinIds],
  }));
}

function serializedMesh(mesh: MeshData): RigLayerDocument['mesh'] {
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

async function serializeLayer(layer: ProjectLayer): Promise<RigLayerDocument> {
  const { fileName, viewBox } = layer;
  if (typeof fileName !== 'string' || fileName.trim() === '') {
    throw new RigSerializationError(
      'missing-source',
      `Cannot serialize ${layerLabel(layer)} because its file name is empty. Give the layer the imported SVG file name first.`,
    );
  }
  if (!isValidViewBox(viewBox)) {
    throw new RigSerializationError(
      'serialization-failed',
      `Cannot serialize ${layerLabel(layer)} because its viewBox is invalid: expected finite x/y and positive finite width/height.`,
    );
  }

  const issues = sessionIssues(layer.session).map(
    (issue) => `${layerLabel(layer)}: ${issue}`,
  );
  if (issues.length > 0) {
    throw new RigSerializationError(
      'serialization-failed',
      `Cannot serialize the project because ${layerLabel(layer)} is inconsistent: ${issues
        .slice(0, 5)
        .join(' ')}`,
      issues,
    );
  }

  // Defensive: a session is normally built through `parseSvg`, whose `svgText` is
  // already canonical. Re-sanitizing is idempotent for that case and guarantees
  // the embedded string is safe even if a caller constructed `ParsedSvg` by hand.
  const canonicalSvg = canonicalRigSource(layer.session.parsed.svgText).canonicalSvg;
  const sha256 = await hashCanonicalSource(canonicalSvg);
  const session = layer.session;

  return {
    id: layer.id,
    name: layer.name,
    visible: layer.visible,
    placement: {
      x: layer.placement.x,
      y: layer.placement.y,
      scale: layer.placement.scale,
    },
    source: {
      fileName,
      sha256,
      viewBox: [viewBox.x, viewBox.y, viewBox.width, viewBox.height],
      embeddedSvg: canonicalSvg,
    },
    mesh: serializedMesh(session.mesh),
    pins: session.pins.map((pin) => ({
      id: pin.id,
      name: pin.name,
      rest: [pin.rest.x, pin.rest.y] as [number, number],
      position: [pin.position.x, pin.position.y] as [number, number],
      fixed: pin.fixed,
      strength: pin.strength,
      meshVertex: pin.meshVertex,
    })),
    solver: {
      options: {
        maxIterations: session.solver.maxIterations,
        tolerance: session.solver.tolerance,
        weights: session.solver.weights,
        influenceRadius: session.solver.influenceRadius,
        influence: session.solver.influence,
      },
    },
    ...(session.groups.length === 0 ? {} : { groups: serializeGroups(session) }),
    ...(session.poses.length === 0 ? {} : { poses: serializePoses(session) }),
  };
}

/**
 * Serialize a project to a `big-rig` v3 document.
 *
 * Rejects with `RigSerializationError` when a layer is missing a file
 * name/viewBox or its session state would produce an invalid document; it never
 * writes a document the loader would refuse.
 */
export async function serializeProject(
  project: RigProject,
  options: SerializeProjectOptions = {},
): Promise<RigDocument> {
  const metaInput = {
    createdAt: options.createdAt ?? new Date().toISOString(),
    appVersion: options.appVersion ?? CORE_VERSION,
  };
  const metaResult = rigMetaSchema.safeParse(metaInput);
  if (!metaResult.success) {
    throw new RigSerializationError(
      'serialization-failed',
      `Cannot serialize the project metadata: ${metaResult.error.issues
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join(' ')}`,
    );
  }

  const layers: RigLayerDocument[] = [];
  for (const layer of project.layers) {
    layers.push(await serializeLayer(layer));
  }

  const { x, y, width, height } = project.artboard;
  const document: RigDocument = {
    format: RIG_FORMAT,
    version: RIG_VERSION,
    artboard: { viewBox: [x, y, width, height] },
    layers,
    meta: metaResult.data,
  };

  // Self-check: the schema is the source of truth, so never return a document it
  // rejects (for example duplicate pose IDs coming from an external caller).
  try {
    return parseRigDocument(document);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new RigSerializationError('serialization-failed', detail);
  }
}
