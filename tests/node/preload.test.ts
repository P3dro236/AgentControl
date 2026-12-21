import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IPC_CHANNELS } from '../../src/shared/ipc/channels';

const exposeInMainWorldMock = vi.fn();
const invokeMock = vi.fn();
const onMock = vi.fn();
const removeListenerMock = vi.fn();

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: exposeInMainWorldMock,
  },
  ipcRenderer: {
    invoke: invokeMock,
    on: onMock,
    removeListener: removeListenerMock,
  },
}));

beforeEach(() => {
  vi.resetModules();
  exposeInMainWorldMock.mockReset();
  invokeMock.mockReset().mockResolvedValue({ ok: true });
  onMock.mockReset();
  removeListenerMock.mockReset();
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
      'cancelAiRequest',
      'cancelSkillsTerminal',
      'compareHistorySessions',
      'configureAntigravity',
      'createSkill',
      'deleteCredential',
      'deleteHistorySession',
      'deleteSkill',
      'duplicateSkill',
      'editMarkdownWithAi',
      'exportHistoryProjectJson',
      'exportHistoryReport',
      'exportSkill',
      'generateSkillMarkdown',
      'generateSkillQuestions',
      'getAiConfig',
      'getAntigravityStatus',
      'getContextStatus',
      'getCredentialsStatus',
      'getGraphLayout',
      'getHistoryOverview',
      'getHistoryStorageInfo',
      'getLocale',
      'getProjectFileDiff',
      'getSessionGraph',
      'getSkillsTerminalState',
      'getSystemStatus',
      'getTheme',
      'importSkill',
      'initContextStructure',
      'listAiModels',
      'listCredentials',
      'listProjectFiles',
      'listProjects',
      'listSessions',
      'listSkills',
      'onSkillsTerminalEvent',
      'pickDirectory',
      'previewAntigravityConfiguration',
      'queryEvents',
      'readContextFile',
      'readSkill',
      'registerProject',
      'runSkillsTerminal',
      'searchHistoryEvents',
      'setAiConfig',
      'setContextLocation',
      'setCredential',
      'setGraphLayout',
      'setLocale',
      'setTheme',
      'syncAntigravity',
      'transferSkill',
      'uninstallAntigravity',
      'validateContextConsistency',
      'writeContextFile',
      'writeSkill',
      'writeSkillsTerminalStdin',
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

    // onSkillsTerminalEvent não vaza o IpcRendererEvent e remove o listener ao cancelar.
    const listener = vi.fn();
    const unsubscribe = (
      api.onSkillsTerminalEvent as unknown as (
        cb: typeof listener,
      ) => () => void
    )(listener);
    expect(onMock).toHaveBeenCalledWith(
      IPC_CHANNELS.SKILLS_TERMINAL_EVENT,
      expect.any(Function),
    );
    const wrapped = onMock.mock.calls[0]?.[1] as (
      evt: unknown,
      payload: unknown,
    ) => void;
    wrapped({ sender: 'internal' }, { snapshot: { status: 'running' } });
    expect(listener).toHaveBeenCalledWith({ snapshot: { status: 'running' } });
    unsubscribe();
    expect(removeListenerMock).toHaveBeenCalledWith(
      IPC_CHANNELS.SKILLS_TERMINAL_EVENT,
      wrapped,
    );
  });
});
