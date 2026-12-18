import { describe, expect, it, vi } from 'vitest';
import type { PersistencePort } from '../../src/core/ports/persistence-port';
import { GetSystemHealthUseCase } from '../../src/core/use-cases/get-system-health';

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn(),
  },
}));

import {
  createSystemStatusHandler,
  isTrustedSenderUrl,
  parseAllowedDevOrigin,
} from '../../src/main/ipc-handlers';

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
  });
}

describe('IPC handlers (seguranca e validacao)', () => {
  it('aceita apenas origens file:// ou dev origin localhost autorizada', () => {
    const devOrigin = parseAllowedDevOrigin('http://localhost:5173/index.html');
    expect(devOrigin).toBe('http://localhost:5173');
    expect(parseAllowedDevOrigin('https://evil.example')).toBeUndefined();

    expect(isTrustedSenderUrl('file:///app/out/renderer/index.html')).toBe(
      true,
    );
    expect(isTrustedSenderUrl('http://localhost:5173/', devOrigin)).toBe(true);
    expect(isTrustedSenderUrl('http://localhost:5173/', undefined)).toBe(false);
    expect(isTrustedSenderUrl('https://evil.example', devOrigin)).toBe(false);
    expect(isTrustedSenderUrl('javascript:alert(1)', devOrigin)).toBe(false);
    expect(isTrustedSenderUrl(undefined, devOrigin)).toBe(false);
  });

  it('rejeita remetente nao autorizado e argumentos inesperados', () => {
    const handler = createSystemStatusHandler(createUseCase());

    const unauthorized = handler('https://evil.example', []);
    expect(unauthorized.ok).toBe(false);
    if (!unauthorized.ok) {
      expect(unauthorized.error.code).toBe('UNAUTHORIZED_SENDER');
    }

    const invalidArgs = handler('file:///app/index.html', [{ extra: true }]);
    expect(invalidArgs.ok).toBe(false);
    if (!invalidArgs.ok) {
      expect(invalidArgs.error.code).toBe('INVALID_ARGUMENTS');
    }
  });

  it('retorna SystemStatus valido e aciona callback de primeira resposta uma unica vez', () => {
    const onFirst = vi.fn();
    const handler = createSystemStatusHandler(createUseCase(), {
      onFirstStatusServed: onFirst,
    });

    const first = handler('file:///app/index.html', []);
    const second = handler('file:///app/index.html', []);

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(onFirst).toHaveBeenCalledTimes(1);
  });

  it('sanitiza erros internos sem vazar stack trace ou detalhes sensiveis', () => {
    const handler = createSystemStatusHandler(createUseCase(true));
    const response = handler('file:///app/index.html', []);

    expect(response.ok).toBe(false);
    if (!response.ok) {
      expect(response.error.code).toBe('INTERNAL_STATUS_ERROR');
      expect(response.error.message).not.toContain(
        'SECRET_INTERNAL_STACK_DETAIL',
      );
    }
  });
});
