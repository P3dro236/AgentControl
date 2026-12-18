export interface DatabaseHealth {
  readonly engine: string;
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
  readonly persistence: DatabaseHealth;
  readonly ipc: {
    readonly contextIsolated: boolean;
    readonly sandboxed: boolean;
  };
  readonly checkedAt: string;
}
