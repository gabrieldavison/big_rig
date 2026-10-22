import {
  computeDeformedPathData,
  isInsideNonRenderedContainer,
} from '@big-rig/core';
import type {
  DeformationField,
  ParsedSvg,
  PathElementRecord,
} from '@big-rig/core';

export interface DeformedPathOptions {
  /** Passed to core as `curveTolerance`. Omitted → core default (0.01). */
  tolerance?: number;
  /** Include paths inside definition/reference containers. Default false. */
  includeDefinitions?: boolean;
}

/**
 * The single artwork-path decision, built on the core container rule.
 *
 * Definition/reference descendants are not deformed artwork. The imperative
 * layer uses this to restore rest values without re-deriving the rule.
 */
export function isArtworkRecord(
  parsed: ParsedSvg,
  record: PathElementRecord,
): boolean {
  return !isInsideNonRenderedContainer(record.element, parsed.root);
}

/**
 * Compute deformed path data aligned with `parsed.paths`.
 *
 * A `null` entry means the mounted node must be left alone: the field is the
 * identity, or the record is not deformable artwork. The result is a fresh
 * array; `parsed` and `field` are never mutated.
 */
export function deformedPathData(
  parsed: ParsedSvg,
  field: DeformationField,
  options: DeformedPathOptions = {},
): (string | null)[] {
  if (field.isIdentity) return parsed.paths.map(() => null);

  const tolerance = options.tolerance;
  const reconstructOptions =
    tolerance === undefined ? undefined : { curveTolerance: tolerance };

  return parsed.paths.map((record) => {
    if (options.includeDefinitions !== true && !isArtworkRecord(parsed, record)) {
      return null;
    }
    return computeDeformedPathData(record, field, reconstructOptions);
  });
}
