import { describe, expect, it } from 'vitest';

import {
  isInsideNonRenderedContainer,
  parseSvg,
  type ParsedSvg,
  type PathElementRecord,
} from '../../src/index';

const CONTAINERS = [
  { tag: 'defs', id: 'in-defs', nested: true },
  { tag: 'clipPath', id: 'in-clip-path', nested: false },
  { tag: 'mask', id: 'in-mask', nested: false },
  { tag: 'filter', id: 'in-filter', nested: false },
  { tag: 'pattern', id: 'in-pattern', nested: false },
  { tag: 'marker', id: 'in-marker', nested: false },
  { tag: 'symbol', id: 'in-symbol', nested: false },
  { tag: 'foreignObject', id: 'in-foreign-object', nested: false },
] as const;

function artworkDocument(): string {
  const definitions = CONTAINERS.map((container, index) => {
    const d = `M${index + 1} 0 L${index + 2} 1`;
    const path = `<path id="${container.id}" d="${d}"/>`;
    return container.nested
      ? `<${container.tag}><g>${path}</g></${container.tag}>`
      : `<${container.tag}>${path}</${container.tag}>`;
  }).join('');

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">` +
    `<path id="direct" d="M0 0 L1 1"/>` +
    `<g><g><path id="nested-group" d="M1 1 L2 2"/></g></g>` +
    definitions +
    `</svg>`
  );
}

function recordWithId(parsed: ParsedSvg, id: string): PathElementRecord {
  const record = parsed.paths.find(
    (candidate) => candidate.element.getAttribute('id') === id,
  );
  if (record === undefined) {
    throw new Error(`Expected the test document to contain path "${id}".`);
  }
  return record;
}

describe('isInsideNonRenderedContainer', () => {
  const parsed = parseSvg(artworkDocument());

  it('keeps every visible and definition path in parsed.paths', () => {
    expect(parsed.paths).toHaveLength(2 + CONTAINERS.length);
    expect(parsed.paths.map((record) => record.element.getAttribute('id'))).toEqual([
      'direct',
      'nested-group',
      ...CONTAINERS.map((container) => container.id),
    ]);
  });

  it('treats direct and nested-group paths as rendered artwork', () => {
    expect(isInsideNonRenderedContainer(recordWithId(parsed, 'direct').element, parsed.root)).toBe(
      false,
    );
    expect(
      isInsideNonRenderedContainer(recordWithId(parsed, 'nested-group').element, parsed.root),
    ).toBe(false);
  });

  it('treats descendants of every definition/reference container as non-rendered', () => {
    for (const container of CONTAINERS) {
      const record = recordWithId(parsed, container.id);
      expect(
        isInsideNonRenderedContainer(record.element, parsed.root),
        container.tag,
      ).toBe(true);
    }
  });
});
