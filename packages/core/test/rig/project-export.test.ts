import { describe, expect, it } from 'vitest';
import type { Element } from '@xmldom/xmldom';

import {
  createRigProject,
  createSessionFromParsed,
  exportProjectSVG,
  exportSvg,
  parseSvg,
  parseViewBox,
  type ProjectLayer,
  type RigProject,
  type RigSession,
} from '../../src/index';
import {
  allElements,
  childElements,
  elementName,
  parseXmlDocument,
} from '../../src/svg/xml.js';
import { syntheticMesh } from './helpers';

const SVG_NS = 'http://www.w3.org/2000/svg';

const SQUARE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M0 0 H10 V10 H0 Z" fill="#000"/></svg>';

const TEXT_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M0 0 H10 V10 H0 Z" fill="#000"/>' +
  '<text x="1" y="2">Hi</text></svg>';

const IMAGE_TEXT_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M0 0 H10 V10 H0 Z" fill="#000"/>' +
  '<text x="1" y="2">Hi</text>' +
  '<image href="#missing" width="1" height="1"/></svg>';

function sessionFrom(svg: string, fileName = 'layer.svg'): RigSession {
  return createSessionFromParsed(parseSvg(svg), {
    source: { fileName },
    mesh: syntheticMesh(),
  });
}

function layer(
  id: string,
  name: string,
  session: RigSession,
  overrides: Partial<ProjectLayer> = {},
): ProjectLayer {
  return {
    id,
    name,
    visible: true,
    placement: { x: 0, y: 0, scale: 1 },
    fileName: `${id}.svg`,
    viewBox: { x: 0, y: 0, width: 10, height: 10 },
    session,
    ...overrides,
  };
}

function makeProject(layers: readonly ProjectLayer[]): RigProject {
  return createRigProject({
    artboard: { x: 0, y: 0, width: 10, height: 10 },
    layers,
  });
}

function childGroups(root: Element): Element[] {
  return childElements(root).filter((element) => elementName(element) === 'g');
}

function parseRoot(svg: string): Element {
  const root = parseXmlDocument(svg).documentElement;
  if (root === null) throw new Error('expected an SVG root element');
  return root;
}

function nestedSvg(group: Element): Element {
  const nested = childElements(group).find((element) => elementName(element) === 'svg');
  if (nested === undefined) throw new Error('expected a nested <svg> in the layer group');
  return nested;
}

describe('exportProjectSVG', () => {
  it('exports one placement group and nested SVG for an identity single-layer project', () => {
    const parsed = parseSvg(SQUARE_SVG);
    const project = makeProject([
      layer('layer-1', 'body', sessionFrom(SQUARE_SVG, 'body.svg')),
    ]);

    const result = exportProjectSVG(project);
    const root = parseRoot(result.svg);
    expect(root.getAttribute('xmlns')).toBe(SVG_NS);
    expect(root.getAttribute('viewBox')).toBe('0 0 10 10');

    const groups = childGroups(root);
    expect(groups).toHaveLength(1);
    const group = groups[0]!;
    expect(group.getAttribute('data-layer-id')).toBe('layer-1');
    expect(group.getAttribute('data-layer-name')).toBe('body');
    expect(group.getAttribute('transform')).toBe('translate(0 0) scale(1)');

    const nested = nestedSvg(group);
    expect(nested.getAttribute('x')).toBe('0');
    expect(nested.getAttribute('y')).toBe('0');
    expect(nested.getAttribute('width')).toBe('10');
    expect(nested.getAttribute('height')).toBe('10');
    expect(nested.getAttribute('viewBox')).toBe('0 0 10 10');
    expect(nested.getAttribute('overflow')).toBe('visible');

    const paths = allElements(nested).filter((element) => elementName(element) === 'path');
    expect(paths).toHaveLength(1);
    expect(paths[0]!.getAttribute('d')).toBe(parsed.paths[0]!.originalPathData);
  });

  it('does not copy a source root transform onto the nested SVG', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" ' +
      'transform="translate(100 0)">' +
      '<path d="M0 0 H10 V10 H0 Z" fill="#000"/></svg>';
    const project = makeProject([layer('layer-1', 'body', sessionFrom(svg, 'body.svg'))]);

    const root = parseRoot(exportProjectSVG(project).svg);
    const nested = nestedSvg(childGroups(root)[0]!);
    expect(nested.getAttribute('transform')).toBeNull();
  });

  it('exports two layers in project order with their placements', () => {
    const project = makeProject([
      layer('layer-1', 'body', sessionFrom(SQUARE_SVG, 'body.svg')),
      layer('layer-2', 'face', sessionFrom(SQUARE_SVG, 'face.svg'), {
        placement: { x: 20, y: 40, scale: 0.5 },
      }),
    ]);

    const groups = childGroups(parseRoot(exportProjectSVG(project).svg));
    expect(groups.map((group) => group.getAttribute('data-layer-id'))).toEqual([
      'layer-1',
      'layer-2',
    ]);
    expect(groups.map((group) => group.getAttribute('data-layer-name'))).toEqual([
      'body',
      'face',
    ]);
    expect(groups.map((group) => group.getAttribute('transform'))).toEqual([
      'translate(0 0) scale(1)',
      'translate(20 40) scale(0.5)',
    ]);
  });

  it('uses the exported viewBox for the nested SVG, including an expanded pose', () => {
    const session = sessionFrom(SQUARE_SVG, 'body.svg');
    const pin = session.addPin({ x: 10, y: 10, name: 'corner' });
    session.setPinPosition(pin.id, 30, 30);

    const project = makeProject([layer('layer-1', 'body', session, {
      viewBox: { x: 0, y: 0, width: 10, height: 10 },
    })]);
    const result = exportProjectSVG(project);

    // The layer's own export carries the expanded viewBox; the nested SVG must
    // move with it rather than clipping at the original layer viewBox.
    const layerExport = exportSvg(session.parsed, session.getDeformationField());
    const exportedRoot = parseRoot(layerExport.svg);
    const exportedViewBox = parseViewBox(exportedRoot.getAttribute('viewBox'));
    expect(exportedViewBox).not.toBeNull();
    expect(exportedViewBox!.width).toBeGreaterThan(10);

    const nested = nestedSvg(
      childGroups(parseRoot(result.svg))[0]!,
    );
    expect(nested.getAttribute('x')).toBe(String(exportedViewBox!.x));
    expect(nested.getAttribute('y')).toBe(String(exportedViewBox!.y));
    expect(nested.getAttribute('width')).toBe(String(exportedViewBox!.width));
    expect(nested.getAttribute('height')).toBe(String(exportedViewBox!.height));
    expect(nested.getAttribute('viewBox')).toBe(
      `${exportedViewBox!.x} ${exportedViewBox!.y} ${exportedViewBox!.width} ${exportedViewBox!.height}`,
    );
  });

  it('expands the root viewBox to include a layer placed outside the artboard', () => {
    const project = makeProject([
      layer('layer-1', 'body', sessionFrom(SQUARE_SVG, 'body.svg'), {
        placement: { x: 20, y: -5, scale: 2 },
      }),
    ]);

    const root = parseRoot(exportProjectSVG(project).svg);
    expect(root.getAttribute('viewBox')).toBe('0 -5 40 20');
  });

  it('expands the root viewBox when a pose expands a layer viewBox', () => {
    const session = sessionFrom(SQUARE_SVG, 'body.svg');
    const pin = session.addPin({ x: 10, y: 10, name: 'corner' });
    session.setPinPosition(pin.id, 30, 30);

    const project = makeProject([layer('layer-1', 'body', session)]);
    const layerExport = exportSvg(session.parsed, session.getDeformationField());
    const layerViewBox = parseViewBox(
      parseRoot(layerExport.svg).getAttribute('viewBox'),
    );
    expect(layerViewBox).not.toBeNull();

    const rootViewBox = parseViewBox(
      parseRoot(exportProjectSVG(project).svg).getAttribute('viewBox'),
    );
    expect(rootViewBox).not.toBeNull();
    expect(rootViewBox!.x).toBeLessThanOrEqual(layerViewBox!.x);
    expect(rootViewBox!.y).toBeLessThanOrEqual(layerViewBox!.y);
    expect(rootViewBox!.x + rootViewBox!.width).toBeGreaterThanOrEqual(
      layerViewBox!.x + layerViewBox!.width,
    );
    expect(rootViewBox!.y + rootViewBox!.height).toBeGreaterThanOrEqual(
      layerViewBox!.y + layerViewBox!.height,
    );
  });

  it('does not expand the root viewBox for hidden layers unless included', () => {
    const project = makeProject([
      layer('layer-1', 'body', sessionFrom(SQUARE_SVG, 'body.svg')),
      layer('layer-2', 'face', sessionFrom(SQUARE_SVG, 'face.svg'), {
        visible: false,
        placement: { x: 50, y: 50, scale: 2 },
      }),
    ]);

    expect(
      parseRoot(exportProjectSVG(project).svg).getAttribute('viewBox'),
    ).toBe('0 0 10 10');
    expect(
      parseRoot(exportProjectSVG(project, { includeHidden: true }).svg).getAttribute(
        'viewBox',
      ),
    ).toBe('0 0 70 70');
  });

  it('skips hidden layers by default and includes them with includeHidden', () => {
    const project = makeProject([
      layer('layer-1', 'body', sessionFrom(SQUARE_SVG, 'body.svg')),
      layer('layer-2', 'face', sessionFrom(SQUARE_SVG, 'face.svg'), { visible: false }),
    ]);

    const visible = childGroups(
      parseRoot(exportProjectSVG(project).svg),
    );
    expect(visible.map((group) => group.getAttribute('data-layer-id'))).toEqual([
      'layer-1',
    ]);

    const all = childGroups(
      parseRoot(exportProjectSVG(project, { includeHidden: true }).svg),
    );
    expect(all.map((group) => group.getAttribute('data-layer-id'))).toEqual([
      'layer-1',
      'layer-2',
    ]);
  });

  it('exports a valid root with no groups when every layer is hidden', () => {
    const project = makeProject([
      layer('layer-1', 'body', sessionFrom(SQUARE_SVG), { visible: false }),
    ]);

    const root = parseRoot(exportProjectSVG(project).svg);
    expect(root.getAttribute('viewBox')).toBe('0 0 10 10');
    expect(childElements(root)).toHaveLength(0);
  });

  it('merges and deduplicates layer warnings in first-seen order', () => {
    const project = makeProject([
      layer('layer-1', 'body', sessionFrom(TEXT_SVG, 'body.svg')),
      layer('layer-2', 'face', sessionFrom(TEXT_SVG, 'face.svg')),
    ]);

    const warnings = exportProjectSVG(project).warnings;
    const unsupported = warnings.filter((warning) => warning.code === 'unsupported-content');
    expect(unsupported).toHaveLength(1);
    expect(unsupported[0]!.message).toMatch(/<text>/);

    const clean = makeProject([
      layer('layer-1', 'body', sessionFrom(SQUARE_SVG, 'body.svg')),
    ]);
    expect(exportProjectSVG(clean).warnings).toEqual([]);
  });

  it('copies preserveAspectRatio and style and always sets overflow visible', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" ' +
      'preserveAspectRatio="xMinYMin meet" style="overflow:hidden;fill:red">' +
      '<path d="M0 0 H10 V10 H0 Z"/></svg>';
    const project = makeProject([layer('layer-1', 'body', sessionFrom(svg, 'body.svg'))]);

    const nested = nestedSvg(
      childGroups(parseRoot(exportProjectSVG(project).svg))[0]!,
    );
    expect(nested.getAttribute('preserveAspectRatio')).toBe('xMinYMin meet');
    expect(nested.getAttribute('style')).toBe('overflow:hidden;fill:red');
    expect(nested.getAttribute('overflow')).toBe('visible');
  });

  it('copies root presentation attributes onto the nested SVG without changing defaults', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" id="source-root" ' +
      'fill="none" stroke="#123456" stroke-width="2">' +
      '<path d="M0 0 H10 V10 H0 Z"/></svg>';
    const project = makeProject([layer('layer-1', 'body', sessionFrom(svg, 'body.svg'))]);

    const nested = nestedSvg(
      childGroups(parseRoot(exportProjectSVG(project).svg))[0]!,
    );
    expect(nested.getAttribute('fill')).toBe('none');
    expect(nested.getAttribute('stroke')).toBe('#123456');
    expect(nested.getAttribute('stroke-width')).toBe('2');
    expect(nested.getAttribute('overflow')).toBe('visible');
    expect(nested.getAttribute('id')).toBeNull();
    const pathElement = allElements(nested).find((element) => elementName(element) === 'path');
    expect(pathElement?.getAttribute('fill')).toBeNull();
  });

  it('falls back to the layer viewBox when the exported root has none', () => {
    const noViewBox = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0H10V10H0Z"/></svg>';
    const project = makeProject([layer('layer-1', 'body', sessionFrom(noViewBox, 'body.svg'))]);

    const nested = nestedSvg(
      childGroups(parseRoot(exportProjectSVG(project).svg))[0]!,
    );
    expect(nested.getAttribute('viewBox')).toBe('0 0 10 10');
    expect(nested.getAttribute('width')).toBe('10');
  });

  it('reports a layer with no resolvable viewBox', () => {
    const noViewBox = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0H10V10H0Z"/></svg>';
    const invalidLayer = layer('layer-1', 'body', sessionFrom(noViewBox, 'body.svg'), {
      viewBox: { x: 0, y: 0, width: 0, height: 10 },
    });
    const project: RigProject = {
      artboard: { x: 0, y: 0, width: 10, height: 10 },
      layers: [invalidLayer],
      layerById: () => undefined,
      layerByName: () => undefined,
    };

    expect(() => exportProjectSVG(project)).toThrow(/layer "layer-1"/);
  });

  it('re-parses the output and preserves unsupported safe content inside the nesting', () => {
    const project = makeProject([
      layer('layer-1', 'body', sessionFrom(IMAGE_TEXT_SVG, 'body.svg')),
    ]);

    const result = exportProjectSVG(project);
    const nested = nestedSvg(childGroups(parseRoot(result.svg))[0]!);
    const names = allElements(nested).map((element) => elementName(element));

    expect(names).toContain('text');
    expect(names).toContain('image');
    expect(result.warnings.map((warning) => warning.code)).toContain('unsupported-content');
  });

  it('reports unsupported content with the existing stable warning codes', () => {
    const project = makeProject([
      layer('layer-1', 'body', sessionFrom(TEXT_SVG, 'body.svg')),
    ]);

    const codes = new Set(exportProjectSVG(project).warnings.map((warning) => warning.code));
    expect(codes).toEqual(new Set(['unsupported-content']));
  });

  it('expands the root viewBox for painted paths outside the layer viewBox', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      '<path d="M0 0 H20 V20 H0 Z" fill="#000"/></svg>';
    const project = makeProject([layer('layer-1', 'body', sessionFrom(svg, 'body.svg'))]);

    expect(parseRoot(exportProjectSVG(project).svg).getAttribute('viewBox')).toBe(
      '0 0 20 20',
    );
  });

  it('expands the root viewBox when a stroke leaves the layer viewBox', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      '<path d="M0 0 H10" fill="none" stroke="#000" stroke-width="4" ' +
      'stroke-linejoin="round"/></svg>';
    const project = makeProject([layer('layer-1', 'body', sessionFrom(svg, 'body.svg'))]);

    expect(parseRoot(exportProjectSVG(project).svg).getAttribute('viewBox')).toBe(
      '-2 -2 14 12',
    );
  });

  it('expands a default-miter stroke by the stroke width, not the miter limit', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      '<path d="M0 0 H10" fill="none" stroke="#000" stroke-width="4"/></svg>';
    const project = makeProject([layer('layer-1', 'body', sessionFrom(svg, 'body.svg'))]);

    expect(parseRoot(exportProjectSVG(project).svg).getAttribute('viewBox')).toBe(
      '-2 -2 14 12',
    );
  });

  it('includes sharp miter tips but caps them at stroke-miterlimit', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      '<path d="M0 0 L10 0 L0 1" fill="none" stroke="#000" stroke-width="4"/></svg>';
    const project = makeProject([layer('layer-1', 'body', sessionFrom(svg, 'body.svg'))]);

    const viewBox = parseViewBox(
      parseRoot(exportProjectSVG(project).svg).getAttribute('viewBox'),
    );
    expect(viewBox).not.toBeNull();
    const maxX = viewBox!.x + viewBox!.width;
    // The join at (10, 0) caps at 10 + (4 / 2) * 4 = 18.
    expect(maxX).toBeGreaterThan(12);
    expect(maxX).toBeLessThanOrEqual(18);
  });

  it('expands the root viewBox for rect and circle geometry outside the layer viewBox', () => {
    const rectSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      '<rect x="15" width="5" height="5" fill="red"/></svg>';
    const rectProject = makeProject([
      layer('layer-1', 'body', sessionFrom(rectSvg, 'rect.svg')),
    ]);
    expect(parseRoot(exportProjectSVG(rectProject).svg).getAttribute('viewBox')).toBe(
      '0 0 20 10',
    );

    const circleSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      '<circle cx="5" cy="20" r="5" fill="red"/></svg>';
    const circleProject = makeProject([
      layer('layer-1', 'body', sessionFrom(circleSvg, 'circle.svg')),
    ]);
    expect(parseRoot(exportProjectSVG(circleProject).svg).getAttribute('viewBox')).toBe(
      '0 0 10 25',
    );

    const polylineSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      '<polyline points="15,0 20,0 20,5" fill="red"/></svg>';
    const polylineProject = makeProject([
      layer('layer-1', 'body', sessionFrom(polylineSvg, 'polyline.svg')),
    ]);
    expect(
      parseRoot(exportProjectSVG(polylineProject).svg).getAttribute('viewBox'),
    ).toBe('0 0 20 10');
  });

  it('ignores unpainted and display:none content but includes hidden layers on request', () => {
    const unpainted =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      '<path d="M0 0 H30 V30 H0 Z" fill="none"/></svg>';
    const displayNone =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      '<path d="M0 0 H40 V40 H0 Z" fill="#000" display="none"/></svg>';
    const hiddenPainted =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      '<path d="M0 0 H50 V50 H0 Z" fill="#000"/></svg>';

    const project = makeProject([
      layer('layer-1', 'unpainted', sessionFrom(unpainted, 'unpainted.svg')),
      layer('layer-2', 'display-none', sessionFrom(displayNone, 'display-none.svg')),
      layer('layer-3', 'hidden', sessionFrom(hiddenPainted, 'hidden.svg'), {
        visible: false,
      }),
    ]);

    expect(parseRoot(exportProjectSVG(project).svg).getAttribute('viewBox')).toBe(
      '0 0 10 10',
    );
    expect(
      parseRoot(exportProjectSVG(project, { includeHidden: true }).svg).getAttribute(
        'viewBox',
      ),
    ).toBe('0 0 50 50');
  });

  it('applies placement and scale to painted content bounds', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      '<path d="M0 0 H20 V20 H0 Z" fill="#000"/></svg>';
    const project = makeProject([
      layer('layer-1', 'body', sessionFrom(svg, 'body.svg'), {
        placement: { x: 100, y: 200, scale: 2 },
      }),
    ]);

    expect(parseRoot(exportProjectSVG(project).svg).getAttribute('viewBox')).toBe(
      '0 0 140 240',
    );
  });
});
