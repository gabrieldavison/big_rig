/// <reference types="node" />

import type { Bounds, RasterMask } from '../../src/index';

export interface ViewBoxLike {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function boundsFromViewBox(viewBox: ViewBoxLike): Bounds {
  return {
    minX: viewBox.x,
    minY: viewBox.y,
    maxX: viewBox.x + viewBox.width,
    maxY: viewBox.y + viewBox.height,
  };
}

export function sameMaskData(first: RasterMask, second: RasterMask): boolean {
  if (
    first.width !== second.width ||
    first.height !== second.height ||
    first.data.length !== second.data.length
  ) {
    return false;
  }
  for (let index = 0; index < first.data.length; index += 1) {
    if (first.data[index] !== second.data[index]) return false;
  }
  return true;
}

export function inkCoverage(mask: RasterMask): number {
  let ink = 0;
  for (const value of mask.data) {
    if (value === 1) ink += 1;
  }
  return ink / (mask.width * mask.height);
}

export function sampleAt(mask: RasterMask, x: number, y: number): boolean {
  const pixelX = Math.floor((x - mask.origin.x) / mask.pixelSize);
  const pixelY = Math.floor((y - mask.origin.y) / mask.pixelSize);
  if (pixelX < 0 || pixelY < 0 || pixelX >= mask.width || pixelY >= mask.height) {
    return false;
  }
  return mask.data[pixelY * mask.width + pixelX] === 1;
}

export interface ComponentsSummary {
  count: number;
  sizes: number[];
  largest: number;
  totalInk: number;
  largestFraction: number;
}

/** 8-connected component summary (diagonal touches join, matching dilation). */
export function analyzeComponents(mask: RasterMask): ComponentsSummary {
  const visited = new Uint8Array(mask.data.length);
  const queue: number[] = [];
  const sizes: number[] = [];
  let totalInk = 0;

  for (let start = 0; start < mask.data.length; start += 1) {
    if (mask.data[start] !== 1) continue;
    totalInk += 1;
    if (visited[start] === 1) continue;

    visited[start] = 1;
    queue.length = 0;
    queue.push(start);
    let head = 0;
    let size = 0;

    while (head < queue.length) {
      const index = queue[head];
      head += 1;
      if (index === undefined) continue;
      size += 1;

      const x = index % mask.width;
      const y = Math.floor(index / mask.width);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= mask.width || ny >= mask.height) continue;
          const neighbor = ny * mask.width + nx;
          if (mask.data[neighbor] === 1 && visited[neighbor] === 0) {
            visited[neighbor] = 1;
            queue.push(neighbor);
          }
        }
      }
    }

    sizes.push(size);
  }

  const largest = sizes.length === 0 ? 0 : Math.max(...sizes);
  return {
    count: sizes.length,
    sizes,
    largest,
    totalInk,
    largestFraction: totalInk === 0 ? 0 : largest / totalInk,
  };
}
