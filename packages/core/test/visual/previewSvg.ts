/// <reference types="node" />

/**
 * Build the SVG the editor renders during a pose.
 *
 * The editor writes `computeDeformedPathData(record, field, options)` onto the
 * already-mounted `<path>` elements; this helper performs the same substitution
 * on a clone of the parsed document so tests can rasterize preview geometry
 * independently of the export entry point.
 */

import { computeDeformedPathData } from '../../src/svg/reconstruct.js';
import type { DeformationField } from '../../src/session/field.js';
import type { ParsedSvg } from '../../src/svg/document.js';
import type { ReconstructOptions } from '../../src/svg/reconstruct.js';
import { allElements, elementName, serializeXmlDocument } from '../../src/svg/xml.js';

function pathElements(root: ParsedSvg['root']): ParsedSvg['root'][] {
  return allElements(root).filter((element) => elementName(element) === 'path');
}

/**
 * Return the parsed document with every supported path `d` replaced by the same
 * preview geometry the editor mounts. Non-path markup and the root viewBox are
 * untouched by default. Pass `viewportSource` to copy an export's expanded
 * root viewport so geometry can be rasterized 1:1 against that export.
 */
export function svgWithPreviewPathData(
  parsed: ParsedSvg,
  field: DeformationField,
  options: ReconstructOptions = {},
  viewportSource?: ParsedSvg['root'],
): string {
  const document = parsed.document.cloneNode(true) as typeof parsed.document;
  const root = document.documentElement;
  if (!root) throw new Error('Preview document clone has no root element.');

  const outputPaths = pathElements(root);
  if (outputPaths.length !== parsed.paths.length) {
    throw new Error(
      `Preview helper expects every parsed path to map to one output <path>; ` +
        `found ${outputPaths.length} output paths for ${parsed.paths.length} records.`,
    );
  }

  parsed.paths.forEach((record, index) => {
    const target = outputPaths[index];
    if (target === undefined) {
      throw new Error(`Preview document is missing path ${index + 1}.`);
    }
    target.setAttribute('d', computeDeformedPathData(record, field, options));
  });

  if (viewportSource !== undefined) {
    for (const name of ['viewBox', 'width', 'height', 'preserveAspectRatio']) {
      const value = viewportSource.getAttribute(name);
      if (value === null) root.removeAttribute(name);
      else root.setAttribute(name, value);
    }
  }

  return serializeXmlDocument(document);
}
