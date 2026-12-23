import type {
  AiAdaptiveQuestion,
  AiConfigSnapshot,
  AiDiscoveredModelsCache,
  AiGeneratedSkillDraft,
  AiMarkdownEditResult,
  AiMarkdownEditTarget,
  AiOperationKind,
  AiPromptPackage,
  AiProviderConfig,
  AiProviderId,
  AiProviderSpec,
  AiQuestionAnswer,
  AiQuestionnaireResult,
  AiScopeItem,
} from '../../core/domain/ai';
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
  EventCategoryFilter,
  FailureCategory,
  FailureRecord,
  HistoryEventSearchFilter,
  HistoryEventSearchResult,
  HistoryFilterCriteria,
  HistoryStorageInfo,
  ImprovementRecommendation,
  ProjectAnalyticsOverview,
  RecommendationPriority,
  SessionAnalyticsSummary,
  SessionComparisonDeltas,
  SessionComparisonReport,
  SessionDurationKind,
  ToolComparisonRow,
  ToolMetricSummary,
} from '../../core/domain/history-analytics';
import type {
  AdapterCapabilities,
  AdapterSyncSummary,
  ConfigurationFilePreview,
  ConfigurationPreview,
  DetailProfile,
  DetailProfileSpec,
  HarnessDetectionResult,
  HarnessIntegrationStatus,
  IntegrationHarnessId,
  ProjectIntegrationRecord,
} from '../../core/domain/integration';
import type { AppLocaleId } from '../../core/domain/locale';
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
import type { SessionRecord, SessionStatus } from '../../core/domain/session';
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
  SkillsTerminalChunk,
  SkillsTerminalSessionSnapshot,
  SkillsTerminalStatus,
  SkillsTerminalStreamEvent,
  SkillTransferMode,
  SkillTransferResult,
} from '../../core/domain/skills';
import type {
  DatabaseHealth,
  SystemStatus,
} from '../../core/domain/system-status';
import type { AppThemeId, AppThemeSpec } from '../../core/domain/theme';
import type {
  UsageOverview,
  UsageOverviewFilter,
} from '../../core/domain/usage-overview';
import type { UsageSettings } from '../../core/domain/usage-settings';
import type {
  EventFidelity,
  HarnessSourceId,
} from '../../core/events/canonical-event';

export {
  INTEGRATION_HARNESS_IDS,
  INTEGRATION_HARNESS_LABELS,
  isLocalTranscriptHarness,
} from '../../core/domain/integration';
export type {
  AdapterCapabilities,
  AdapterSyncSummary,
  AiAdaptiveQuestion,
  AiConfigSnapshot,
  AiDiscoveredModelsCache,
  AiGeneratedSkillDraft,
  AiMarkdownEditResult,
  AiMarkdownEditTarget,
  AiOperationKind,
  AiPromptPackage,
  AiProviderConfig,
  AiProviderId,
  AiProviderSpec,
  AiQuestionAnswer,
  AiQuestionnaireResult,
  AiScopeItem,
  AppThemeId,
  AppThemeSpec,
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
  EventCategoryFilter,
  EventFidelity,
  EventQueryFilter,
  FailureCategory,
  FailureRecord,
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
  HarnessIntegrationStatus,
  HarnessSourceId,
  HistoryEventSearchFilter,
  HistoryEventSearchResult,
  HistoryFilterCriteria,
  HistoryStorageInfo,
  ImprovementRecommendation,
  IntegrationHarnessId,
  MemoryDocument,
  MemoryFileDescriptor,
  MemoryLocation,
  MemoryScope,
  MemorySlotCheck,
  MemorySlotKind,
  MemorySlotStatus,
  MemoryStatusReport,
  PersistedEvent,
  ProjectAnalyticsOverview,
  ProjectFileDiff,
  ProjectFileDiffReason,
  ProjectFileDiffStatus,
  ProjectFileTree,
  ProjectIntegrationRecord,
  ProjectRecord,
  ProjectTreeEntry,
  RecommendationPriority,
  SessionAnalyticsSummary,
  SessionComparisonDeltas,
  SessionComparisonReport,
  SessionDurationKind,
  SessionGraphModel,
  SessionGraphState,
  SessionRecord,
  SessionStatus,
  SkillConflict,
  SkillConflictKind,
  SkillDocument,
  SkillScope,
  SkillSummary,
  SkillsLibraryReport,
  SkillsTerminalChunk,
  SkillsTerminalSessionSnapshot,
  SkillsTerminalStatus,
  SkillsTerminalStreamEvent,
  SkillTransferMode,
  SkillTransferResult,
  SystemStatus,
  ToolComparisonRow,
  ToolMetricSummary,
  UsageOverview,
  UsageOverviewFilter,
  UsageSettings,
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

export interface RelocateProjectPayload {
  readonly projectId: string;
  readonly rootPath: string;
  /** Confirma a união com o projeto que já usa a pasta. Não pode ser desfeita. */
  readonly mergeExisting?: boolean;
}

export type RelocateProjectResponse =
  | {
      readonly relocated: true;
      readonly project: ProjectRecord;
      readonly mergedProjectId?: string;
    }
  | { readonly relocated: false; readonly otherProjectName: string };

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
  readonly harness?: HarnessSourceId;
  readonly order?: 'asc' | 'desc';
  readonly afterRowSeq?: number;
  readonly limit?: number;
}

export interface IntegrationProjectPayload {
  readonly projectId: string;
}

export interface IntegrationPreviewPayload {
  readonly projectId: string;
  readonly detailProfile: DetailProfile;
  readonly enableDiagnosticRule: boolean;
}

export interface IntegrationConfigurePayload extends IntegrationPreviewPayload {
  readonly authorized: boolean;
}

export interface GetSessionGraphPayload {
  readonly projectId: string;
  readonly sessionId: string;
}

export interface GraphLayoutPreferencePayload {
  readonly layout: GraphLayoutId;
}

export interface ThemePreferencePayload {
  readonly theme: AppThemeId;
}

export interface ThemePreferenceResponse {
  readonly theme: AppThemeId;
}

export interface LocalePreferencePayload {
  readonly locale: AppLocaleId;
}

export interface LocalePreferenceResponse {
  readonly locale: AppLocaleId;
}

export interface UsageSettingsResponse {
  readonly settings: UsageSettings;
  /** Modelos com consumo registrado, para o cadastro de preços. */
  readonly observedModels: readonly string[];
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

export interface SetAiConfigPayload {
  readonly providerId: AiProviderId;
  readonly model: string;
  readonly credentialKey: string | null;
}

export interface ListAiModelsPayload {
  readonly requestId: string;
  readonly providerId: AiProviderId;
  readonly credentialKey: string;
  readonly confirmed: boolean;
}

export interface AiExpectedConfigPayload {
  readonly providerId: AiProviderId;
  readonly model: string;
  readonly credentialKey: string | null;
}

export interface GenerateSkillQuestionsPayload {
  readonly requestId: string;
  readonly description: string;
  readonly scope: SkillScope;
  readonly projectName?: string | null;
  readonly expectedConfig?: AiExpectedConfigPayload;
  readonly confirmed: boolean;
}

export interface GenerateSkillMarkdownPayload {
  readonly requestId: string;
  readonly description: string;
  readonly scope: SkillScope;
  readonly answers: readonly AiQuestionAnswer[];
  readonly projectName?: string | null;
  readonly expectedConfig?: AiExpectedConfigPayload;
  readonly confirmed: boolean;
}

export interface EditMarkdownWithAiPayload {
  readonly requestId: string;
  readonly targetKind: AiMarkdownEditTarget;
  readonly documentPath: string;
  readonly currentMarkdown: string;
  readonly instruction: string;
  readonly projectName?: string | null;
  readonly expectedConfig?: AiExpectedConfigPayload;
  readonly confirmed: boolean;
}

export interface CancelAiRequestPayload {
  readonly requestId: string;
}

export interface GetHistoryOverviewPayload {
  readonly projectId: string;
  readonly query?: string;
  readonly status?: SessionStatus;
  readonly harness?: HarnessSourceId;
  readonly toolName?: string;
  readonly onlyFailures?: boolean;
  readonly observedLate?: boolean;
  readonly fromDate?: string;
  readonly toDate?: string;
}

export interface CompareHistorySessionsPayload {
  readonly projectId: string;
  readonly baseSessionId: string;
  readonly candidateSessionId: string;
}

export interface SearchHistoryEventsPayload {
  readonly projectId: string;
  readonly sessionId?: string;
  readonly category?: EventCategoryFilter;
  readonly type?: string;
  readonly fidelity?: EventFidelity;
  readonly harness?: HarnessSourceId;
  readonly toolName?: string;
  readonly onlyFailures?: boolean;
  readonly query?: string;
  readonly fromDate?: string;
  readonly toDate?: string;
  readonly limit?: number;
  readonly offset?: number;
}

export interface GetHistoryStorageInfoPayload {
  readonly projectId?: string;
}

export interface ExportHistoryReportPayload {
  readonly projectId: string;
  readonly mode: 'overview' | 'comparison';
  readonly filter?: Omit<GetHistoryOverviewPayload, 'projectId'>;
  readonly baseSessionId?: string;
  readonly candidateSessionId?: string;
}

export type ExportHistoryReportResponse =
  | { readonly canceled: true }
  | { readonly canceled: false; readonly exportedPath: string };

export interface ExportHistoryProjectJsonPayload {
  readonly projectId: string;
}

export type ExportHistoryProjectJsonResponse =
  | { readonly canceled: true }
  | {
      readonly canceled: false;
      readonly exportedPath: string;
      readonly sessionCount: number;
      readonly eventCount: number;
    };

export interface DeleteHistorySessionPayload {
  readonly projectId: string;
  readonly sessionId: string;
  readonly confirmed: boolean;
}

export interface DeleteHistorySessionResponse {
  readonly removed: boolean;
  readonly deletedEvents: number;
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
  relocateProject(
    payload: RelocateProjectPayload,
  ): Promise<IpcResult<RelocateProjectResponse>>;
  pickDirectory(): Promise<IpcResult<PickDirectoryResponse>>;
  listSessions(
    payload: ListSessionsPayload,
  ): Promise<IpcResult<readonly SessionRecord[]>>;
  queryEvents(
    payload: QueryEventsPayload,
  ): Promise<IpcResult<readonly PersistedEvent[]>>;
  getIntegrationStatus(
    harness: IntegrationHarnessId,
    payload: IntegrationProjectPayload,
  ): Promise<IpcResult<HarnessIntegrationStatus>>;
  previewIntegration(
    harness: IntegrationHarnessId,
    payload: IntegrationPreviewPayload,
  ): Promise<IpcResult<ConfigurationPreview>>;
  configureIntegration(
    harness: IntegrationHarnessId,
    payload: IntegrationConfigurePayload,
  ): Promise<IpcResult<ProjectIntegrationRecord>>;
  syncIntegration(
    harness: IntegrationHarnessId,
    payload: IntegrationProjectPayload,
  ): Promise<IpcResult<AdapterSyncSummary>>;
  uninstallIntegration(
    harness: IntegrationHarnessId,
    payload: IntegrationProjectPayload,
  ): Promise<IpcResult<{ readonly removed: true }>>;
  getSessionGraph(
    payload: GetSessionGraphPayload,
  ): Promise<IpcResult<SessionGraphModel>>;
  getGraphLayout(): Promise<IpcResult<GraphLayoutPreferencePayload>>;
  setGraphLayout(
    payload: GraphLayoutPreferencePayload,
  ): Promise<IpcResult<GraphLayoutPreferencePayload>>;
  getTheme(): Promise<IpcResult<ThemePreferenceResponse>>;
  setTheme(
    payload: ThemePreferencePayload,
  ): Promise<IpcResult<ThemePreferenceResponse>>;
  getLocale(): Promise<IpcResult<LocalePreferenceResponse>>;
  setLocale(
    payload: LocalePreferencePayload,
  ): Promise<IpcResult<LocalePreferenceResponse>>;
  getUsageOverview(
    payload: UsageOverviewFilter,
  ): Promise<IpcResult<UsageOverview>>;
  getUsageSettings(): Promise<IpcResult<UsageSettingsResponse>>;
  saveUsageSettings(
    payload: UsageSettings,
  ): Promise<IpcResult<UsageSettingsResponse>>;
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
  getAiConfig(): Promise<IpcResult<AiConfigSnapshot>>;
  setAiConfig(
    payload: SetAiConfigPayload,
  ): Promise<IpcResult<AiProviderConfig>>;
  listAiModels(
    payload: ListAiModelsPayload,
  ): Promise<IpcResult<AiDiscoveredModelsCache>>;
  generateSkillQuestions(
    payload: GenerateSkillQuestionsPayload,
  ): Promise<IpcResult<AiQuestionnaireResult>>;
  generateSkillMarkdown(
    payload: GenerateSkillMarkdownPayload,
  ): Promise<IpcResult<AiGeneratedSkillDraft>>;
  editMarkdownWithAi(
    payload: EditMarkdownWithAiPayload,
  ): Promise<IpcResult<AiMarkdownEditResult>>;
  cancelAiRequest(
    payload: CancelAiRequestPayload,
  ): Promise<IpcResult<{ readonly canceled: boolean }>>;
  getHistoryOverview(
    payload: GetHistoryOverviewPayload,
  ): Promise<IpcResult<ProjectAnalyticsOverview>>;
  compareHistorySessions(
    payload: CompareHistorySessionsPayload,
  ): Promise<IpcResult<SessionComparisonReport>>;
  searchHistoryEvents(
    payload: SearchHistoryEventsPayload,
  ): Promise<IpcResult<HistoryEventSearchResult>>;
  getHistoryStorageInfo(
    payload?: GetHistoryStorageInfoPayload,
  ): Promise<IpcResult<HistoryStorageInfo>>;
  exportHistoryReport(
    payload: ExportHistoryReportPayload,
  ): Promise<IpcResult<ExportHistoryReportResponse>>;
  exportHistoryProjectJson(
    payload: ExportHistoryProjectJsonPayload,
  ): Promise<IpcResult<ExportHistoryProjectJsonResponse>>;
  deleteHistorySession(
    payload: DeleteHistorySessionPayload,
  ): Promise<IpcResult<DeleteHistorySessionResponse>>;
}
