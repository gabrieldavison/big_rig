/**
 * Deterministic shape-following mesh generation.
 *
 * Pipeline (plan §5.3 steps 1–10):
 *   parsed paths → flatten → rasterize → dilate → marching-squares contours →
 *   RDP simplification → outer/hole grouping → hole filtering →
 *   constrained Delaunay (poly2tri) with deterministic grid Steiner points →
 *   degenerate/duplicate cleanup → validation.
 *
 * The `cage` option selects the triangulated silhouette. `'outer'` (default)
 * spans holes and produces a coarse envelope; `'ink'` keeps the legacy
 * hole-aware mesh byte-for-byte.
 *
 * Coordinates are always viewBox user units (y down). The mesh generator records
 * its required options in `MeshData.generator`, so a rig can detect incompatible
 * meshing settings. The module is DOM- and Node-free and uses no randomness:
 * identical `ParsedSvg` input and options produce byte-identical vertex and
 * triangle arrays.
 */

import type { Bounds } from '../geometry/bezier.js';
import type { Vec2 } from '../geometry/point.js';
import {
  dilateMask,
  dilationInPixels,
  normalizeResolution,
  rasterPathFromRecord,
  rasterizePaths,
  type RasterMask,
} from '../raster/index.js';
import type { ParsedSvg } from '../svg/document.js';
import type { Warning } from '../types.js';
import { filterHoles, groupContours } from './classify.js';
import { extractContours } from './contours.js';
import { meshBounds, validateMesh, type BBox, type Triangle } from './quality.js';
import { simplifyContours } from './simplify.js';
import { cleanTriangulationLoop, defaultTriangulator } from './triangulate.js';

/** Working mesh options from the plan; tune only with measured evidence. */
export interface MeshOptions {
  /** Longest-side raster resolution in pixels; default 2048 (capped at 4096). */
  rasterResolution?: number;
  /** Silhouette expansion in viewBox units; default 0.5. Zero is a no-op. */
  dilation?: number;
  /** RDP tolerance in viewBox units; default 0.08. */
  simplifyTolerance?: number;
  /**
   * Interior refinement target edge length in viewBox units. Defaults to 3.0
   * for `'outer'` and 1.0 for `'ink'`; explicit values always win.
   */
  targetEdgeLength?: number;
  /** Holes below this absolute area (viewBox units²) are removed; `'ink'` only. */
  minHoleArea?: number;
  /** Safety limit on silhouette components; default 128. */
  maxComponents?: number;
  /** Cage construction. `outer` ignores holes; `ink` keeps the legacy hole-aware mesh. */
  cage?: 'ink' | 'outer';
}

/** Mesh generator metadata persisted with a rig. */
export interface MeshGenerator {
  name: string;
  version: number;
  options: Required<MeshOptions>;
}

/** Serializable mesh statistics for the editor and rig. */
export interface MeshStats {
  vertexCount: number;
  triangleCount: number;
  bbox: BBox;
  components: number;
}

/** Public mesh document: rest geometry plus generator metadata and warnings. */
export interface MeshData {
  vertices: Vec2[];
  triangles: Triangle[];
  generator: MeshGenerator;
  stats: MeshStats;
  warnings: Warning[];
}

/** Stable generator name from the rig example in plan §6.2. */
export const MESH_GENERATOR_NAME = 'silhouette-cdt';
/** Generator behavior version; bump when the pipeline changes output. */
export const MESH_GENERATOR_VERSION = 2;

/** Legacy hole-aware cage density; only used when `cage` is `'ink'`. */
export const INK_CAGE_TARGET_EDGE_LENGTH = 1.0;

/** Safety limit for disconnected silhouette components at default settings. */
export const DEFAULT_MAX_COMPONENTS = 128;

/** Working public defaults; all values are recorded in `MeshData.generator`. */
export const DEFAULT_MESH_OPTIONS: Readonly<Required<MeshOptions>> = Object.freeze({
  rasterResolution: 2048,
  dilation: 0.5,
  simplifyTolerance: 0.08,
  targetEdgeLength: 3.0,
  minHoleArea: 0.02,
  maxComponents: DEFAULT_MAX_COMPONENTS,
  cage: 'outer',
});

/** Interior points are kept at least this fraction of the grid spacing away from constraints. */
const STEINER_CONSTRAINT_MARGIN = 0.3;
/** Bound the candidate grid for pathological tiny target edge lengths. */
const MAX_GRID_CANDIDATES = 250_000;
/** Hard cap on accepted interior points across all components. */
const MAX_STEINER_POINTS = 100_000;

function assertFiniteNonNegative(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite, non-negative number.`);
  }
}

function assertFinitePositive(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a finite, positive number.`);
  }
}

/**
 * Resolve user options against the plan defaults.
 *
 * Invalid numeric options throw `RangeError`; omitted values use the documented
 * defaults. `targetEdgeLength` defaults per cage mode (`'outer'` 3.0,
 * `'ink'` 1.0); explicit caller values always win. The effective raster
 * resolution is clamped by the raster module's safety cap and the recorded
 * options reflect the value actually used.
 */
export function resolveMeshOptions(options: MeshOptions = {}): Required<MeshOptions> {
  const cage = options.cage ?? DEFAULT_MESH_OPTIONS.cage;
  if (cage !== 'ink' && cage !== 'outer') {
    throw new RangeError(`cage must be "ink" or "outer", received "${String(cage)}".`);
  }

  const rasterResolution = normalizeResolution(
    options.rasterResolution ?? DEFAULT_MESH_OPTIONS.rasterResolution,
  );
  const dilation = options.dilation ?? DEFAULT_MESH_OPTIONS.dilation;
  const simplifyTolerance = options.simplifyTolerance ?? DEFAULT_MESH_OPTIONS.simplifyTolerance;
  const targetEdgeLength =
    options.targetEdgeLength ??
    (cage === 'ink' ? INK_CAGE_TARGET_EDGE_LENGTH : DEFAULT_MESH_OPTIONS.targetEdgeLength);
  const minHoleArea = options.minHoleArea ?? DEFAULT_MESH_OPTIONS.minHoleArea;
  const maxComponentsRaw = options.maxComponents ?? DEFAULT_MESH_OPTIONS.maxComponents;

  assertFiniteNonNegative(dilation, 'dilation');
  assertFiniteNonNegative(simplifyTolerance, 'simplifyTolerance');
  assertFinitePositive(targetEdgeLength, 'targetEdgeLength');
  assertFiniteNonNegative(minHoleArea, 'minHoleArea');
  if (!Number.isFinite(maxComponentsRaw) || maxComponentsRaw < 1) {
    throw new RangeError('maxComponents must be a finite number of at least 1.');
  }

  return {
    rasterResolution,
    dilation,
    simplifyTolerance,
    targetEdgeLength,
    minHoleArea,
    maxComponents: Math.floor(maxComponentsRaw),
    cage,
  };
}

function emptyMesh(options: Required<MeshOptions>, warnings: Warning[]): MeshData {
  return {
    vertices: [],
    triangles: [],
    generator: {
      name: MESH_GENERATOR_NAME,
      version: MESH_GENERATOR_VERSION,
      options: { ...options },
    },
    stats: {
      vertexCount: 0,
      triangleCount: 0,
      bbox: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
      components: 0,
    },
    warnings,
  };
}

function boundsFromParsed(parsed: ParsedSvg): Bounds | undefined {
  const viewBox = parsed.viewBox;
  if (viewBox === null) return undefined;
  return {
    minX: viewBox.x,
    minY: viewBox.y,
    maxX: viewBox.x + viewBox.width,
    maxY: viewBox.y + viewBox.height,
  };
}

function flattenToleranceFor(parsed: ParsedSvg, options: Required<MeshOptions>): number {
  const viewBox = parsed.viewBox;
  const longest =
    viewBox !== null
      ? Math.max(viewBox.width, viewBox.height)
      : Math.max(parsed.width ?? 0, parsed.height ?? 0);
  const pixelSize = longest > 0 ? longest / options.rasterResolution : 0.04;
  // Keep polyline error well below one raster pixel without exploding point
  // counts at low resolutions. At the fixture's default 2048 px this is 0.002.
  return Math.max(0.002, pixelSize / 20);
}

function maskHasInk(mask: RasterMask): boolean {
  for (const value of mask.data) {
    if (value === 1) return true;
  }
  return false;
}

function pointInLoop(points: readonly Vec2[], x: number, y: number): boolean {
  let inside = false;
  for (let index = 0, previous = points.length - 1; index < points.length; previous = index, index += 1) {
    const current = points[index];
    const other = points[previous];
    if (current === undefined || other === undefined) continue;
    if (current.y > y !== other.y > y) {
      const crossingX =
        current.x + ((y - current.y) / (other.y - current.y)) * (other.x - current.x);
      if (x < crossingX) inside = !inside;
    }
  }
  return inside;
}

function holeIsInsideOuter(hole: readonly Vec2[], outer: readonly Vec2[]): boolean {
  for (const point of hole) {
    if (!pointInLoop(outer, point.x, point.y)) return false;
  }
  return true;
}

function segmentDistanceSquared(
  x: number,
  y: number,
  start: Vec2,
  end: Vec2,
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) {
    const ex = x - start.x;
    const ey = y - start.y;
    return ex * ex + ey * ey;
  }

  let t = ((x - start.x) * dx + (y - start.y) * dy) / lengthSquared;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;

  const px = start.x + dx * t - x;
  const py = start.y + dy * t - y;
  return px * px + py * py;
}

function isFarEnoughFromLoops(
  x: number,
  y: number,
  loops: readonly (readonly Vec2[])[],
  minimumDistanceSquared: number,
): boolean {
  for (const loop of loops) {
    for (let index = 0; index < loop.length; index += 1) {
      const start = loop[index];
      const end = loop[(index + 1) % loop.length];
      if (start === undefined || end === undefined) continue;
      if (segmentDistanceSquared(x, y, start, end) < minimumDistanceSquared) return false;
    }
  }
  return true;
}

function loopBounds(points: readonly Vec2[]): Bounds | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let found = false;

  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    found = true;
    if (point.x < minX) minX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.x > maxX) maxX = point.x;
    if (point.y > maxY) maxY = point.y;
  }

  return found ? { minX, minY, maxX, maxY } : null;
}

interface SteinerGrid {
  points: Vec2[];
  capped: boolean;
  spacing: number;
}

/**
 * Deterministic grid refinement.
 *
 * Grid coordinates are exact integer multiples of the spacing (`index *
 * spacing`), so repeated runs accumulate no floating-point drift. Points inside
 * holes, on/too close to any constraint edge, or outside the outer loop are
 * skipped. A candidate-count cap increases the spacing for pathological inputs;
 * the warning is reported by the caller.
 */
function buildSteinerPoints(
  outer: readonly Vec2[],
  holes: readonly (readonly Vec2[])[],
  targetEdgeLength: number,
): SteinerGrid {
  const bounds = loopBounds(outer);
  if (bounds === null) return { points: [], capped: false, spacing: targetEdgeLength };

  let spacing = targetEdgeLength;
  let firstIX = Math.ceil(bounds.minX / spacing);
  let lastIX = Math.floor(bounds.maxX / spacing);
  let firstIY = Math.ceil(bounds.minY / spacing);
  let lastIY = Math.floor(bounds.maxY / spacing);
  let gridCount =
    Math.max(0, lastIX - firstIX + 1) * Math.max(0, lastIY - firstIY + 1);
  let capped = false;

  if (gridCount > MAX_GRID_CANDIDATES) {
    const width = Math.max(0, bounds.maxX - bounds.minX);
    const height = Math.max(0, bounds.maxY - bounds.minY);
    const area = width * height;
    const byArea = Math.sqrt(area / MAX_GRID_CANDIDATES);
    // An area-only widening still explodes for extreme aspect ratios, so also
    // budget the longest axis (e.g. a 1e9 x 1e-6 sliver).
    const axisBudget = Math.max(1, Math.ceil(Math.sqrt(MAX_GRID_CANDIDATES)));
    const byAxis = Math.max(width, height) / axisBudget;
    spacing = Math.max(targetEdgeLength, byArea, byAxis);
    firstIX = Math.ceil(bounds.minX / spacing);
    lastIX = Math.floor(bounds.maxX / spacing);
    firstIY = Math.ceil(bounds.minY / spacing);
    lastIY = Math.floor(bounds.maxY / spacing);
    gridCount = Math.max(0, lastIX - firstIX + 1) * Math.max(0, lastIY - firstIY + 1);
    capped = true;
  }

  const loops = [outer, ...holes];
  const marginSquared = (spacing * STEINER_CONSTRAINT_MARGIN) ** 2;
  const points: Vec2[] = [];

  for (let iy = firstIY; iy <= lastIY; iy += 1) {
    const y = iy * spacing;
    for (let ix = firstIX; ix <= lastIX; ix += 1) {
      const x = ix * spacing;

      if (!pointInLoop(outer, x, y)) continue;

      let insideHole = false;
      for (const hole of holes) {
        if (pointInLoop(hole, x, y)) {
          insideHole = true;
          break;
        }
      }
      if (insideHole) continue;

      if (!isFarEnoughFromLoops(x, y, loops, marginSquared)) continue;

      points.push({ x, y });
      if (points.length >= MAX_STEINER_POINTS) {
        return { points, capped: true, spacing };
      }
    }
  }

  return { points, capped, spacing };
}

interface FinalizedMesh {
  vertices: Vec2[];
  triangles: Triangle[];
  removedTriangles: number;
}

/**
 * Deduplicate vertices and triangles, drop degenerate/inverted triangles, and
 * compact the vertex array to first use.
 *
 * The area epsilon is scaled by the mesh bounding-box diagonal, so exactly
 * collinear or numerically indistinguishable triangles are removed without
 * discarding meaningful tiny geometry in a small mesh.
 */
function finalizeMesh(rawVertices: readonly Vec2[], rawTriangles: readonly Triangle[]): FinalizedMesh {
  const rawBounds = meshBounds(rawVertices);
  const diagonal = Math.hypot(
    rawBounds.maxX - rawBounds.minX,
    rawBounds.maxY - rawBounds.minY,
  );
  const areaEpsilon = Math.max(1e-12, diagonal * diagonal * 1e-14);

  const vertexIndices = new Map<string, number>();
  const vertices: Vec2[] = [];
  const addVertex = (x: number, y: number): number => {
    const key = `${x},${y}`;
    const existing = vertexIndices.get(key);
    if (existing !== undefined) return existing;
    const index = vertices.length;
    vertexIndices.set(key, index);
    vertices.push({ x, y });
    return index;
  };

  const triangles: Triangle[] = [];
  const triangleKeys = new Set<string>();
  let removedTriangles = 0;

  for (const triangle of rawTriangles) {
    const a = rawVertices[triangle[0]];
    const b = rawVertices[triangle[1]];
    const c = rawVertices[triangle[2]];
    if (a === undefined || b === undefined || c === undefined) {
      removedTriangles += 1;
      continue;
    }
    if (
      !Number.isFinite(a.x) ||
      !Number.isFinite(a.y) ||
      !Number.isFinite(b.x) ||
      !Number.isFinite(b.y) ||
      !Number.isFinite(c.x) ||
      !Number.isFinite(c.y)
    ) {
      removedTriangles += 1;
      continue;
    }

    let ia = addVertex(a.x, a.y);
    let ib = addVertex(b.x, b.y);
    let ic = addVertex(c.x, c.y);
    if (ia === ib || ib === ic || ia === ic) {
      removedTriangles += 1;
      continue;
    }

    let area = ((vertices[ib]!.x - vertices[ia]!.x) * (vertices[ic]!.y - vertices[ia]!.y) -
      (vertices[ib]!.y - vertices[ia]!.y) * (vertices[ic]!.x - vertices[ia]!.x)) / 2;
    if (!Number.isFinite(area) || Math.abs(area) <= areaEpsilon) {
      removedTriangles += 1;
      continue;
    }
    if (area < 0) {
      const swap = ib;
      ib = ic;
      ic = swap;
      area = -area;
    }

    const sorted = [ia, ib, ic].sort((first, second) => first - second);
    const key = `${sorted[0]},${sorted[1]},${sorted[2]}`;
    if (triangleKeys.has(key)) {
      removedTriangles += 1;
      continue;
    }
    triangleKeys.add(key);
    triangles.push([ia, ib, ic]);
  }

  triangles.sort((first, second) => first[0] - second[0] || first[1] - second[1] || first[2] - second[2]);

  const compactIndices = new Map<number, number>();
  const finalVertices: Vec2[] = [];
  const finalTriangles: Triangle[] = [];
  const compact = (index: number): number => {
    const existing = compactIndices.get(index);
    if (existing !== undefined) return existing;
    const vertex = vertices[index];
    if (vertex === undefined) return -1;
    const next = finalVertices.length;
    compactIndices.set(index, next);
    finalVertices.push(vertex);
    return next;
  };

  for (const [a, b, c] of triangles) {
    const na = compact(a);
    const nb = compact(b);
    const nc = compact(c);
    if (na < 0 || nb < 0 || nc < 0) continue;
    finalTriangles.push([na, nb, nc]);
  }

  return { vertices: finalVertices, triangles: finalTriangles, removedTriangles };
}

function warning(code: string, message: string): Warning {
  return { code, message, severity: 'warning' };
}

/**
 * Generate a validated mesh from parsed SVG geometry.
 *
 * The mesh follows the dilated ink silhouette (all filled path elements, each
 * with its own fill rule) and adds interior Steiner points at roughly
 * `targetEdgeLength`. In `'ink'` mode it excludes holes below `minHoleArea`; in
 * `'outer'` mode holes are spanned and each outer group becomes one component.
 * Triangle winding is normalized to positive signed area (clockwise on screen in
 * y-down coordinates) and the vertex array is compact and duplicate-free.
 *
 * `components` counts successfully triangulated silhouette groups after the
 * `maxComponents` safety limit. Fatal geometry problems are reported as warnings
 * and skipped; only invalid options throw `RangeError`.
 */
export function generateMesh(parsed: ParsedSvg, options: MeshOptions = {}): MeshData {
  const resolved = resolveMeshOptions(options);
  const warnings: Warning[] = [...parsed.warnings];

  if (parsed.paths.length === 0) {
    warnings.push(warning('empty-mesh', 'The SVG has no filled paths; the mesh is empty.'));
    return emptyMesh(resolved, warnings);
  }

  const bounds = boundsFromParsed(parsed);
  const flattenTolerance = flattenToleranceFor(parsed, resolved);
  const rasterPaths = parsed.paths.map((record) =>
    rasterPathFromRecord(record, flattenTolerance),
  );
  const mask = rasterizePaths(rasterPaths, {
    bounds,
    resolution: resolved.rasterResolution,
  });

  if (!maskHasInk(mask)) {
    warnings.push(warning('empty-mesh', 'No filled geometry was rasterized; the mesh is empty.'));
    return emptyMesh(resolved, warnings);
  }

  const dilated = dilateMask(mask, dilationInPixels(resolved.dilation, mask));
  if (!maskHasInk(dilated)) {
    warnings.push(warning('empty-mesh', 'The dilated silhouette is empty; the mesh is empty.'));
    return emptyMesh(resolved, warnings);
  }

  const contours = simplifyContours(
    extractContours(dilated),
    resolved.simplifyTolerance,
  );
  if (contours.length === 0) {
    warnings.push(warning('empty-mesh', 'No silhouette contours were extracted; the mesh is empty.'));
    return emptyMesh(resolved, warnings);
  }

  const allGroups = groupContours(contours, resolved.minHoleArea);
  if (allGroups.length === 0) {
    warnings.push(warning('empty-mesh', 'Contours produced no outer silhouette; the mesh is empty.'));
    return emptyMesh(resolved, warnings);
  }

  const groups = allGroups.slice(0, resolved.maxComponents);
  if (allGroups.length > groups.length) {
    warnings.push(
      warning(
        'mesh-component-limit',
        `Found ${allGroups.length} silhouette components; meshed the largest ${groups.length} (maxComponents ${resolved.maxComponents}).`,
      ),
    );
  }

  const rawVertices: Vec2[] = [];
  const rawTriangles: Triangle[] = [];
  let components = 0;
  let refinementCapped = false;
  let totalSteinerPoints = 0;

  for (const group of groups) {
    const outer = cleanTriangulationLoop(group.outer.points, 'outer');
    if (outer === null) {
      warnings.push(
        warning('mesh-invalid-outer', 'Skipped a degenerate or self-touching outer contour.'),
      );
      continue;
    }

    const holes: Vec2[][] = [];
    if (resolved.cage === 'ink') {
      const rawHoles = filterHoles(group.holes, resolved.minHoleArea);
      for (const hole of rawHoles) {
        const cleaned = cleanTriangulationLoop(hole.points, 'hole');
        if (cleaned === null || !holeIsInsideOuter(cleaned, outer)) {
          warnings.push(
            warning(
              'mesh-invalid-hole',
              'Skipped a hole that was degenerate, self-touching, or not strictly inside its outer contour.',
            ),
          );
          continue;
        }
        holes.push(cleaned);
      }
    }

    const grid = buildSteinerPoints(outer, holes, resolved.targetEdgeLength);
    if (grid.capped) refinementCapped = true;
    totalSteinerPoints += grid.points.length;

    let result;
    try {
      result = defaultTriangulator.triangulate({
        outer,
        holes,
        steinerPoints: grid.points,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (grid.points.length > 0) {
        try {
          result = defaultTriangulator.triangulate({ outer, holes });
          warnings.push(
            warning(
              'mesh-refinement-fallback',
              `Interior refinement failed for one component (${message}); retried without Steiner points.`,
            ),
          );
        } catch {
          warnings.push(
            warning(
              'mesh-triangulation-failed',
              `Triangulation failed for one silhouette component (${message}); it was skipped.`,
            ),
          );
          continue;
        }
      } else {
        warnings.push(
          warning(
            'mesh-triangulation-failed',
            `Triangulation failed for one silhouette component (${message}); it was skipped.`,
          ),
        );
        continue;
      }
    }

    if (result.triangles.length === 0) continue;

    const offset = rawVertices.length;
    for (const vertex of result.vertices) rawVertices.push(vertex);
    for (const [a, b, c] of result.triangles) {
      rawTriangles.push([a + offset, b + offset, c + offset]);
    }
    components += 1;
  }

  if (refinementCapped) {
    warnings.push(
      warning(
        'mesh-refinement-capped',
        'Interior refinement was capped for a very dense target edge length; the mesh is coarser than requested.',
      ),
    );
  }
  if (totalSteinerPoints >= MAX_STEINER_POINTS) {
    warnings.push(
      warning(
        'mesh-refinement-capped',
        `Interior refinement stopped at the safety limit of ${MAX_STEINER_POINTS} points.`,
      ),
    );
  }

  const finalized = finalizeMesh(rawVertices, rawTriangles);
  if (finalized.removedTriangles > 0) {
    warnings.push(
      warning(
        'mesh-degenerate-removed',
        `Removed ${finalized.removedTriangles} degenerate, duplicate, or inverted triangles during cleanup.`,
      ),
    );
  }

  if (finalized.triangles.length === 0) {
    warnings.push(warning('empty-mesh', 'Triangulation produced no valid triangles; the mesh is empty.'));
    return emptyMesh(resolved, warnings);
  }

  const validation = validateMesh(finalized.vertices, finalized.triangles);
  if (!validation.valid) {
    const summary = validation.issues
      .slice(0, 3)
      .map((issue) => issue.message)
      .join(' ');
    warnings.push(
      warning('mesh-validation-failed', `Mesh validation failed and the mesh was discarded: ${summary}`),
    );
    return emptyMesh(resolved, warnings);
  }

  return {
    vertices: finalized.vertices,
    triangles: finalized.triangles,
    generator: {
      name: MESH_GENERATOR_NAME,
      version: MESH_GENERATOR_VERSION,
      options: { ...resolved },
    },
    stats: {
      vertexCount: finalized.vertices.length,
      triangleCount: finalized.triangles.length,
      bbox: meshBounds(finalized.vertices),
      components,
    },
    warnings,
  };
}
