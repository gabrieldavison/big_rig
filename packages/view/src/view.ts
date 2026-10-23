/**
 * Imperative render layer: mount one sanitized SVG and repaint path data.
 *
 * Mount is the only place that sanitizes, parses, or inserts markup. Rendering
 * and painting are incremental: the mounted element references and their paired
 * records are remembered at mount time, and later frames only write `d`
 * attributes that actually changed. Definition/reference paths stay untouched.
 *
 * This module deliberately avoids DOM globals at module scope (`document`,
 * `window`, `DOMParser`, `performance`). Every such use lives inside a method so
 * the package barrel remains importable by Node unit tests.
 */

import type {
  DeformationField,
  ExportOptions,
  PathElementRecord,
  RigSession,
  Warning,
} from '@big-rig/core';

import { pairPathIndexes } from './pairing.js';
import { deformedPathData, isArtworkRecord } from './paths.js';
import { purifySvgText, type PurifyOptions } from './sanitize.js';
import {
  PREVIEW_CURVE_TOLERANCE,
  paintTolerance,
  renderTolerance,
} from './tolerance.js';

type PurifyConfig = NonNullable<PurifyOptions['config']>;

export interface MountRigOptions {
  session: RigSession;
  container: Element;
  /** `true` (default) applies the shared DOMPurify config; `false` mounts the source as-is. */
  sanitize?: boolean | PurifyConfig;
  /** Interactive/paint reconstruction tolerance. Default `PREVIEW_CURVE_TOLERANCE`. */
  tolerance?: number;
}

export interface RenderOptions {
  /**
   * Default `'full'`. `'full'` always converges (or resets the warm start) so
   * the painted pose is a function of the current pins alone; `'interactive'`
   * is one warm-started step for continuous drag/playback frames.
   */
  mode?: 'full' | 'interactive';
  /** Overrides the mode default for this call only. */
  tolerance?: number;
}

export interface PaintOptions {
  /** Overrides the mount tolerance for this call only. */
  tolerance?: number;
}

export interface FrameTiming {
  mode: 'full' | 'interactive' | 'paint';
  identity: boolean;
  solveMs: number;
  paintMs: number;
  /** Number of `d` attributes written this frame. */
  paths: number;
}

export interface ViewTransform {
  x?: number;
  y?: number;
  scale?: number;
}

export interface RigView {
  readonly session: RigSession;
  readonly root: SVGSVGElement;
  readonly warnings: readonly Warning[];
  /** Mounted, paired artwork paths. */
  readonly pathCount: number;
  render(options?: RenderOptions): FrameTiming;
  setPin(
    id: string,
    x: number,
    y: number,
    options?: RenderOptions,
  ): FrameTiming;
  setPins(
    positions: Readonly<Record<string, readonly [number, number]>>,
    options?: RenderOptions,
  ): FrameTiming;
  paint(field: DeformationField, options?: PaintOptions): FrameTiming;
  showRest(): void;
  setTransform(transform: ViewTransform): void;
  exportSVG(options?: ExportOptions): string;
  remount(): void;
  dispose(): void;
}

interface ResolvedViewTransform {
  x: number;
  y: number;
  scale: number;
}

/** One core path record plus the mounted element it was paired with. */
interface MountedPathRecord {
  readonly record: PathElementRecord;
  readonly mountIndex: number | null;
  readonly element: SVGPathElement | null;
  readonly artwork: boolean;
  readonly originalPathData: string;
}

interface MountState {
  readonly root: SVGSVGElement;
  /** Source root `transform`, preserved when composing display transforms. */
  readonly baseTransform: string | null;
  readonly records: readonly MountedPathRecord[];
  readonly pathCount: number;
}

const INVALID_TOLERANCE_MESSAGE =
  'tolerance must be a finite number greater than 0.';
const INVALID_TRANSFORM_MESSAGE =
  'transform must contain finite x/y and a positive finite scale.';
const DISPOSED_MESSAGE = 'RigView has been disposed.';
const NO_SVG_ROOT_MESSAGE =
  'The sanitized document has no <svg> root element.';
const NO_PAIRED_ARTWORK_MESSAGE =
  'The mounted artwork has no deformable paths that match the parsed source.';

function resolveMountTolerance(tolerance: number | undefined): number {
  if (tolerance === undefined) return PREVIEW_CURVE_TOLERANCE;
  if (!Number.isFinite(tolerance) || tolerance <= 0) {
    throw new RangeError(INVALID_TOLERANCE_MESSAGE);
  }
  return tolerance;
}

function composeTransform(
  baseTransform: string | null,
  transform: ResolvedViewTransform,
): string | null {
  const parts: string[] = [];
  if (baseTransform !== null && baseTransform.trim() !== '') {
    parts.push(baseTransform);
  }
  if (transform.x !== 0 || transform.y !== 0) {
    parts.push(`translate(${transform.x} ${transform.y})`);
  }
  if (transform.scale !== 1) {
    parts.push(`scale(${transform.scale})`);
  }
  return parts.length === 0 ? null : parts.join(' ');
}

function resolveSourceText(
  session: RigSession,
  sanitize: boolean | PurifyConfig | undefined,
): string {
  if (sanitize === false) return session.parsed.svgText;
  if (sanitize === undefined || sanitize === true) {
    return purifySvgText(session.parsed.svgText);
  }
  return purifySvgText(session.parsed.svgText, { config: sanitize });
}

class RigViewImpl implements RigView {
  private readonly sessionValue: RigSession;
  private readonly container: Element;
  private readonly sanitizeOption: boolean | PurifyConfig | undefined;
  private readonly mountTolerance: number;
  private state: MountState | null;
  private displayTransform: ResolvedViewTransform = { x: 0, y: 0, scale: 1 };
  private disposed = false;

  constructor(options: MountRigOptions) {
    this.sessionValue = options.session;
    this.container = options.container;
    this.sanitizeOption = options.sanitize;
    this.mountTolerance = resolveMountTolerance(options.tolerance);
    this.state = this.mountDocument();
  }

  get session(): RigSession {
    this.assertUsable();
    return this.sessionValue;
  }

  get root(): SVGSVGElement {
    return this.mounted.root;
  }

  /** Delegates to the session verbatim: never filtered, deduped, or copied. */
  get warnings(): readonly Warning[] {
    this.assertUsable();
    return this.sessionValue.warnings;
  }

  get pathCount(): number {
    return this.mounted.pathCount;
  }

  render(options: RenderOptions = {}): FrameTiming {
    this.assertUsable();

    const mode = options.mode ?? 'full';
    const tolerance = renderTolerance(
      mode,
      options.tolerance,
      this.mountTolerance,
    );

    const solveStart = performance.now();
    // A `'full'` render is the deterministic, time-independent pose: it always
    // converges from an explicit cold/full solve. Continuous interactive
    // playback is the only path allowed to use the bounded continuation.
    const field = this.sessionValue.solve(
      mode === 'interactive' ? { interactive: true } : { converge: true },
    );
    const solveEnd = performance.now();

    const paintStart = performance.now();
    const paths = this.paintField(field, tolerance);
    const paintEnd = performance.now();

    return {
      mode,
      identity: field.isIdentity,
      solveMs: solveEnd - solveStart,
      paintMs: paintEnd - paintStart,
      paths,
    };
  }

  paint(field: DeformationField, options: PaintOptions = {}): FrameTiming {
    this.assertUsable();

    const tolerance = paintTolerance(options.tolerance, this.mountTolerance);

    const paintStart = performance.now();
    const paths = this.paintField(field, tolerance);
    const paintEnd = performance.now();

    return {
      mode: 'paint',
      identity: field.isIdentity,
      solveMs: 0,
      paintMs: paintEnd - paintStart,
      paths,
    };
  }

  setPin(
    id: string,
    x: number,
    y: number,
    options: RenderOptions = {},
  ): FrameTiming {
    this.assertUsable();
    this.sessionValue.setPinPosition(id, x, y);
    return this.render(options);
  }

  setPins(
    positions: Readonly<Record<string, readonly [number, number]>>,
    options: RenderOptions = {},
  ): FrameTiming {
    this.assertUsable();
    this.sessionValue.setPins(positions);
    return this.render(options);
  }

  showRest(): void {
    this.assertUsable();
    this.applyRestPathData();
  }

  setTransform(transform: ViewTransform): void {
    this.assertUsable();

    const next: ResolvedViewTransform = {
      x: transform.x ?? this.displayTransform.x,
      y: transform.y ?? this.displayTransform.y,
      scale: transform.scale ?? this.displayTransform.scale,
    };
    if (
      !Number.isFinite(next.x) ||
      !Number.isFinite(next.y) ||
      !Number.isFinite(next.scale) ||
      next.scale <= 0
    ) {
      throw new RangeError(INVALID_TRANSFORM_MESSAGE);
    }

    this.displayTransform = next;
    this.applyDisplayTransform();
  }

  exportSVG(options?: ExportOptions): string {
    this.assertUsable();
    return this.sessionValue.exportSVG(options);
  }

  remount(): void {
    this.assertUsable();

    // Build and validate the replacement before touching the container, so a
    // failed remount leaves the previous root and state intact.
    const next = this.buildMountState();
    this.container.replaceChildren(next.root);
    this.state = next;
    this.applyDisplayTransform();
  }

  dispose(): void {
    if (this.disposed) return;

    const current = this.state;
    if (current !== null && current.root.parentNode === this.container) {
      this.container.removeChild(current.root);
    }
    this.state = null;
    this.disposed = true;
  }

  private get mounted(): MountState {
    this.assertUsable();
    if (this.state === null) throw new Error(DISPOSED_MESSAGE);
    return this.state;
  }

  private assertUsable(): void {
    if (this.disposed) throw new Error(DISPOSED_MESSAGE);
  }

  private applyDisplayTransform(): void {
    const state = this.mounted;
    const transform = composeTransform(
      state.baseTransform,
      this.displayTransform,
    );
    if (transform === null) {
      state.root.removeAttribute('transform');
    } else {
      state.root.setAttribute('transform', transform);
    }
  }

  private mountDocument(): MountState {
    const state = this.buildMountState();
    this.container.replaceChildren(state.root);
    return state;
  }

  /** Sanitize, parse, pair, and validate without mutating the container. */
  private buildMountState(): MountState {
    const sourceText = resolveSourceText(
      this.sessionValue,
      this.sanitizeOption,
    );
    const parsed = this.parseMountDocument(sourceText);

    const rootElement = parsed.documentElement;
    if (
      rootElement === null ||
      rootElement.localName.toLowerCase() !== 'svg'
    ) {
      throw new Error(NO_SVG_ROOT_MESSAGE);
    }

    const root = this.container.ownerDocument.importNode(
      rootElement,
      true,
    ) as unknown as SVGSVGElement;
    const baseTransform = root.getAttribute('transform');

    const mountedElements = Array.from(root.querySelectorAll('path'));
    const mountedPathData = mountedElements.map(
      (element) => element.getAttribute('d') ?? '',
    );
    const mountIndexes = pairPathIndexes(
      mountedPathData,
      this.sessionValue.parsed.paths,
    );

    const records: MountedPathRecord[] = this.sessionValue.parsed.paths.map(
      (record, index) => {
        const mountIndex = mountIndexes[index] ?? null;
        const element =
          mountIndex === null ? null : (mountedElements[mountIndex] ?? null);
        return {
          record,
          mountIndex,
          element,
          artwork: isArtworkRecord(this.sessionValue.parsed, record),
          originalPathData: record.originalPathData,
        };
      },
    );

    const pathCount = records.reduce(
      (count, entry) =>
        count + (entry.artwork && entry.mountIndex !== null ? 1 : 0),
      0,
    );

    // No deformable artwork matched the parsed source records.
    if (this.sessionValue.parsed.paths.length > 0 && pathCount === 0) {
      throw new Error(NO_PAIRED_ARTWORK_MESSAGE);
    }

    return { root, baseTransform, records, pathCount };
  }

  private parseMountDocument(text: string): Document {
    const parsed = new DOMParser().parseFromString(text, 'image/svg+xml');
    const parseError = parsed.querySelector('parsererror');
    if (parseError !== null) {
      throw new Error(
        'The SVG could not be prepared for rendering: ' +
          (parseError.textContent?.trim() || 'invalid XML after sanitization'),
      );
    }
    return parsed;
  }

  /** Write changed `d` values for one solved field; return the write count. */
  private paintField(field: DeformationField, tolerance: number): number {
    if (field.isIdentity) return this.applyRestPathData();

    const values = deformedPathData(this.sessionValue.parsed, field, {
      tolerance,
    });
    const state = this.mounted;
    let writes = 0;

    for (let index = 0; index < state.records.length; index += 1) {
      const entry = state.records[index];
      const value = values[index];
      if (entry === undefined || !entry.artwork || entry.element === null) {
        continue;
      }
      if (value === null || value === undefined) continue;
      if (entry.element.getAttribute('d') === value) continue;

      entry.element.setAttribute('d', value);
      writes += 1;
    }

    return writes;
  }

  /** Restore source `d` strings for artwork only; return the write count. */
  private applyRestPathData(): number {
    const state = this.mounted;
    let writes = 0;

    for (const entry of state.records) {
      if (!entry.artwork || entry.element === null) continue;
      if (entry.element.getAttribute('d') === entry.originalPathData) continue;

      entry.element.setAttribute('d', entry.originalPathData);
      writes += 1;
    }

    return writes;
  }
}

/**
 * Sanitize (by default), parse, and mount a session's source SVG once.
 *
 * The returned view owns the mounted root and paired path records. It does not
 * paint on mount: the DOM keeps the source `d` until `render()` or `paint()`.
 */
export function mountRig(options: MountRigOptions): RigView {
  return new RigViewImpl(options);
}
