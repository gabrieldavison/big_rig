import { describe, expect, it } from 'vitest';

import { RECONSTRUCT_DEFAULT_CURVE_TOLERANCE } from '@big-rig/core';

import {
  CURVE_TOLERANCE,
  PREVIEW_CURVE_TOLERANCE,
  paintTolerance,
  renderTolerance,
} from '../src/tolerance.js';

describe('tolerance constants', () => {
  it('uses the core full-solve tolerance for CURVE_TOLERANCE', () => {
    expect(CURVE_TOLERANCE).toBe(RECONSTRUCT_DEFAULT_CURVE_TOLERANCE);
    expect(CURVE_TOLERANCE).toBe(0.01);
  });

  it('uses the looser preview-only tolerance', () => {
    expect(PREVIEW_CURVE_TOLERANCE).toBe(0.05);
    expect(PREVIEW_CURVE_TOLERANCE).not.toBe(CURVE_TOLERANCE);
  });
});

describe('renderTolerance', () => {
  it('uses CURVE_TOLERANCE for a full solve with no explicit value', () => {
    expect(renderTolerance('full', undefined, 0.125)).toBe(CURVE_TOLERANCE);
  });

  it('uses the mount tolerance for an interactive solve with no explicit value', () => {
    expect(renderTolerance('interactive', undefined, 0.125)).toBe(0.125);
  });

  it('lets an explicit value win in both modes', () => {
    expect(renderTolerance('full', 0.2, 0.125)).toBe(0.2);
    expect(renderTolerance('interactive', 0.2, 0.125)).toBe(0.2);
  });
});

describe('paintTolerance', () => {
  it('uses the mount tolerance when no explicit value is given', () => {
    expect(paintTolerance(undefined, 0.125)).toBe(0.125);
  });

  it('lets an explicit value win', () => {
    expect(paintTolerance(0.2, 0.125)).toBe(0.2);
  });
});
