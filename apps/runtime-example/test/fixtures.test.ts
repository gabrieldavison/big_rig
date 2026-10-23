/// <reference types="node" />

/**
 * The runtime app must not fork the example fixtures. These tests import the
 * same `?raw` modules the page uses and compare them byte-for-byte with the
 * repository files, documenting and enforcing the no-copy loading approach.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  FIXTURE_RIG_JSON,
  FIXTURE_SOURCE_SVG,
} from '../src/fixtures';

const FIXTURE_DIR = fileURLToPath(new URL('../../../fixtures/', import.meta.url));
const SOURCE_PATH = `${FIXTURE_DIR}/ink-gesture.svg`;
const RIG_PATH = `${FIXTURE_DIR}/ink-gesture.rig.json`;

describe('runtime-example fixture imports', () => {
  it('loads ink-gesture.svg directly from the repository fixtures', () => {
    expect(FIXTURE_SOURCE_SVG).toBe(readFileSync(SOURCE_PATH, 'utf8'));
    expect(FIXTURE_SOURCE_SVG).toContain('<svg');
    expect(FIXTURE_SOURCE_SVG.match(/<path\b/g)).toHaveLength(8);
  });

  it('loads ink-gesture.rig.json directly from the repository fixtures', () => {
    expect(FIXTURE_RIG_JSON).toBe(readFileSync(RIG_PATH, 'utf8'));
    const rig = JSON.parse(FIXTURE_RIG_JSON) as {
      format?: string;
      version?: number;
      source?: { sha256?: string; embeddedSvg?: string | null };
    };
    expect(rig.format).toBe('big-rig');
    expect(rig.version).toBe(2);
    expect(rig.source?.sha256).toBe(
      '68e26c4aef0382cfa66215069b18f3907c8bce9509cc8f3c129a64ae85776954',
    );
    expect(rig.source?.embeddedSvg).toBeNull();
  });
});
