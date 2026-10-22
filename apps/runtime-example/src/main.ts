/**
 * Runtime example entry point.
 *
 * This page proves the saved rig is portable outside the editor: it loads the
 * canonical paired fixtures with `@big-rig/core` (sanitize → parse → hash →
 * `loadRig`), applies the editor's fresh-import mesh and solver defaults, renders
 * the artwork after a DOMPurify second boundary, exposes `window.bigRig`, and
 * gives a small set of live pin controls plus reset/export actions.
 *
 * Failure behavior is explicit: a missing or mismatched rig renders an
 * actionable `runtime-error` banner instead of a blank stage. The documented
 * test-only `?rig=missing` / `?rig=mismatch` hooks exercise those paths without
 * weakening the production `allowSourceMismatch: false` policy.
 */

import { createRuntimeUi, createShell } from './ui';
import {
  describeRuntimeFailure,
  loadRuntimeRig,
  missingRigInjectionError,
  readRigFailureMode,
  tamperRigSourceHash,
} from './runtimeApi';
import {
  FIXTURE_RIG_FILE_NAME,
  FIXTURE_RIG_JSON,
  FIXTURE_SOURCE_FILE_NAME,
  FIXTURE_SOURCE_SVG,
} from './fixtures';

import './styles.css';

const app = document.querySelector<HTMLElement>('#app');
if (app === null) {
  throw new Error('Runtime example root element "#app" is missing from index.html.');
}

const shell = createShell(app);

async function bootstrap(): Promise<void> {
  const failureMode = readRigFailureMode(window.location.search);

  if (failureMode === 'missing') {
    throw missingRigInjectionError();
  }

  const rigText =
    failureMode === 'mismatch' ? tamperRigSourceHash(FIXTURE_RIG_JSON) : FIXTURE_RIG_JSON;

  const runtime = await loadRuntimeRig({
    svgText: FIXTURE_SOURCE_SVG,
    rigText,
    sourceFileName: FIXTURE_SOURCE_FILE_NAME,
    rigFileName: FIXTURE_RIG_FILE_NAME,
  });

  createRuntimeUi(shell, runtime);
  window.bigRig = runtime;
}

bootstrap().catch((error: unknown) => {
  shell.showError(describeRuntimeFailure(error));
});
