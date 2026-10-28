#!/usr/bin/env node
/**
 * Regenerate the deliverable example fixtures through the public core pipeline.
 *
 *   fixtures/ink-gesture.rig.json    `big-rig` v3 project (one embedded layer)
 *   fixtures/ink-gesture.posed.svg   combined `exportProjectSVG` of that project
 *   fixtures/simple/first.rig.json   v3 project, embedded `first.svg`
 *   fixtures/simple/tree.rig.json    v3 project, embedded `tree.svg`
 *
 * Every fixture is a v3 project with its source embedded; there is no paired
 * SVG mode. The three outputs are generated from the same public entry points
 * (`createSession` → `addPin`/`setPinPosition`/`createGroup` → `createRigProject`
 * → `serializeProject` / `exportProjectSVG`). No path data or rig field is
 * hand-authored here.
 *
 * The `simple/` pin, group, solver, and generator-option constants below are an
 * authoring-time copy of the values that used to live in the committed v2 files.
 * This script never reads the v2 rigs at runtime.
 *
 * Usage (core must be built first so the workspace ESM entry resolves):
 *
 *   npm run build --workspace @big-rig/core
 *   node scripts/generate-example-fixtures.mjs
 *
 * `createdAt` is pinned so repeated runs are byte-identical.
 */

import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

import {
  createRigProject,
  createSession,
  exportProjectSVG,
  serializeProject,
} from '../packages/core/dist/index.js';

/** Fixed timestamp so the committed project JSON is deterministic. */
const CREATED_AT = '2026-10-20T00:00:00.000Z';

const INK_SOURCE_URL = new URL('../fixtures/ink-gesture.svg', import.meta.url);
const INK_RIG_URL = new URL('../fixtures/ink-gesture.rig.json', import.meta.url);
const INK_POSED_URL = new URL('../fixtures/ink-gesture.posed.svg', import.meta.url);
const FIRST_SOURCE_URL = new URL('../fixtures/simple/first.svg', import.meta.url);
const FIRST_RIG_URL = new URL('../fixtures/simple/first.rig.json', import.meta.url);
const TREE_SOURCE_URL = new URL('../fixtures/simple/tree.svg', import.meta.url);
const TREE_RIG_URL = new URL('../fixtures/simple/tree.rig.json', import.meta.url);

/**
 * `[name, restX, restY, positionX, positionY, fixed, strength, expectedMeshVertex]`.
 *
 * Pin order defines the stable IDs (`pin-1` …). The ink pins are deliberately
 * placed at triangle centroids rather than on existing mesh vertices; the M2
 * review found that vertex-adjacent insertions create slivers. `position`
 * differs from `rest` for the posed limbs.
 */
const INK_PINS = [
  ['Torso', 38.359, 36.482, 38.359, 36.482, true, 1, 1371],
  ['Chest', 34.5, 31.5, 34.5, 31.5, true, 1, 1372],
  ['Right Hand', 62.333, 4.333, 57.333, 7.833, false, 1, 1373],
  ['Left Hand', 16.5, 5, 26, 3, false, 1, 1374],
  ['Left Leg', 30.391, 55.758, 27.891, 60.758, false, 1, 1375],
  ['Right Foot', 35.5, 68.5, 38, 66, false, 1, 1376],
];

const INK_GROUPS = [
  { name: 'Hands', pinIds: ['pin-3', 'pin-4'] },
  { name: 'Lower Body', pinIds: ['pin-5', 'pin-6'] },
];

/** Authoring-time copy from the former `fixtures/simple/first.rig.json`. */
const FIRST_PINS = [
  ['Pin 1', 73.07295227050781, 449.59771728515625, 73.07295227050781, 449.59771728515625, false, 1, 7301],
  ['Pin 2', 59.44877624511719, 2452.35107421875, 59.44877624511719, 2452.35107421875, false, 1, 7302],
  ['Pin 3', 2225.692138671875, 322.4387512207031, 2225.692138671875, 322.4387512207031, false, 1, 7303],
  ['Pin 4', 2130.322998046875, 1121.7235107421875, 2130.322998046875, 1121.7235107421875, false, 1, 7304],
  ['Pin 5', 499.963623046875, 1176.22021484375, 499.963623046875, 1176.22021484375, false, 1, 7305],
  ['Pin 6', 341.01495361328125, 1907.3841552734375, 341.01495361328125, 1907.3841552734375, false, 1, 7306],
  ['Pin 7', 2520.882568359375, 1584.9454345703125, 2520.882568359375, 1584.9454345703125, false, 1, 7307],
  ['Pin 8', 2520.882568359375, 535.8841552734375, 2520.882568359375, 535.8841552734375, false, 1, 7308],
  ['Pin 9', 1049.471923828125, 1353.33447265625, 1049.471923828125, 1353.33447265625, false, 1, 7309],
  ['Pin 10', 1776.094482421875, 1357.8758544921875, 1776.094482421875, 1357.8758544921875, false, 1, 7310],
  ['Pin 11', 2145.2157913352185, 1439.066047769718, 2145.2157913352185, 1439.066047769718, false, 1, 7311],
  ['Pin 12', 1368.5215446913917, 1583.0108656940747, 1368.5215446913917, 1583.0108656940747, false, 1, 7312],
  ['Pin 13', 1352.5153766299923, 1377.2627348924095, 1352.5153766299923, 1377.2627348924095, false, 1, 7313],
  ['Pin 14', 1507.572939234713, 1419.383619145034, 1507.572939234713, 1419.383619145034, false, 1, 7314],
  ['Pin 15', 1660.1607006933773, 1796.2640338464414, 1660.1607006933773, 1796.2640338464414, false, 1, 7315],
  ['Pin 16', 1319.5563290538619, 1796.2640309116673, 1319.5563290538619, 1796.2640309116673, false, 1, 7316],
  ['Pin 17', 36.741764068603516, 1416.9139404296875, 36.741764068603516, 1416.9139404296875, false, 1, 7317],
  ['Pin 18', 667.9951171875, 1180.7615966796875, 667.9951171875, 1180.7615966796875, false, 1, 7318],
];

const FIRST_GROUPS = [
  { name: 'right_wall', pinIds: ['pin-3', 'pin-4', 'pin-7', 'pin-8', 'pin-11'] },
  { name: 'left_wall', pinIds: ['pin-1', 'pin-2', 'pin-17'] },
  { name: 'horizon_line', pinIds: ['pin-18', 'pin-9', 'pin-10', 'pin-13', 'pin-14'] },
];

const FIRST_MESH_OPTIONS = {
  rasterResolution: 2048,
  dilation: 15,
  simplifyTolerance: 2,
  targetEdgeLength: 20,
  minHoleArea: 0.02,
  maxComponents: 128,
  cage: 'outer',
};

const FIRST_SOLVER = {
  maxIterations: 100,
  tolerance: 1e-4,
  weights: 'uniform',
  influenceRadius: 'auto',
  influence: 'layer',
};

const FIRST_MESH = { vertices: 7319, triangles: 12376 };

/** Authoring-time copy from the former `fixtures/simple/tree.rig.json`. */
const TREE_PINS = [
  ['Pin 1', 3.27480411529541, 2251.311279296875, 3.27480411529541, 2251.311279296875, false, 1, 1670],
  ['Pin 2', 454.4304504394531, 2135.172119140625, 454.4304504394531, 2135.172119140625, false, 1, 1671],
  ['Pin 3', 1048.5264892578125, 2027.9669189453125, 1048.5264892578125, 2027.9669189453125, false, 1, 1672],
  ['Pin 4', 1365.675537109375, 2264.7119140625, 1365.675537109375, 2264.7119140625, false, 1, 1673],
  ['Pin 5', 2330.523193359375, 2394.251708984375, 2312.655517578125, 2394.251708984375, false, 1, 1674],
  ['Pin 6', 409.7044307845962, 1429.449527588014, 409.7615661621094, 1429.4039306640625, false, 1, 1675],
  ['Pin 7', 1128.8663327384716, 1362.3821914210607, 1128.930419921875, 1362.400634765625, false, 1, 1676],
  ['Pin 8', 784.8525966696216, 361.83662899763885, 789.447021484375, 364.05133056640625, false, 1, 1677],
];

const TREE_GROUPS = [
  { name: 'ground', pinIds: ['pin-1', 'pin-2', 'pin-3', 'pin-4', 'pin-5'] },
  { name: 'treetop', pinIds: ['pin-8'] },
];

const TREE_MESH_OPTIONS = {
  rasterResolution: 2048,
  dilation: 10,
  simplifyTolerance: 2,
  targetEdgeLength: 40,
  minHoleArea: 0.02,
  maxComponents: 128,
  cage: 'outer',
};

const TREE_SOLVER = {
  maxIterations: 400,
  tolerance: 1e-4,
  weights: 'uniform',
  influenceRadius: 'auto',
  influence: 'layer',
};

const TREE_MESH = { vertices: 1678, triangles: 2453 };

const INK_MESH = { vertices: 1377, triangles: 2154 };

function samePosition(spec) {
  return spec[3] === spec[1] && spec[4] === spec[2];
}

function addPins(session, specs) {
  for (const [index, spec] of specs.entries()) {
    const [name, restX, restY, positionX, positionY, fixed, strength, meshVertex] = spec;
    const pin = session.addPin({
      x: restX,
      y: restY,
      name,
      fixed,
      strength,
    });
    assert.equal(pin.id, `pin-${index + 1}`, `${name} received ${pin.id}`);
    assert.equal(pin.rest.x, restX, `${name} rest x was snapped`);
    assert.equal(pin.rest.y, restY, `${name} rest y was snapped`);
    assert.equal(pin.meshVertex, meshVertex, `${name} mesh vertex changed`);
    if (!samePosition(spec)) {
      session.setPinPosition(pin.id, positionX, positionY);
      assert.deepEqual(
        [session.pins[index].position.x, session.pins[index].position.y],
        [positionX, positionY],
        `${name} saved position changed`,
      );
    }
  }
}

function addGroups(session, specs) {
  for (const [index, spec] of specs.entries()) {
    const names = spec.pinIds.map((id) => {
      const pin = session.pins.find((candidate) => candidate.id === id);
      assert.ok(pin, `missing ${id} for group ${spec.name}`);
      return pin.name;
    });
    const group = session.createGroup(spec.name, names);
    assert.equal(group.id, `group-${index + 1}`, `${spec.name} received ${group.id}`);
    assert.deepEqual(group.pinIds, spec.pinIds, `${spec.name} membership changed`);
  }
}

function assertMesh(session, expected, label) {
  assert.equal(
    session.mesh.vertices.length,
    expected.vertices,
    `${label} vertex count changed`,
  );
  assert.equal(
    session.mesh.triangles.length,
    expected.triangles,
    `${label} triangle count changed`,
  );
}

function buildProject(session, layerName, fileName) {
  const tuple = session.source.viewBox;
  assert.ok(tuple, `${layerName} has no viewBox`);
  const viewBox = {
    x: tuple[0],
    y: tuple[1],
    width: tuple[2],
    height: tuple[3],
  };
  return createRigProject({
    artboard: viewBox,
    layers: [
      {
        id: 'layer-1',
        name: layerName,
        visible: true,
        placement: { x: 0, y: 0, scale: 1 },
        fileName,
        viewBox,
        session,
      },
    ],
  });
}

async function writeProject(url, document) {
  // Match the editor's Save Project formatting (two-space JSON + final newline).
  const text = `${JSON.stringify(document, null, 2)}\n`;
  await writeFile(url, text, 'utf8');
  return Buffer.byteLength(text);
}

function sessionSummary(session, viewBox, rigBytes, posedSvgBytes = 0) {
  return {
    viewBox,
    mesh: `${session.mesh.vertices.length} vertices / ${session.mesh.triangles.length} triangles`,
    pins: session.pins.map((pin) => ({
      id: pin.id,
      name: pin.name,
      fixed: pin.fixed,
      rest: [pin.rest.x, pin.rest.y],
      position: [pin.position.x, pin.position.y],
      meshVertex: pin.meshVertex,
    })),
    groups: session.groups.map((group) => ({
      id: group.id,
      name: group.name,
      pinIds: [...group.pinIds],
    })),
    rigBytes,
    posedSvgBytes,
  };
}

async function buildInk() {
  const svg = await readFile(INK_SOURCE_URL, 'utf8');
  const session = await createSession({
    svg,
    source: { fileName: 'ink-gesture.svg' },
    mesh: { cage: 'ink' },
  });
  addPins(session, INK_PINS);
  addGroups(session, INK_GROUPS);
  assertMesh(session, INK_MESH, 'ink-gesture');

  const field = session.solve();
  assert.equal(field.isIdentity, false, 'the example pose must not be the identity');
  assert.deepEqual(
    session.warnings.map((warning) => warning.code),
    ['arap-inverted-triangles'],
    `unexpected example-pose warnings: ${session.warnings
      .map((warning) => warning.code)
      .join(', ')}`,
  );

  const project = buildProject(session, 'ink-gesture', 'ink-gesture.svg');
  const document = await serializeProject(project, { createdAt: CREATED_AT });
  const posedSvg = exportProjectSVG(project).svg;
  assert.ok(document.layers[0].source.embeddedSvg.length > 0, 'ink source was not embedded');

  const rigBytes = await writeProject(INK_RIG_URL, document);
  await writeFile(INK_POSED_URL, posedSvg, 'utf8');
  return sessionSummary(session, document.artboard.viewBox, rigBytes, Buffer.byteLength(posedSvg));
}

async function buildSimple({
  sourceUrl,
  rigUrl,
  fileName,
  layerName,
  meshOptions,
  solver,
  pins,
  groups,
  expectedMesh,
}) {
  const svg = await readFile(sourceUrl, 'utf8');
  const session = await createSession({
    svg,
    source: { fileName },
    mesh: meshOptions,
    solver,
  });
  addPins(session, pins);
  addGroups(session, groups);
  assertMesh(session, expectedMesh, layerName);

  const project = buildProject(session, layerName, fileName);
  const document = await serializeProject(project, { createdAt: CREATED_AT });
  assert.ok(document.layers[0].source.embeddedSvg.length > 0, `${layerName} source was not embedded`);

  const rigBytes = await writeProject(rigUrl, document);
  return sessionSummary(session, document.artboard.viewBox, rigBytes);
}

async function main() {
  const ink = await buildInk();
  const first = await buildSimple({
    sourceUrl: FIRST_SOURCE_URL,
    rigUrl: FIRST_RIG_URL,
    fileName: 'first.svg',
    layerName: 'first',
    meshOptions: FIRST_MESH_OPTIONS,
    solver: FIRST_SOLVER,
    pins: FIRST_PINS,
    groups: FIRST_GROUPS,
    expectedMesh: FIRST_MESH,
  });
  const tree = await buildSimple({
    sourceUrl: TREE_SOURCE_URL,
    rigUrl: TREE_RIG_URL,
    fileName: 'tree.svg',
    layerName: 'tree',
    meshOptions: TREE_MESH_OPTIONS,
    solver: TREE_SOLVER,
    pins: TREE_PINS,
    groups: TREE_GROUPS,
    expectedMesh: TREE_MESH,
  });

  process.stdout.write(
    `${JSON.stringify(
      {
        createdAt: CREATED_AT,
        inkGesture: ink,
        first,
        tree,
      },
      null,
      2,
    )}\n`,
  );
}

await main();
