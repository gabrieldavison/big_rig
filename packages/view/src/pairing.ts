import type { PathElementRecord } from '@big-rig/core';

/**
 * Pair core path records with mounted path `d` values.
 *
 * The result is aligned with `records`: each entry is an index into
 * `mountedPathData`, or `null` when no mounted path is left for that record.
 *
 * The algorithm preserves the animation demo's queue/document-order semantics.
 * Mounted values are queued by exact `d` string in mounted order; records are
 * visited in their given order and take the first unused match. Duplicate `d`
 * values therefore resolve deterministically, each mounted index is used at
 * most once, and extra mounted entries (including empty `d` strings) are
 * ignored.
 *
 * Pure by design: no DOM, no element references, no input mutation. Which
 * records are deformable artwork is decided elsewhere (`deformedPathData`).
 */
export function pairPathIndexes(
  mountedPathData: readonly string[],
  records: readonly PathElementRecord[],
): (number | null)[] {
  const queueByData = new Map<string, number[]>();

  mountedPathData.forEach((data, index) => {
    if (data === '') return;
    const queue = queueByData.get(data);
    if (queue === undefined) {
      queueByData.set(data, [index]);
    } else {
      queue.push(index);
    }
  });

  return records.map((record) => {
    const data = record.originalPathData;
    if (data === '') return null;

    const queue = queueByData.get(data);
    const index = queue?.shift();
    return index === undefined ? null : index;
  });
}
