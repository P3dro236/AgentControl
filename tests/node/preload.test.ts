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
  it('expoe apenas agentControl.getSystemStatus e nao repassa argumentos arbitrarios', async () => {
    await import('../../src/preload/index');

    expect(exposeInMainWorldMock).toHaveBeenCalledTimes(1);
    const [apiKey, api] = exposeInMainWorldMock.mock.calls[0] as [
      string,
      Record<string, (...args: unknown[]) => Promise<unknown>>,
    ];

    expect(apiKey).toBe('agentControl');
    expect(Object.keys(api)).toEqual(['getSystemStatus']);

    await api.getSystemStatus?.('argumento-indevido', { secret: true });
    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledWith(IPC_CHANNELS.SYSTEM_GET_STATUS);
  });
});
