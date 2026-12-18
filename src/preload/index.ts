import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS } from '../shared/ipc/channels';
import type {
  AgentControlBridge,
  AntigravityConfigurePayload,
  AntigravityPreviewPayload,
  AntigravityProjectPayload,
  ContextScopePayload,
  GetProjectFileDiffPayload,
  GetSessionGraphPayload,
  GraphLayoutPreferencePayload,
  ListProjectFilesPayload,
  ListSessionsPayload,
  QueryEventsPayload,
  ReadContextFilePayload,
  RegisterProjectPayload,
  SetContextLocationPayload,
  ValidateContextConsistencyPayload,
  WriteContextFilePayload,
} from '../shared/ipc/contracts';

const agentControlBridge: AgentControlBridge = {
  getSystemStatus: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_GET_STATUS),
  listProjects: () => ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_LIST),
  registerProject: (payload: RegisterProjectPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_REGISTER, payload),
  pickDirectory: () => ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_PICK_DIRECTORY),
  listSessions: (payload: ListSessionsPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_LIST, payload),
  queryEvents: (payload: QueryEventsPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.EVENTS_QUERY, payload),
  getAntigravityStatus: (payload: AntigravityProjectPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.INTEGRATIONS_ANTIGRAVITY_STATUS, payload),
  previewAntigravityConfiguration: (payload: AntigravityPreviewPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.INTEGRATIONS_ANTIGRAVITY_PREVIEW, payload),
  configureAntigravity: (payload: AntigravityConfigurePayload) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.INTEGRATIONS_ANTIGRAVITY_CONFIGURE,
      payload,
    ),
  syncAntigravity: (payload: AntigravityProjectPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.INTEGRATIONS_ANTIGRAVITY_SYNC, payload),
  uninstallAntigravity: (payload: AntigravityProjectPayload) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.INTEGRATIONS_ANTIGRAVITY_UNINSTALL,
      payload,
    ),
  getSessionGraph: (payload: GetSessionGraphPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_GET_GRAPH, payload),
  getGraphLayout: () =>
    ipcRenderer.invoke(IPC_CHANNELS.PREFERENCES_GET_GRAPH_LAYOUT),
  setGraphLayout: (payload: GraphLayoutPreferencePayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.PREFERENCES_SET_GRAPH_LAYOUT, payload),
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
};

contextBridge.exposeInMainWorld('agentControl', agentControlBridge);
