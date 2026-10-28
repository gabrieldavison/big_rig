/**
 * Editor-side project file I/O: browser file selection and project-layer
 * conversion. This module never touches editor state, so the store can own
 * history/dirty transitions without a circular import.
 */

import type { ProjectLayer } from '@big-rig/core';

import type { ImportedArtwork } from '../state/editorState';
import { collectPathOrdinals, purifyCanonicalSvg } from './importSvg';

/** A selected project file reduced to its name and UTF-8 text. */
export interface ProjectFileInput {
  readonly fileName: string;
  readonly text: string;
}

function isJsonFile(file: File): boolean {
  return /\.json$/i.test(file.name) || file.type === 'application/json';
}

/** Read one `.json` project file; reject empty or non-JSON selections. */
export async function readProjectFile(file: File): Promise<ProjectFileInput> {
  if (!isJsonFile(file)) {
    throw new Error(
      `"${file.name}" is not a project JSON. Choose a .json big-rig project file.`,
    );
  }

  const text = await file.text();
  if (text.trim() === '') {
    throw new Error(`"${file.name}" is empty. Choose a non-empty project file.`);
  }
  return { fileName: file.name, text };
}

/** Deterministic project download name from an imported SVG file name. */
export function rigFileNameFor(sourceFileName: string): string {
  const base = sourceFileName.replace(/\.svg$/i, '').trim();
  return `${base === '' ? 'artwork' : base}.rig.json`;
}

/**
 * Rebuild the editor's `ImportedArtwork` wrapper from a core project layer.
 *
 * Loading is not an import: the stored mesh is reused verbatim and every timing
 * is zero. The canonical source is the layer's already-sanitized SVG text.
 */
export function importedArtworkFromProjectLayer(layer: ProjectLayer): ImportedArtwork {
  const parsed = layer.session.parsed;
  const canonicalSource = parsed.svgText;

  return {
    fileName: layer.fileName,
    canonicalSource,
    sourceHash: layer.session.source.sha256,
    domSafeSource: purifyCanonicalSvg(canonicalSource),
    parsed,
    pathOrdinals: collectPathOrdinals(parsed),
    workingViewBox: layer.viewBox,
    preserveAspectRatio:
      parsed.root.getAttribute('preserveAspectRatio') ?? 'xMidYMid meet',
    viewBoxDecision: {
      kind: 'source',
      workingViewBox: layer.viewBox,
      message: null,
    },
    pathCount: parsed.paths.length,
    mesh: layer.session.mesh,
    meshSource: parsed,
    timings: {
      sanitizeMs: 0,
      parseMs: 0,
      meshMs: 0,
      purifyMs: 0,
      totalMs: 0,
    },
  };
}
