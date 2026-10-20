/**
 * Explicit rig-version migration.
 *
 * v1 is the current and only supported format, so the migration table is empty —
 * v1 documents pass through to schema validation. When v2 ships, add one step
 * that upgrades v1 → v2 (mutating only the versioned envelope/fields it owns) and
 * bump `RIG_VERSION`; `migrateRig` then chains steps until the current version.
 *
 * Unknown formats, non-integer versions, versions older than the oldest step, and
 * newer-than-supported versions all fail with a clear `RigError`, never by
 * quietly applying an older interpretation to newer data.
 */

import { RigError, RigValidationError, RigVersionError } from './errors.js';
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

/**
 * Registered upgrade steps, applied in ascending version order.
 *
 * Empty for v1. Add exactly one entry per version bump.
 */
export const RIG_MIGRATION_STEPS: readonly RigMigrationStep[] = Object.freeze([]);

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

  const document = parseRigDocument(migrated);
  validateRigMesh(document.mesh);
  return document;
}
