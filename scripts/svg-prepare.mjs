#!/usr/bin/env node
/**
 * Prepare large or traced SVGs for import into big_rig.
 *
 * The pipeline runs two ordered SVGO passes:
 *
 *   1. `preset-default` minifies the document, rounds path data to
 *      `--precision` decimals, preserves `viewBox`, and runs `mergePaths`.
 *   2. `cullTinySubpaths` removes individual contours (subpaths, not whole
 *      `<path>` elements) whose bounding box is smaller than `--min-island`
 *      viewBox units on both axes. A path with no surviving contours is dropped.
 *
 * Subpath bounds are measured in viewBox units. SVGO's `convertTransform`
 * normally bakes element transforms into `d` before culling runs; any transform
 * that survives is still composed into a CTM while walking the tree, so a speck
 * inside a scaled `<g>` is judged at its rendered size (use
 * `--ignore-transforms` to treat raw path coordinates as viewBox units).
 *
 * `--diff` rasterizes the input and optimized output at 1024 px wide on an
 * opaque white background with `@resvg/resvg-js`, compares them with
 * `pixelmatch`, prints the changed-pixel ratio, and optionally writes a diff PNG.
 *
 * Usage:
 *
 *   node scripts/svg-prepare.mjs <input.svg> [-o <output.svg>]
 *     [--precision 1] [--min-island 1] [--component-budget 128]
 *     [--ignore-transforms] [--audit] [--diff] [--diff-out diff.png] [--json]
 *
 * Without `-o`, the optimized document is written next to the input as
 * `<input>.prepared.svg`. `--audit` reports the same statistics without writing
 * an SVG (or diff image). `--json` replaces the human report with one JSON
 * object. The CLI exits non-zero for unreadable input and malformed SVG.
 *
 * The helpers below are exported for tests; importing this module never runs
 * the CLI.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, extname } from 'node:path';
import { pathToFileURL } from 'node:url';

import { Resvg } from '@resvg/resvg-js';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import svgpath from 'svgpath';
import { optimize } from 'svgo';

/** Default number of decimal places kept in path data. */
export const DEFAULT_PRECISION = 1;
/** Default smallest surviving subpath extent, in viewBox units. */
export const DEFAULT_MIN_ISLAND = 1;
/** Mesh pipeline safety limit used by `packages/core/src/mesh/options.ts`. */
export const DEFAULT_COMPONENT_BUDGET = 128;
/** Auto-resolved mesh vertex budget; exceeding it may make the solver reject. */
export const MESH_VERTEX_BUDGET = 12_000;
/** Diff raster width, matching the review raster helper's width-independent path. */
export const DIFF_WIDTH = 1024;
/** pixelmatch threshold used for the optional diff report. */
export const DIFF_THRESHOLD = 0.1;

const USAGE = `Usage: node scripts/svg-prepare.mjs <input.svg> [options]

Options:
  -o <output.svg>          Write the optimized SVG here
                           (default: <input>.prepared.svg)
  --precision <n>          Path-data decimal places (default: ${DEFAULT_PRECISION})
  --min-island <units>     Cull subpaths smaller than this on both axes
                           (default: ${DEFAULT_MIN_ISLAND}; 0 or negative disables)
  --component-budget <n>   Warn above this many surviving subpaths
                           (default: ${DEFAULT_COMPONENT_BUDGET})
  --ignore-transforms      Measure subpaths in raw path coordinates instead of
                           composing ancestor transforms
  --audit                  Report statistics without writing anything
  --diff                   Rasterize input/output at ${DIFF_WIDTH}px and compare
  --diff-out <file.png>    Write the pixelmatch diff image (requires --diff)
  --json                   Emit one JSON object instead of a human report
  -h, --help               Show this help
`;

class CliError extends Error {}

function isElement(node) {
  return node !== null && typeof node === 'object' && node.type === 'element';
}

/** Identity 2×3 CTM, stored as `[a, b, c, d, e, f]`. */
const IDENTITY_CTM = Object.freeze([1, 0, 0, 1, 0, 0]);

/** Compose two CTMs: apply `right` first, then `left`. */
function multiplyCtm(left, right) {
  const [a1, b1, c1, d1, e1, f1] = left;
  const [a2, b2, c2, d2, e2, f2] = right;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

function transformFunctionMatrix(name, args) {
  switch (name) {
    case 'matrix':
      return args.length === 6 ? args : null;
    case 'translate':
      return [1, 0, 0, 1, args[0] ?? 0, args[1] ?? 0];
    case 'scale': {
      const sx = args[0] ?? 1;
      return [sx, 0, 0, args[1] ?? sx, 0, 0];
    }
    case 'rotate': {
      const radians = ((args[0] ?? 0) * Math.PI) / 180;
      const cos = Math.cos(radians);
      const sin = Math.sin(radians);
      const rotation = [cos, sin, -sin, cos, 0, 0];
      const cx = args[1];
      const cy = args[2];
      if (cx === undefined || cy === undefined) return rotation;
      return multiplyCtm(
        [1, 0, 0, 1, cx, cy],
        multiplyCtm(rotation, [1, 0, 0, 1, -cx, -cy]),
      );
    }
    case 'skewX':
      return [1, 0, Math.tan(((args[0] ?? 0) * Math.PI) / 180), 1, 0, 0];
    case 'skewY':
      return [1, Math.tan(((args[0] ?? 0) * Math.PI) / 180), 0, 1, 0, 0];
    default:
      return null;
  }
}

const TRANSFORM_PATTERN = /([a-zA-Z]+)\s*\(([^)]*)\)/g;

/**
 * Parse an SVG `transform` list into one CTM. Unknown functions are ignored,
 * matching the SVG error-recovery behaviour closely enough for bounds checks.
 */
function parseTransform(value) {
  if (typeof value !== 'string' || value.trim() === '') return IDENTITY_CTM;
  let ctm = IDENTITY_CTM;
  for (const match of value.matchAll(TRANSFORM_PATTERN)) {
    const args = match[2]
      .split(/[\s,]+/)
      .filter((part) => part !== '')
      .map(Number);
    if (args.some((arg) => !Number.isFinite(arg))) continue;
    const matrix = transformFunctionMatrix(match[1], args);
    if (matrix !== null) ctm = multiplyCtm(ctm, matrix);
  }
  return ctm;
}

/** Apply a CTM to one point. */
function applyCtm(ctm, x, y) {
  return [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]];
}

/**
 * Depth-first walk over plain xast element nodes, including `defs`, `g`,
 * `symbol`, `use`, and any other container. `visit` receives
 * `(node, parent, ctm)` where `ctm` is the composed ancestor transform.
 *
 * When `ignoreTransforms` is set the CTM stays identity, so bounds are measured
 * in raw path coordinates.
 */
function walkElements(node, visit, options = {}, ctm = IDENTITY_CTM) {
  if (!Array.isArray(node.children)) return;
  for (const child of node.children) {
    if (!isElement(child)) continue;
    const childCtm = options.ignoreTransforms
      ? IDENTITY_CTM
      : multiplyCtm(ctm, parseTransform(child.attributes?.transform));
    visit(child, node, childCtm);
    walkElements(child, visit, options, childCtm);
  }
}

function normalizePath(d) {
  const parsed = svgpath(d);
  if (parsed.err) throw new Error(`invalid path data: ${parsed.err}`);
  return parsed.abs().unshort().unarc();
}

/** Split normalized segments into contours; each contour starts with `M`. */
function splitSubpaths(segments) {
  const groups = [];
  for (const segment of segments) {
    if (segment[0] === 'M' || groups.length === 0) groups.push([]);
    groups[groups.length - 1].push(segment);
  }
  return groups;
}

function serializeSegments(segments) {
  return segments
    .map((segment) =>
      segment.length === 1 ? segment[0] : `${segment[0]} ${segment.slice(1).join(' ')}`,
    )
    .join(' ');
}

/** Number of samples per curve segment when measuring bounds. */
const CURVE_SAMPLES = 16;

/**
 * Bounding box for one normalized contour, in viewBox units. Input has already
 * passed through `.abs().unshort().unarc()`, so only M/L/H/V/C/Q/Z remain; S/T
 * are still handled for robustness. Curve extrema are sampled rather than
 * approximated by control-point hulls, so a wide handle does not inflate the
 * box. The result is accurate to well under 0.01 units at 16 samples.
 */
function subpathBounds(segments, ctm = IDENTITY_CTM) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;

  const add = (px, py) => {
    const [cx, cy] = applyCtm(ctm, px, py);
    if (cx < minX) minX = cx;
    if (cy < minY) minY = cy;
    if (cx > maxX) maxX = cx;
    if (cy > maxY) maxY = cy;
  };

  const sampleCubic = (x0, y0, x1, y1, x2, y2, x3, y3) => {
    for (let step = 1; step <= CURVE_SAMPLES; step += 1) {
      const t = step / CURVE_SAMPLES;
      const u = 1 - t;
      const w0 = u * u * u;
      const w1 = 3 * u * u * t;
      const w2 = 3 * u * t * t;
      const w3 = t * t * t;
      add(
        w0 * x0 + w1 * x1 + w2 * x2 + w3 * x3,
        w0 * y0 + w1 * y1 + w2 * y2 + w3 * y3,
      );
    }
  };

  const sampleQuadratic = (x0, y0, x1, y1, x2, y2) => {
    for (let step = 1; step <= CURVE_SAMPLES; step += 1) {
      const t = step / CURVE_SAMPLES;
      const u = 1 - t;
      add(
        u * u * x0 + 2 * u * t * x1 + t * t * x2,
        u * u * y0 + 2 * u * t * y1 + t * t * y2,
      );
    }
  };

  for (const segment of segments) {
    const command = segment[0];
    const args = segment.slice(1);
    switch (command) {
      case 'M':
        for (let index = 0; index + 1 < args.length; index += 2) {
          x = args[index];
          y = args[index + 1];
          add(x, y);
        }
        startX = x;
        startY = y;
        break;
      case 'L':
        for (let index = 0; index + 1 < args.length; index += 2) {
          x = args[index];
          y = args[index + 1];
          add(x, y);
        }
        break;
      case 'H':
        for (const value of args) {
          x = value;
          add(x, y);
        }
        break;
      case 'V':
        for (const value of args) {
          y = value;
          add(x, y);
        }
        break;
      case 'C':
        for (let index = 0; index + 5 < args.length; index += 6) {
          sampleCubic(x, y, args[index], args[index + 1], args[index + 2], args[index + 3], args[index + 4], args[index + 5]);
          x = args[index + 4];
          y = args[index + 5];
        }
        break;
      case 'S':
        // Unreachable after `.unshort()`; treated as a cubic for safety.
        for (let index = 0; index + 3 < args.length; index += 4) {
          sampleCubic(x, y, x, y, args[index], args[index + 1], args[index + 2], args[index + 3]);
          x = args[index + 2];
          y = args[index + 3];
        }
        break;
      case 'Q':
        for (let index = 0; index + 3 < args.length; index += 4) {
          sampleQuadratic(x, y, args[index], args[index + 1], args[index + 2], args[index + 3]);
          x = args[index + 2];
          y = args[index + 3];
        }
        break;
      case 'T':
        for (let index = 0; index + 1 < args.length; index += 2) {
          x = args[index];
          y = args[index + 1];
          add(x, y);
        }
        break;
      case 'Z':
        x = startX;
        y = startY;
        break;
      default:
        break;
    }
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

function resolveOptions(value) {
  if (value !== null && typeof value === 'object') {
    return { minIsland: value.minIsland, precision: value.precision };
  }
  return { minIsland: value, precision: undefined };
}

/**
 * Cull individual subpaths whose bounding box is below `minIsland` on both
 * axes. `d` is rebuilt from the surviving contours (absolute commands). A
 * zero/negative/non-finite `minIsland` disables culling and returns `d`
 * unchanged. An optional third argument rounds rebuilt coordinates.
 *
 * @param {string} d
 * @param {number | { minIsland: number, precision?: number }} minIsland
 * @param {number | null} [precision]
 * @param {number[]} [ctm] composed ancestor transform, defaults to identity
 * @returns {{ d: string, kept: number, culled: number }}
 */
export function cullSubpaths(d, minIsland, precision = null, ctm = IDENTITY_CTM) {
  const options = resolveOptions(minIsland);
  const threshold = options.minIsland;
  const places = options.precision ?? precision;
  const normalized = normalizePath(d);
  const groups = splitSubpaths(normalized.segments);

  if (!(threshold > 0)) {
    return { d, kept: groups.length, culled: 0 };
  }

  const keptGroups = [];
  let culled = 0;
  for (const group of groups) {
    const bounds = subpathBounds(group, ctm);
    if (Math.max(bounds.width, bounds.height) >= threshold) keptGroups.push(group);
    else culled += 1;
  }

  if (keptGroups.length === groups.length) {
    // Nothing was removed: preserve SVGO's already-minified path data.
    return { d, kept: keptGroups.length, culled };
  }

  const rebuilt = serializeSegments(keptGroups.flat());
  const output =
    rebuilt !== '' && Number.isInteger(places) && places >= 0
      ? svgpath(rebuilt).round(places).toString()
      : rebuilt;
  return { d: output, kept: keptGroups.length, culled };
}

function countAnchors(segment) {
  const count = segment.length - 1;
  switch (segment[0]) {
    case 'M':
    case 'L':
    case 'T':
      return count / 2;
    case 'H':
    case 'V':
      return count;
    case 'C':
      return count / 6;
    case 'S':
    case 'Q':
      return count / 4;
    case 'A':
      return count / 7;
    default:
      return 0;
  }
}

function addPathStats(stats, d) {
  const normalized = normalizePath(d);
  for (const segment of normalized.segments) {
    stats.commands += 1;
    if (segment[0] === 'M') stats.subpaths += 1;
    stats.anchors += countAnchors(segment);
  }
}

/**
 * Count `<path>` elements, subpaths (`M` commands), commands, and on-curve
 * anchors in an SVG document. Parsing uses SVGO's public `optimize()` entry
 * with a stats-only plugin; no file or global state is touched.
 *
 * @param {string} svgText
 * @returns {{ paths: number, subpaths: number, commands: number, anchors: number }}
 */
export function collectStats(svgText) {
  const stats = { paths: 0, subpaths: 0, commands: 0, anchors: 0 };
  optimize(svgText, {
    plugins: [
      {
        name: 'collectStats',
        fn(root) {
          walkElements(root, (node) => {
            if (node.name !== 'path') return;
            stats.paths += 1;
            const d = node.attributes?.d;
            if (typeof d === 'string' && d.trim() !== '') addPathStats(stats, d);
          });
        },
      },
    ],
  });
  return stats;
}

/** SVGO custom plugin: cull tiny contours from every `<path>` in the tree. */
const cullTinySubpathsPlugin = {
  name: 'cullTinySubpaths',
  fn(root, params) {
    const minIsland = params.minIsland;
    const precision = params.precision;
    const state = params.state ?? { culled: 0 };
    const options = { ignoreTransforms: params.ignoreTransforms === true };

    walkElements(
      root,
      (node, parent, ctm) => {
        if (node.name !== 'path') return;
        const d = node.attributes?.d;
        if (typeof d !== 'string') return;

        const result = cullSubpaths(d, minIsland, precision, ctm);
        state.culled += result.culled;
        if (result.kept === 0) {
          parent.children = parent.children.filter((child) => child !== node);
        } else if (result.culled > 0) {
          node.attributes.d = result.d;
        }
      },
      options,
    );
  },
};

/**
 * Run the documented SVGO pipeline in memory.
 *
 * @param {string} svgText
 * @param {{ precision?: number, minIsland?: number, ignoreTransforms?: boolean }} [options]
 * @returns {{ data: string, culled: number }}
 */
export function optimizeSvg(svgText, options = {}) {
  const precision = options.precision ?? DEFAULT_PRECISION;
  const minIsland = options.minIsland ?? DEFAULT_MIN_ISLAND;
  const ignoreTransforms = options.ignoreTransforms ?? false;
  const state = { culled: 0 };

  const plugins = [
    {
      name: 'preset-default',
      params: {
        overrides: {
          convertPathData: {
            floatPrecision: precision,
          },
          cleanupNumericValues: { floatPrecision: precision },
        },
      },
    },
    {
      name: 'cullTinySubpaths',
      fn: cullTinySubpathsPlugin.fn,
      params: { minIsland, precision, ignoreTransforms, state },
    },
  ];

  const result = optimize(svgText, { multipass: true, plugins });
  return { data: result.data, culled: state.culled };
}

/** Rasterize SVG text at a fixed width on an opaque white background. */
export function rasterizeSvg(svgText, width = DIFF_WIDTH) {
  const rendered = new Resvg(svgText, {
    background: '#ffffff',
    fitTo: { mode: 'width', value: width },
    font: { loadSystemFonts: false },
    logLevel: 'off',
  }).render();
  return PNG.sync.read(rendered.asPng());
}

/**
 * Compare two SVG documents pixel by pixel. Both rasters must agree in size,
 * which is guaranteed because the optimizer preserves the viewBox.
 */
export function diffSvg(beforeSvg, afterSvg, options = {}) {
  const before = rasterizeSvg(beforeSvg, options.width ?? DIFF_WIDTH);
  const after = rasterizeSvg(afterSvg, options.width ?? DIFF_WIDTH);
  if (before.width !== after.width || before.height !== after.height) {
    throw new Error(
      `raster sizes differ (${before.width}x${before.height} vs ${after.width}x${after.height}); viewBox changed`,
    );
  }

  const diff = new PNG({ width: before.width, height: before.height });
  const changedPixels = pixelmatch(
    before.data,
    after.data,
    diff.data,
    before.width,
    before.height,
    {
      threshold: options.threshold ?? DIFF_THRESHOLD,
      includeAA: options.includeAA ?? false,
    },
  );
  const totalPixels = before.width * before.height;
  return {
    changedPixels,
    totalPixels,
    ratio: changedPixels / totalPixels,
    percent: (changedPixels / totalPixels) * 100,
    png: diff,
  };
}

function readNumber(flag, raw) {
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new CliError(`${flag} expects a finite number, received "${raw}"`);
  }
  return value;
}

function readInteger(flag, raw, { minimum }) {
  const value = readNumber(flag, raw);
  if (!Number.isInteger(value) || value < minimum) {
    throw new CliError(`${flag} expects an integer >= ${minimum}, received "${raw}"`);
  }
  return value;
}

function takeValue(argv, index, flag) {
  const value = argv[index + 1];
  if (value === undefined) throw new CliError(`${flag} requires a value`);
  return value;
}

/**
 * Dependency-free argument parser. Unknown flags and extra positionals are
 * rejected so typos never silently change the pipeline.
 *
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  const options = {
    input: null,
    output: null,
    precision: DEFAULT_PRECISION,
    minIsland: DEFAULT_MIN_ISLAND,
    componentBudget: DEFAULT_COMPONENT_BUDGET,
    ignoreTransforms: false,
    audit: false,
    diff: false,
    diffOut: null,
    json: false,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg) {
      case '-o':
        options.output = takeValue(argv, index, '-o');
        index += 1;
        break;
      case '--precision':
        options.precision = readInteger('--precision', takeValue(argv, index, '--precision'), {
          minimum: 0,
        });
        index += 1;
        break;
      case '--min-island':
        options.minIsland = readNumber('--min-island', takeValue(argv, index, '--min-island'));
        index += 1;
        break;
      case '--component-budget':
        options.componentBudget = readInteger(
          '--component-budget',
          takeValue(argv, index, '--component-budget'),
          { minimum: 1 },
        );
        index += 1;
        break;
      case '--diff-out':
        options.diffOut = takeValue(argv, index, '--diff-out');
        index += 1;
        break;
      case '--ignore-transforms':
        options.ignoreTransforms = true;
        break;
      case '--audit':
        options.audit = true;
        break;
      case '--diff':
        options.diff = true;
        break;
      case '--json':
        options.json = true;
        break;
      case '-h':
      case '--help':
        options.help = true;
        break;
      default:
        if (arg.startsWith('-')) throw new CliError(`unknown option: ${arg}`);
        if (options.input !== null) throw new CliError(`unexpected argument: ${arg}`);
        options.input = arg;
    }
  }

  return options;
}

function defaultOutputPath(input) {
  return extname(input).toLowerCase() === '.svg'
    ? `${input.slice(0, -4)}.prepared.svg`
    : `${input}.prepared.svg`;
}

function byteDelta(inputBytes, outputBytes) {
  if (inputBytes === 0) return '0.0%';
  const delta = ((outputBytes - inputBytes) / inputBytes) * 100;
  return `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%`;
}

function buildWarnings(stats, componentBudget) {
  const warnings = [];
  if (stats.subpaths > componentBudget) {
    warnings.push(
      `${stats.subpaths} surviving subpaths exceed the mesh component budget of ${componentBudget}; ` +
        `the mesh pipeline will only consume the largest ${componentBudget}. Raise --min-island to cull more.`,
    );
  }
  if (stats.anchors > MESH_VERTEX_BUDGET) {
    warnings.push(
      `${stats.anchors} anchors exceed the ${MESH_VERTEX_BUDGET}-vertex auto-mesh budget; ` +
        'the solver may reject the generated mesh.',
    );
  }
  return warnings;
}

function formatReport(report) {
  const lines = [`svg-prepare: ${report.input}`];
  if (report.audit) lines.push('  mode: audit (nothing written)');
  lines.push(
    `  bytes: ${report.inputBytes} -> ${report.outputBytes} (${byteDelta(
      report.inputBytes,
      report.outputBytes,
    )})`,
  );
  lines.push(`  paths: ${report.pathsBefore} -> ${report.pathsAfter}`);
  lines.push(`  subpaths: ${report.subpathsBefore} -> ${report.subpathsAfter}`);
  lines.push(`  anchors: ${report.anchorsBefore} -> ${report.anchorsAfter}`);
  lines.push(`  islands culled: ${report.islandsCulled}`);
  if (report.warnings.length > 0) {
    lines.push('  warnings:');
    for (const warning of report.warnings) lines.push(`    - ${warning}`);
  }
  if (report.diff) {
    lines.push(
      `  diff: ${report.diff.percent.toFixed(3)}% changed ` +
        `(${report.diff.changedPixels}/${report.diff.totalPixels} pixels)`,
    );
  }
  if (report.written) lines.push(`  wrote: ${report.written}`);
  if (report.diffOut) lines.push(`  diff image: ${report.diffOut}`);
  return `${lines.join('\n')}\n`;
}

async function run(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (options.help) {
    process.stdout.write(USAGE);
    return;
  }
  if (options.input === null) {
    throw new CliError('missing <input.svg> (run with --help for usage)');
  }
  if (options.audit && options.diff) {
    throw new CliError('--audit cannot be combined with --diff');
  }
  if (options.audit && options.output !== null) {
    throw new CliError('--audit writes nothing; remove -o or drop --audit');
  }
  if (options.diffOut !== null && !options.diff) {
    throw new CliError('--diff-out requires --diff');
  }

  let inputText;
  try {
    inputText = await readFile(options.input, 'utf8');
  } catch (error) {
    throw new CliError(`cannot read ${options.input}: ${error.message}`);
  }

  let optimized;
  let before;
  let after;
  try {
    before = collectStats(inputText);
    optimized = optimizeSvg(inputText, {
      precision: options.precision,
      minIsland: options.minIsland,
      ignoreTransforms: options.ignoreTransforms,
    });
    after = collectStats(optimized.data);
  } catch (error) {
    throw new CliError(`cannot parse ${options.input}: ${error.message}`);
  }

  const outputPath = options.output ?? defaultOutputPath(options.input);
  const inputBytes = Buffer.byteLength(inputText, 'utf8');
  const outputBytes = Buffer.byteLength(optimized.data, 'utf8');
  const report = {
    input: options.input,
    output: options.audit ? null : outputPath,
    audit: options.audit,
    inputBytes,
    outputBytes,
    pathsBefore: before.paths,
    pathsAfter: after.paths,
    subpathsBefore: before.subpaths,
    subpathsAfter: after.subpaths,
    anchorsBefore: before.anchors,
    anchorsAfter: after.anchors,
    islandsCulled: optimized.culled,
    warnings: buildWarnings(after, options.componentBudget),
    diff: null,
    diffOut: null,
    written: null,
  };

  if (!options.audit) {
    try {
      await writeFile(outputPath, optimized.data, 'utf8');
    } catch (error) {
      throw new CliError(`cannot write ${outputPath}: ${error.message}`);
    }
    report.written = outputPath;
  }

  if (options.diff) {
    let diff;
    try {
      diff = diffSvg(inputText, optimized.data);
    } catch (error) {
      throw new CliError(`diff failed: ${error.message}`);
    }
    report.diff = {
      changedPixels: diff.changedPixels,
      totalPixels: diff.totalPixels,
      ratio: diff.ratio,
      percent: diff.percent,
    };
    if (options.diffOut !== null) {
      try {
        await mkdir(dirname(options.diffOut), { recursive: true });
        await writeFile(options.diffOut, PNG.sync.write(diff.png));
      } catch (error) {
        throw new CliError(`cannot write ${options.diffOut}: ${error.message}`);
      }
      report.diffOut = options.diffOut;
    }
  }

  process.stdout.write(options.json ? `${JSON.stringify(report, null, 2)}\n` : formatReport(report));
}

function isDirectExecution() {
  const entry = process.argv[1];
  return entry !== undefined && import.meta.url === pathToFileURL(entry).href;
}

if (isDirectExecution()) {
  try {
    await run();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`svg-prepare: ${message}\n`);
    process.exitCode = 1;
  }
}
