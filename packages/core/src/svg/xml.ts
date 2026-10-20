/**
 * Minimal XML/DOM boundary around `@xmldom/xmldom`.
 *
 * The core has no browser DOM dependency. Keeping parsing and serialization in
 * this module means the rest of `svg/` can work with the xmldom DOM types while
 * remaining usable in Node and in browser bundles.
 */

import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import type { Document, Element, Node } from '@xmldom/xmldom';

import { SvgImportError } from './errors.js';

interface LocatorLike {
  lineNumber?: number;
  columnNumber?: number;
}

interface ParseIssue {
  level: 'warning' | 'error' | 'fatalError';
  message: string;
  line?: number;
  column?: number;
}

function formatParseFailure(message: string, line?: number, column?: number): string {
  const location =
    line !== undefined && line > 0
      ? ` at line ${line}${column !== undefined && column > 0 ? `, column ${column}` : ''}`
      : '';
  return `Invalid SVG XML${location}: ${message}. The SVG must be well-formed XML; fix the markup and retry.`;
}

/**
 * Parse an SVG/XML string strictly.
 *
 * `@xmldom/xmldom` reports recoverable errors to `onError`; for an import we
 * treat both `error` and `fatalError` as fatal so malformed input never turns
 * into a partially-understood document.
 */
export function parseXmlDocument(svgText: string): Document {
  const issues: ParseIssue[] = [];
  let document: Document;

  try {
    const parser = new DOMParser({
      locator: true,
      onError(level, message, context) {
        const locator = (context as { locator?: LocatorLike } | undefined)?.locator;
        issues.push({
          level,
          message,
          line: locator?.lineNumber,
          column: locator?.columnNumber,
        });
      },
    });

    document = parser.parseFromString(svgText, 'image/svg+xml');
  } catch (error) {
    const locator = (error as { locator?: LocatorLike } | undefined)?.locator;
    const message = error instanceof Error ? error.message : String(error);
    throw new SvgImportError(
      'invalid-xml',
      formatParseFailure(message, locator?.lineNumber, locator?.columnNumber),
    );
  }

  const firstIssue = issues[0];
  if (firstIssue !== undefined) {
    throw new SvgImportError(
      'invalid-xml',
      formatParseFailure(firstIssue.message, firstIssue.line, firstIssue.column),
    );
  }

  if (!document.documentElement) {
    throw new SvgImportError(
      'invalid-xml',
      'Invalid SVG XML: the document has no root element. Provide a single well-formed <svg> root.',
    );
  }

  return document;
}

export function serializeXmlDocument(document: Document): string {
  return new XMLSerializer().serializeToString(document);
}

export function isElement(node: Node): node is Element {
  return node.nodeType === 1;
}

/** Lower-case local name; useful for security matching, not for output. */
export function elementName(element: Element): string {
  return (element.localName ?? element.nodeName).toLowerCase();
}

export function childElements(node: Node): Element[] {
  const result: Element[] = [];
  for (const child of Array.from(node.childNodes)) {
    if (isElement(child)) result.push(child);
  }
  return result;
}

/** Pre-order (document order) traversal. */
export function allElements(root: Element): Element[] {
  const result: Element[] = [];
  const stack: Element[] = [root];

  while (stack.length > 0) {
    const element = stack.pop() as Element;
    result.push(element);
    const children = childElements(element);
    for (let index = children.length - 1; index >= 0; index -= 1) {
      stack.push(children[index] as Element);
    }
  }

  return result;
}

export function removeNode(node: Node): void {
  node.parentNode?.removeChild(node);
}
