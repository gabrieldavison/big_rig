#!/usr/bin/env node
/**
 * Regenerate the deliverable example fixtures through the public core pipeline:
 *
 *   fixtures/ink-gesture.rig.json   paired `big-rig` v1 document (no embedded SVG)
 *   fixtures/ink-gesture.posed.svg  posed vector export of the saved rig
 *
 * The editor, runtime example, and this script all use the same core entry
 * points (`createSession` → `addPin`/`setPinPosition` → `serializeRig` /
 * `exportSVG`). No path data or rig field is hand-authored here.
 *
 * Usage (core must be built first so the workspace ESM entry resolves):
 *
 *   npm run build
 *   node scripts/generate-example-fixtures.mjs
 *
 * `createdAt` is pinned so repeated runs are byte-identical. The core test
 * `packages/core/test/rig/example-fixtures.test.ts` regenerates both files and
 * fails if they differ from the committed versions.
 */

import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

import { createSession } from '../packages/core/dist/index.js';

/** Fixed timestamp so the committed rig JSON is deterministic. */
const CREATED_AT = '2026-10-20T00:00:00.000Z';

const SOURCE_URL = new URL('../fixtures/ink-gesture.svg', import.meta.url);
const RIG_URL = new URL('../fixtures/ink-gesture.rig.json', import.meta.url);
const POSED_URL = new URL('../fixtures/ink-gesture.posed.svg', import.meta.url);

/**
 * Pin order defines the stable IDs (`pin-1` … `pin-6`). Pins at the ends of the
 * thick ink limbs are deliberately placed at triangle centroids rather than on
 * existing mesh vertices; the M2 review found that vertex-adjacent insertions
 * create slivers. `position` differs from `rest` for the posed limbs.
 */
const PINS = [
  {
    name: 'Torso',
    rest: [38.359, 36.482],
    position: [38.359, 36.482],
    fixed: true,
  },
  {
    name: 'Chest',
    rest: [34.5, 31.5],
    position: [34.5, 31.5],
    fixed: true,
  },
  {
    name: 'Right Hand',
    rest: [62.333, 4.333],
    position: [57.333, 7.833],
  },
  {
    name: 'Left Hand',
    rest: [16.5, 5],
    position: [26, 3],
  },
  {
    name: 'Left Leg',
    rest: [30.391, 55.758],
    position: [27.891, 60.758],
  },
  {
    name: 'Right Foot',
    rest: [35.5, 68.5],
    position: [38, 66],
  },
];

function samePosition(a, b) {
  return a[0] === b[0] && a[1] === b[1];
}

async function main() {
  const svg = await readFile(SOURCE_URL, 'utf8');

  // Real import path: sanitize → parse → mesh generation. The committed fixture
  // predates the outer-cage default, so pin it to the legacy ink cage and MLS.
  // `maxIterations: 10` is pinned explicitly: this fixture predates the 64
  // default and is an old-rig compatibility proof. `influence: 'local'` is also
  // pinned: MLS ignores it, but it records the pre-whole-layer provenance and
  // keeps the committed fixture byte-identical after the default became layer.
  const session = await createSession({
    svg,
    source: { fileName: 'ink-gesture.svg' },
    mesh: { cage: 'ink' },
    solver: { type: 'mls', maxIterations: 10, influence: 'local' },
  });

  for (const [index, spec] of PINS.entries()) {
    const pin = session.addPin({
      x: spec.rest[0],
      y: spec.rest[1],
      name: spec.name,
      fixed: spec.fixed === true,
    });
    assert.equal(pin.id, `pin-${index + 1}`, `${spec.name} received ${pin.id}`);
    assert.equal(pin.rest.x, spec.rest[0], `${spec.name} rest x was snapped`);
    assert.equal(pin.rest.y, spec.rest[1], `${spec.name} rest y was snapped`);
    if (!samePosition(spec.position, spec.rest)) {
      session.setPinPosition(pin.id, spec.position[0], spec.position[1]);
    }
  }

  const field = session.solve();
  assert.equal(field.isIdentity, false, 'the example pose must not be the identity');
  assert.deepEqual(
    session.warnings,
    [],
    `the example pose must be warning-free, received: ${session.warnings
      .map((warning) => warning.code)
      .join(', ')}`,
  );

  const rig = await session.serializeRig({
    fileName: 'ink-gesture.svg',
    createdAt: CREATED_AT,
  });
  assert.equal(rig.source.embeddedSvg, null, 'paired mode must not embed the SVG');

  // Match the editor's Save Rig formatting (two-space JSON plus final newline).
  const rigText = `${JSON.stringify(rig, null, 2)}\n`;
  const posedSvg = session.exportSVG();

  await writeFile(RIG_URL, rigText, 'utf8');
  await writeFile(POSED_URL, posedSvg, 'utf8');

  const summary = {
    source: 'fixtures/ink-gesture.svg',
    sourceSha256: rig.source.sha256,
    viewBox: rig.source.viewBox,
    mesh: `${session.mesh.vertices.length} vertices / ${session.mesh.triangles.length} triangles`,
    solver: rig.solver,
    pins: session.pins.map((pin) => ({
      id: pin.id,
      name: pin.name,
      fixed: pin.fixed,
      rest: [pin.rest.x, pin.rest.y],
      position: [pin.position.x, pin.position.y],
      meshVertex: pin.meshVertex,
    })),
    rigBytes: Buffer.byteLength(rigText),
    posedSvgBytes: Buffer.byteLength(posedSvg),
  };

  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
}

await main();
