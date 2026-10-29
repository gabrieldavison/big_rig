/** Browser entrypoint for the live-coding IDE. */

import { getState, resolveBridgeUrl, sendBatch } from './bridge';
import { mountIde } from './ide';
import { createRunController } from './sketch';

const STARTER_SOURCE = `function draw(t) {
  move("Hands", Math.sin(t) * 10, Math.cos(t) * 10);
}
`;

const MAX_STATUS_LINES = 200;

type ReportLevel = 'info' | 'warn' | 'error';
type Report = (level: ReportLevel, message: string) => void;

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (element === null) {
    throw new Error(`Missing required element: ${selector}`);
  }
  return element;
}

function timestamp(): string {
  return new Date().toLocaleTimeString();
}

/** Append a timestamped, level-prefixed line and keep only the newest 200. */
function createReport(status: HTMLElement): Report {
  return (level: ReportLevel, message: string): void => {
    try {
      const line = document.createElement('div');
      line.className = `status-line status-${level}`;
      line.textContent = `[${timestamp()}] ${level.toUpperCase()} ${message}`;
      status.append(line);

      while (status.childElementCount > MAX_STATUS_LINES) {
        status.firstElementChild?.remove();
      }

      status.scrollTop = status.scrollHeight;
    } catch {
      // Reporting must never break the app.
    }
  };
}

const app = requireElement<HTMLElement>('#app');
const status = requireElement<HTMLElement>('#status');
const report = createReport(status);
const baseUrl = resolveBridgeUrl(location.search);

const controller =
  baseUrl === null
    ? null
    : createRunController({
        baseUrl,
        getState: (signal?: AbortSignal) => getState(baseUrl, signal),
        sendBatch,
        report,
      });

mountIde(app, {
  controller,
  baseUrl,
  initialSource: STARTER_SOURCE,
  report,
});

report(
  'info',
  baseUrl === null
    ? 'Bridge disabled via ?bridge=off; Run and Reset are unavailable.'
    : `Bridge ${baseUrl} over HTTP; connect the big_rig editor to this bridge to see the sketch.`,
);
