import type {
  EventQueryFilter,
  PersistedEvent,
} from '../../core/domain/event-query';
import type {
  AdapterCapabilities,
  AdapterSyncSummary,
  AntigravityIntegrationStatus,
  ConfigurationFilePreview,
  ConfigurationPreview,
  DetailProfile,
  DetailProfileSpec,
  HarnessDetectionResult,
  ProjectIntegrationRecord,
} from '../../core/domain/integration';
import type { MemoryLocation, ProjectRecord } from '../../core/domain/project';
import type { SessionRecord } from '../../core/domain/session';
import type {
  DatabaseHealth,
  SystemStatus,
} from '../../core/domain/system-status';
import type { EventFidelity } from '../../core/events/canonical-event';

export type {
  AdapterCapabilities,
  AdapterSyncSummary,
  AntigravityIntegrationStatus,
  ConfigurationFilePreview,
  ConfigurationPreview,
  DatabaseHealth,
  DetailProfile,
  DetailProfileSpec,
  EventFidelity,
  EventQueryFilter,
  HarnessDetectionResult,
  MemoryLocation,
  PersistedEvent,
  ProjectIntegrationRecord,
  ProjectRecord,
  SessionRecord,
  SystemStatus,
};

export interface RegisterProjectPayload {
  readonly name?: string;
  readonly rootPath: string;
  readonly memoryLocation?: MemoryLocation;
}

export interface RegisterProjectResponse {
  readonly project: ProjectRecord;
  readonly created: boolean;
}

export interface PickDirectoryResponse {
  readonly canceled: boolean;
  readonly directoryPath?: string;
}

export interface ListSessionsPayload {
  readonly projectId: string;
}

export interface QueryEventsPayload {
  readonly projectId: string;
  readonly sessionId?: string;
  readonly type?: string;
  readonly fidelity?: EventFidelity;
  readonly afterRowSeq?: number;
  readonly limit?: number;
}

export interface AntigravityProjectPayload {
  readonly projectId: string;
}

export interface AntigravityPreviewPayload {
  readonly projectId: string;
  readonly detailProfile: DetailProfile;
  readonly enableDiagnosticRule: boolean;
}

export interface AntigravityConfigurePayload extends AntigravityPreviewPayload {
  readonly authorized: boolean;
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
  listProjects(): Promise<IpcResult<readonly ProjectRecord[]>>;
  registerProject(
    payload: RegisterProjectPayload,
  ): Promise<IpcResult<RegisterProjectResponse>>;
  pickDirectory(): Promise<IpcResult<PickDirectoryResponse>>;
  listSessions(
    payload: ListSessionsPayload,
  ): Promise<IpcResult<readonly SessionRecord[]>>;
  queryEvents(
    payload: QueryEventsPayload,
  ): Promise<IpcResult<readonly PersistedEvent[]>>;
  getAntigravityStatus(
    payload: AntigravityProjectPayload,
  ): Promise<IpcResult<AntigravityIntegrationStatus>>;
  previewAntigravityConfiguration(
    payload: AntigravityPreviewPayload,
  ): Promise<IpcResult<ConfigurationPreview>>;
  configureAntigravity(
    payload: AntigravityConfigurePayload,
  ): Promise<IpcResult<ProjectIntegrationRecord>>;
  syncAntigravity(
    payload: AntigravityProjectPayload,
  ): Promise<IpcResult<AdapterSyncSummary>>;
  uninstallAntigravity(
    payload: AntigravityProjectPayload,
  ): Promise<IpcResult<{ readonly removed: true }>>;
}
