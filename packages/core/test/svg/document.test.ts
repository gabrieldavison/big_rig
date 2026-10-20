import { describe, expect, it } from 'vitest';

import { parseSvg } from '../../src/index';

function elementNames(svg: string): string[] {
  const parsed = parseSvg(svg);
  const names: string[] = [];
  const documentRoot = parsed.document.documentElement;

  if (documentRoot === null) return names;

  const stack = [documentRoot];
  while (stack.length > 0) {
    const element = stack.pop() as typeof documentRoot;
    names.push(element.localName ?? element.nodeName);
    for (const child of Array.from(element.childNodes)) {
      if (child.nodeType === 1) {
        stack.push(child as typeof documentRoot);
      }
    }
  }

  return names;
}

describe('unsupported SVG content', () => {
  it('preserves text/image/filter/mask/clip-path/use and warns once per kind', () => {
    const input = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">
      <text x="1" y="2">Hello</text>
      <tspan>More</tspan>
      <image href="#pic" x="0" y="0" width="1" height="1"/>
      <filter id="f"><feGaussianBlur stdDeviation="1"/></filter>
      <mask id="m"><rect width="1" height="1"/></mask>
      <clipPath id="c"><path d="M0 0 L1 1"/></clipPath>
      <use href="#shape"/>
      <foreignObject x="0" y="0" width="10" height="10">
        <div xmlns="http://www.w3.org/1999/xhtml">safe</div>
      </foreignObject>
      <g filter="url(#f)" mask="url(#m)" clip-path="url(#c)">
        <path id="p" fill-rule="evenodd" d="M0 0 L1 1 Z"/>
      </g>
    </svg>`;

    const parsed = parseSvg(input);
    const unsupported = parsed.warnings.filter(
      (warning) => warning.code === 'unsupported-content',
    );

    expect(unsupported).toHaveLength(7);
    expect(unsupported.map((warning) => warning.message)).toEqual([
      expect.stringContaining('<text>'),
      expect.stringContaining('<image>'),
      expect.stringContaining('filter'),
      expect.stringContaining('mask'),
      expect.stringContaining('clip-path'),
      expect.stringContaining('<use>'),
      expect.stringContaining('<foreignObject>'),
    ]);

    const names = elementNames(input);
    for (const name of ['text', 'tspan', 'image', 'filter', 'mask', 'clipPath', 'use', 'foreignObject', 'div']) {
      expect(names).toContain(name);
    }

    const record = parsed.paths.find((candidate) => candidate.element.getAttribute('id') === 'p');
    expect(record?.fillRule).toBe('evenodd');
  });

  it('inherits fill-rule from ancestors and lets inline style win', () => {
    const parsed = parseSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
      <g fill-rule="evenodd">
        <path id="inherited" d="M0 0 L1 1"/>
        <path id="styled" style="fill-rule: nonzero" d="M0 0 L1 1"/>
      </g>
    </svg>`);

    const inherited = parsed.paths.find(
      (record) => record.element.getAttribute('id') === 'inherited',
    );
    const styled = parsed.paths.find(
      (record) => record.element.getAttribute('id') === 'styled',
    );

    expect(inherited?.fillRule).toBe('evenodd');
    expect(styled?.fillRule).toBe('nonzero');
  });

  it('reports invalid path data and empty paths without dropping the document', () => {
    const parsed = parseSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
      <text>still here</text>
      <path id="empty" d=""/>
      <path id="bad" d="M0 0 Q"/>
      <path id="good" d="M0 0 L1 1"/>
    </svg>`);
    const codes = parsed.warnings.map((warning) => warning.code);

    expect(codes).toContain('path-missing-data');
    expect(codes).toContain('invalid-path-data');
    expect(parsed.paths).toHaveLength(1);
    expect(parsed.paths[0]?.element.getAttribute('id')).toBe('good');
    expect(elementNames(`<svg xmlns="http://www.w3.org/2000/svg"><text>x</text></svg>`)).toContain(
      'text',
    );
    expect(parsed.svgText).toContain('<text>still here</text>');
  });

  it('warns about an invalid root viewBox while preserving the document', () => {
    const parsed = parseSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 -1 10">
      <path d="M0 0 L1 1"/>
    </svg>`);

    expect(parsed.viewBox).toBeNull();
    expect(parsed.warnings.map((warning) => warning.code)).toContain('invalid-viewbox');
  });
});
