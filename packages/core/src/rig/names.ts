/**
 * Deterministic load-time normalization of pin and group names.
 *
 * Names are addresses, so duplicates and blank names in an existing rig must be
 * repaired before schema validation. This helper operates on the untyped
 * (possibly migrated) document: it trims names, replaces blank names with
 * `Pin N`/`Group N`, and disambiguates collisions with ` 2`, ` 3`, … suffixes.
 * It is idempotent and leaves malformed entries untouched for the schema to
 * reject.
 *
 * Pin and group namespaces are independent, so a pin and a group may share a
 * name. Pins are processed in document order, then groups.
 */

/** One normalized name change. */
export interface RigNameChange {
  readonly kind: 'pin' | 'group';
  readonly index: number;
  /** Original value; `''` when the original name was blank. */
  readonly from: string;
  readonly to: string;
}

export interface NormalizeRigNamesResult {
  /** The normalized value, or the original value when nothing could be processed. */
  readonly document: unknown;
  readonly changes: readonly RigNameChange[];
}

export interface NormalizeRigLayerNamesResult {
  /** The layer with normalized `pins`/`groups`, or the original value when nothing changed. */
  readonly layer: unknown;
  readonly changes: readonly RigNameChange[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function uniqueName(candidate: string, used: Set<string>): string {
  if (!used.has(candidate)) return candidate;
  let suffix = 2;
  while (used.has(`${candidate} ${suffix}`)) suffix += 1;
  return `${candidate} ${suffix}`;
}

interface NormalizedList {
  readonly entries: unknown[];
  readonly changed: boolean;
  readonly changes: readonly RigNameChange[];
}

function normalizeList(raw: unknown, kind: 'pin' | 'group'): NormalizedList | null {
  if (!Array.isArray(raw)) return null;

  const used = new Set<string>();
  const entries: unknown[] = [];
  const changes: RigNameChange[] = [];
  let changed = false;

  for (let index = 0; index < raw.length; index += 1) {
    const entry = raw[index];
    if (!isRecord(entry) || typeof entry['name'] !== 'string') {
      entries.push(entry);
      continue;
    }

    const original = entry['name'];
    const trimmed = original.trim();
    const blank = trimmed === '';
    const base = blank ? `${kind === 'pin' ? 'Pin' : 'Group'} ${index + 1}` : trimmed;
    const name = uniqueName(base, used);
    used.add(name);

    if (name === original) {
      entries.push(entry);
      continue;
    }

    changed = true;
    entries.push({ ...entry, name });
    changes.push({
      kind,
      index,
      from: blank ? '' : original,
      to: name,
    });
  }

  return { entries, changed, changes };
}

/**
 * Normalize pin and group names in one untyped layer value.
 *
 * Delegates to the same logic as {@link normalizeRigNames} but reads the layer's
 * own `pins`/`groups`. Returns a copied layer with the same other fields only
 * when at least one name changed; the input object is never mutated.
 */
export function normalizeRigLayerNames(layer: unknown): NormalizeRigLayerNamesResult {
  if (!isRecord(layer)) return { layer, changes: [] };

  const pins = normalizeList(layer['pins'], 'pin');
  const groups = normalizeList(layer['groups'], 'group');
  const changes: RigNameChange[] = [...(pins?.changes ?? []), ...(groups?.changes ?? [])];
  if (changes.length === 0) return { layer, changes: [] };

  return {
    layer: {
      ...layer,
      ...(pins?.changed === true ? { pins: pins.entries } : {}),
      ...(groups?.changed === true ? { groups: groups.entries } : {}),
    },
    changes,
  };
}

/**
 * Normalize pin and group names in an untyped rig value.
 *
 * Accepts a parsed document or JSON text. A JSON parse failure is returned
 * unchanged so the normal loader/migrator can report the syntax error. Only the
 * `pins`/`groups` arrays are replaced, and only when at least one name changed.
 */
export function normalizeRigNames(raw: unknown): NormalizeRigNamesResult {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return { document: raw, changes: [] };
    }
  }

  if (!isRecord(value)) return { document: value, changes: [] };

  const pins = normalizeList(value['pins'], 'pin');
  const groups = normalizeList(value['groups'], 'group');
  const changes: RigNameChange[] = [...(pins?.changes ?? []), ...(groups?.changes ?? [])];
  if (changes.length === 0) return { document: value, changes: [] };

  return {
    document: {
      ...value,
      ...(pins?.changed === true ? { pins: pins.entries } : {}),
      ...(groups?.changed === true ? { groups: groups.entries } : {}),
    },
    changes,
  };
}
