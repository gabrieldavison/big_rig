/** Pure target/name resolution and command emission; no fetch or buffer writes. */

import type { RemoteCommand, RemoteState, RemoteStateLayer } from './types';

export type Target =
  | string
  | { readonly layer: string; readonly group: string }
  | { readonly layer: string; readonly pin: string };

export type LayerResult = { layer: RemoteStateLayer } | { warning: string };

/** Resolve a layer id, then trimmed exact name, then the active layer. */
export function resolveLayer(
  reference: string | undefined,
  state: RemoteState,
): LayerResult {
  if (reference === undefined || reference.trim() === '') {
    const activeId = state.activeLayer;
    const active =
      activeId === null
        ? undefined
        : state.layers.find((layer) => layer.id === activeId);
    return active === undefined
      ? { warning: 'No active layer is available.' }
      : { layer: active };
  }

  const byId = state.layers.find((layer) => layer.id === reference);
  if (byId !== undefined) return { layer: byId };

  const trimmed = reference.trim();
  const byName = state.layers.find((layer) => layer.name.trim() === trimmed);
  return byName === undefined
    ? { warning: `Unknown layer "${reference}".` }
    : { layer: byName };
}

export type TargetResult =
  | { command: { layer?: string; pins?: string[]; groups?: string[] } }
  | { warning: string };

/** Resolve a bare name group-first against the active layer, or an explicit target. */
export function resolveTarget(target: Target, state: RemoteState): TargetResult {
  if (typeof target === 'string') {
    const layerResult = resolveLayer(undefined, state);
    if ('warning' in layerResult) return layerResult;

    const layer = layerResult.layer;
    if (layer.groups.some((group) => group.name === target)) {
      return { command: { layer: layer.id, groups: [target] } };
    }
    if (layer.pins.some((pin) => pin.name === target)) {
      return { command: { layer: layer.id, pins: [target] } };
    }
    return { warning: `Unknown target "${target}".` };
  }

  const layerResult = resolveLayer(target.layer, state);
  if ('warning' in layerResult) return layerResult;

  const layer = layerResult.layer;
  if ('group' in target) {
    if (!layer.groups.some((group) => group.name === target.group)) {
      return {
        warning: `Unknown group "${target.group}" in layer "${layer.id}".`,
      };
    }
    return { command: { layer: layer.id, groups: [target.group] } };
  }

  if (!layer.pins.some((pin) => pin.name === target.pin)) {
    return {
      warning: `Unknown pin "${target.pin}" in layer "${layer.id}".`,
    };
  }
  return { command: { layer: layer.id, pins: [target.pin] } };
}

export type CommandResult = { command: RemoteCommand } | { warning: string };

function validateCoordinates(
  dx: number,
  dy: number,
): { warning: string } | undefined {
  if (!Number.isFinite(dx)) {
    return { warning: `Invalid dx: ${String(dx)} is not a finite number.` };
  }
  if (!Number.isFinite(dy)) {
    return { warning: `Invalid dy: ${String(dy)} is not a finite number.` };
  }
  return undefined;
}

/** Build a rest-relative `setOffset` command for the resolved target. */
export function moveCommand(
  target: Target,
  dx: number,
  dy: number,
  state: RemoteState,
): CommandResult {
  const invalid = validateCoordinates(dx, dy);
  if (invalid !== undefined) return invalid;

  const resolved = resolveTarget(target, state);
  if ('warning' in resolved) return resolved;

  return {
    command: {
      op: 'setOffset',
      ...resolved.command,
      offset: { dx, dy },
    },
  };
}

/** Build a current-relative `translate` command for the resolved target. */
export function nudgeCommand(
  target: Target,
  dx: number,
  dy: number,
  state: RemoteState,
): CommandResult {
  const invalid = validateCoordinates(dx, dy);
  if (invalid !== undefined) return invalid;

  const resolved = resolveTarget(target, state);
  if ('warning' in resolved) return resolved;

  return {
    command: {
      op: 'translate',
      ...resolved.command,
      by: { dx, dy },
    },
  };
}

/** Build a `reset` command; an absent layer resets the active layer. */
export function resetCommand(
  layer: string | undefined,
  state: RemoteState,
): CommandResult {
  if (layer === undefined || layer.trim() === '') {
    return { command: { op: 'reset' } };
  }

  const resolved = resolveLayer(layer, state);
  if ('warning' in resolved) return resolved;

  return { command: { op: 'reset', layer: resolved.layer.id } };
}

/** Build a `selectLayer` command for the resolved layer id. */
export function selectCommand(
  layer: string,
  state: RemoteState,
): CommandResult {
  const resolved = resolveLayer(layer, state);
  if ('warning' in resolved) return resolved;

  return { command: { op: 'selectLayer', layer: resolved.layer.id } };
}
