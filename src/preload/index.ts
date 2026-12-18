import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS } from '../shared/ipc/channels';
import type { AgentControlBridge } from '../shared/ipc/contracts';

const agentControlBridge: AgentControlBridge = {
  getSystemStatus: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_GET_STATUS),
};

contextBridge.exposeInMainWorld('agentControl', agentControlBridge);
