import { describe, expect, it } from 'vitest';

import { parseSvg } from '@big-rig/core';

import { resolveWorkingViewBox } from '../src/import/viewBox';
import {
  cameraRect,
  fitViewport,
  panBy,
  zoomAtPoint,
  type ViewportState,
} from '../src/state/viewport';

describe('editor viewport helpers', () => {
  it('fits a viewBox with padding and keeps the source center', () => {
    const fit = fitViewport({ x: 0, y: 0, width: 100, height: 50 }, 800, 600, 20);

    expect(fit.zoom).toBeCloseTo(7.6, 10);
    expect(fit.centerX).toBe(50);
    expect(fit.centerY).toBe(25);
    expect(fit.fitted).toBe(true);

    const camera = cameraRect(fit, 800, 600);
    expect(camera.width).toBeCloseTo(800 / 7.6, 10);
    expect(camera.height).toBeCloseTo(600 / 7.6, 10);
    expect(camera.x + camera.width / 2).toBeCloseTo(50, 10);
    expect(camera.y + camera.height / 2).toBeCloseTo(25, 10);
  });

  it('zooms around a pointer while keeping that user coordinate fixed', () => {
    const viewport: ViewportState = {
      zoom: 2,
      centerX: 50,
      centerY: 50,
      fitted: false,
    };
    const before = cameraRect(viewport, 800, 600);
    const anchorX = 120;
    const anchorY = 80;
    const userX = before.x + anchorX / viewport.zoom;
    const userY = before.y + anchorY / viewport.zoom;

    const zoomed = zoomAtPoint(viewport, 1.5, anchorX, anchorY, 800, 600);
    const after = cameraRect(zoomed, 800, 600);

    expect(zoomed.zoom).toBeCloseTo(3, 10);
    expect(zoomed.fitted).toBe(false);
    expect(after.x + anchorX / zoomed.zoom).toBeCloseTo(userX, 9);
    expect(after.y + anchorY / zoomed.zoom).toBeCloseTo(userY, 9);
  });

  it('pans in user units using the current zoom', () => {
    const panned = panBy(
      { zoom: 4, centerX: 10, centerY: 20, fitted: true },
      40,
      -80,
    );

    expect(panned.centerX).toBe(0);
    expect(panned.centerY).toBe(40);
    expect(panned.fitted).toBe(false);
  });
});

describe('working viewBox resolution', () => {
  it('keeps a valid source viewBox unchanged', () => {
    const parsed = parseSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="5 6 20 30"><path d="M10 10h5v5h-5z"/></svg>',
    );
    const decision = resolveWorkingViewBox(parsed);

    expect(decision.kind).toBe('source');
    expect(decision.workingViewBox).toEqual({ x: 5, y: 6, width: 20, height: 30 });
    expect(decision.message).toBeNull();
  });

  it('derives from numeric width/height without changing the source', () => {
    const parsed = parseSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><path d="M5 5h30v20H5z"/></svg>',
    );
    const decision = resolveWorkingViewBox(parsed);

    expect(decision.kind).toBe('derived-width-height');
    expect(decision.workingViewBox).toEqual({ x: 0, y: 0, width: 40, height: 30 });
    expect(decision.message).toContain('source SVG was not modified');
    expect(parsed.svgText).not.toContain('viewBox');
  });

  it('falls back to padded filled-path bounds', () => {
    const parsed = parseSvg(
      '<svg xmlns="http://www.w3.org/2000/svg"><path d="M-10 -5H20V15H-10Z"/></svg>',
    );
    const decision = resolveWorkingViewBox(parsed);

    expect(decision.kind).toBe('derived-path-bounds');
    expect(decision.workingViewBox).toEqual({ x: -11, y: -6, width: 32, height: 22 });
  });

  it('throws an actionable error when no coordinate space can be derived', () => {
    const parsed = parseSvg('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

    expect(() => resolveWorkingViewBox(parsed)).toThrow(/no viewBox/i);
  });
});
