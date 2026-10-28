/** Wire types shared by the editor bridge client and remote executor. */

export type RemoteOp = 'translate' | 'setOffset' | 'reset' | 'selectLayer';

export interface RemoteCommand {
  readonly op: RemoteOp;
  readonly layer?: string;
  readonly pins?: readonly string[];
  readonly groups?: readonly string[];
  readonly by?: { readonly dx: number; readonly dy: number };
  readonly offset?: { readonly dx: number; readonly dy: number };
}

export interface RemoteBatch {
  readonly seq: number;
  readonly commands: readonly RemoteCommand[];
  readonly converge?: boolean;
}

export interface RemoteMovedPin {
  readonly layer: string;
  readonly pin: string;
  readonly x: number;
  readonly y: number;
}

export interface RemoteSkippedPin {
  readonly pin: string;
  readonly reason: 'fixed' | 'unknown-pin' | 'unknown-group';
}

export interface RemoteCommandResult {
  readonly op: RemoteOp;
  readonly layer?: string;
  readonly moved: readonly RemoteMovedPin[];
  readonly skipped: readonly RemoteSkippedPin[];
  readonly error?: { readonly code: string; readonly message: string };
}

export interface RemoteBatchResult {
  readonly ok: boolean;
  readonly seq: number;
  readonly results: readonly RemoteCommandResult[];
  readonly error?: { readonly code: string; readonly message: string };
}

export interface RemoteStatePin {
  readonly id: string;
  readonly name: string;
  readonly rest: { readonly x: number; readonly y: number };
  readonly position: { readonly x: number; readonly y: number };
  readonly fixed: boolean;
}

export interface RemoteStateGroup {
  readonly id: string;
  readonly name: string;
  readonly pins: readonly string[];
}

export interface RemoteStateLayer {
  readonly id: string;
  readonly name: string;
  readonly visible: boolean;
  readonly posed: boolean;
  readonly placement: { readonly x: number; readonly y: number; readonly scale: number };
  readonly pins: readonly RemoteStatePin[];
  readonly groups: readonly RemoteStateGroup[];
}

export interface RemoteState {
  readonly project: { readonly fileName: string | null; readonly dirty: boolean };
  readonly artboard: {
    readonly viewBox: readonly [number, number, number, number];
  };
  readonly activeLayer: string | null;
  readonly layers: readonly RemoteStateLayer[];
  /** Merged editor warning count at the time the snapshot was produced. */
  readonly warnings: number;
}

export interface BridgeStatus {
  readonly state: 'off' | 'connecting' | 'connected' | 'error';
  readonly detail?: string;
}
