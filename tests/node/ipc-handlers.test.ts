import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PersistencePort } from '../../src/core/ports/persistence-port';
import { GetSystemHealthUseCase } from '../../src/core/use-cases/get-system-health';
import { IPC_CHANNELS } from '../../src/shared/ipc/channels';

const { handleMock } = vi.hoisted(() => ({
  handleMock: vi.fn(),
}));

vi.mock('electron', () => ({
  ipcMain: {
    handle: handleMock,
  },
}));

import {
  createSystemStatusHandler,
  isTrustedSenderUrl,
  parseAllowedDevOrigin,
  registerIpcHandlers,
} from '../../src/main/ipc-handlers';

const ALLOWED_FILE_URL = 'file:///C:/app/out/renderer/index.html';

function createUseCase(shouldThrow = false): GetSystemHealthUseCase {
  const persistence: PersistencePort = {
    getHealth: () => {
      if (shouldThrow) {
        throw new Error('SECRET_INTERNAL_STACK_DETAIL_12345');
      }
      return {
        engine: 'node:sqlite',
        journalMode: 'WAL',
        schemaVersion: 1,
        appliedMigrations: 1,
        healthy: true,
      };
    },
    getAppliedMigrations: () => [],
    close: () => {},
  };

  return new GetSystemHealthUseCase(persistence, {
    appVersion: '0.1.0',
    platform: 'win32',
    electronVersion: '45.8.2',
    nodeVersion: '24.22.3',
    ipc: { contextIsolated: true, sandboxed: true },
  });
}

beforeEach(() => {
  handleMock.mockReset();
});

describe('IPC handlers (seguranca e validacao)', () => {
  it('aceita apenas o file:// exato do renderer ou dev origin localhost/127.0.0.1 autorizado', () => {
    const devOrigin = parseAllowedDevOrigin('http://localhost:5173/index.html');
    expect(devOrigin).toBe('http://localhost:5173');
    expect(parseAllowedDevOrigin('http://127.0.0.1:4173/')).toBe(
      'http://127.0.0.1:4173',
    );
    expect(parseAllowedDevOrigin('https://evil.example')).toBeUndefined();
    expect(parseAllowedDevOrigin('file:///C:/evil.html')).toBeUndefined();

    const policy = {
      allowedFileUrl: ALLOWED_FILE_URL,
      allowedDevOrigin: devOrigin,
      platform: 'win32',
    };

    expect(
      isTrustedSenderUrl(
        'file:///c:/app/out/renderer/index.html?x=1#top',
        policy,
      ),
    ).toBe(true);
    expect(
      isTrustedSenderUrl('file:///C:/Users/victim/evil.html', policy),
    ).toBe(false);
    expect(isTrustedSenderUrl('http://localhost:5173/', policy)).toBe(true);
    expect(isTrustedSenderUrl('http://localhost:9999/', policy)).toBe(false);
    expect(
      isTrustedSenderUrl('http://localhost:5173/', {
        allowedFileUrl: ALLOWED_FILE_URL,
      }),
    ).toBe(false);
    expect(isTrustedSenderUrl('https://evil.example', policy)).toBe(false);
    expect(isTrustedSenderUrl('javascript:alert(1)', policy)).toBe(false);
    expect(isTrustedSenderUrl(undefined, policy)).toBe(false);
  });

  it('rejeita frame nulo, iframe, origem nao autorizada e argumentos inesperados', () => {
    const handler = createSystemStatusHandler(createUseCase(), {
      allowedFileUrl: ALLOWED_FILE_URL,
      platform: 'win32',
    });

    expect(handler(null, [])).toMatchObject({
      ok: false,
      error: { code: 'UNAUTHORIZED_SENDER' },
    });
    expect(
      handler({ url: ALLOWED_FILE_URL, parent: { id: 1 } }, []),
    ).toMatchObject({
      ok: false,
      error: { code: 'UNAUTHORIZED_SENDER' },
    });
    expect(
      handler({ url: 'file:///C:/other.html', parent: null }, []),
    ).toMatchObject({
      ok: false,
      error: { code: 'UNAUTHORIZED_SENDER' },
    });

    const invalidArgs = handler({ url: ALLOWED_FILE_URL, parent: null }, [
      { extra: true },
    ]);
    expect(invalidArgs.ok).toBe(false);
    if (!invalidArgs.ok) {
      expect(invalidArgs.error.code).toBe('INVALID_ARGUMENTS');
      expect(invalidArgs.error.message).toContain('não');
    }
  });

  it('retorna SystemStatus valido e aciona callback de primeira resposta uma unica vez', () => {
    const onFirst = vi.fn();
    const handler = createSystemStatusHandler(createUseCase(), {
      allowedFileUrl: ALLOWED_FILE_URL,
      platform: 'win32',
      onFirstStatusServed: onFirst,
    });

    const frame = { url: ALLOWED_FILE_URL, parent: null };
    expect(handler(frame, []).ok).toBe(true);
    expect(handler(frame, []).ok).toBe(true);
    expect(onFirst).toHaveBeenCalledTimes(1);
  });

  it('sanitiza erros internos na resposta e registra no onError local', () => {
    const onError = vi.fn();
    const handler = createSystemStatusHandler(createUseCase(true), {
      allowedFileUrl: ALLOWED_FILE_URL,
      platform: 'win32',
      onError,
    });

    const response = handler({ url: ALLOWED_FILE_URL, parent: null }, []);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(response.ok).toBe(false);
    if (!response.ok) {
      expect(response.error.code).toBe('INTERNAL_STATUS_ERROR');
      expect(response.error.message).not.toContain(
        'SECRET_INTERNAL_STACK_DETAIL',
      );
    }
  });

  it('registra o handler no ipcMain repassando event.senderFrame', () => {
    registerIpcHandlers(createUseCase(), {
      allowedFileUrl: ALLOWED_FILE_URL,
      platform: 'win32',
    });

    expect(handleMock).toHaveBeenCalledTimes(1);
    expect(handleMock.mock.calls[0]?.[0]).toBe(IPC_CHANNELS.SYSTEM_GET_STATUS);

    const registered = handleMock.mock.calls[0]?.[1] as (
      event: { senderFrame: { url: string; parent: unknown } | null },
      ...args: unknown[]
    ) => unknown;

    expect(registered({ senderFrame: null })).toMatchObject({ ok: false });
    expect(
      registered({ senderFrame: { url: ALLOWED_FILE_URL, parent: null } }),
    ).toMatchObject({ ok: true });
  });
});
