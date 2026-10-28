/**
 * Small pure helpers for layer identity and default names.
 *
 * These only read structural fields, so they can depend on editor-state *types*
 * without creating a runtime cycle.
 */

/** Strip a trailing `.svg`, trim, and fall back to `layer`. */
export function fileBaseName(fileName: string): string {
  const base = fileName.replace(/\.svg$/i, '').trim();
  return base === '' ? 'layer' : base;
}

/** `layer-N` with `N = max(existing numeric ids) + 1`; ids are never reused. */
export function nextLayerId(layers: readonly { id: string }[]): string {
  let max = 0;
  for (const layer of layers) {
    const match = /^layer-(\d+)$/.exec(layer.id);
    if (match === null) continue;
    const value = Number(match[1]);
    if (Number.isFinite(value) && value > max) max = value;
  }
  return `layer-${max + 1}`;
}

/** Trim, keep non-empty, and deduplicate with ` (2)`, ` (3)`, … suffixes. */
export function uniqueLayerName(
  layers: readonly { name: string }[],
  base: string,
): string {
  const trimmed = base.trim();
  const root = trimmed === '' ? 'layer' : trimmed;
  const used = new Set(layers.map((layer) => layer.name.trim()));
  if (!used.has(root)) return root;

  let suffix = 2;
  while (used.has(`${root} (${suffix})`)) suffix += 1;
  return `${root} (${suffix})`;
}
