/**
 * In-memory v3 project container.
 *
 * A `RigProject` is one artboard plus an ordered list of layers. Layer order is
 * bottom→top and is the render order. Each layer owns one independent
 * `RigSession`; the project itself carries no pins, mesh, or solver state.
 *
 * `createRigProject` validates and normalizes: layer ids and names are unique
 * (names after trimming), placement is finite with a positive scale, and every
 * layer has a file name and a valid working viewBox. Lookups are case-sensitive
 * and Map-backed.
 */

import type { RigSession } from '../session/session.js';
import type { ViewBox } from '../svg/units.js';
import { RigValidationError } from './errors.js';
import type { RigPlacement } from './schema.js';

/** One layer of a project, ready for save/export. */
export interface ProjectLayer {
  readonly id: string;
  readonly name: string;
  readonly visible: boolean;
  readonly placement: RigPlacement;
  /** Layer file name used when serializing (the imported SVG name). */
  readonly fileName: string;
  /** Working coordinate space for this layer (the editor's resolved viewBox). */
  readonly viewBox: ViewBox;
  readonly session: RigSession;
}

/** An artboard plus ordered layers, with case-sensitive lookups. */
export interface RigProject {
  readonly artboard: ViewBox;
  readonly layers: readonly ProjectLayer[];
  layerById(id: string): ProjectLayer | undefined;
  layerByName(name: string): ProjectLayer | undefined;
}

export interface CreateRigProjectInput {
  artboard: ViewBox;
  layers: readonly ProjectLayer[];
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isValidViewBox(viewBox: unknown): viewBox is ViewBox {
  if (viewBox === null || typeof viewBox !== 'object') return false;
  const candidate = viewBox as Partial<ViewBox>;
  return (
    isFiniteNumber(candidate.x) &&
    isFiniteNumber(candidate.y) &&
    isFiniteNumber(candidate.width) &&
    isFiniteNumber(candidate.height) &&
    candidate.width > 0 &&
    candidate.height > 0
  );
}

function describeIssues(issues: readonly string[], limit = 5): string {
  const shown = issues.slice(0, limit).join(' ');
  const extra = issues.length > limit ? ` (+${issues.length - limit} more issue(s))` : '';
  return `${shown}${extra}`;
}

/**
 * Validate and build an immutable project container.
 *
 * Throws `RigValidationError('invalid-schema', …)` with readable, layer-scoped
 * issues when the artboard or a layer is invalid.
 */
export function createRigProject(input: CreateRigProjectInput): RigProject {
  const issues: string[] = [];

  if (!isValidViewBox(input.artboard)) {
    issues.push(
      'artboard.viewBox: expected finite x/y and positive finite width/height.',
    );
  }

  const sourceLayers = input.layers;
  if (sourceLayers.length === 0) {
    issues.push('layers: a project must contain at least one layer.');
  }

  const layerIds = new Set<string>();
  const layerNames = new Set<string>();

  for (let index = 0; index < sourceLayers.length; index += 1) {
    const layer = sourceLayers[index];
    if (layer === undefined) continue;
    const label = `layers.${index}`;

    if (typeof layer.id !== 'string' || layer.id.trim() === '') {
      issues.push(`${label}.id: a layer id must be a non-empty string.`);
    } else if (layerIds.has(layer.id)) {
      issues.push(`${label}.id: duplicate layer id "${layer.id}".`);
    } else {
      layerIds.add(layer.id);
    }

    const trimmedName = typeof layer.name === 'string' ? layer.name.trim() : '';
    if (trimmedName === '') {
      issues.push(`${label}.name: a layer name must be a non-empty string.`);
    } else if (layerNames.has(trimmedName)) {
      issues.push(`${label}.name: duplicate layer name "${trimmedName}".`);
    } else {
      layerNames.add(trimmedName);
    }

    if (!isFiniteNumber(layer.placement?.x)) {
      issues.push(`${label}.placement.x: expected a finite number.`);
    }
    if (!isFiniteNumber(layer.placement?.y)) {
      issues.push(`${label}.placement.y: expected a finite number.`);
    }
    if (!isFiniteNumber(layer.placement?.scale) || layer.placement.scale <= 0) {
      issues.push(`${label}.placement.scale: expected a finite number greater than 0.`);
    }

    if (typeof layer.fileName !== 'string' || layer.fileName.trim() === '') {
      issues.push(`${label}.fileName: a layer file name must be non-empty.`);
    }

    if (!isValidViewBox(layer.viewBox)) {
      issues.push(
        `${label}.viewBox: expected finite x/y and positive finite width/height.`,
      );
    }
  }

  if (issues.length > 0) {
    throw new RigValidationError(
      'invalid-schema',
      `Invalid big-rig project: ${describeIssues(issues)}`,
      issues,
    );
  }

  const layers: readonly ProjectLayer[] = Object.freeze(
    sourceLayers.map((layer) => ({ ...layer, name: layer.name.trim() })),
  );
  const byId = new Map<string, ProjectLayer>();
  const byName = new Map<string, ProjectLayer>();
  for (const layer of layers) {
    byId.set(layer.id, layer);
    byName.set(layer.name, layer);
  }
  return Object.freeze({
    artboard: { ...input.artboard },
    layers,
    layerById(id: string): ProjectLayer | undefined {
      return byId.get(id);
    },
    layerByName(name: string): ProjectLayer | undefined {
      return byName.get(name.trim());
    },
  });
}
