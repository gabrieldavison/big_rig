/**
 * Group-domain errors and helpers.
 *
 * Group membership stores stable pin IDs. Public membership APIs accept exact
 * pin names and resolve them before mutating any state.
 */

import type { Pin, PinGroup } from '../rig/types.js';

/** A group name was not found in the session. */
export class GroupNotFoundError extends Error {
  readonly groupName: string;

  constructor(groupName: string) {
    super(`Group “${groupName}” does not exist.`);
    this.name = 'GroupNotFoundError';
    this.groupName = groupName;
  }
}

/** A pin name was not found while resolving group membership. */
export class GroupMemberNotFoundError extends Error {
  readonly groupName: string;
  readonly pinName: string;

  constructor(groupName: string, pinName: string) {
    super(
      `Pin “${pinName}” does not exist, so it cannot be added to group “${groupName}”.`,
    );
    this.name = 'GroupMemberNotFoundError';
    this.groupName = groupName;
    this.pinName = pinName;
  }
}

/** Next generated group number, matching `group-1`, `group-2`, … IDs. */
export function nextGroupNumber(groups: readonly PinGroup[]): number {
  let highest = 0;
  for (const group of groups) {
    const match = /^group-(\d+)$/.exec(group.id);
    if (match === null) continue;
    const value = Number(match[1]);
    if (Number.isSafeInteger(value) && value > highest) highest = value;
  }
  return highest + 1;
}

/**
 * Resolve exact pin names to IDs in input order.
 *
 * Throws {@link GroupMemberNotFoundError} before returning anything when a name
 * is unknown. Repeated names are de-duplicated, preserving first occurrence.
 */
export function resolvePinNames(
  pins: readonly Pin[],
  groupName: string,
  names: readonly string[],
): string[] {
  const idByName = new Map(pins.map((pin) => [pin.name, pin.id]));
  const ids: string[] = [];
  const seen = new Set<string>();

  for (const name of names) {
    const id = idByName.get(name);
    if (id === undefined) throw new GroupMemberNotFoundError(groupName, name);
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }

  return ids;
}

/**
 * Remove the given pin IDs from every group, preserving group order and the
 * order of remaining members. Returned groups may share unchanged objects.
 */
export function removePinIdsFromGroups(
  groups: readonly PinGroup[],
  pinIds: ReadonlySet<string>,
): PinGroup[] {
  return groups.map((group) => {
    if (!group.pinIds.some((pinId) => pinIds.has(pinId))) return group;
    return {
      ...group,
      pinIds: group.pinIds.filter((pinId) => !pinIds.has(pinId)),
    };
  });
}
