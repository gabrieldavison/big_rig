/** CodeMirror editor, run controls, and the status sink wiring for the live-coding app. */

import { javascript } from '@codemirror/lang-javascript';
import { basicSetup, EditorView } from 'codemirror';
import type { RunController } from './sketch';
import { formatStats } from './stats';

const AUTO_RUN_DELAY_MS = 500;
const STATS_POLL_MS = 250;

export interface IdeDeps {
  /** Null when the bridge is disabled via `?bridge=off`. */
  readonly controller: RunController | null;
  /** Resolved bridge URL, or null when offline. */
  readonly baseUrl: string | null;
  readonly initialSource: string;
  readonly report: (level: 'info' | 'warn' | 'error', message: string) => void;
}

export interface Ide {
  dispose(): void;
}

const darkTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      color: '#e6e1d8',
      backgroundColor: '#17181c',
    },
    '.cm-content': {
      caretColor: '#f5c56b',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      fontSize: '13px',
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: '#f5c56b',
    },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: '#3a4050',
    },
    '.cm-gutters': {
      backgroundColor: '#131417',
      color: '#6f7480',
      border: 'none',
    },
    '.cm-activeLine': {
      backgroundColor: '#1f2128',
    },
    '.cm-activeLineGutter': {
      backgroundColor: '#1f2128',
      color: '#aab0bd',
    },
    '.cm-selectionMatch': {
      backgroundColor: '#2d3442',
    },
    '.cm-matchingBracket, .cm-nonmatchingBracket': {
      backgroundColor: '#3b3f2a',
      outline: '1px solid #6c744a',
    },
    '.cm-tooltip': {
      backgroundColor: '#20222a',
      border: '1px solid #353945',
    },
  },
  { dark: true },
);

function requireElement<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (element === null) {
    throw new Error(`Missing required element: ${selector}`);
  }
  return element;
}

export function mountIde(root: HTMLElement, deps: IdeDeps): Ide {
  const editorHost = requireElement<HTMLElement>(root, '#editor');
  const controls = requireElement<HTMLElement>(root, '#controls');
  const runButton = requireElement<HTMLButtonElement>(controls, '#run-button');
  const stopButton = requireElement<HTMLButtonElement>(controls, '#stop-button');
  const resetButton = requireElement<HTMLButtonElement>(controls, '#reset-button');
  const autoRunCheckbox = requireElement<HTMLInputElement>(controls, '#auto-run');
  const bridgeUrl = requireElement<HTMLElement>(controls, '#bridge-url');
  const statsElement = requireElement<HTMLElement>(controls, '#stats');

  let disposed = false;
  let autoRunEnabled = false;
  let autoRunTimer: number | null = null;
  let statsTimer: number | null = null;

  function report(level: 'info' | 'warn' | 'error', message: string): void {
    try {
      deps.report(level, message);
    } catch {
      // The status sink must never break the IDE.
    }
  }

  function clearAutoRunTimer(): void {
    if (autoRunTimer !== null) {
      window.clearTimeout(autoRunTimer);
      autoRunTimer = null;
    }
  }

  function runCurrent(): void {
    const controller = deps.controller;
    if (controller === null || disposed) return;
    void controller.run(editor.state.doc.toString());
  }

  function scheduleAutoRun(): void {
    if (!autoRunEnabled || deps.controller === null || disposed) return;
    clearAutoRunTimer();
    autoRunTimer = window.setTimeout(() => {
      autoRunTimer = null;
      runCurrent();
    }, AUTO_RUN_DELAY_MS);
  }

  const autoRunListener = EditorView.updateListener.of((update) => {
    if (!update.docChanged || !autoRunEnabled) return;
    scheduleAutoRun();
  });

  const editor = new EditorView({
    doc: deps.initialSource,
    extensions: [
      basicSetup,
      javascript(),
      EditorView.lineWrapping,
      darkTheme,
      autoRunListener,
    ],
    parent: editorHost,
  });

  function onEditorKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Enter' || (!event.metaKey && !event.ctrlKey)) return;
    event.preventDefault();
    event.stopPropagation();
    runCurrent();
  }

  editor.dom.addEventListener('keydown', onEditorKeyDown, true);

  function onRunClick(): void {
    runCurrent();
  }

  function onStopClick(): void {
    clearAutoRunTimer();
    deps.controller?.stop();
  }

  function onResetClick(): void {
    void deps.controller?.resetPose();
  }

  function onAutoRunChange(): void {
    autoRunEnabled = autoRunCheckbox.checked;
    if (!autoRunEnabled) clearAutoRunTimer();
  }

  function renderStats(): void {
    const controller = deps.controller;
    try {
      statsElement.textContent =
        controller === null ? 'Idle' : formatStats(controller.stats());
    } catch {
      statsElement.textContent = 'Idle';
    }
  }

  bridgeUrl.textContent = deps.baseUrl ?? 'off';

  if (deps.controller === null) {
    runButton.disabled = true;
    resetButton.disabled = true;
    autoRunCheckbox.disabled = true;
    report('warn', 'Bridge disabled.');
  }

  runButton.addEventListener('click', onRunClick);
  stopButton.addEventListener('click', onStopClick);
  resetButton.addEventListener('click', onResetClick);
  autoRunCheckbox.addEventListener('change', onAutoRunChange);

  renderStats();
  statsTimer = window.setInterval(renderStats, STATS_POLL_MS);

  return {
    dispose(): void {
      if (disposed) return;
      disposed = true;
      clearAutoRunTimer();
      if (statsTimer !== null) {
        window.clearInterval(statsTimer);
        statsTimer = null;
      }
      runButton.removeEventListener('click', onRunClick);
      stopButton.removeEventListener('click', onStopClick);
      resetButton.removeEventListener('click', onResetClick);
      autoRunCheckbox.removeEventListener('change', onAutoRunChange);
      editor.dom.removeEventListener('keydown', onEditorKeyDown, true);
      editor.destroy();
    },
  };
}
