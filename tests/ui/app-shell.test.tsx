// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import type {
  AgentControlBridge,
  IpcResult,
  SystemStatus,
} from '../../src/shared/ipc/contracts';

function setBridge(bridge: AgentControlBridge | undefined): void {
  Object.defineProperty(window, 'agentControl', {
    value: bridge,
    configurable: true,
    writable: true,
  });
}

afterEach(() => {
  cleanup();
  setBridge(undefined);
});

describe('App shell da Fase 0', () => {
  it('renderiza estado vazio honesto, dados reais de IPC e alterna gaveta direita', async () => {
    setBridge({
      getSystemStatus: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          appVersion: '0.1.0',
          platform: 'win32',
          runtime: { electron: '45.8.2', node: '24.22.3' },
          persistence: {
            engine: 'node:sqlite',
            journalMode: 'WAL',
            schemaVersion: 1,
            appliedMigrations: 1,
            healthy: true,
          },
          ipc: { contextIsolated: true, sandboxed: true },
          checkedAt: '2026-12-18T01:30:00.000Z',
        },
      }),
    });

    render(<App />);

    expect(screen.getByText('Sem agentes ativos')).toBeTruthy();
    expect(await screen.findByText('node:sqlite (WAL)')).toBeTruthy();
    expect(screen.getByText(/v1 · 1 migração/)).toBeTruthy();
    expect(screen.getByText('Isolado + Sandbox')).toBeTruthy();

    const toggle = screen.getByRole('button', { name: 'Módulos' });
    const drawer = document.getElementById('workspace-right-drawer');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(drawer?.getAttribute('aria-hidden')).toBe('true');

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(drawer?.getAttribute('aria-hidden')).toBe('false');

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(drawer?.getAttribute('aria-hidden')).toBe('true');
  });

  it('exibe estado degradado, plural de migracoes e IPC nao isolado quando reportados', async () => {
    setBridge({
      getSystemStatus: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          appVersion: '0.1.0',
          platform: 'linux',
          runtime: { electron: '45.8.2', node: '24.22.3' },
          persistence: {
            engine: 'node:sqlite',
            journalMode: 'WAL',
            schemaVersion: 2,
            appliedMigrations: 2,
            healthy: false,
          },
          ipc: { contextIsolated: true, sandboxed: false },
          checkedAt: '2026-12-18T01:30:00.000Z',
        },
      }),
    });

    render(<App />);

    expect(await screen.findByText(/v2 · 2 migrações/)).toBeTruthy();
    expect(screen.getByText('Degradado')).toBeTruthy();
    expect(screen.getByText('Não isolado')).toBeTruthy();
  });

  it('exibe mensagem honesta quando a ponte IPC esta indisponivel fora do Electron', async () => {
    setBridge(undefined);
    render(<App />);

    expect(
      await screen.findByText(
        'Ponte IPC indisponível fora do runtime Electron.',
      ),
    ).toBeTruthy();
  });

  it('exibe erro retornado pela ponte IPC e trata rejeicao da promise', async () => {
    setBridge({
      getSystemStatus: vi.fn().mockResolvedValue({
        ok: false,
        error: {
          code: 'INTERNAL_STATUS_ERROR',
          message: 'Falha ao consultar estado local do runtime.',
        },
      }),
    });

    const first = render(<App />);
    expect(
      await screen.findByText('Falha ao consultar estado local do runtime.'),
    ).toBeTruthy();
    first.unmount();

    setBridge({
      getSystemStatus: vi.fn().mockRejectedValue(new Error('IPC down')),
    });
    render(<App />);
    expect(
      await screen.findByText('Erro inesperado ao consultar o processo local.'),
    ).toBeTruthy();
  });

  it('nao atualiza estado se desmontar antes da resolucao da promise IPC', async () => {
    let resolvePromise: ((value: IpcResult<SystemStatus>) => void) | undefined;
    setBridge({
      getSystemStatus: vi.fn(
        () =>
          new Promise<IpcResult<SystemStatus>>((resolve) => {
            resolvePromise = resolve;
          }),
      ),
    });

    const { unmount } = render(<App />);
    unmount();

    resolvePromise?.({
      ok: false,
      error: { code: 'LATE', message: 'tardio' },
    });
    await Promise.resolve();
    expect(screen.queryByText('tardio')).toBeNull();
  });
});
