/**
 * Typed pin/group name errors and shared name helpers.
 *
 * A name is the programmatic address for a pin or a group: it is trimmed,
 * non-empty, and unique within its own namespace. Comparison is exact and
 * case-sensitive; pin and group namespaces are separate.
 */

/** Namespace a name belongs to. */
export type NameConflictKind = 'pin' | 'group';

function kindLabel(kind: NameConflictKind): string {
  return kind === 'pin' ? 'pin' : 'group';
}

/** A pin or group name is already used in its namespace. */
export class NameConflictError extends Error {
  readonly kind: NameConflictKind;
  override readonly name: string;

  constructor(kind: NameConflictKind, name: string) {
    super(`A ${kindLabel(kind)} named “${name}” already exists.`);
    this.kind = kind;
    this.name = name;
  }
}

/** A pin or group name is empty after trimming. */
export class InvalidNameError extends Error {
  readonly kind: NameConflictKind;

  constructor(kind: NameConflictKind, message: string) {
    super(message);
    this.name = 'InvalidNameError';
    this.kind = kind;
  }
}

/** Trim a raw name. */
export function normalizeName(raw: string): string {
  return raw.trim();
}

/**
 * Trim and validate a raw name, returning the trimmed form.
 *
 * Throws {@link InvalidNameError} when the trimmed name is empty.
 */
export function assertValidName(raw: string, kind: NameConflictKind): string {
  const trimmed = normalizeName(raw);
  if (trimmed === '') {
    throw new InvalidNameError(kind, `A ${kindLabel(kind)} name cannot be empty.`);
  }
  return trimmed;
}

/** Reject a name already present in `usedNames` with {@link NameConflictError}. */
export function assertNameAvailable(
  name: string,
  usedNames: Iterable<string>,
  kind: NameConflictKind,
): void {
  for (const used of usedNames) {
    if (used === name) throw new NameConflictError(kind, name);
  }
}
