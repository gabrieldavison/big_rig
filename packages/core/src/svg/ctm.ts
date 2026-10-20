/**
 * Current-transform accumulation into the root SVG viewBox coordinate system.
 *
 * Conventions (verified against Chromium 156 `SVGElement.getCTM()`; the browser
 * matrix was mapped back through the root viewBox->viewport matrix, which this
 * module deliberately does not apply):
 *
 * - A path's own `transform` attribute is included; raw `d` coordinates are the
 *   input to the returned matrix.
 * - Ancestor transforms compose in source order. `translate(10 20) scale(2)`
 *   maps `(1, 1)` to `(12, 22)` (see `parseTransformList` in geometry/affine).
 * - A nested `<svg>` contributes `transform * translate(x, y) * viewBoxMap`,
 *   where `viewBoxMap` also honours `preserveAspectRatio`. This matches the
 *   browser order observed for nested viewports: the nested `<svg>` transform
 *   is applied outside its x/y viewport translation.
 * - The root's `viewBox` is not mapped to its CSS viewport. Returned matrices
 *   therefore produce root viewBox user-space coordinates directly.
 * - A `transform` attribute on the outer root `<svg>` is not part of the root
 *   viewBox coordinate system and is ignored.
 */

import {
  identity,
  multiply,
  parseTransformList,
  type AffineMatrix,
} from '../geometry/affine.js';
import type { Element, Node } from '@xmldom/xmldom';

import { SvgImportError } from './errors.js';
import {
  parsePreserveAspectRatio,
  parseSvgLength,
  parseViewBox,
  viewBoxToViewportTransform,
  type Size,
} from './units.js';
import { elementName, isElement } from './xml.js';

function transformAttribute(element: Element): AffineMatrix {
  const value = element.getAttribute('transform');
  if (value === null || value.trim() === '') return { ...identity };

  try {
    return parseTransformList(value);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new SvgImportError(
      'invalid-transform',
      `Invalid transform on <${element.nodeName}>: ${message}. Use valid SVG transform functions such as translate(), scale(), rotate(), skewX(), skewY(), or matrix().`,
    );
  }
}

function initialViewportSize(root: Element): Size {
  const viewBox = parseViewBox(root.getAttribute('viewBox'));
  if (viewBox !== null) {
    // Root user space is the viewBox, regardless of the CSS viewport size.
    return { width: viewBox.width, height: viewBox.height };
  }

  const width = parseSvgLength(root.getAttribute('width'));
  const height = parseSvgLength(root.getAttribute('height'));

  return {
    width: width !== null && width > 0 ? width : 0,
    height: height !== null && height > 0 ? height : 0,
  };
}

interface NestedViewport {
  matrix: AffineMatrix;
  childSize: Size;
}

/**
 * Viewport mapping contributed by a nested `<svg>` (not by its transform
 * attribute, which the caller composes first).
 */
function nestedViewport(element: Element, parentSize: Size): NestedViewport {
  const x = parseSvgLength(element.getAttribute('x'), parentSize.width) ?? 0;
  const y = parseSvgLength(element.getAttribute('y'), parentSize.height) ?? 0;
  const width =
    parseSvgLength(element.getAttribute('width'), parentSize.width) ?? parentSize.width;
  const height =
    parseSvgLength(element.getAttribute('height'), parentSize.height) ?? parentSize.height;
  const viewBox = parseViewBox(element.getAttribute('viewBox'));

  if (viewBox === null) {
    return {
      matrix: { a: 1, b: 0, c: 0, d: 1, e: x, f: y },
      childSize: { width, height },
    };
  }

  return {
    matrix: viewBoxToViewportTransform(
      viewBox,
      { x, y, width, height },
      parsePreserveAspectRatio(element.getAttribute('preserveAspectRatio')),
    ),
    childSize: { width: viewBox.width, height: viewBox.height },
  };
}

/**
 * Return the transform from `element`'s local user space (raw path data) to the
 * coordinate system established by `root`'s viewBox.
 */
export function getCtmToRoot(element: Element, root: Element): AffineMatrix {
  if (element === root) return { ...identity };

  const chain: Element[] = [];
  let current: Node | null = element;

  while (current !== null) {
    if (isElement(current)) {
      chain.push(current);
      if (current === root) break;
    }
    current = current.parentNode;
  }

  if (chain[chain.length - 1] !== root) {
    throw new SvgImportError(
      'not-descendant',
      `Cannot compute a CTM to <${root.nodeName}>: the element <${element.nodeName}> is not a descendant of the supplied root.`,
    );
  }

  let ctm: AffineMatrix = { ...identity };
  let viewport = initialViewportSize(root);

  // Walk root -> element, skipping the root itself.
  for (let index = chain.length - 2; index >= 0; index -= 1) {
    const node = chain[index] as Element;
    ctm = multiply(ctm, transformAttribute(node));

    if (elementName(node) === 'svg') {
      const nested = nestedViewport(node, viewport);
      ctm = multiply(ctm, nested.matrix);
      viewport = nested.childSize;
    }
  }

  return ctm;
}
