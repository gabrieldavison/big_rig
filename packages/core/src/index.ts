/**
 * Public entry point for the framework-independent big_rig core.
 *
 * The core is deliberately free of React, editor state, and DOM globals: it must
 * stay usable from a browser runtime and from Node test/benchmark processes.
 * Domain modules (geometry, raster, mesh, solvers, svg, rig, session) are added by
 * later tasks and re-exported from here.
 */

/** Semver of the core package; mirrors `packages/core/package.json`. */
export { CORE_VERSION } from './version.js';

export * from './types.js';
export * from './geometry/index.js';
export * from './svg/index.js';
export * from './raster/index.js';
export * from './mesh/index.js';
export * from './rig/index.js';
export * from './solvers/index.js';
export * from './session/index.js';
