/**
 * Synthetic SVG documents for the scale-aware default and vertex-guard probes.
 *
 * These are deliberately simple, deterministic probes — not artwork examples.
 * They exist so the calibrated formula and the 12,000-vertex guard can be
 * exercised without a large fixture file (plan §9C). Every count in this file
 * was measured on the development machine after task 02 wired calibration into
 * `generateMesh`; the tests assert the measured relationships (over/under the
 * budget, deterministic output) rather than treating the bytes as frozen.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Axis-aligned rectangle as a closed path (the pipeline only reads `<path>`). */
function rectPath(x: number, y: number, width: number, height: number): string {
  return `M${x} ${y}L${x + width} ${y}L${x + width} ${y + height}L${x} ${y + height}Z`;
}

function svg(viewBox: string, paths: readonly string[]): string {
  return (
    `<svg xmlns="${SVG_NS}" viewBox="${viewBox}">` +
    paths.map((d) => `<path d="${d}"/>`).join('') +
    '</svg>'
  );
}

/**
 * Four well-separated blobs in a 2427 × 3501 viewBox — the plan's worked example
 * scale. Calibrates to dilation `10.257`, simplify `3.419`, target edge `40.45`
 * at the default 2048 px raster.
 *
 * Measured: 3112 vertices / 6184 triangles / 4 components, valid, no warnings,
 * and `prepareArap` succeeds with two pins.
 */
export const LARGE_VIEWBOX_SVG = svg('0 0 2427 3501', [
  rectPath(200, 300, 1000, 1300),
  rectPath(1350, 300, 900, 1400),
  rectPath(200, 1800, 1000, 1400),
  rectPath(1350, 1900, 900, 1300),
]);

/**
 * Explicit raster resolution used by the guard probes. Both guard documents are
 * thin, so the rasterized bitmap stays tiny (about 2048 × 15 px for the longest
 * probe) even at 2048 px, and the resolution is not a guard field: it is passed
 * through unchanged while the auto density fields stay auto.
 */
export const GUARD_RASTER_RESOLUTION = 2048;

/**
 * Budget-met probe: one long thin bar (100 × 1600 viewBox). Its short side is
 * below 180 units, so the target-edge floor of `3.0` dominates the per-pixel
 * term and the interior Steiner density is high relative to the document area.
 *
 * Calibrated options at {@link GUARD_RASTER_RESOLUTION}: dilation `4.688`,
 * simplify `1.563`, target edge `3.0`.
 *
 * Measured: 15344 vertices with those options passed explicitly (the guard is
 * bypassed), 6714 vertices after the guard's first coarsening retry.
 */
export const BUDGET_MET_SVG = svg('0 0 100 1600', [rectPath(10, 10, 80, 1580)]);

/**
 * Exhaustion probe: the same thin bar stretched to 100 × 14000. The calibrated
 * mesh is far above the budget and the three available coarsening retries
 * (target edge ×1.5 each) cannot bring it back under 12,000.
 *
 * Calibrated options at {@link GUARD_RASTER_RESOLUTION}: dilation `41.016`,
 * simplify `13.672`, target edge `3.0`.
 *
 * Measured: the initial generation is capped at 100004 vertices by the
 * interior-refinement safety limit; after three coarsening retries the mesh
 * still has 12442 vertices, above the 12,000-vertex budget.
 */
export const BUDGET_EXHAUSTED_SVG = svg('0 0 100 14000', [rectPath(10, 10, 80, 13980)]);
