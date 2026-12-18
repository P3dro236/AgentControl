// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import type {
  AgentControlBridge,
  IpcResult,
  SystemStatus,
} from '../../src/shared/ipc/contracts';

function createBridge(
  overrides: Partial<AgentControlBridge> = {},
): AgentControlBridge {
  return {
    getSystemStatus: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        appVersion: '0.1.0',
        platform: 'win32',
        runtime: { electron: '45.8.2', node: '24.22.3' },
        persistence: {
          engine: 'node:sqlite',
          journalMode: 'WAL',
          schemaVersion: 3,
          appliedMigrations: 3,
          healthy: true,
        },
        ipc: { contextIsolated: true, sandboxed: true },
        checkedAt: '2026-12-18T01:30:00.000Z',
      },
    }),
    listProjects: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    registerProject: vi.fn(),
    pickDirectory: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { canceled: true } }),
    listSessions: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    queryEvents: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    getAntigravityStatus: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        detection: {
          detected: true,
          detectedPaths: ['/fake/.gemini/antigravity'],
          capabilities: {
            sessions: 'available',
            agents: 'available',
            delegation: 'available',
            messages: 'available',
            tools: 'available',
            phases: 'available',
            commands: 'available',
            files: 'available',
            runningSessions: 'available',
            cursorResume: 'available',
          },
        },
        integration: null,
        profiles: [
          {
            id: 'essential',
            label: 'Essencial',
            summary: 'Metadados essenciais.',
            mayIncreaseTokens: false,
          },
          {
            id: 'detailed',
            label: 'Detalhado',
            summary: 'Resumos seguros.',
            mayIncreaseTokens: false,
          },
          {
            id: 'diagnostic',
            label: 'Diagnóstico',
            summary: 'Payloads completos e regra opcional.',
            mayIncreaseTokens: true,
            tokenWarning: 'Atenção: pode consumir orçamento de regras.',
          },
        ],
      },
    }),
    previewAntigravityConfiguration: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        harness: 'antigravity',
        projectId: 'proj-1',
        detailProfile: 'diagnostic',
        enableDiagnosticRule: true,
        mayIncreaseTokens: true,
        tokenWarning: 'Atenção: pode consumir orçamento de regras.',
        files: [
          {
            path: '.agents/hooks.json',
            action: 'create',
            previewContent: '{}',
            description: 'Hooks locais do Antigravity.',
          },
        ],
        structuredPrompt: 'Prompt de referência',
      },
    }),
    configureAntigravity: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        projectId: 'proj-1',
        harness: 'antigravity',
        enabled: true,
        detailProfile: 'diagnostic',
        enableDiagnosticRule: true,
        authorizedAt: '2026-12-18T02:00:00.000Z',
        updatedAt: '2026-12-18T02:00:00.000Z',
      },
    }),
    syncAntigravity: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        sessionsDiscovered: 1,
        eventsAccepted: 4,
        duplicatesSkipped: 0,
        diagnosticsEmitted: 0,
        sourcesRead: 1,
      },
    }),
    uninstallAntigravity: vi.fn().mockResolvedValue({
      ok: true,
      data: { removed: true },
    }),
    getSessionGraph: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        projectId: 'proj-1',
        session: null,
        state: 'empty',
        incompleteDataReasons: [],
        isTruncated: false,
        actors: [],
        tools: [],
        edges: [],
        messages: [],
        fileChanges: [],
        timeline: [],
      },
    }),
    getGraphLayout: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { layout: 'hierarchy' } }),
    setGraphLayout: vi.fn().mockImplementation(async ({ layout }) => ({
      ok: true,
      data: { layout },
    })),
    listProjectFiles: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        projectId: 'proj-1',
        rootPath: '/repos/agent-control',
        entries: [],
        totalFiles: 0,
        totalDirectories: 0,
        truncated: false,
      },
    }),
    getProjectFileDiff: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        relativePath: 'README.md',
        status: 'unchanged',
        addedLines: 0,
        removedLines: 0,
        hunks: [],
      },
    }),
    ...overrides,
  };
}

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

describe('App shell da Fase 1', () => {
  it('renderiza estado vazio honesto, dados reais de IPC e alterna gaveta direita', async () => {
    setBridge(createBridge());
    render(<App />);

    expect(screen.getByText('Sem agentes ativos')).toBeTruthy();
    expect(await screen.findByText('node:sqlite (WAL)')).toBeTruthy();
    expect(screen.getByText(/v3 · 3 migrações/)).toBeTruthy();
    expect(screen.getByText('Isolado + Sandbox')).toBeTruthy();

    const toggle = screen.getByRole('button', { name: 'Módulos' });
    const drawer = document.getElementById('workspace-right-drawer');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(drawer?.getAttribute('aria-hidden')).toBe('true');

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(drawer?.getAttribute('aria-hidden')).toBe('false');
  });

  it('exibe projetos registrados, sessao observada tardiamente e eventos persistidos', async () => {
    setBridge(
      createBridge({
        listProjects: vi.fn().mockResolvedValue({
          ok: true,
          data: [
            {
              id: 'proj-1',
              name: 'AgentControl',
              rootPath: '/repos/agent-control',
              memoryLocation: 'project',
              createdAt: '2026-12-18T00:00:00.000Z',
              updatedAt: '2026-12-18T00:00:00.000Z',
            },
          ],
        }),
        listSessions: vi.fn().mockResolvedValue({
          ok: true,
          data: [
            {
              id: 'sess-late',
              projectId: 'proj-1',
              harness: 'antigravity',
              status: 'running',
              observedLate: true,
              firstEventAt: '2026-12-18T02:00:00.000Z',
              lastEventAt: '2026-12-18T02:00:05.000Z',
              eventCount: 1,
              createdAt: '2026-12-18T02:00:00.000Z',
              updatedAt: '2026-12-18T02:00:05.000Z',
            },
          ],
        }),
        queryEvents: vi.fn().mockResolvedValue({
          ok: true,
          data: [
            {
              rowSeq: 1,
              dedupKey: 'k1',
              event: {
                id: 'evt-1',
                schemaVersion: 1,
                source: { harness: 'filesystem', adapterVersion: '0.1.0' },
                projectId: 'proj-1',
                occurredAt: '2026-12-18T02:00:05.123Z',
                receivedAt: '2026-12-18T02:00:05.125Z',
                type: 'file.modified',
                data: {
                  path: 'src/index.ts',
                  change: 'modified',
                  source: 'filesystem',
                },
                fidelity: 'native',
              },
            },
          ],
        }),
      }),
    );

    render(<App />);

    expect(await screen.findByText('Observada tardiamente')).toBeTruthy();
    expect(await screen.findByText('file.modified')).toBeTruthy();
    expect(screen.getByText('src/index.ts')).toBeTruthy();
  });

  it('exibe estado degradado e IPC nao isolado quando reportados', async () => {
    setBridge(
      createBridge({
        getSystemStatus: vi.fn().mockResolvedValue({
          ok: true,
          data: {
            appVersion: '0.1.0',
            platform: 'linux',
            runtime: { electron: '45.8.2', node: '24.22.3' },
            persistence: {
              engine: 'node:sqlite',
              journalMode: 'WAL',
              schemaVersion: 1,
              appliedMigrations: 1,
              healthy: false,
            },
            ipc: { contextIsolated: true, sandboxed: false },
            checkedAt: '2026-12-18T01:30:00.000Z',
          },
        }),
      }),
    );

    render(<App />);
    expect(await screen.findByText(/v1 · 1 migração/)).toBeTruthy();
    expect(screen.getByText('Degradado')).toBeTruthy();
    expect(screen.getByText('Não isolado')).toBeTruthy();
  });

  it('exibe mensagem honesta quando a ponte IPC esta indisponivel', async () => {
    setBridge(undefined);
    render(<App />);
    expect(
      await screen.findByText(
        'Ponte IPC indisponível fora do runtime Electron.',
      ),
    ).toBeTruthy();
  });

  it('exibe erro retornado pela ponte IPC e trata rejeicao da promise', async () => {
    setBridge(
      createBridge({
        getSystemStatus: vi.fn().mockResolvedValue({
          ok: false,
          error: {
            code: 'INTERNAL_STATUS_ERROR',
            message: 'Falha ao consultar estado local do runtime.',
          },
        }),
      }),
    );
    const first = render(<App />);
    expect(
      await screen.findByText('Falha ao consultar estado local do runtime.'),
    ).toBeTruthy();
    first.unmount();

    setBridge(
      createBridge({
        getSystemStatus: vi.fn().mockRejectedValue(new Error('IPC down')),
      }),
    );
    render(<App />);
    expect(
      await screen.findByText('Erro inesperado ao consultar o processo local.'),
    ).toBeTruthy();
  });

  it('nao atualiza estado se desmontar antes da resolucao da promise IPC', async () => {
    let resolvePromise: ((value: IpcResult<SystemStatus>) => void) | undefined;
    setBridge(
      createBridge({
        getSystemStatus: vi.fn(
          () =>
            new Promise<IpcResult<SystemStatus>>((resolve) => {
              resolvePromise = resolve;
            }),
        ),
      }),
    );

    const { unmount } = render(<App />);
    unmount();

    resolvePromise?.({
      ok: false,
      error: { code: 'LATE', message: 'tardio' },
    });
    await Promise.resolve();
    expect(screen.queryByText('tardio')).toBeNull();
  });

  it('exibe aviso de tokens em Diagnostico e exige autorizacao explicita antes de configurar Antigravity', async () => {
    const configureMock = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        projectId: 'proj-1',
        harness: 'antigravity',
        enabled: true,
        detailProfile: 'diagnostic',
        enableDiagnosticRule: true,
        authorizedAt: '2026-12-18T02:00:00.000Z',
        updatedAt: '2026-12-18T02:00:00.000Z',
      },
    });
    const syncMock = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        sessionsDiscovered: 2,
        eventsAccepted: 5,
        duplicatesSkipped: 1,
        diagnosticsEmitted: 0,
        sourcesRead: 2,
      },
    });

    setBridge(
      createBridge({
        listProjects: vi.fn().mockResolvedValue({
          ok: true,
          data: [
            {
              id: 'proj-1',
              name: 'AgentControl',
              rootPath: '/repos/agent-control',
              memoryLocation: 'project',
              createdAt: '2026-12-18T00:00:00.000Z',
              updatedAt: '2026-12-18T00:00:00.000Z',
            },
          ],
        }),
        configureAntigravity: configureMock,
        syncAntigravity: syncMock,
      }),
    );

    render(<App />);

    expect(await screen.findByText(/Integração · Antigravity/)).toBeTruthy();
    expect(await screen.findByText(/Instalação local detectada/)).toBeTruthy();

    fireEvent.click(screen.getByRole('radio', { name: /Diagnóstico/ }));
    expect(
      screen.getByText('Atenção: pode consumir orçamento de regras.'),
    ).toBeTruthy();

    fireEvent.click(screen.getByLabelText(/Incluir regra opcional/));
    fireEvent.click(screen.getByRole('button', { name: 'Revisar alterações' }));

    expect(await screen.findByText('.agents/hooks.json')).toBeTruthy();
    const confirmBtn = screen.getByRole('button', {
      name: 'Autorizar e configurar',
    }) as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);

    fireEvent.click(
      screen.getByLabelText(
        'Autorizo aplicar estas alterações nos arquivos listados',
      ),
    );
    expect(confirmBtn.disabled).toBe(false);

    fireEvent.click(confirmBtn);
    expect(await screen.findByText('Ativa · Diagnóstico')).toBeTruthy();
    expect(configureMock).toHaveBeenCalledWith({
      projectId: 'proj-1',
      detailProfile: 'diagnostic',
      enableDiagnosticRule: true,
      authorized: true,
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Sincronizar captura' }),
    );
    expect(
      await screen.findByText(
        /Sincronização concluída: 5 eventos aceitos, 1 duplicados, 2 sessões descobertas/,
      ),
    ).toBeTruthy();
    expect(syncMock).toHaveBeenCalledWith({ projectId: 'proj-1' });

    // Confirmacao inline antes de remover integracao.
    fireEvent.click(screen.getByRole('button', { name: 'Remover integração' }));
    expect(
      screen.getByRole('button', { name: 'Confirmar remoção' }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar remoção' }));
    expect(await screen.findByText('Não configurada')).toBeTruthy();
  });

  it('nao trava AntigravityPanel em busy ao trocar de projeto com preview pendente', async () => {
    let resolvePreview: ((value: unknown) => void) | undefined;
    const previewMock = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePreview = resolve;
        }),
    );

    setBridge(
      createBridge({
        listProjects: vi.fn().mockResolvedValue({
          ok: true,
          data: [
            {
              id: 'proj-1',
              name: 'Projeto Um',
              rootPath: '/repos/um',
              memoryLocation: 'project',
              createdAt: '2026-12-18T00:00:00.000Z',
              updatedAt: '2026-12-18T00:00:00.000Z',
            },
            {
              id: 'proj-2',
              name: 'Projeto Dois',
              rootPath: '/repos/dois',
              memoryLocation: 'project',
              createdAt: '2026-12-18T00:00:00.000Z',
              updatedAt: '2026-12-18T00:00:00.000Z',
            },
          ],
        }),
        previewAntigravityConfiguration: previewMock,
      }),
    );

    render(<App />);
    const previewBtn = (await screen.findByRole('button', {
      name: 'Revisar alterações',
    })) as HTMLButtonElement;
    expect(previewBtn.disabled).toBe(false);

    fireEvent.click(previewBtn);
    expect(previewBtn.disabled).toBe(true);

    // Troca para o Projeto Dois enquanto o preview do Projeto Um ainda esta pendente.
    fireEvent.click(screen.getByRole('button', { name: /Projeto Dois/ }));
    const previewBtnAfterSwitch = (await screen.findByRole('button', {
      name: 'Revisar alterações',
    })) as HTMLButtonElement;
    expect(previewBtnAfterSwitch.disabled).toBe(false);

    // Resolver a promise antiga nao deve reexibir preview nem travar controles.
    resolvePreview?.({
      ok: true,
      data: {
        harness: 'antigravity',
        projectId: 'proj-1',
        detailProfile: 'essential',
        enableDiagnosticRule: false,
        mayIncreaseTokens: false,
        files: [],
        structuredPrompt: 'stale',
      },
    });
    await Promise.resolve();
    expect(screen.queryByText('stale')).toBeNull();
    expect(previewBtnAfterSwitch.disabled).toBe(false);
  });
});
