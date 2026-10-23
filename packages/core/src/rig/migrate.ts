/**
 * Explicit rig-version migration.
 *
 * v1 documents are upgraded to v2 before schema validation. v2 reinterprets
 * `solver.options.tolerance` from an absolute viewBox-unit value to a fraction
 * of the rest-mesh bounding-box diagonal. The v1→v2 step divides the stored
 * absolute tolerance by the stored mesh diagonal, so an existing rig keeps the
 * same effective tolerance (and therefore the same solved pose) on load.
 *
 * Add exactly one step per version bump (mutating only the versioned
 * envelope/fields it owns) and bump `RIG_VERSION`; `migrateRig` then chains
 * steps until the current version.
 *
 * Unknown formats, non-integer versions, versions older than the oldest step, and
 * newer-than-supported versions all fail with a clear `RigError`, never by
 * quietly applying an older interpretation to newer data.
 */

import { RigError, RigValidationError, RigVersionError } from './errors.js';
import { normalizeRigNames } from './names.js';
import {
  RIG_FORMAT,
  RIG_VERSION,
  SUPPORTED_RIG_VERSIONS,
  parseRigDocument,
  validateRigMesh,
  type RigDocument,
} from './schema.js';

/** One upgrade step from `from` to `to` (always `to === from + 1`). */
export interface RigMigrationStep {
  readonly from: number;
  readonly to: number;
  migrate(document: Record<string, unknown>): Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Bounding-box diagonal of the mesh stored in an untyped v1 document. */
function storedMeshDiagonal(document: Record<string, unknown>): number | null {
  const mesh = document['mesh'];
  if (!isRecord(mesh)) return null;
  const vertices = mesh['vertices'];
  if (!Array.isArray(vertices) || vertices.length === 0) return null;

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const vertex of vertices) {
    if (!Array.isArray(vertex) || vertex.length < 2) return null;
    const x = vertex[0];
    const y = vertex[1];
    if (typeof x !== 'number' || !Number.isFinite(x)) return null;
    if (typeof y !== 'number' || !Number.isFinite(y)) return null;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return Math.hypot(maxX - minX, maxY - minY);
}

/**
 * v1 → v2: absolute tolerance (viewBox units) → relative tolerance (fraction of
 * the rest-mesh bbox diagonal).
 *
 * The stored mesh is authoritative, so its diagonal is exactly the scale the
 * loaded rig will solve at. A degenerate zero-diagonal mesh cannot be divided
 * by; leave its tolerance untouched and let the normal schema validation report
 * the unusable mesh rather than inventing a scale.
 */
const V1_TO_V2: RigMigrationStep = {
  from: 1,
  to: 2,
  migrate(document) {
    const solver = document['solver'];
    if (!isRecord(solver)) return document;
    const options = solver['options'];
    if (!isRecord(options)) return document;
    const tolerance = options['tolerance'];
    if (typeof tolerance !== 'number' || !Number.isFinite(tolerance) || tolerance <= 0) {
      return document;
    }
    const diagonal = storedMeshDiagonal(document);
    if (diagonal === null || diagonal <= 0) return document;
    return {
      ...document,
      solver: {
        ...solver,
        options: { ...options, tolerance: tolerance / diagonal },
      },
    };
  },
};

/**
 * Registered upgrade steps, applied in ascending version order.
 *
 * v1 adds the tolerance reinterpretation above. Add exactly one entry per
 * version bump.
 */
export const RIG_MIGRATION_STEPS: readonly RigMigrationStep[] = Object.freeze([V1_TO_V2]);

function asRecord(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new RigError(
        'invalid-json',
        `The rig text is not valid JSON (${detail}). Provide the contents of a .rig.json file or a parsed rig object.`,
      );
    }
    return asRecord(parsed);
  }

  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new RigValidationError(
      'invalid-schema',
      'A rig document must be a JSON object (not null, an array, or a primitive value).',
    );
  }

  return raw as Record<string, unknown>;
}

function describeVersion(value: unknown): string {
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/**
 * Migrate and validate an untyped rig value (object or JSON text) to the current
 * `RigDocument`.
 *
 * Validation is part of migration: the returned document is guaranteed to match
 * the current schema and to carry a reusable mesh.
 */
export function migrateRig(raw: unknown): RigDocument {
  const record = asRecord(raw);

  const format = record['format'];
  if (format !== RIG_FORMAT) {
    const found = format === undefined ? 'a missing "format"' : `format ${JSON.stringify(format)}`;
    throw new RigError(
      'unknown-format',
      `Unsupported rig format: found ${found}; expected "${RIG_FORMAT}". This file is not a big_rig document.`,
    );
  }

  const version = record['version'];
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    throw new RigVersionError(
      version,
      `Rig "version" must be an integer; received ${describeVersion(version)}. A valid big-rig v${RIG_VERSION} document has "version": ${RIG_VERSION}.`,
      RIG_VERSION,
    );
  }

  if (version > RIG_VERSION) {
    throw new RigVersionError(
      version,
      `Rig version ${version} is newer than this build supports (max ${RIG_VERSION}). Upgrade @big-rig/core or re-save the rig with a compatible editor.`,
      RIG_VERSION,
    );
  }

  if (version < 1) {
    throw new RigVersionError(
      version,
      `Rig version ${version} is not supported (supported versions: ${SUPPORTED_RIG_VERSIONS.join(', ')}).`,
      RIG_VERSION,
    );
  }

  let currentVersion = version;
  let migrated: Record<string, unknown> = record;

  while (currentVersion < RIG_VERSION) {
    const step = RIG_MIGRATION_STEPS.find((candidate) => candidate.from === currentVersion);
    if (step === undefined) {
      throw new RigVersionError(
        currentVersion,
        `Rig version ${currentVersion} cannot be migrated to version ${RIG_VERSION}: no migration step is registered. Supported direct versions: ${SUPPORTED_RIG_VERSIONS.join(', ')}.`,
        RIG_VERSION,
      );
    }
    migrated = { ...step.migrate(migrated), version: step.to };
    currentVersion = step.to;
  }

  const document = parseRigDocument(normalizeRigNames(migrated).document);
  validateRigMesh(document.mesh);
  return document;
}
