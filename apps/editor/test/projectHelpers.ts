/// <reference types="node" />

import {
  generateMesh,
  parseSvg,
  type MeshData,
  type Vec2,
} from '@big-rig/core';

import { resolveWorkingViewBox } from '../src/import/viewBox';
import type { EditorStore, ImportedArtwork } from '../src/state/editorState';

/** Minimal imported artwork for store tests. */
export function artworkFor(svg: string, fileName = 'square.svg'): ImportedArtwork {
  const parsed = parseSvg(svg);
  const decision = resolveWorkingViewBox(parsed);
  const meshSource = { ...parsed, viewBox: decision.workingViewBox };
  return {
    fileName,
    canonicalSource: parsed.svgText,
    sourceHash: null,
    domSafeSource: parsed.svgText,
    parsed,
    pathOrdinals: parsed.paths.map((_, index) => index),
    workingViewBox: decision.workingViewBox,
    preserveAspectRatio: 'xMidYMid meet',
    viewBoxDecision: decision,
    pathCount: parsed.paths.length,
    mesh: generateMesh(meshSource),
    meshSource,
    timings: { sanitizeMs: 0, parseMs: 0, meshMs: 0, purifyMs: 0, totalMs: 0 },
  };
}

/** A fan mesh whose hub touches every leaf (used by solver stress tests). */
export function fanArtwork(leafCount: number, fileName = 'square.svg'): ImportedArtwork {
  const artwork = artworkFor(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      '<path d="M1 1 H9 V9 H1 Z" fill="#000"/></svg>',
    fileName,
  );
  const vertices: Vec2[] = [{ x: 5, y: 5 }];
  for (let leaf = 1; leaf <= leafCount; leaf += 1) {
    const angle = (leaf / leafCount) * Math.PI * 2;
    vertices.push({ x: 5 + 4 * Math.cos(angle), y: 5 + 4 * Math.sin(angle) });
  }
  const triangles: [number, number, number][] = [];
  for (let leaf = 1; leaf < leafCount; leaf += 1) {
    triangles.push([0, leaf, leaf + 1]);
  }
  const mesh: MeshData = {
    ...artwork.mesh,
    vertices,
    triangles,
    stats: {
      ...artwork.mesh.stats,
      vertexCount: vertices.length,
      triangleCount: triangles.length,
    },
    warnings: [],
  };
  return { ...artwork, mesh };
}

/** Complete a layer import through the store and return the new layer id. */
export function importLayer(
  store: EditorStore,
  artwork: ImportedArtwork,
  name = artwork.fileName,
): string {
  const id = store.beginLayerImport(name);
  if (id === null) throw new Error('beginLayerImport returned no layer id');
  store.completeLayerImport(id, artwork, []);
  return id;
}
