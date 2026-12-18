import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IPC_CHANNELS } from '../../src/shared/ipc/channels';

const exposeInMainWorldMock = vi.fn();
const invokeMock = vi.fn();

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: exposeInMainWorldMock,
  },
  ipcRenderer: {
    invoke: invokeMock,
  },
}));

beforeEach(() => {
  vi.resetModules();
  exposeInMainWorldMock.mockReset();
  invokeMock.mockReset().mockResolvedValue({ ok: true });
});

describe('preload bridge isolado', () => {
  it('expoe apenas os metodos permitidos de agentControl e nao repassa argumentos extras', async () => {
    await import('../../src/preload/index');

    expect(exposeInMainWorldMock).toHaveBeenCalledTimes(1);
    const [apiKey, api] = exposeInMainWorldMock.mock.calls[0] as [
      string,
      Record<string, (...args: unknown[]) => Promise<unknown>>,
    ];

    expect(apiKey).toBe('agentControl');
    expect(Object.keys(api).sort()).toEqual([
      'configureAntigravity',
      'getAntigravityStatus',
      'getContextStatus',
      'getGraphLayout',
      'getProjectFileDiff',
      'getSessionGraph',
      'getSystemStatus',
      'initContextStructure',
      'listProjectFiles',
      'listProjects',
      'listSessions',
      'pickDirectory',
      'previewAntigravityConfiguration',
      'queryEvents',
      'readContextFile',
      'registerProject',
      'setContextLocation',
      'setGraphLayout',
      'syncAntigravity',
      'uninstallAntigravity',
      'validateContextConsistency',
      'writeContextFile',
    ]);

    await api.getSystemStatus?.('argumento-indevido', { secret: true });
    expect(invokeMock).toHaveBeenCalledWith(IPC_CHANNELS.SYSTEM_GET_STATUS);

    await api.listProjects?.('extra');
    expect(invokeMock).toHaveBeenCalledWith(IPC_CHANNELS.PROJECTS_LIST);

    await api.syncAntigravity?.({ projectId: 'p1' }, 'extra-ignored');
    expect(invokeMock).toHaveBeenCalledWith(
      IPC_CHANNELS.INTEGRATIONS_ANTIGRAVITY_SYNC,
      { projectId: 'p1' },
    );
  });
});
