/**
 * Errors raised while reading, validating, or writing rig documents.
 *
 * Rig failures are always actionable: the message names the offending field and
 * explains what to do (re-save with the current editor, upgrade the reader, fix
 * the data). `issues` carries the individual validation problems, in document
 * order, so a caller (editor or runtime) can list them without re-parsing the
 * message.
 */

/** Stable machine-readable rig failure categories. */
export type RigErrorCode =
  | 'invalid-json'
  | 'unknown-format'
  | 'unsupported-version'
  | 'invalid-schema'
  | 'invalid-mesh'
  | 'invalid-pins'
  | 'missing-source'
  | 'source-hash-mismatch'
  | 'serialization-failed';

/** Base class for every rig persistence failure. */
export class RigError extends Error {
  readonly code: RigErrorCode;
  readonly issues: readonly string[];

  constructor(code: RigErrorCode, message: string, issues: readonly string[] = []) {
    super(message);
    this.name = 'RigError';
    this.code = code;
    this.issues = [...issues];
  }
}

/** A document parsed as JSON but rejected by the rig schema/semantics. */
export class RigValidationError extends RigError {
  constructor(
    code: 'invalid-schema' | 'invalid-mesh' | 'invalid-pins',
    message: string,
    issues: readonly string[] = [],
  ) {
    super(code, message, issues);
    this.name = 'RigValidationError';
  }
}

/** An envelope (`format`/`version`) this build cannot read. */
export class RigVersionError extends RigError {
  readonly version: unknown;
  readonly supportedVersion: number;

  constructor(version: unknown, message: string, supportedVersion: number) {
    super('unsupported-version', message);
    this.name = 'RigVersionError';
    this.version = version;
    this.supportedVersion = supportedVersion;
  }
}

/** The session state cannot be written as a valid rig document. */
export class RigSerializationError extends RigError {
  constructor(
    code: 'serialization-failed' | 'missing-source',
    message: string,
    issues: readonly string[] = [],
  ) {
    super(code, message, issues);
    this.name = 'RigSerializationError';
  }
}
