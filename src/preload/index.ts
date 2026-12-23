import { contextBridge, ipcRenderer } from 'electron';
import { INTEGRATION_CHANNELS, IPC_CHANNELS } from '../shared/ipc/channels';
import type {
  AgentControlBridge,
  CancelAiRequestPayload,
  CancelSkillsTerminalPayload,
  CompareHistorySessionsPayload,
  ContextScopePayload,
  CreateSkillPayload,
  DeleteCredentialPayload,
  DeleteHistorySessionPayload,
  DeleteSkillPayload,
  DuplicateSkillPayload,
  EditMarkdownWithAiPayload,
  ExportHistoryProjectJsonPayload,
  ExportHistoryReportPayload,
  ExportSkillPayload,
  GenerateSkillMarkdownPayload,
  GenerateSkillQuestionsPayload,
  GetHistoryOverviewPayload,
  GetHistoryStorageInfoPayload,
  GetProjectFileDiffPayload,
  GetSessionGraphPayload,
  GraphLayoutPreferencePayload,
  ImportSkillPayload,
  IntegrationConfigurePayload,
  IntegrationHarnessId,
  IntegrationPreviewPayload,
  IntegrationProjectPayload,
  ListAiModelsPayload,
  ListProjectFilesPayload,
  ListSessionsPayload,
  LocalePreferencePayload,
  QueryEventsPayload,
  ReadContextFilePayload,
  ReadSkillPayload,
  RegisterProjectPayload,
  RelocateProjectPayload,
  RunSkillsTerminalPayload,
  SearchHistoryEventsPayload,
  SetAiConfigPayload,
  SetContextLocationPayload,
  SetCredentialPayload,
  SkillsScopePayload,
  SkillsTerminalStreamEvent,
  ThemePreferencePayload,
  TransferSkillPayload,
  UsageOverviewFilter,
  UsageSettings,
  ValidateContextConsistencyPayload,
  WriteContextFilePayload,
  WriteSkillPayload,
  WriteSkillsTerminalStdinPayload,
} from '../shared/ipc/contracts';

const agentControlBridge: AgentControlBridge = {
  getSystemStatus: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_GET_STATUS),
  listProjects: () => ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_LIST),
  registerProject: (payload: RegisterProjectPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_REGISTER, payload),
  relocateProject: (payload: RelocateProjectPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_RELOCATE, payload),
  pickDirectory: () => ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_PICK_DIRECTORY),
  listSessions: (payload: ListSessionsPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_LIST, payload),
  queryEvents: (payload: QueryEventsPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.EVENTS_QUERY, payload),
  getIntegrationStatus: (
    harness: IntegrationHarnessId,
    payload: IntegrationProjectPayload,
  ) => ipcRenderer.invoke(INTEGRATION_CHANNELS[harness].status, payload),
  previewIntegration: (
    harness: IntegrationHarnessId,
    payload: IntegrationPreviewPayload,
  ) => ipcRenderer.invoke(INTEGRATION_CHANNELS[harness].preview, payload),
  configureIntegration: (
    harness: IntegrationHarnessId,
    payload: IntegrationConfigurePayload,
  ) => ipcRenderer.invoke(INTEGRATION_CHANNELS[harness].configure, payload),
  syncIntegration: (
    harness: IntegrationHarnessId,
    payload: IntegrationProjectPayload,
  ) => ipcRenderer.invoke(INTEGRATION_CHANNELS[harness].sync, payload),
  uninstallIntegration: (
    harness: IntegrationHarnessId,
    payload: IntegrationProjectPayload,
  ) => ipcRenderer.invoke(INTEGRATION_CHANNELS[harness].uninstall, payload),
  getSessionGraph: (payload: GetSessionGraphPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_GET_GRAPH, payload),
  getGraphLayout: () =>
    ipcRenderer.invoke(IPC_CHANNELS.PREFERENCES_GET_GRAPH_LAYOUT),
  setGraphLayout: (payload: GraphLayoutPreferencePayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.PREFERENCES_SET_GRAPH_LAYOUT, payload),
  getTheme: () => ipcRenderer.invoke(IPC_CHANNELS.PREFERENCES_GET_THEME),
  setTheme: (payload: ThemePreferencePayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.PREFERENCES_SET_THEME, payload),
  getLocale: () => ipcRenderer.invoke(IPC_CHANNELS.PREFERENCES_GET_LOCALE),
  setLocale: (payload: LocalePreferencePayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.PREFERENCES_SET_LOCALE, payload),
  getUsageOverview: (payload: UsageOverviewFilter) =>
    ipcRenderer.invoke(IPC_CHANNELS.USAGE_GET_OVERVIEW, payload),
  getUsageSettings: () => ipcRenderer.invoke(IPC_CHANNELS.USAGE_GET_SETTINGS),
  saveUsageSettings: (payload: UsageSettings) =>
    ipcRenderer.invoke(IPC_CHANNELS.USAGE_SAVE_SETTINGS, payload),
  listProjectFiles: (payload: ListProjectFilesPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.FILES_LIST_TREE, payload),
  getProjectFileDiff: (payload: GetProjectFileDiffPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.FILES_GET_DIFF, payload),
  getContextStatus: (payload: ContextScopePayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.CONTEXT_GET_STATUS, payload),
  setContextLocation: (payload: SetContextLocationPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.CONTEXT_SET_LOCATION, payload),
  initContextStructure: (payload: ContextScopePayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.CONTEXT_INIT_STRUCTURE, payload),
  readContextFile: (payload: ReadContextFilePayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.CONTEXT_READ_FILE, payload),
  writeContextFile: (payload: WriteContextFilePayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.CONTEXT_WRITE_FILE, payload),
  validateContextConsistency: (payload: ValidateContextConsistencyPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.CONTEXT_VALIDATE_CONSISTENCY, payload),
  listSkills: (payload: SkillsScopePayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILLS_LIST, payload),
  readSkill: (payload: ReadSkillPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILLS_READ, payload),
  createSkill: (payload: CreateSkillPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILLS_CREATE, payload),
  writeSkill: (payload: WriteSkillPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILLS_WRITE, payload),
  duplicateSkill: (payload: DuplicateSkillPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILLS_DUPLICATE, payload),
  deleteSkill: (payload: DeleteSkillPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILLS_DELETE, payload),
  transferSkill: (payload: TransferSkillPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILLS_TRANSFER, payload),
  importSkill: (payload: ImportSkillPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILLS_IMPORT, payload),
  exportSkill: (payload: ExportSkillPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILLS_EXPORT, payload),
  runSkillsTerminal: (payload: RunSkillsTerminalPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILLS_TERMINAL_RUN, payload),
  writeSkillsTerminalStdin: (payload: WriteSkillsTerminalStdinPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILLS_TERMINAL_WRITE_STDIN, payload),
  cancelSkillsTerminal: (payload: CancelSkillsTerminalPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILLS_TERMINAL_CANCEL, payload),
  getSkillsTerminalState: () =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILLS_TERMINAL_GET_STATE),
  onSkillsTerminalEvent: (
    listener: (event: SkillsTerminalStreamEvent) => void,
  ) => {
    if (typeof listener !== 'function') {
      return () => undefined;
    }
    const wrapped = (
      _ipcEvent: unknown,
      payload: SkillsTerminalStreamEvent,
    ) => {
      listener(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.SKILLS_TERMINAL_EVENT, wrapped);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.SKILLS_TERMINAL_EVENT, wrapped);
    };
  },
  getCredentialsStatus: () =>
    ipcRenderer.invoke(IPC_CHANNELS.CREDENTIALS_STATUS),
  listCredentials: () => ipcRenderer.invoke(IPC_CHANNELS.CREDENTIALS_LIST),
  setCredential: (payload: SetCredentialPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREDENTIALS_SET, payload),
  deleteCredential: (payload: DeleteCredentialPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREDENTIALS_DELETE, payload),
  getAiConfig: () => ipcRenderer.invoke(IPC_CHANNELS.AI_GET_CONFIG),
  setAiConfig: (payload: SetAiConfigPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.AI_SET_CONFIG, payload),
  listAiModels: (payload: ListAiModelsPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.AI_LIST_MODELS, payload),
  generateSkillQuestions: (payload: GenerateSkillQuestionsPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.AI_GENERATE_SKILL_QUESTIONS, payload),
  generateSkillMarkdown: (payload: GenerateSkillMarkdownPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.AI_GENERATE_SKILL_MARKDOWN, payload),
  editMarkdownWithAi: (payload: EditMarkdownWithAiPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.AI_EDIT_MARKDOWN, payload),
  cancelAiRequest: (payload: CancelAiRequestPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.AI_CANCEL, payload),
  getHistoryOverview: (payload: GetHistoryOverviewPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.HISTORY_GET_OVERVIEW, payload),
  compareHistorySessions: (payload: CompareHistorySessionsPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.HISTORY_COMPARE_SESSIONS, payload),
  searchHistoryEvents: (payload: SearchHistoryEventsPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.HISTORY_SEARCH_EVENTS, payload),
  getHistoryStorageInfo: (payload?: GetHistoryStorageInfoPayload) =>
    payload === undefined
      ? ipcRenderer.invoke(IPC_CHANNELS.HISTORY_GET_STORAGE_INFO)
      : ipcRenderer.invoke(IPC_CHANNELS.HISTORY_GET_STORAGE_INFO, payload),
  exportHistoryReport: (payload: ExportHistoryReportPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.HISTORY_EXPORT_REPORT, payload),
  exportHistoryProjectJson: (payload: ExportHistoryProjectJsonPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.HISTORY_EXPORT_PROJECT_JSON, payload),
  deleteHistorySession: (payload: DeleteHistorySessionPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.HISTORY_DELETE_SESSION, payload),
};

contextBridge.exposeInMainWorld('agentControl', agentControlBridge);
