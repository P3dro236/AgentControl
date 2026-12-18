export interface PersistenceStatus {
  readonly engine: 'node:sqlite';
  readonly journalMode: string;
  readonly schemaVersion: number;
  readonly appliedMigrations: number;
  readonly healthy: boolean;
}

export interface SystemStatus {
  readonly appVersion: string;
  readonly platform: string;
  readonly runtime: {
    readonly electron: string;
    readonly node: string;
  };
  readonly persistence: PersistenceStatus;
  readonly ipc: {
    readonly contextIsolated: true;
    readonly sandboxed: true;
  };
  readonly checkedAt: string;
}

export interface IpcError {
  readonly code: string;
  readonly message: string;
}

export type IpcResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: IpcError };

export interface AgentControlBridge {
  getSystemStatus(): Promise<IpcResult<SystemStatus>>;
}
