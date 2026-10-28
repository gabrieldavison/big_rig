import type { Pin, Vec2 } from '@big-rig/core';

import type {
  RemoteCommand,
  RemoteCommandResult,
} from '../bridge/protocol';
import type { EditorState, LayerEditorState } from './editorState';

export interface LayerResolution {
  layer?: LayerEditorState;
  error?: {
    code: 'unknown-layer' | 'ambiguous-layer' | 'no-active-layer';
    message: string;
  };
}

/** Resolve a remote layer id, then trimmed exact name, then the active layer. */
export function findLayer(
  state: EditorState,
  reference: string | undefined,
): LayerResolution {
  if (reference === undefined || reference.trim() === '') {
    const active =
      state.activeLayerId === null
        ? undefined
        : state.layers.find((layer) => layer.id === state.activeLayerId);
    return active === undefined
      ? {
          error: {
            code: 'no-active-layer',
            message: 'No active layer is available.',
          },
        }
      : { layer: active };
  }

  const byId = state.layers.find((layer) => layer.id === reference);
  if (byId !== undefined) return { layer: byId };

  const trimmed = reference.trim();
  const byName = state.layers.filter((layer) => layer.name.trim() === trimmed);
  if (byName.length === 0) {
    return {
      error: {
        code: 'unknown-layer',
        message: `Unknown layer “${reference}”.`,
      },
    };
  }
  if (byName.length > 1) {
    return {
      error: {
        code: 'ambiguous-layer',
        message: `Layer name “${trimmed}” matches more than one layer.`,
      },
    };
  }
  return { layer: byName[0] };
}

/** Resolve command pins/groups, dropping fixed pins into `skipped`. */
export function resolveCommandPins(
  layer: LayerEditorState,
  command: RemoteCommand,
): {
  pins: readonly Pin[];
  skipped: RemoteCommandResult['skipped'];
  error?: { code: string; message: string };
} {
  const session = layer.rig?.session;
  if (session === undefined) {
    return {
      pins: [],
      skipped: [],
      error: {
        code: 'unknown-layer',
        message: `Layer “${layer.name}” is not ready.`,
      },
    };
  }

  const skipped: RemoteCommandResult['skipped'][number][] = [];
  const pins: Pin[] = [];
  const seen = new Set<string>();

  const add = (pin: Pin | undefined, requested: string): void => {
    if (pin === undefined) {
      skipped.push({ pin: requested, reason: 'unknown-pin' });
      return;
    }
    if (seen.has(pin.id)) return;
    seen.add(pin.id);
    if (pin.fixed) {
      skipped.push({ pin: pin.name, reason: 'fixed' });
      return;
    }
    pins.push(pin);
  };

  for (const name of command.pins ?? []) {
    add(session.pinByName(name), name);
  }
  for (const name of command.groups ?? []) {
    const group = session.getGroup(name);
    if (group === undefined) {
      skipped.push({ pin: name, reason: 'unknown-group' });
      continue;
    }
    for (const pinId of group.pinIds) {
      const pin = session.pins.find((candidate) => candidate.id === pinId);
      add(pin, name);
    }
  }

  if ((command.pins?.length ?? 0) === 0 && (command.groups?.length ?? 0) === 0) {
    return {
      pins: [],
      skipped,
      error: {
        code: 'invalid-target',
        message: 'Command requires at least one pin or group.',
      },
    };
  }

  return { pins, skipped };
}

/** Compute the next absolute layer-local position for one command. */
export function targetPosition(
  command: RemoteCommand,
  pin: Pin,
  current: Vec2,
): Vec2 {
  if (command.op === 'translate') {
    return {
      x: current.x + (command.by?.dx ?? 0),
      y: current.y + (command.by?.dy ?? 0),
    };
  }
  if (command.op === 'setOffset') {
    return {
      x: pin.rest.x + (command.offset?.dx ?? 0),
      y: pin.rest.y + (command.offset?.dy ?? 0),
    };
  }
  return { x: current.x, y: current.y };
}
