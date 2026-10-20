import type { MeshData } from '@big-rig/core';

function formatCoordinate(value: number): string {
  const rounded = Math.round(value * 1000) / 1000;
  return Number.isFinite(rounded) ? String(rounded) : '0';
}

/**
 * Build one SVG path containing every mesh triangle edge. A single path keeps
 * the overlay cheap to paint and easy to hide, while `vector-effect:
 * non-scaling-stroke` keeps the wireframe thin at every zoom level.
 */
export function meshWireframePath(mesh: MeshData): string {
  const commands: string[] = [];

  for (const [ia, ib, ic] of mesh.triangles) {
    const a = mesh.vertices[ia];
    const b = mesh.vertices[ib];
    const c = mesh.vertices[ic];
    if (a === undefined || b === undefined || c === undefined) continue;

    commands.push(
      `M${formatCoordinate(a.x)} ${formatCoordinate(a.y)}` +
        `L${formatCoordinate(b.x)} ${formatCoordinate(b.y)}` +
        `L${formatCoordinate(c.x)} ${formatCoordinate(c.y)}Z`,
    );
  }

  return commands.join('');
}
