import type {
  BridgeStatus,
  RemoteBatch,
  RemoteBatchResult,
  RemoteState,
} from './protocol';

const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:4789';
const PROBE_TIMEOUT_MS = 1500;
const RETRY_MS = 3000;
/**
 * Cap the paint wait so a hidden or occluded tab (where rAF is throttled or
 * paused) still acks before the bridge's 2 s ack timeout.
 */
const PAINT_BARRIER_TIMEOUT_MS = 250;

function trimUrl(url: string): string {
  return url.replace(/\/+$/, '');
}

/** Wait for the browser to paint after a remote batch, when available. */
function paintBarrier(): Promise<void> {
  if (typeof requestAnimationFrame !== 'function') {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }
  // A hidden document produces no paint; ack immediately so the bridge's
  // single-flight queue keeps moving instead of timing out every batch.
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const handles: number[] = [];
    const finish = (): void => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      if (typeof cancelAnimationFrame === 'function') {
        for (const handle of handles) cancelAnimationFrame(handle);
      }
      resolve();
    };
    timer = setTimeout(finish, PAINT_BARRIER_TIMEOUT_MS);
    handles.push(
      requestAnimationFrame(() => {
        if (settled) return;
        handles.push(requestAnimationFrame(finish));
      }),
    );
  });
}

/** Resolve the bridge URL from `?bridge=`, then VITE_BIG_RIG_BRIDGE, then default. */
export function resolveBridgeUrl(
  search: string,
  env: Record<string, unknown>,
): string | null {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const explicit = params.get('bridge');
  if (explicit !== null) {
    const trimmed = explicit.trim();
    const lowered = trimmed.toLowerCase();
    if (lowered === 'off' || lowered === 'none' || lowered === '0') return null;
    if (trimmed !== '') return trimUrl(trimmed);
  }

  const configured = env['VITE_BIG_RIG_BRIDGE'];
  if (typeof configured === 'string' && configured.trim() !== '') {
    return trimUrl(configured.trim());
  }
  return DEFAULT_BRIDGE_URL;
}

export interface BridgeClientOptions {
  url: string;
  onCommands: (batch: RemoteBatch) => RemoteBatchResult | Promise<RemoteBatchResult>;
  getState: () => RemoteState;
  onStatus: (status: BridgeStatus) => void;
}

export interface BridgeClient {
  pushState(): void;
  dispose(): void;
}

/** Connect to the bridge, ack batches, and keep the status callback current. */
export function connectBridge(options: BridgeClientOptions): BridgeClient {
  const url = trimUrl(options.url);
  let disposed = false;
  let source: EventSource | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let probeTimer: ReturnType<typeof setTimeout> | null = null;
  let probeController: AbortController | null = null;

  const setStatus = (status: BridgeStatus): void => {
    if (disposed) return;
    options.onStatus(status);
  };

  const pushState = (): void => {
    if (disposed) return;
    void fetch(`${url}/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options.getState()),
    }).catch(() => {
      // /state failures are reflected by connection status; local state is safe.
    });
  };

  const postAck = async (data: string): Promise<void> => {
    try {
      const batch = JSON.parse(data) as RemoteBatch;
      const result = await options.onCommands(batch);
      await paintBarrier();
      const response = await fetch(`${url}/ack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seq: result.seq,
          ok: result.ok,
          results: result.results,
          ...(result.error === undefined ? {} : { error: result.error }),
          state: options.getState(),
        }),
      });
      if (!response.ok) throw new Error(`ack returned ${response.status}`);
      pushState();
    } catch {
      setStatus({
        state: 'error',
        detail: `Bridge ack failed at ${url}`,
      });
    }
  };

  const open = (): void => {
    if (disposed) return;
    setStatus({ state: 'connecting' });
    try {
      source = new EventSource(`${url}/events`);
    } catch {
      setStatus({ state: 'error', detail: `Bridge not reachable at ${url}` });
      scheduleRetry();
      return;
    }
    source.onopen = () => {
      if (disposed) return;
      setStatus({ state: 'connected' });
      pushState();
    };
    source.onerror = () => {
      if (disposed) return;
      setStatus({
        state: 'error',
        detail: `Bridge connection lost at ${url}`,
      });
    };
    source.addEventListener('commands', (event) => {
      void postAck((event as MessageEvent<string>).data);
    });
  };

  const scheduleRetry = (): void => {
    if (disposed || retryTimer !== null) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void probe();
    }, RETRY_MS);
  };

  const probe = async (): Promise<void> => {
    if (disposed) return;
    probeController?.abort();
    const controller = new AbortController();
    probeController = controller;
    probeTimer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    try {
      const response = await fetch(`${url}/health`, { signal: controller.signal });
      if (!response.ok) throw new Error(`health returned ${response.status}`);
      if (probeTimer !== null) clearTimeout(probeTimer);
      probeTimer = null;
      if (disposed) return;
      open();
    } catch {
      if (probeTimer !== null) clearTimeout(probeTimer);
      probeTimer = null;
      if (disposed) return;
      setStatus({ state: 'error', detail: `Bridge not reachable at ${url}` });
      scheduleRetry();
    }
  };

  void probe();

  return {
    pushState,
    dispose() {
      disposed = true;
      if (retryTimer !== null) clearTimeout(retryTimer);
      retryTimer = null;
      if (probeTimer !== null) clearTimeout(probeTimer);
      probeTimer = null;
      probeController?.abort();
      probeController = null;
      source?.close();
      source = null;
    },
  };
}
