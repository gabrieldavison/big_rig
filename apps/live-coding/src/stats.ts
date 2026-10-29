/** Pure formatting for the IDE's live run-stats readout. */

import type { RunStats } from './sketch';

/** Render stats as one short line, or `Idle` when no loop is running. */
export function formatStats(stats: RunStats): string {
  if (stats.scheduler === 'idle') return 'Idle';

  const fps = Number.isFinite(stats.fps) ? stats.fps.toFixed(1) : '0.0';
  const batchMs = stats.lastBatchMs;
  const batch =
    batchMs === null || !Number.isFinite(batchMs) ? '—' : `${Math.round(batchMs)} ms`;
  return `${fps} fps · batch ${batch} · ${stats.scheduler}`;
}
