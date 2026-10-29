import type { RemoteBatchResult, RemoteCommand, RemoteState } from './types';

/** Default bridge address; the live-coding app has no build-time override (D10). */
export const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:4789';

const BRIDGE_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  'invalid-json': 'The bridge rejected the request body as invalid JSON.',
  'invalid-batch': 'The bridge rejected the command batch as invalid.',
  'invalid-state': 'The bridge rejected the state snapshot as invalid.',
  'batch-too-large': 'The command batch is larger than the bridge allows.',
  'editor-not-connected': 'No editor is connected to the bridge.',
  'ack-timeout': 'The editor did not acknowledge the batch in time.',
  'method-not-allowed': 'The bridge does not allow that HTTP method.',
  'not-found': 'The bridge has no route for that request.',
  'internal-error': 'The bridge encountered an internal error.',
};

/** Typed bridge failure; `code` is a bridge error code or `bad-response`. */
export class BridgeError extends Error {
  readonly code: string;
  readonly status?: number;

  constructor(code: string, message: string, status?: number) {
    super(message);
    this.name = 'BridgeError';
    this.code = code;
    this.status = status;
  }
}

export interface Health {
  readonly ok: boolean;
  readonly editorConnected: boolean;
  readonly queued: number;
  readonly inFlight: number | null;
  readonly seq: number;
}

export interface BridgeState extends RemoteState {
  readonly ok: boolean;
  readonly connected: boolean;
  readonly seq: number;
}

export interface SendOptions {
  readonly wait?: boolean;
  readonly converge?: boolean;
}

/** Human-readable text for each stable bridge error code; unknown codes pass through. */
export function mapBridgeError(code: string): string {
  return BRIDGE_ERROR_MESSAGES[code] ?? code;
}

/** Resolve the bridge URL from `?bridge=`; returns null when the bridge is disabled. */
export function resolveBridgeUrl(search: string): string | null {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const raw = params.get('bridge');
  if (raw === null) return DEFAULT_BRIDGE_URL;

  const trimmed = raw.trim();
  if (trimmed === '') return DEFAULT_BRIDGE_URL;

  const lowered = trimmed.toLowerCase();
  if (lowered === 'off' || lowered === 'none' || lowered === '0') return null;

  return trimUrl(trimmed);
}

function trimUrl(url: string): string {
  return url.replace(/\/+$/, '');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readBridgeError(body: unknown): { code: string; message: string } | null {
  if (!isRecord(body)) return null;
  const error = body['error'];
  if (!isRecord(error)) return null;

  const code = error['code'];
  if (typeof code !== 'string') return null;

  const message = error['message'];
  return {
    code,
    message: typeof message === 'string' ? message : mapBridgeError(code),
  };
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.trim() === '') return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new BridgeError(
      'bad-response',
      `The bridge returned a non-JSON response (HTTP ${response.status}).`,
      response.status,
    );
  }
}

async function requestJson(url: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(url, init);
  const body = await readJson(response);
  if (!response.ok || (isRecord(body) && body['ok'] === false)) {
    const error = readBridgeError(body);
    if (error !== null) {
      throw new BridgeError(error.code, error.message, response.status);
    }
    throw new BridgeError(
      'bad-response',
      `The bridge returned HTTP ${response.status} without a structured error.`,
      response.status,
    );
  }
  return body;
}

function withSignal(init: RequestInit, signal?: AbortSignal): RequestInit {
  return signal === undefined ? init : { ...init, signal };
}

/** Fetch bridge liveness counts. */
export async function getHealth(baseUrl: string, signal?: AbortSignal): Promise<Health> {
  const body = await requestJson(
    `${trimUrl(baseUrl)}/health`,
    withSignal(
      {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      },
      signal,
    ),
  );
  return body as Health;
}

/** Fetch the last editor snapshot. */
export async function getState(baseUrl: string, signal?: AbortSignal): Promise<BridgeState> {
  const body = await requestJson(
    `${trimUrl(baseUrl)}/state`,
    withSignal(
      {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      },
      signal,
    ),
  );
  return body as BridgeState;
}

/** Send one unnumbered command batch and return the editor's ack body. */
export async function sendBatch(
  baseUrl: string,
  commands: readonly RemoteCommand[],
  options: SendOptions,
  signal?: AbortSignal,
): Promise<RemoteBatchResult> {
  const payload: Record<string, unknown> = {};
  if (options.wait !== undefined) payload['wait'] = options.wait;
  if (options.converge !== undefined) payload['converge'] = options.converge;
  payload['commands'] = commands;

  const body = await requestJson(
    `${trimUrl(baseUrl)}/commands`,
    withSignal(
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      signal,
    ),
  );
  return body as RemoteBatchResult;
}
