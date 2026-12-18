// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import type { AgentControlBridge } from '../../src/shared/ipc/contracts';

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
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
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

  it('exibe erro retornado pela ponte IPC sem quebrar a interface', async () => {
    setBridge({
      getSystemStatus: vi.fn().mockResolvedValue({
        ok: false,
        error: {
          code: 'INTERNAL_STATUS_ERROR',
          message: 'Falha ao consultar estado local do runtime.',
        },
      }),
    });

    render(<App />);

    expect(
      await screen.findByText('Falha ao consultar estado local do runtime.'),
    ).toBeTruthy();
  });
});
