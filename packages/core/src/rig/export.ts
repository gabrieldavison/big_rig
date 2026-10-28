/**
 * Combined project export with the same placement nesting the editor uses.
 *
 * Each visible layer is exported through {@link exportSvg} and then wrapped in
 * `<g data-layer-id data-layer-name transform="translate(x y) scale(s)">` with a
 * nested `<svg x y width height viewBox overflow="visible">`. The nested root's
 * viewBox is the **exported** layer viewBox (which `exportSvg` may expand for a
 * wide/tall pose), falling back to the layer's working viewBox, so layer-local
 * coordinates map 1:1 into artboard space.
 *
 * Export never solves, converges, or mutates a session: it reads the current
 * deformation field and the exported XML only. Hidden layers are skipped unless
 * `includeHidden` is set, and their export problems never throw.
 */

import type { Document, Node } from '@xmldom/xmldom';

import type { Warning } from '../types.js';
import {
  exportSvg,
  SvgExportValidationError,
  type ExportResult,
} from '../svg/export.js';
import { parseViewBox, type ViewBox } from '../svg/units.js';
import {
  parseXmlDocument,
  serializeXmlDocument,
} from '../svg/xml.js';
import { RigSerializationError } from './errors.js';
import type { ProjectLayer, RigProject } from './project.js';

export interface ExportProjectOptions {
  /** Include layers with `visible: false`. Default `false`. */
  includeHidden?: boolean;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const EMPTY_SVG = `<svg xmlns="${SVG_NS}"/>`;

function layerLabel(layer: ProjectLayer): string {
  return `layer "${layer.id}" (${layer.name})`;
}

function isValidViewBox(viewBox: ViewBox | null): viewBox is ViewBox {
  return (
    viewBox !== null &&
    Number.isFinite(viewBox.x) &&
    Number.isFinite(viewBox.y) &&
    Number.isFinite(viewBox.width) &&
    Number.isFinite(viewBox.height) &&
    viewBox.width > 0 &&
    viewBox.height > 0
  );
}

function formatViewBox(viewBox: ViewBox): string {
  return `${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`;
}

function warningKey(warning: Warning): string {
  return `${warning.code}\u0000${warning.message}`;
}

function mergeWarnings(
  target: Warning[],
  seen: Set<string>,
  warnings: readonly Warning[],
): void {
  for (const warning of warnings) {
    const key = warningKey(warning);
    if (seen.has(key)) continue;
    seen.add(key);
    target.push(warning);
  }
}

function exportedLayer(layer: ProjectLayer): ExportResult {
  // Reading the current field is the WYSIWYG source; this never mutates the
  // session or forces a converged re-solve beyond the session's normal lazy read.
  return exportSvg(layer.session.parsed, layer.session.getDeformationField());
}

function parseExportedLayer(layer: ProjectLayer, svg: string): Document {
  try {
    return parseXmlDocument(svg);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new SvgExportValidationError(
      'invalid-xml',
      `The export of ${layerLabel(layer)} is not well-formed XML: ${detail}`,
    );
  }
}

function resolveExportedViewBox(
  layer: ProjectLayer,
  exportedRoot: NonNullable<Document['documentElement']>,
): ViewBox {
  const exported = parseViewBox(exportedRoot.getAttribute('viewBox'));
  const viewBox = isValidViewBox(exported) ? exported : layer.viewBox;
  if (!isValidViewBox(viewBox)) {
    throw new RigSerializationError(
      'serialization-failed',
      `Cannot export ${layerLabel(layer)} because neither the exported SVG nor the layer has a resolvable viewBox.`,
    );
  }
  return viewBox;
}

/**
 * Export a project as one SVG document with a placement group per visible layer.
 */
export function exportProjectSVG(
  project: RigProject,
  options: ExportProjectOptions = {},
): ExportResult {
  const includeHidden = options.includeHidden === true;
  const outputDocument = parseXmlDocument(EMPTY_SVG);
  const outputRoot = outputDocument.documentElement;
  if (!outputRoot) {
    throw new SvgExportValidationError(
      'invalid-xml',
      'Could not create the project export root element.',
    );
  }

  const { x, y, width, height } = project.artboard;
  outputRoot.setAttribute(
    'viewBox',
    formatViewBox({ x, y, width, height }),
  );

  const warnings: Warning[] = [];
  const seenWarnings = new Set<string>();

  for (const layer of project.layers) {
    if (!layer.visible && !includeHidden) continue;

    const exported = exportedLayer(layer);
    mergeWarnings(warnings, seenWarnings, exported.warnings);

    const layerDocument = parseExportedLayer(layer, exported.svg);
    const exportedRoot = layerDocument.documentElement;
    if (!exportedRoot) {
      throw new SvgExportValidationError(
        'invalid-xml',
        `The export of ${layerLabel(layer)} has no root element.`,
      );
    }
    const viewBox = resolveExportedViewBox(layer, exportedRoot);

    const group = outputDocument.createElementNS(SVG_NS, 'g');
    group.setAttribute('data-layer-id', layer.id);
    group.setAttribute('data-layer-name', layer.name);
    group.setAttribute(
      'transform',
      `translate(${layer.placement.x} ${layer.placement.y}) scale(${layer.placement.scale})`,
    );

    const nested = outputDocument.createElementNS(SVG_NS, 'svg');
    nested.setAttribute('x', String(viewBox.x));
    nested.setAttribute('y', String(viewBox.y));
    nested.setAttribute('width', String(viewBox.width));
    nested.setAttribute('height', String(viewBox.height));
    nested.setAttribute('viewBox', formatViewBox(viewBox));
    const preserveAspectRatio = exportedRoot.getAttribute('preserveAspectRatio');
    if (preserveAspectRatio !== null) {
      nested.setAttribute('preserveAspectRatio', preserveAspectRatio);
    }
    const skipRootAttributes = new Set([
      'xmlns',
      'x',
      'y',
      'width',
      'height',
      'viewBox',
      'preserveAspectRatio',
      'overflow',
      'id',
    ]);
    for (const attribute of Array.from(exportedRoot.attributes)) {
      const name = attribute.name;
      if (name === 'xmlns' || name.startsWith('xmlns:')) continue;
      if (skipRootAttributes.has(name)) continue;
      nested.setAttribute(name, attribute.value);
    }
    nested.setAttribute('overflow', 'visible');

    for (const node of Array.from(exportedRoot.childNodes) as Node[]) {
      nested.appendChild(outputDocument.importNode(node, true));
    }

    group.appendChild(nested);
    outputRoot.appendChild(group);
  }

  return {
    svg: serializeXmlDocument(outputDocument),
    warnings,
  };
}
