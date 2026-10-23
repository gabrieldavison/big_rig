/**
 * Serialize a live `RigSession` into a versioned `big-rig` document.
 *
 * The output is the canonical paired-file form by default: `source.embeddedSvg`
 * is `null` and the sanitized source is stored separately as an SVG file. Pass
 * `embedSource: true` to store the canonical sanitized SVG inline.
 *
 * **Hash target:** `source.sha256` is always recomputed from the canonical
 * source — the task-03 sanitizer output for the session's SVG text (a session
 * created through `parseSvg` already holds that exact text, and re-sanitizing is
 * idempotent). It is never copied blindly from `session.source.sha256`. The
 * embedded string is that same canonical text, so it hashes to the same digest.
 *
 * Output is deterministic for identical state plus a fixed `createdAt`: keys are
 * written in schema order, arrays keep session order, and pose position keys are
 * sorted.
 */

import type { RigSession } from '../session/session.js';
import { validateMesh } from '../mesh/quality.js';
import { CORE_VERSION } from '../version.js';
import { RigSerializationError } from './errors.js';
import { canonicalRigSource, hashCanonicalSource } from './hash.js';
import {
  RIG_FORMAT,
  RIG_VERSION,
  parseRigDocument,
  rigMetaSchema,
  type RigDocument,
  type RigGroup,
  type RigPose,
} from './schema.js';
import type { MeshData } from '../mesh/generate.js';

export interface SerializeRigOptions {
  /** Embed the canonical sanitized SVG in the rig. Default `false` (paired files). */
  embedSource?: boolean;
  /** Override the recorded source file name (defaults to the session's). */
  fileName?: string;
  /**
   * Override the recorded viewBox. Needed when the session source has none but
   * the editor resolved a working coordinate space (task 07 derived viewBox).
   */
  viewBox?: readonly [number, number, number, number];
  /** ISO-8601 creation timestamp. Defaults to the current time. */
  createdAt?: string;
  /** Application version recorded in `meta`. Defaults to the core package version. */
  appVersion?: string;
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

function serializedMesh(mesh: MeshData): RigDocument['mesh'] {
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

/**
 * Serialize a session to a `big-rig` v2 document.
 *
 * Rejects (with `RigSerializationError`) missing source metadata and any session
 * state that would produce an invalid rig; it never writes a document the loader
 * would refuse.
 */
export async function serializeRig(
  session: RigSession,
  options: SerializeRigOptions = {},
): Promise<RigDocument> {
  const viewBox = options.viewBox ?? session.source.viewBox;
  if (viewBox === null) {
    throw new RigSerializationError(
      'missing-source',
      'Cannot serialize the rig because the source has no viewBox. Coordinates in a rig are viewBox user units; resolve a working viewBox (for example the editor import decision) and pass it as source metadata first.',
    );
  }

  const fileName = options.fileName ?? session.source.fileName;
  if (fileName === null || fileName.trim() === '') {
    throw new RigSerializationError(
      'missing-source',
      'Cannot serialize the rig because the source file name is unknown. Pass `fileName` (for example the imported file name) to serializeRig.',
    );
  }

  const issues = sessionIssues(session);
  if (issues.length > 0) {
    throw new RigSerializationError(
      'serialization-failed',
      `Cannot serialize the rig because the session state is inconsistent: ${issues.slice(0, 5).join(' ')}`,
      issues,
    );
  }

  const metaInput = {
    createdAt: options.createdAt ?? new Date().toISOString(),
    appVersion: options.appVersion ?? CORE_VERSION,
  };
  const metaResult = rigMetaSchema.safeParse(metaInput);
  if (!metaResult.success) {
    throw new RigSerializationError(
      'serialization-failed',
      `Cannot serialize the rig metadata: ${metaResult.error.issues
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join(' ')}`,
    );
  }

  // Defensive: a session is normally built through `parseSvg`, whose `svgText` is
  // already canonical. Re-sanitizing is idempotent for that case and guarantees
  // the embedded string is safe even if a caller constructed `ParsedSvg` by hand.
  const canonicalSvg = canonicalRigSource(session.parsed.svgText).canonicalSvg;
  const sha256 = await hashCanonicalSource(canonicalSvg);

  const document: RigDocument = {
    format: RIG_FORMAT,
    version: RIG_VERSION,
    source: {
      fileName,
      sha256,
      viewBox: [viewBox[0], viewBox[1], viewBox[2], viewBox[3]],
      embeddedSvg: options.embedSource === true ? canonicalSvg : null,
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
