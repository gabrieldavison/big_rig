/**
 * Canonical example fixtures, imported as raw text at build time.
 *
 * The runtime example deliberately points at the repository `fixtures/`
 * directory instead of keeping its own copies: `/fixtures/ink-gesture.svg` and
 * `/fixtures/ink-gesture.rig.json` remain the single source of truth. Vite's
 * `?raw` loader inlines the exact file bytes into the dev-server module graph
 * and the production bundle, and `vite.config.ts` allows the repository root so
 * files outside the app directory resolve without a copy step.
 *
 * `apps/runtime-example/test/fixtures.test.ts` asserts that these strings are
 * byte-identical to the files on disk, so a future build change cannot silently
 * fork the fixtures.
 */

import rigJson from '../../../fixtures/ink-gesture.rig.json?raw';
import sourceSvg from '../../../fixtures/ink-gesture.svg?raw';

/** Paired SVG source artwork text (the file in `/fixtures`, unchanged). */
export const FIXTURE_SOURCE_SVG: string = sourceSvg;

/** Saved `big-rig` v1 rig JSON text (the file in `/fixtures`, unchanged). */
export const FIXTURE_RIG_JSON: string = rigJson;

/** File name recorded in the rig's `source.fileName`. */
export const FIXTURE_SOURCE_FILE_NAME = 'ink-gesture.svg';

/** File name shown for the paired rig. */
export const FIXTURE_RIG_FILE_NAME = 'ink-gesture.rig.json';
