import type {
  DatabaseHealth,
  SystemStatus,
} from '../../core/domain/system-status';

export type { DatabaseHealth, SystemStatus };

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
