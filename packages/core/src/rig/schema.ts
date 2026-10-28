/**
 * Versioned `big-rig` JSON schema (format version 3: one artboard, ordered
 * layers).
 *
 * Zod is the single source of truth for the serialized shape; every exported rig
 * type is inferred from a schema below. The schema deliberately carries **no
 * defaults**: a valid document must state its solver options, so loading a rig
 * never silently substitutes ARAP (or any other) settings. `serializeProject`
 * writes each session's fully resolved options.
 *
 * Coordinates are layer-local source-SVG viewBox user units (`y` down). Screen
 * pixels, artboard coordinates, and view transforms are never part of a rig.
 *
 * Validation beyond field types (duplicate layer IDs/names, duplicate pin IDs,
 * out-of-range triangle indices, unknown pin `meshVertex`, pose references) runs
 * in the document `superRefine`, so one `safeParse` reports every problem at
 * once. Reference checks are layer-scoped: every issue path is rooted at
 * `['layers', index, …]`.
 *
 * The `format`/`version` envelope is checked by {@link assertRigEnvelope} before
 * schema validation; `parseRigDocument` composes both.
 */

import { z } from 'zod';

import { validateMesh } from '../mesh/quality.js';
import { RigError, RigValidationError, RigVersionError } from './errors.js';

/** Serialized format identifier. */
export const RIG_FORMAT = 'big-rig';
/** Current serialized format version. */
export const RIG_VERSION = 3;
/** Versions this build can read. v1/v2 are removed; no migration is performed. */
export const SUPPORTED_RIG_VERSIONS: readonly number[] = Object.freeze([RIG_VERSION]);

const finiteNumber = z.number().finite();
const nonNegativeFiniteNumber = finiteNumber.min(0);
const positiveFiniteNumber = finiteNumber.gt(0);
const nonNegativeInteger = z.number().int().min(0);
const positiveInteger = z.number().int().min(1);

/** `[x, y]` pair in viewBox user units. */
export const rigVec2Schema = z.tuple([finiteNumber, finiteNumber]);

/** `[minX, minY, width, height]`; width/height must be positive. */
export const rigViewBoxSchema = z.tuple([
  finiteNumber,
  finiteNumber,
  positiveFiniteNumber,
  positiveFiniteNumber,
]);

/**
 * Mesh generator metadata.
 *
 * The five plan §6.2 options are required. `maxComponents` is optional because it
 * was added as a safety limit after the plan was written; the loader fills it from
 * the current mesh defaults. The stored mesh itself is authoritative — options
 * are provenance, not a regeneration recipe.
 */
export const rigMeshGeneratorOptionsSchema = z.object({
  rasterResolution: positiveInteger,
  dilation: nonNegativeFiniteNumber,
  simplifyTolerance: nonNegativeFiniteNumber,
  targetEdgeLength: positiveFiniteNumber,
  minHoleArea: nonNegativeFiniteNumber,
  maxComponents: positiveInteger.optional(),
  cage: z.enum(['ink', 'outer']).optional(),
});

export const rigMeshGeneratorSchema = z.object({
  name: z.string().min(1),
  version: nonNegativeInteger,
  options: rigMeshGeneratorOptionsSchema,
});

export const rigMeshSchema = z.object({
  generator: rigMeshGeneratorSchema,
  vertices: z.array(rigVec2Schema),
  triangles: z.array(
    z.tuple([nonNegativeInteger, nonNegativeInteger, nonNegativeInteger]),
  ),
});

/** Layer placement on the artboard: translation in artboard units plus uniform scale. */
export const rigPlacementSchema = z.object({
  x: finiteNumber,
  y: finiteNumber,
  scale: positiveFiniteNumber,
});

/** The project artboard coordinate space. */
export const rigArtboardSchema = z.object({
  viewBox: rigViewBoxSchema,
});

/** A layer's source SVG. v3 always embeds the canonical sanitized source. */
export const rigSourceSchema = z.object({
  fileName: z.string().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  viewBox: rigViewBoxSchema,
  embeddedSvg: z.string().min(1),
});

export const rigPinSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  rest: rigVec2Schema,
  position: rigVec2Schema,
  fixed: z.boolean(),
  strength: finiteNumber.min(0).max(1),
  meshVertex: nonNegativeInteger,
});

/**
 * The layer solver block.
 *
 * Legacy (pre-v3) solver selection keys are not part of the v3 schema and are
 * rejected on read; v1/v2 documents are rejected by the version envelope and
 * must be re-saved with the current editor. The object is non-strict, so
 * unknown keys are stripped rather than causing a failure.
 */
export const rigSolverSchema = z.object({
  options: z.object({
    maxIterations: positiveInteger,
    /**
     * Position convergence tolerance as a fraction of the rest-mesh bbox
     * diagonal (format v3).
     */
    tolerance: positiveFiniteNumber,
    weights: z.literal('uniform'),
    /** Optional for rigs written before feature 004; the loader resolves `'auto'`. */
    influenceRadius: z.union([z.literal('auto'), positiveFiniteNumber]).optional(),
    /**
     * Optional ARAP influence mode. Rigs written before this field omit it and
     * load as the whole-layer default `'layer'`; no format-version bump is
     * needed.
     */
    influence: z.enum(['local', 'layer']).optional(),
  }),
});

export const rigPoseSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  positions: z.record(z.string().min(1), rigVec2Schema),
});

export const rigGroupSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  pinIds: z.array(z.string().min(1)),
});

export const rigMetaSchema = z.object({
  createdAt: z.iso.datetime({ offset: true }),
  appVersion: z.string().min(1),
});

/** One ordered layer in a v3 project. */
export const rigLayerSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  visible: z.boolean(),
  placement: rigPlacementSchema,
  source: rigSourceSchema,
  mesh: rigMeshSchema,
  pins: z.array(rigPinSchema),
  solver: rigSolverSchema,
  groups: z.array(rigGroupSchema).optional(),
  poses: z.array(rigPoseSchema).optional(),
});

/** Structural project document schema (field types only; semantics run in `superRefine`). */
export const rigDocumentShapeSchema = z.object({
  format: z.literal(RIG_FORMAT),
  version: z.literal(RIG_VERSION),
  artboard: rigArtboardSchema,
  layers: z.array(rigLayerSchema).min(1),
  meta: rigMetaSchema,
});

/** The current v3 project document type, inferred from the schema. */
export type RigDocument = z.infer<typeof rigDocumentShapeSchema>;
export type RigLayerDocument = z.infer<typeof rigLayerSchema>;
export type RigPlacement = z.infer<typeof rigPlacementSchema>;
/** Public alias for a layer's artboard placement (plan §3.2). */
export type Placement = RigPlacement;
export type RigArtboard = z.infer<typeof rigArtboardSchema>;
export type RigSource = z.infer<typeof rigSourceSchema>;
export type RigMesh = z.infer<typeof rigMeshSchema>;
export type RigMeshGenerator = z.infer<typeof rigMeshGeneratorSchema>;
export type RigPin = z.infer<typeof rigPinSchema>;
export type RigGroup = z.infer<typeof rigGroupSchema>;
export type RigSolver = z.infer<typeof rigSolverSchema>;
export type RigPose = z.infer<typeof rigPoseSchema>;
export type RigMeta = z.infer<typeof rigMetaSchema>;

function checkReferences(
  document: {
    mesh: { vertices: readonly unknown[]; triangles: readonly (readonly number[])[] };
    pins: readonly { id: string; name: string; meshVertex: number }[];
    groups?: readonly { id: string; name: string; pinIds: readonly string[] }[];
    poses?: readonly { id: string; positions: Readonly<Record<string, unknown>> }[];
  },
  addIssue: (path: (string | number)[], message: string) => void,
): void {
  const vertexCount = document.mesh.vertices.length;

  for (let index = 0; index < document.mesh.triangles.length; index += 1) {
    const triangle = document.mesh.triangles[index];
    if (triangle === undefined) continue;
    for (let corner = 0; corner < triangle.length; corner += 1) {
      const vertex = triangle[corner] as number;
      if (vertex >= vertexCount) {
        addIssue(
          ['mesh', 'triangles', index, corner],
          `Triangle ${index} references vertex ${vertex}, but the mesh has only ${vertexCount} vertices.`,
        );
      }
    }
  }

  const pinIds = new Set<string>();
  const pinNames = new Set<string>();
  for (let index = 0; index < document.pins.length; index += 1) {
    const pin = document.pins[index];
    if (pin === undefined) continue;
    if (pinIds.has(pin.id)) {
      addIssue(
        ['pins', index, 'id'],
        `Duplicate pin ID "${pin.id}". Pin IDs must be unique within a rig.`,
      );
    } else {
      pinIds.add(pin.id);
    }
    if (pinNames.has(pin.name)) {
      addIssue(
        ['pins', index, 'name'],
        `Duplicate pin name "${pin.name}". Pin names must be unique within a rig.`,
      );
    } else {
      pinNames.add(pin.name);
    }
    if (pin.meshVertex >= vertexCount) {
      addIssue(
        ['pins', index, 'meshVertex'],
        `Pin "${pin.id}" references meshVertex ${pin.meshVertex}, but the mesh has only ${vertexCount} vertices.`,
      );
    }
  }

  const groupIds = new Set<string>();
  const groupNames = new Set<string>();
  const groups = document.groups ?? [];
  for (let index = 0; index < groups.length; index += 1) {
    const group = groups[index];
    if (group === undefined) continue;
    if (groupIds.has(group.id)) {
      addIssue(
        ['groups', index, 'id'],
        `Duplicate group ID "${group.id}". Group IDs must be unique within a rig.`,
      );
    } else {
      groupIds.add(group.id);
    }
    if (groupNames.has(group.name)) {
      addIssue(
        ['groups', index, 'name'],
        `Duplicate group name "${group.name}". Group names must be unique within a rig.`,
      );
    } else {
      groupNames.add(group.name);
    }

    const members = new Set<string>();
    for (let memberIndex = 0; memberIndex < group.pinIds.length; memberIndex += 1) {
      const pinId = group.pinIds[memberIndex];
      if (pinId === undefined) continue;
      if (!pinIds.has(pinId)) {
        addIssue(
          ['groups', index, 'pinIds', memberIndex],
          `Group "${group.id}" references pin "${pinId}", which does not exist in this rig.`,
        );
      }
      if (members.has(pinId)) {
        addIssue(
          ['groups', index, 'pinIds', memberIndex],
          `Group "${group.id}" lists pin "${pinId}" more than once. Group members must be unique.`,
        );
      } else {
        members.add(pinId);
      }
    }
  }

  const poseIds = new Set<string>();
  const poses = document.poses ?? [];
  for (let index = 0; index < poses.length; index += 1) {
    const pose = poses[index];
    if (pose === undefined) continue;
    if (poseIds.has(pose.id)) {
      addIssue(
        ['poses', index, 'id'],
        `Duplicate pose ID "${pose.id}". Pose IDs must be unique within a rig.`,
      );
    } else {
      poseIds.add(pose.id);
    }
    for (const pinId of Object.keys(pose.positions)) {
      if (pinIds.has(pinId)) continue;
      addIssue(
        ['poses', index, 'positions', pinId],
        `Pose "${pose.id}" references pin "${pinId}", which does not exist in this rig.`,
      );
    }
  }
}

/** Full v3 schema, including layer-scoped cross-field checks. */
export const rigDocumentSchema = rigDocumentShapeSchema.superRefine((document, ctx) => {
  const layerIds = new Set<string>();
  const layerNames = new Set<string>();

  for (let index = 0; index < document.layers.length; index += 1) {
    const layer = document.layers[index];
    if (layer === undefined) continue;

    if (layer.id.trim() === '') {
      ctx.addIssue({
        code: 'custom',
        path: ['layers', index, 'id'],
        message: `Layer ${index} has an empty id. Layer ids must be non-empty.`,
      });
    } else if (layerIds.has(layer.id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['layers', index, 'id'],
        message: `Duplicate layer id "${layer.id}". Layer ids must be unique within a project.`,
      });
    } else {
      layerIds.add(layer.id);
    }

    const trimmedName = layer.name.trim();
    if (trimmedName === '') {
      ctx.addIssue({
        code: 'custom',
        path: ['layers', index, 'name'],
        message: `Layer ${index} has an empty name. Layer names must be non-empty.`,
      });
    } else if (layerNames.has(trimmedName)) {
      ctx.addIssue({
        code: 'custom',
        path: ['layers', index, 'name'],
        message: `Duplicate layer name "${trimmedName}". Layer names must be unique within a project.`,
      });
    } else {
      layerNames.add(trimmedName);
    }

    checkReferences(layer, (path, message) => {
      ctx.addIssue({ code: 'custom', path: ['layers', index, ...path], message });
    });
  }
});

/** Render Zod issues as `field.path: message` lines. */
export function formatRigIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.map((part) => String(part)).join('.');
    return path === '' ? issue.message : `${path}: ${issue.message}`;
  });
}

function describeIssues(issues: readonly string[], limit = 5): string {
  const shown = issues.slice(0, limit).join(' ');
  const extra = issues.length > limit ? ` (+${issues.length - limit} more issue(s))` : '';
  return `${shown}${extra}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function describeVersion(value: unknown): string {
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/**
 * Validate the `format`/`version` envelope of an untyped rig value.
 *
 * Accepts a plain object or its JSON text. This is the version-policy layer:
 * v3 is the only readable version, so v1/v2/other versions raise
 * {@link RigVersionError} telling the user to re-save with the current editor.
 * No migration is performed. `parseRigDocument` calls this before schema
 * validation, so the envelope always owns the version decision.
 */
export function assertRigEnvelope(value: unknown): Record<string, unknown> {
  let record: unknown = value;
  if (typeof record === 'string') {
    try {
      record = JSON.parse(record);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new RigError(
        'invalid-json',
        `The rig text is not valid JSON (${detail}). Provide the contents of a .rig.json file or a parsed rig object.`,
      );
    }
  }

  if (!isRecord(record)) {
    throw new RigError(
      'invalid-json',
      'A big-rig document must be a JSON object (not null, an array, or a primitive value).',
    );
  }

  const format = record['format'];
  if (format === undefined) {
    throw new RigError(
      'unknown-format',
      `Unsupported rig format: found a missing "format"; expected "${RIG_FORMAT}". This file is not a big_rig document.`,
    );
  }
  if (format !== RIG_FORMAT) {
    throw new RigError(
      'unknown-format',
      `Unsupported rig format "${String(format)}"; expected "${RIG_FORMAT}". This file is not a big_rig document.`,
    );
  }

  const version = record['version'];
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    throw new RigVersionError(
      version,
      `A big-rig version must be an integer; received ${describeVersion(version)}. This build reads big-rig v${RIG_VERSION}; re-save the file with the current editor.`,
      RIG_VERSION,
    );
  }
  if (version !== RIG_VERSION) {
    throw new RigVersionError(
      version,
      `big_rig reads big-rig v${RIG_VERSION} only; this file is version ${describeVersion(version)}. Re-save it with the current editor.`,
      RIG_VERSION,
    );
  }

  return record;
}

/**
 * Parse an untyped value as a v3 `RigDocument` (project).
 *
 * The envelope is checked by {@link assertRigEnvelope} first, then field-type and
 * layer-scoped cross-reference problems are raised together as a
 * {@link RigValidationError} with readable `issues`.
 */
export function parseRigDocument(value: unknown): RigDocument {
  const record = assertRigEnvelope(value);
  const result = rigDocumentSchema.safeParse(record);
  if (!result.success) {
    const issues = formatRigIssues(result.error);
    throw new RigValidationError(
      'invalid-schema',
      `Invalid big-rig v${RIG_VERSION} project: ${describeIssues(issues)}`,
      issues,
    );
  }
  return result.data;
}

/**
 * Check that a stored rest mesh can be reused safely by the solvers.
 *
 * This is the mesh-level gate: finite vertices, integer in-range distinct
 * triangle indices, positive orientation, and no duplicate vertices/triangles.
 * It never regenerates or repairs anything.
 */
export function validateRigMesh(mesh: RigMesh): void {
  const vertices = mesh.vertices.map(([x, y]) => ({ x, y }));
  const validation = validateMesh(vertices, mesh.triangles);
  if (validation.valid) return;

  const issues = validation.issues.map((issue) => `${issue.code}: ${issue.message}`);
  throw new RigValidationError(
    'invalid-mesh',
    `Rig mesh cannot be reused: ${describeIssues(issues)} Fix the mesh or regenerate it in the editor; loading never regenerates a mesh silently.`,
    issues,
  );
}
