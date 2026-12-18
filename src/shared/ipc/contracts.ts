import type {
  ConsistencyCategory,
  ConsistencyFinding,
  ConsistencyReport,
  ConsistencySeverity,
  MemoryDocument,
  MemoryFileDescriptor,
  MemoryScope,
  MemorySlotCheck,
  MemorySlotKind,
  MemorySlotStatus,
  MemoryStatusReport,
} from '../../core/domain/context-memory';
import type {
  CredentialReference,
  CredentialStoreStatus,
} from '../../core/domain/credentials';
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
import type {
  DiffHunk,
  DiffLine,
  DiffLineKind,
  ProjectFileDiff,
  ProjectFileDiffReason,
  ProjectFileDiffStatus,
  ProjectFileTree,
  ProjectTreeEntry,
} from '../../core/domain/project-files';
import type { SessionRecord } from '../../core/domain/session';
import type {
  GraphActorKind,
  GraphActorNode,
  GraphDirectionalEdge,
  GraphFileChangeItem,
  GraphLayoutId,
  GraphLayoutSpec,
  GraphMessageItem,
  GraphNodeStatus,
  GraphTimelineItem,
  GraphToolInvocationItem,
  GraphToolNode,
  SessionGraphModel,
  SessionGraphState,
} from '../../core/domain/session-graph';
import type {
  SkillConflict,
  SkillConflictKind,
  SkillDocument,
  SkillScope,
  SkillSummary,
  SkillsLibraryReport,
  SkillTransferMode,
  SkillTransferResult,
} from '../../core/domain/skills';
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
  ConsistencyCategory,
  ConsistencyFinding,
  ConsistencyReport,
  ConsistencySeverity,
  CredentialReference,
  CredentialStoreStatus,
  DatabaseHealth,
  DetailProfile,
  DetailProfileSpec,
  DiffHunk,
  DiffLine,
  DiffLineKind,
  EventFidelity,
  EventQueryFilter,
  GraphActorKind,
  GraphActorNode,
  GraphDirectionalEdge,
  GraphFileChangeItem,
  GraphLayoutId,
  GraphLayoutSpec,
  GraphMessageItem,
  GraphNodeStatus,
  GraphTimelineItem,
  GraphToolInvocationItem,
  GraphToolNode,
  HarnessDetectionResult,
  MemoryDocument,
  MemoryFileDescriptor,
  MemoryLocation,
  MemoryScope,
  MemorySlotCheck,
  MemorySlotKind,
  MemorySlotStatus,
  MemoryStatusReport,
  PersistedEvent,
  ProjectFileDiff,
  ProjectFileDiffReason,
  ProjectFileDiffStatus,
  ProjectFileTree,
  ProjectIntegrationRecord,
  ProjectRecord,
  ProjectTreeEntry,
  SessionGraphModel,
  SessionGraphState,
  SessionRecord,
  SkillConflict,
  SkillConflictKind,
  SkillDocument,
  SkillScope,
  SkillSummary,
  SkillsLibraryReport,
  SkillTransferMode,
  SkillTransferResult,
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

export interface GetSessionGraphPayload {
  readonly projectId: string;
  readonly sessionId: string;
}

export interface GraphLayoutPreferencePayload {
  readonly layout: GraphLayoutId;
}

export interface ListProjectFilesPayload {
  readonly projectId: string;
}

export interface GetProjectFileDiffPayload {
  readonly projectId: string;
  readonly relativePath: string;
}

export interface ContextScopePayload {
  readonly scope: MemoryScope;
  readonly projectId?: string;
}

export interface SetContextLocationPayload {
  readonly projectId: string;
  readonly memoryLocation: MemoryLocation;
}

export interface ReadContextFilePayload {
  readonly scope: MemoryScope;
  readonly projectId?: string;
  readonly relativePath: string;
}

export interface WriteContextFilePayload {
  readonly scope: MemoryScope;
  readonly projectId?: string;
  readonly relativePath: string;
  readonly content: string;
  readonly createOnly?: boolean;
}

export interface ValidateContextConsistencyPayload {
  readonly projectId: string;
}

export interface SkillsScopePayload {
  readonly scope: SkillScope;
  readonly projectId?: string;
}

export interface ReadSkillPayload {
  readonly scope: SkillScope;
  readonly projectId?: string;
  readonly relativePath: string;
}

export interface CreateSkillPayload {
  readonly scope: SkillScope;
  readonly projectId?: string;
  readonly name: string;
  readonly category: string;
  readonly description?: string;
}

export interface WriteSkillPayload {
  readonly scope: SkillScope;
  readonly projectId?: string;
  readonly relativePath: string;
  readonly content: string;
}

export interface DuplicateSkillPayload {
  readonly scope: SkillScope;
  readonly projectId?: string;
  readonly relativePath: string;
  readonly targetSlug: string;
}

export interface DeleteSkillPayload {
  readonly scope: SkillScope;
  readonly projectId?: string;
  readonly relativePath: string;
  readonly confirmed: boolean;
}

export interface TransferSkillPayload {
  readonly sourceScope: SkillScope;
  readonly targetScope: SkillScope;
  readonly projectId: string;
  readonly relativePath: string;
  readonly mode: SkillTransferMode;
  readonly targetCategory?: string;
  readonly targetSlug?: string;
}

export interface ImportSkillPayload {
  readonly scope: SkillScope;
  readonly projectId?: string;
  readonly category?: string;
  readonly targetSlug?: string;
}

export type SkillImportResponse =
  | { readonly canceled: true }
  | { readonly canceled: false; readonly document: SkillDocument };

export interface ExportSkillPayload {
  readonly scope: SkillScope;
  readonly projectId?: string;
  readonly relativePath: string;
}

export type SkillExportResponse =
  | { readonly canceled: true }
  | { readonly canceled: false; readonly exportedPath: string };

export type SkillsTerminalStatus =
  'idle' | 'running' | 'completed' | 'failed' | 'canceled';

export interface SkillsTerminalChunk {
  readonly seq: number;
  readonly stream: 'stdout' | 'stderr' | 'system';
  readonly text: string;
  readonly timestamp: string;
}

export interface SkillsTerminalSessionSnapshot {
  readonly sessionId: string | null;
  readonly status: SkillsTerminalStatus;
  readonly scope?: SkillScope;
  readonly projectId?: string;
  readonly command: string;
  readonly cwd: string;
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly exitCode?: number | null;
  readonly chunks: readonly SkillsTerminalChunk[];
  readonly truncated: boolean;
}

export interface SkillsTerminalStreamEvent {
  readonly snapshot: SkillsTerminalSessionSnapshot;
}

export interface RunSkillsTerminalPayload {
  readonly scope: SkillScope;
  readonly projectId?: string;
  readonly command: string;
  readonly confirmed: boolean;
}

export interface WriteSkillsTerminalStdinPayload {
  readonly sessionId: string;
  readonly data: string;
}

export interface CancelSkillsTerminalPayload {
  readonly sessionId: string;
}

export interface SetCredentialPayload {
  readonly key: string;
  readonly label: string;
  readonly secret: string;
}

export interface DeleteCredentialPayload {
  readonly key: string;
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
  getSessionGraph(
    payload: GetSessionGraphPayload,
  ): Promise<IpcResult<SessionGraphModel>>;
  getGraphLayout(): Promise<IpcResult<GraphLayoutPreferencePayload>>;
  setGraphLayout(
    payload: GraphLayoutPreferencePayload,
  ): Promise<IpcResult<GraphLayoutPreferencePayload>>;
  listProjectFiles(
    payload: ListProjectFilesPayload,
  ): Promise<IpcResult<ProjectFileTree>>;
  getProjectFileDiff(
    payload: GetProjectFileDiffPayload,
  ): Promise<IpcResult<ProjectFileDiff>>;
  getContextStatus(
    payload: ContextScopePayload,
  ): Promise<IpcResult<MemoryStatusReport>>;
  setContextLocation(
    payload: SetContextLocationPayload,
  ): Promise<IpcResult<ProjectRecord>>;
  initContextStructure(
    payload: ContextScopePayload,
  ): Promise<IpcResult<MemoryStatusReport>>;
  readContextFile(
    payload: ReadContextFilePayload,
  ): Promise<IpcResult<MemoryDocument>>;
  writeContextFile(
    payload: WriteContextFilePayload,
  ): Promise<IpcResult<MemoryDocument>>;
  validateContextConsistency(
    payload: ValidateContextConsistencyPayload,
  ): Promise<IpcResult<ConsistencyReport>>;
  listSkills(
    payload: SkillsScopePayload,
  ): Promise<IpcResult<SkillsLibraryReport>>;
  readSkill(payload: ReadSkillPayload): Promise<IpcResult<SkillDocument>>;
  createSkill(payload: CreateSkillPayload): Promise<IpcResult<SkillDocument>>;
  writeSkill(payload: WriteSkillPayload): Promise<IpcResult<SkillDocument>>;
  duplicateSkill(
    payload: DuplicateSkillPayload,
  ): Promise<IpcResult<SkillDocument>>;
  deleteSkill(
    payload: DeleteSkillPayload,
  ): Promise<IpcResult<{ readonly removed: true }>>;
  transferSkill(
    payload: TransferSkillPayload,
  ): Promise<IpcResult<SkillTransferResult>>;
  importSkill(
    payload: ImportSkillPayload,
  ): Promise<IpcResult<SkillImportResponse>>;
  exportSkill(
    payload: ExportSkillPayload,
  ): Promise<IpcResult<SkillExportResponse>>;
  runSkillsTerminal(
    payload: RunSkillsTerminalPayload,
  ): Promise<IpcResult<SkillsTerminalSessionSnapshot>>;
  writeSkillsTerminalStdin(
    payload: WriteSkillsTerminalStdinPayload,
  ): Promise<IpcResult<{ readonly written: true }>>;
  cancelSkillsTerminal(
    payload: CancelSkillsTerminalPayload,
  ): Promise<IpcResult<SkillsTerminalSessionSnapshot>>;
  getSkillsTerminalState(): Promise<IpcResult<SkillsTerminalSessionSnapshot>>;
  onSkillsTerminalEvent(
    listener: (event: SkillsTerminalStreamEvent) => void,
  ): () => void;
  getCredentialsStatus(): Promise<IpcResult<CredentialStoreStatus>>;
  listCredentials(): Promise<IpcResult<readonly CredentialReference[]>>;
  setCredential(
    payload: SetCredentialPayload,
  ): Promise<IpcResult<CredentialReference>>;
  deleteCredential(
    payload: DeleteCredentialPayload,
  ): Promise<IpcResult<{ readonly removed: boolean }>>;
}
