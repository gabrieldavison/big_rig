/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MESH_OPTIONS,
  DEFAULT_SOLVER_OPTIONS,
  INFLUENCE_FALLOFF_BAND_RATIO,
  INFLUENCE_RADIUS_EDGE_MULTIPLIER,
  generateMesh,
  influenceBandInnerRadius,
  meshBounds,
  parseSvg,
  prepareArap,
  resolveInfluenceRadius,
  solveArap,
  stepArap,
  type MeshData,
  type Pin,
  type SolverOptions,
  type Vec2,
} from '../../src/index';

function readFixture(): string {
  return readFileSync(
    new URL('../../../../fixtures/ink-gesture.svg', import.meta.url),
    'utf8',
  );
}

const fixtureMesh = generateMesh(parseSvg(readFixture()));

function makeMesh(vertices: Vec2[], triangles: [number, number, number][]): MeshData {
  return {
    vertices,
    triangles,
    generator: {
      name: 'synthetic',
      version: 1,
      options: { ...DEFAULT_MESH_OPTIONS },
    },
    stats: {
      vertexCount: vertices.length,
      triangleCount: triangles.length,
      bbox: meshBounds(vertices),
      components: 1,
    },
    warnings: [],
  };
}

function gridMesh(columns: number, rows: number, spacing = 1): MeshData {
  const vertices: Vec2[] = [];
  const vertexIndex = (column: number, row: number): number => row * (columns + 1) + column;
  for (let row = 0; row <= rows; row += 1) {
    for (let column = 0; column <= columns; column += 1) {
      vertices.push({ x: column * spacing, y: row * spacing });
    }
  }
  const triangles: [number, number, number][] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const topLeft = vertexIndex(column, row);
      const topRight = vertexIndex(column + 1, row);
      const bottomLeft = vertexIndex(column, row + 1);
      const bottomRight = vertexIndex(column + 1, row + 1);
      triangles.push([topLeft, topRight, bottomRight]);
      triangles.push([topLeft, bottomRight, bottomLeft]);
    }
  }
  return makeMesh(vertices, triangles);
}

function nearestVertex(mesh: MeshData, point: Vec2): number {
  let bestIndex = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < mesh.vertices.length; index += 1) {
    const vertex = mesh.vertices[index]!;
    const distance = (vertex.x - point.x) ** 2 + (vertex.y - point.y) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  }
  return bestIndex;
}

function pinAt(
  mesh: MeshData,
  id: string,
  meshVertex: number,
  patch: { position?: Vec2; fixed?: boolean; strength?: number } = {},
): Pin {
  const rest = mesh.vertices[meshVertex]!;
  const position = patch.position ?? rest;
  return {
    id,
    name: id,
    rest: { x: rest.x, y: rest.y },
    position: { x: position.x, y: position.y },
    fixed: patch.fixed ?? false,
    strength: patch.strength ?? 1,
    meshVertex,
  };
}

function options(patch: Partial<SolverOptions> = {}): SolverOptions {
  // These region/band tests exercise the opt-in local mode explicitly.
  return { influence: 'local', ...patch };
}

function restPositions(mesh: MeshData): Float64Array {
  const positions = new Float64Array(mesh.vertices.length * 2);
  for (let vertex = 0; vertex < mesh.vertices.length; vertex += 1) {
    const rest = mesh.vertices[vertex]!;
    positions[vertex * 2] = rest.x;
    positions[vertex * 2 + 1] = rest.y;
  }
  return positions;
}

function displacement(positions: Float64Array, mesh: MeshData, vertex: number): Vec2 {
  const rest = mesh.vertices[vertex]!;
  return {
    x: positions[vertex * 2]! - rest.x,
    y: positions[vertex * 2 + 1]! - rest.y,
  };
}

function distanceToOwners(mesh: MeshData, vertex: number, owners: readonly Pin[]): number {
  const rest = mesh.vertices[vertex]!;
  let distance = Number.POSITIVE_INFINITY;
  for (const owner of owners) {
    distance = Math.min(distance, Math.hypot(rest.x - owner.rest.x, rest.y - owner.rest.y));
  }
  return distance;
}

/** Fixture pose from the investigation: fixed torso anchor + right-hand pin. */
function dragFixture(drag: number): { pins: readonly Pin[]; anchor: number; hand: number } {
  const bbox = fixtureMesh.stats.bbox;
  const center = {
    x: (bbox.minX + bbox.maxX) / 2,
    y: (bbox.minY + bbox.maxY) / 2,
  };
  const anchor = nearestVertex(fixtureMesh, center);
  const hand = nearestVertex(fixtureMesh, { x: 62.333, y: 4.333 });
  const handRest = fixtureMesh.vertices[hand]!;
  const pins = [
    pinAt(fixtureMesh, 'pin-anchor', anchor, { fixed: true }),
    pinAt(fixtureMesh, 'pin-hand', hand, {
      position: { x: handRest.x, y: handRest.y + drag },
    }),
  ];
  return { pins, anchor, hand };
}

describe('ARAP influence region', () => {
  it('freezes vertices outside the radius bitwise and removes far-field motion', () => {
    const drag = 20;
    const { pins } = dragFixture(drag);
    const settings = options();
    const radius = resolveInfluenceRadius(settings, fixtureMesh);
    const inner = influenceBandInnerRadius(radius);
    expect(radius).toBe(INFLUENCE_RADIUS_EDGE_MULTIPLIER * fixtureMesh.generator.options.targetEdgeLength);
    expect(inner).toBeCloseTo(radius * (1 - INFLUENCE_FALLOFF_BAND_RATIO), 10);

    const restricted = solveArap({ restMesh: fixtureMesh, pins, options: settings });
    const global = solveArap({
      restMesh: fixtureMesh,
      pins,
      options: options({ influenceRadius: 1e9 }),
    });
    const prepared = prepareArap(fixtureMesh, pins, settings);
    const owners = pins.filter((pin) => !pin.fixed);
    expect(prepared.region.active).toBe(true);
    expect(prepared.region.radius).toBe(radius);
    expect(prepared.region.bandInnerRadius).toBe(inner);
    expect(prepared.region.ownerVertices).toEqual(owners.map((pin) => pin.meshVertex));

    let farFieldBefore = 0;
    let farFieldAfter = 0;
    let farFieldCount = 0;
    let frozenCount = 0;
    for (let vertex = 0; vertex < fixtureMesh.vertices.length; vertex += 1) {
      const distance = distanceToOwners(fixtureMesh, vertex, owners);
      if (distance > radius) {
        frozenCount += 1;
        const rest = fixtureMesh.vertices[vertex]!;
        expect(restricted.positions[vertex * 2]).toBe(rest.x);
        expect(restricted.positions[vertex * 2 + 1]).toBe(rest.y);
      }
      if (distance > 40) {
        farFieldCount += 1;
        farFieldBefore += Math.hypot(
          global.positions[vertex * 2]! - fixtureMesh.vertices[vertex]!.x,
          global.positions[vertex * 2 + 1]! - fixtureMesh.vertices[vertex]!.y,
        );
        farFieldAfter += Math.hypot(
          restricted.positions[vertex * 2]! - fixtureMesh.vertices[vertex]!.x,
          restricted.positions[vertex * 2 + 1]! - fixtureMesh.vertices[vertex]!.y,
        );
      }
    }

    expect(frozenCount).toBe(prepared.region.frozenVertexCount);
    expect(farFieldCount).toBeGreaterThan(0);
    expect(farFieldAfter).toBe(0);
    const beforePercent = (farFieldBefore / farFieldCount / drag) * 100;
    expect(beforePercent).toBeGreaterThan(0);
    // The converged whole-layer ARAP far field (>40u) is 46.62% of the drag with
    // the scale-relative default; locality removes it.
    expect(beforePercent).toBeCloseTo(46.62, 1);

    // eslint-disable-next-line no-console
    console.log(
      'ARAP region locality:',
      `radius ${radius}`,
      `band inner ${inner.toFixed(3)}`,
      `free ${prepared.region.freeVertexCount}`,
      `band ${prepared.region.bandVertexCount}`,
      `frozen ${prepared.region.frozenVertexCount}`,
      `far-field (>40u) before ${beforePercent.toFixed(2)}%`,
      'after 0.00%',
    );
  });

  it('solves the whole layer globally in layer mode and moves the far field', () => {
    const drag = 20;
    const { pins } = dragFixture(drag);
    const localOptions = options();
    const layerOptions = options({ influence: 'layer' });
    const globalOptions = options({ influenceRadius: 1e9 });

    const local = solveArap({ restMesh: fixtureMesh, pins, options: localOptions });
    const layer = solveArap({ restMesh: fixtureMesh, pins, options: layerOptions });
    const global = solveArap({ restMesh: fixtureMesh, pins, options: globalOptions });
    // Whole-layer mode is exactly the pre-region global ARAP solve: same
    // positions as an explicit radius that freezes no vertex.
    expect(Array.from(layer.positions)).toEqual(Array.from(global.positions));

    // Omitting `influence` resolves to the whole-layer default in both the
    // prepared and one-shot solver entry points.
    const implicitOptions: SolverOptions = {};
    const implicitLayer = solveArap({
      restMesh: fixtureMesh,
      pins,
      options: implicitOptions,
    });
    expect(Array.from(implicitLayer.positions)).toEqual(Array.from(layer.positions));
    const implicitPrepared = prepareArap(fixtureMesh, pins, implicitOptions);
    expect(implicitPrepared.region.active).toBe(false);

    const layerPrepared = prepareArap(fixtureMesh, pins, layerOptions);
    expect(layerPrepared.region.active).toBe(false);
    expect(layerPrepared.region.freeVertexCount).toBe(0);
    expect(layerPrepared.region.bandVertexCount).toBe(0);
    expect(layerPrepared.region.frozenVertexCount).toBe(0);
    expect(layerPrepared.region.ownerVertices).toEqual([]);
    // The resolved radius is kept as a diagnostic only and is not applied.
    expect(layerPrepared.region.radius).toBe(
      resolveInfluenceRadius(layerOptions, fixtureMesh),
    );
    const localPrepared = prepareArap(fixtureMesh, pins, localOptions);
    expect(localPrepared.region.active).toBe(true);

    const owners = pins.filter((pin) => !pin.fixed);
    let farFieldCount = 0;
    let localFarField = 0;
    let layerFarField = 0;
    for (let vertex = 0; vertex < fixtureMesh.vertices.length; vertex += 1) {
      const distance = distanceToOwners(fixtureMesh, vertex, owners);
      if (distance <= 40) continue;
      farFieldCount += 1;
      const rest = fixtureMesh.vertices[vertex]!;
      localFarField += Math.hypot(
        local.positions[vertex * 2]! - rest.x,
        local.positions[vertex * 2 + 1]! - rest.y,
      );
      layerFarField += Math.hypot(
        layer.positions[vertex * 2]! - rest.x,
        layer.positions[vertex * 2 + 1]! - rest.y,
      );
    }

    expect(farFieldCount).toBeGreaterThan(0);
    expect(localFarField).toBe(0);
    expect(layerFarField).toBeGreaterThan(0);
    const layerPercent = (layerFarField / farFieldCount / drag) * 100;
    // The whole-layer far field matches the converged global ARAP value with the
    // scale-relative default.
    expect(layerPercent).toBeCloseTo(46.62, 1);

    // eslint-disable-next-line no-console
    console.log(
      'whole-layer one-pin far field:',
      `>40u vertices ${farFieldCount}`,
      `local ${(localFarField / farFieldCount).toFixed(3)} units (0.00%)`,
      `layer ${(layerFarField / farFieldCount).toFixed(3)} units (${layerPercent.toFixed(2)}% of drag)`,
    );
  });

  it('rejects an influence mode change without re-preparing', () => {
    const { pins } = dragFixture(20);
    const localOptions = options();
    const layerOptions = options({ influence: 'layer' });
    const localPrepared = prepareArap(fixtureMesh, pins, localOptions);
    expect(localPrepared.region.active).toBe(true);
    expect(() => stepArap(localPrepared, pins, layerOptions)).toThrow(RangeError);
    expect(() => stepArap(localPrepared, pins, layerOptions)).toThrow(/influence region/);

    const layerPrepared = prepareArap(fixtureMesh, pins, layerOptions);
    expect(layerPrepared.region.active).toBe(false);
    expect(() => stepArap(layerPrepared, pins, localOptions)).toThrow(/influence region/);
    const returned = stepArap(layerPrepared, pins, layerOptions, {
      previous: restPositions(fixtureMesh),
    });
    expect(returned.positions).toHaveLength(fixtureMesh.vertices.length * 2);
  });

  it('records whole-layer far-field movement on the three-pin review pose', () => {
    const bbox = fixtureMesh.stats.bbox;
    const center = { x: (bbox.minX + bbox.maxX) / 2, y: (bbox.minY + bbox.maxY) / 2 };
    const anchor = nearestVertex(fixtureMesh, center);
    const hand = nearestVertex(fixtureMesh, { x: 62.333, y: 4.333 });
    const leg = nearestVertex(fixtureMesh, { x: 30.391, y: 55.758 });
    const handRest = fixtureMesh.vertices[hand]!;
    const legRest = fixtureMesh.vertices[leg]!;
    const pins = [
      pinAt(fixtureMesh, 'pin-anchor', anchor, { fixed: true }),
      pinAt(fixtureMesh, 'pin-hand', hand, {
        position: { x: handRest.x - 5, y: handRest.y + 3.5 },
      }),
      pinAt(fixtureMesh, 'pin-leg', leg, {
        position: { x: legRest.x - 2.5, y: legRest.y + 5 },
      }),
    ];
    const local = solveArap({ restMesh: fixtureMesh, pins, options: options() });
    const layerOptions = options({ influence: 'layer' });
    const layer = solveArap({ restMesh: fixtureMesh, pins, options: layerOptions });
    const global = solveArap({
      restMesh: fixtureMesh,
      pins,
      options: options({ influenceRadius: 1e9 }),
    });
    expect(Array.from(layer.positions)).toEqual(Array.from(global.positions));

    const owners = pins.filter((pin) => !pin.fixed);
    let farFieldCount = 0;
    let localFarField = 0;
    let layerFarField = 0;
    let maxLayerFarField = 0;
    for (let vertex = 0; vertex < fixtureMesh.vertices.length; vertex += 1) {
      const distance = distanceToOwners(fixtureMesh, vertex, owners);
      if (distance <= 40) continue;
      farFieldCount += 1;
      const rest = fixtureMesh.vertices[vertex]!;
      localFarField += Math.hypot(
        local.positions[vertex * 2]! - rest.x,
        local.positions[vertex * 2 + 1]! - rest.y,
      );
      const layerDistance = Math.hypot(
        layer.positions[vertex * 2]! - rest.x,
        layer.positions[vertex * 2 + 1]! - rest.y,
      );
      layerFarField += layerDistance;
      maxLayerFarField = Math.max(maxLayerFarField, layerDistance);
    }

    expect(farFieldCount).toBeGreaterThan(0);
    expect(localFarField).toBe(0);
    expect(layerFarField).toBeGreaterThan(0);

    // eslint-disable-next-line no-console
    console.log(
      'whole-layer review-pose far field:',
      `>40u vertices ${farFieldCount}`,
      `local mean ${(localFarField / farFieldCount).toFixed(4)} units`,
      `layer mean ${(layerFarField / farFieldCount).toFixed(4)} units`,
      `layer max ${maxLayerFarField.toFixed(4)} units`,
    );
  });

  it('keeps the falloff band continuous at its inner and outer edges', () => {
    const { pins } = dragFixture(20);
    const settings = options();
    const radius = resolveInfluenceRadius(settings, fixtureMesh);
    const inner = influenceBandInnerRadius(radius);
    const owners = pins.filter((pin) => !pin.fixed);
    const result = solveArap({ restMesh: fixtureMesh, pins, options: settings });

    const inBand = (distance: number): boolean => distance > inner && distance <= radius;
    const inFree = (distance: number): boolean => distance <= inner;
    const inFrozen = (distance: number): boolean => distance > radius;

    const seen = new Set<string>();
    let maxBoundaryJump = 0;
    let maxBandEdgeJump = 0;
    for (const triangle of fixtureMesh.triangles) {
      for (let corner = 0; corner < 3; corner += 1) {
        const a = triangle[corner]!;
        const b = triangle[(corner + 1) % 3]!;
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const distanceA = distanceToOwners(fixtureMesh, a, owners);
        const distanceB = distanceToOwners(fixtureMesh, b, owners);
        const displacementA = displacement(result.positions, fixtureMesh, a);
        const displacementB = displacement(result.positions, fixtureMesh, b);
        const jump = Math.hypot(displacementA.x - displacementB.x, displacementA.y - displacementB.y);
        if (inBand(distanceA) || inBand(distanceB)) {
          maxBandEdgeJump = Math.max(maxBandEdgeJump, jump);
        }
        const boundary =
          (inBand(distanceA) && (inFree(distanceB) || inFrozen(distanceB))) ||
          (inBand(distanceB) && (inFree(distanceA) || inFrozen(distanceA)));
        if (boundary) maxBoundaryJump = Math.max(maxBoundaryJump, jump);
      }
    }

    // Bound derived from the measured value on this fixture: no crease spike
    // above twice the widest edge length. Recorded numbers are logged below.
    const documentedBound = 6;
    expect(maxBoundaryJump).toBeLessThan(documentedBound);
    expect(maxBandEdgeJump).toBeLessThan(documentedBound * 2);

    // eslint-disable-next-line no-console
    console.log(
      'ARAP band continuity:',
      `max boundary edge jump ${maxBoundaryJump.toFixed(4)}`,
      `max band-adjacent edge jump ${maxBandEdgeJump.toFixed(4)}`,
      `documented bound ${documentedBound}`,
    );
  });

  it('keeps an already-posed pin and its region while another pin is dragged', () => {
    const bbox = fixtureMesh.stats.bbox;
    const center = { x: (bbox.minX + bbox.maxX) / 2, y: (bbox.minY + bbox.maxY) / 2 };
    const anchor = nearestVertex(fixtureMesh, center);
    const hand = nearestVertex(fixtureMesh, { x: 62.333, y: 4.333 });
    const leg = nearestVertex(fixtureMesh, { x: 30.391, y: 55.758 });
    const handRest = fixtureMesh.vertices[hand]!;
    const legRest = fixtureMesh.vertices[leg]!;
    const settings = options();
    const radius = resolveInfluenceRadius(settings, fixtureMesh);

    const poseA = [
      pinAt(fixtureMesh, 'pin-anchor', anchor, { fixed: true }),
      pinAt(fixtureMesh, 'pin-hand', hand, {
        position: { x: handRest.x - 2, y: handRest.y + 2 },
      }),
      pinAt(fixtureMesh, 'pin-leg', leg),
    ];
    const first = solveArap({ restMesh: fixtureMesh, pins: poseA, options: settings });
    const ownersA = [poseA[1]!];
    const insideA: number[] = [];
    for (let vertex = 0; vertex < fixtureMesh.vertices.length; vertex += 1) {
      if (distanceToOwners(fixtureMesh, vertex, ownersA) <= influenceBandInnerRadius(radius)) {
        insideA.push(vertex);
      }
    }

    const poseB = [
      poseA[0]!,
      poseA[1]!,
      pinAt(fixtureMesh, 'pin-leg', leg, {
        position: { x: legRest.x - 2, y: legRest.y + 2 },
      }),
    ];
    const second = solveArap({ restMesh: fixtureMesh, pins: poseB, options: settings });

    const handTarget = poseB[1]!.position;
    expect(second.positions[hand * 2]).toBeCloseTo(handTarget.x, 12);
    expect(second.positions[hand * 2 + 1]).toBeCloseTo(handTarget.y, 12);
    let maxRegionDelta = 0;
    for (const vertex of insideA) {
      maxRegionDelta = Math.max(
        maxRegionDelta,
        Math.hypot(
          second.positions[vertex * 2]! - first.positions[vertex * 2]!,
          second.positions[vertex * 2 + 1]! - first.positions[vertex * 2 + 1]!,
        ),
      );
    }
    expect(maxRegionDelta).toBeLessThan(1e-7);

    // eslint-disable-next-line no-console
    console.log(
      'posed-pin preservation:',
      `pin A target error ${Math.hypot(second.positions[hand * 2]! - handTarget.x, second.positions[hand * 2 + 1]! - handTarget.y).toExponential(2)}`,
      `A-region vertices ${insideA.length}`,
      `max A-region delta ${maxRegionDelta.toExponential(2)}`,
    );
  });

  it('reports an inactive region when no pin is posed', () => {
    const mesh = gridMesh(4, 4);
    const pins = [
      pinAt(mesh, 'pin-1', 0, { fixed: true }),
      pinAt(mesh, 'pin-2', 5),
      pinAt(mesh, 'pin-3', 15),
    ];
    const prepared = prepareArap(mesh, pins, options());
    expect(prepared.region.active).toBe(false);
    expect(prepared.region.ownerVertices).toEqual([]);
    expect(prepared.region.freeVertexCount).toBe(0);
    expect(prepared.region.bandVertexCount).toBe(0);
    expect(prepared.region.frozenVertexCount).toBe(0);

    const result = solveArap({ restMesh: mesh, pins, options: options() });
    expect(Array.from(result.positions)).toEqual(Array.from(restPositions(mesh)));
  });

  it('rejects a posed-ness change without re-preparing', () => {
    const mesh = gridMesh(6, 6, 2);
    const last = mesh.vertices.length - 1;
    const movable = pinAt(mesh, 'pin-2', last);
    const pins = [pinAt(mesh, 'pin-1', 0, { fixed: true }), movable];
    const prepared = prepareArap(mesh, pins, options({ influenceRadius: 3 }));

    const settings = options({ influenceRadius: 3 });
    const moved = { ...movable, position: { x: movable.position.x + 1, y: movable.position.y } };
    expect(() => stepArap(prepared, [pins[0]!, moved], settings)).toThrow(RangeError);
    expect(() => stepArap(prepared, [pins[0]!, moved], settings)).toThrow(/posed position/);

    const posedPrepared = prepareArap(mesh, [pins[0]!, moved], settings);
    expect(posedPrepared.region.active).toBe(true);
    expect(() => stepArap(posedPrepared, pins, settings)).toThrow(RangeError);

    const returned = stepArap(posedPrepared, [pins[0]!, moved], settings, {
      previous: restPositions(mesh),
    });
    expect(returned.positions).toHaveLength(mesh.vertices.length * 2);

    // The prepared free set depends on the resolved radius; a changed radius
    // must not be silently ignored by an existing prepared system.
    expect(() =>
      stepArap(posedPrepared, [pins[0]!, moved], options({ influenceRadius: 6 })),
    ).toThrow(/influence region/);
  });

  it('uses the same scale-relative tolerance whether or not vertices freeze', () => {
    const { pins } = dragFixture(20);
    const restrictedOptions = options();
    // The effectively-global system is much slower to converge than the frozen
    // region; give this fixture enough budget to reach the same relative target.
    const wideOptions: SolverOptions = options({
      influenceRadius: 1e9,
      maxIterations: 1200,
    });

    const restricted = solveArap({
      restMesh: fixtureMesh,
      pins,
      options: restrictedOptions,
    });
    const wide = solveArap({ restMesh: fixtureMesh, pins, options: wideOptions });
    const widePrepared = prepareArap(fixtureMesh, pins, wideOptions);

    expect(widePrepared.region.active).toBe(true);
    expect(widePrepared.region.frozenVertexCount).toBe(0);
    // Both influence modes apply `tolerance × bbox diagonal`; the wide solve no
    // longer keeps an absolute tolerance that the iteration cannot reach. The
    // formerly non-converging wide fixture pose now reaches the same criterion.
    expect(restricted.converged).toBe(true);
    expect(wide.converged).toBe(true);
    expect(restricted.iterations).toBeLessThanOrEqual(
      restrictedOptions.maxIterations ?? DEFAULT_SOLVER_OPTIONS.maxIterations,
    );
    expect(wide.iterations).toBeLessThanOrEqual(
      wideOptions.maxIterations ?? DEFAULT_SOLVER_OPTIONS.maxIterations,
    );
  });

  it('records prepared and step timings for restricted and unrestricted systems', () => {
    const { pins } = dragFixture(20);
    const restrictedOptions = options();
    const unrestrictedOptions = options({ influenceRadius: 1e9 });

    const measurePrepare = (settings: SolverOptions): { prepared: ReturnType<typeof prepareArap>; ms: number } => {
      const start = performance.now();
      const prepared = prepareArap(fixtureMesh, pins, settings);
      return { prepared, ms: performance.now() - start };
    };
    const measureStep = (prepared: ReturnType<typeof prepareArap>, settings: SolverOptions): number => {
      const start = performance.now();
      stepArap(prepared, pins, settings);
      return performance.now() - start;
    };

    const restricted = measurePrepare(restrictedOptions);
    const unrestricted = measurePrepare(unrestrictedOptions);
    // Warm both direct-solve paths once, then measure a representative step.
    stepArap(restricted.prepared, pins, restrictedOptions);
    stepArap(unrestricted.prepared, pins, unrestrictedOptions);
    const restrictedStepMs = measureStep(restricted.prepared, restrictedOptions);
    const unrestrictedStepMs = measureStep(unrestricted.prepared, unrestrictedOptions);

    expect(restricted.prepared.freeVertices.length).toBeLessThan(
      unrestricted.prepared.freeVertices.length,
    );
    expect(restrictedStepMs).toBeLessThan(33);

    // eslint-disable-next-line no-console
    console.log(
      'ARAP region timings:',
      `prepare restricted ${restricted.ms.toFixed(2)} ms / unrestricted ${unrestricted.ms.toFixed(2)} ms`,
      `step restricted ${restrictedStepMs.toFixed(2)} ms / unrestricted ${unrestrictedStepMs.toFixed(2)} ms`,
      `free ${restricted.prepared.freeVertices.length}/${unrestricted.prepared.freeVertices.length}`,
    );
  });
});
