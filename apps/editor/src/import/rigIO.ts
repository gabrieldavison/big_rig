/**
 * Editor-side rig file I/O: browser file selection and session preparation.
 *
 * This module never touches editor state (it only returns plain values), so the
 * store can own history/dirty transitions without a circular import. All
 * validation lives in core (`loadRig`, `migrateRig`, `serializeRig`); the editor
 * adds the browser-only steps: reading `File` text, the DOMPurify boundary, path
 * ordinal mapping, and the source-hash status shown in the status bar.
 */

import {
  hashCanonicalSource,
  loadRig,
  type RigSession,
  type ViewBox,
} from '@big-rig/core';

import type { ImportedArtwork } from '../state/editorState';
import { collectPathOrdinals, purifyCanonicalSvg } from './importSvg';

/** A selected file reduced to its name and UTF-8 text. */
export interface RigSourceFile {
  fileName: string;
  text: string;
}

/** One load request: a rig plus an optional paired source SVG. */
export interface RigLoadInput {
  rig: RigSourceFile;
  svg?: RigSourceFile;
}

/** A validated rig, ready to replace the editor session. */
export interface PreparedRigLoad {
  session: RigSession;
  artwork: ImportedArtwork;
  rigFileName: string;
  sourceFileName: string;
  mode: 'paired' | 'embedded';
  hashStatus: 'match' | 'mismatch';
  expectedHash: string;
  actualHash: string;
}

function isJsonFile(file: File): boolean {
  return /\.json$/i.test(file.name) || file.type === 'application/json';
}

function isSvgFile(file: File): boolean {
  return /\.svg$/i.test(file.name) || file.type === 'image/svg+xml';
}

async function readText(file: File): Promise<string> {
  const text = await file.text();
  if (text.trim() === '') {
    throw new Error(`"${file.name}" is empty. Choose a non-empty file.`);
  }
  return text;
}

/**
 * Classify a multi-file selection into exactly one rig JSON and at most one
 * paired SVG. The file picker accepts both extensions in one dialog, so the
 * user can select the rig and its source together.
 */
export async function readRigSelection(files: readonly File[]): Promise<RigLoadInput> {
  const rigFiles: File[] = [];
  const svgFiles: File[] = [];
  const unknown: string[] = [];

  for (const file of files) {
    if (isJsonFile(file)) rigFiles.push(file);
    else if (isSvgFile(file)) svgFiles.push(file);
    else unknown.push(file.name);
  }

  if (unknown.length > 0) {
    throw new Error(
      `Unsupported file type: ${unknown.join(', ')}. Load a .rig.json file and, for a paired rig, its .svg source.`,
    );
  }
  if (rigFiles.length === 0) {
    throw new Error(
      'No rig JSON selected. Choose the .rig.json file (and its .svg source when the rig does not embed the source).',
    );
  }
  if (rigFiles.length > 1) {
    throw new Error(
      `Select exactly one rig JSON; received ${rigFiles.length} (${rigFiles
        .map((file) => file.name)
        .join(', ')}).`,
    );
  }
  if (svgFiles.length > 1) {
    throw new Error(
      `Select at most one source SVG; received ${svgFiles.length} (${svgFiles
        .map((file) => file.name)
        .join(', ')}).`,
    );
  }

  const rigFile = rigFiles[0];
  if (rigFile === undefined) throw new Error('No rig JSON selected.');
  const svgFile = svgFiles[0];

  return {
    rig: { fileName: rigFile.name, text: await readText(rigFile) },
    ...(svgFile === undefined
      ? {}
      : { svg: { fileName: svgFile.name, text: await readText(svgFile) } }),
  };
}

function viewBoxObject(viewBox: readonly [number, number, number, number]): ViewBox {
  return { x: viewBox[0], y: viewBox[1], width: viewBox[2], height: viewBox[3] };
}

function approximatelyEqualViewBox(a: ViewBox, b: ViewBox): boolean {
  const equal = (first: number, second: number): boolean => {
    const scale = Math.max(1, Math.abs(first), Math.abs(second));
    return Math.abs(first - second) <= 1e-9 * scale;
  };
  return (
    equal(a.x, b.x) && equal(a.y, b.y) && equal(a.width, b.width) && equal(a.height, b.height)
  );
}

/** Deterministic rig download name from the source file name. */
export function rigFileNameFor(sourceFileName: string): string {
  const base = sourceFileName.replace(/\.svg$/i, '').trim();
  return `${base === '' ? 'artwork' : base}.rig.json`;
}

/**
 * Load and validate a rig through core, then build the editor's `ImportedArtwork`
 * wrapper around the **stored** mesh (never regenerated).
 *
 * `allowSourceMismatch: false` is the preflight used by the store to detect a
 * mismatch without changing the document; after the user confirms, the store
 * calls again with `true`. Embedded-only rigs are always loaded with the
 * mismatch warning because there is no separate file to confirm against.
 */
export async function prepareRigLoad(
  input: RigLoadInput,
  allowSourceMismatch: boolean,
): Promise<PreparedRigLoad> {
  const start = globalThis.performance.now();
  const session = await loadRig({
    rig: input.rig.text,
    ...(input.svg === undefined ? {} : { svg: input.svg.text }),
    allowSourceMismatch,
  });

  const purifyStart = globalThis.performance.now();
  const domSafeSource = purifyCanonicalSvg(session.parsed.svgText);
  const purifyMs = globalThis.performance.now() - purifyStart;

  const recordedViewBox = session.source.viewBox;
  if (recordedViewBox === null) {
    throw new Error(
      'This rig has no recorded source viewBox. Re-save it with a build that records the coordinate space.',
    );
  }
  const workingViewBox = viewBoxObject(recordedViewBox);
  const parsedViewBox = session.parsed.viewBox;
  const viewBoxMessage =
    parsedViewBox === null
      ? 'Using the viewBox recorded in the rig; this SVG has no root viewBox. The source was not modified.'
      : approximatelyEqualViewBox(parsedViewBox, workingViewBox)
        ? null
        : 'Using the viewBox recorded in the rig; the SVG root viewBox differs (see the rig-viewbox-mismatch warning).';

  const actualHash = await hashCanonicalSource(session.parsed.svgText);
  const expectedHash = session.source.sha256 ?? '';
  const hashStatus: 'match' | 'mismatch' = actualHash === expectedHash ? 'match' : 'mismatch';
  const sourceFileName =
    input.svg?.fileName ?? session.source.fileName ?? input.rig.fileName;

  const artwork: ImportedArtwork = {
    fileName: sourceFileName,
    canonicalSource: session.parsed.svgText,
    sourceHash: actualHash,
    domSafeSource,
    parsed: session.parsed,
    pathOrdinals: collectPathOrdinals(session.parsed),
    workingViewBox,
    preserveAspectRatio:
      session.parsed.root.getAttribute('preserveAspectRatio') ?? 'xMidYMid meet',
    viewBoxDecision: {
      kind: 'source',
      workingViewBox,
      message: viewBoxMessage,
    },
    pathCount: session.parsed.paths.length,
    mesh: session.mesh,
    meshSource: session.parsed,
    timings: {
      sanitizeMs: 0,
      parseMs: 0,
      meshMs: 0,
      purifyMs,
      totalMs: globalThis.performance.now() - start,
    },
  };

  return {
    session,
    artwork,
    rigFileName: input.rig.fileName,
    sourceFileName,
    mode: input.svg === undefined ? 'embedded' : 'paired',
    hashStatus,
    expectedHash,
    actualHash,
  };
}
