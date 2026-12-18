import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS } from '../shared/ipc/channels';
import type {
  AgentControlBridge,
  ListSessionsPayload,
  QueryEventsPayload,
  RegisterProjectPayload,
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
};

contextBridge.exposeInMainWorld('agentControl', agentControlBridge);
