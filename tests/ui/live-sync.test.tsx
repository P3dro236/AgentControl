// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import { DEFAULT_USAGE_SETTINGS } from '../../src/core/domain/usage-settings';
import type { AgentControlBridge } from '../../src/shared/ipc/contracts';

/** Só o Antigravity está habilitado; os demais harnesses respondem sem integração. */
function onlyAntigravityStatus(result: { ok: true; data: object }) {
  return vi
    .fn()
    .mockImplementation((harness: string) =>
      Promise.resolve(
        harness === 'antigravity'
          ? result
          : { ...result, data: { ...result.data, integration: null } },
      ),
    );
}

function createLiveSyncBridge(
  overrides: Partial<AgentControlBridge> = {},
): AgentControlBridge {
  const noopOk = vi.fn().mockResolvedValue({ ok: true, data: {} });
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
    listProjects: vi.fn().mockResolvedValue({
      ok: true,
      data: [
        {
          id: 'proj-live',
          name: 'LiveRepo',
          rootPath: '/repos/live',
          memoryLocation: 'project',
          createdAt: '2026-12-18T00:00:00.000Z',
          updatedAt: '2026-12-18T00:00:00.000Z',
        },
      ],
    }),
    registerProject: noopOk,
    relocateProject: vi.fn(),
    pickDirectory: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { canceled: true } }),
    listSessions: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    queryEvents: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    getIntegrationStatus: onlyAntigravityStatus({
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
          summary: 'Antigravity detectado.',
        },
        integration: {
          projectId: 'proj-live',
          collectorPath: '/fake/.gemini/antigravity/collector.mjs',
          installedAt: '2026-12-18T00:00:00.000Z',
          lastSyncAt: null,
          lastSyncCursor: null,
        },
      },
    }),
    previewIntegration: noopOk,
    configureIntegration: noopOk,
    syncIntegration: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        eventsAccepted: 0,
        duplicatesSkipped: 0,
        newCursor: null,
        syncedAt: '2026-12-18T00:00:04.000Z',
        warnings: [],
      },
    }),
    uninstallIntegration: noopOk,
    getSessionGraph: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        projectId: 'proj-live',
        sessionId: 'sess-1',
        nodes: [],
        edges: [],
        fileChanges: [],
        warnings: [],
        summary: {
          agentCount: 0,
          delegationCount: 0,
          toolCount: 0,
          fileChangeCount: 0,
          errorCount: 0,
          eventCount: 0,
        },
      },
    }),
    getGraphLayout: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { layout: 'hierarchy' } }),
    setGraphLayout: vi.fn().mockResolvedValue({
      ok: true,
      data: { layout: 'hierarchy' },
    }),
    getTheme: vi.fn().mockResolvedValue({ ok: true, data: { theme: 'dark' } }),
    setTheme: vi.fn().mockResolvedValue({ ok: true, data: { theme: 'dark' } }),
    getUsageOverview: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        filter: {},
        days: [],
        harnesses: [],
        models: [],
        projects: [],
        topSessions: [],
        sessionCount: 0,
      },
    }),
    getUsageSettings: vi.fn().mockResolvedValue({
      ok: true,
      data: { settings: DEFAULT_USAGE_SETTINGS, observedModels: [] },
    }),
    saveUsageSettings: vi.fn().mockImplementation(async (settings) => ({
      ok: true,
      data: { settings, observedModels: [] },
    })),
    getLocale: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { locale: 'pt-BR' } }),
    setLocale: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { locale: 'pt-BR' } }),
    listProjectFiles: noopOk,
    getProjectFileDiff: noopOk,
    getContextStatus: noopOk,
    initContextStructure: noopOk,
    setContextLocation: noopOk,
    readContextFile: noopOk,
    writeContextFile: noopOk,
    validateContextConsistency: noopOk,
    listSkills: noopOk,
    readSkill: noopOk,
    createSkill: noopOk,
    writeSkill: noopOk,
    duplicateSkill: noopOk,
    deleteSkill: noopOk,
    transferSkill: noopOk,
    importSkill: noopOk,
    exportSkill: noopOk,
    runSkillsTerminal: noopOk,
    writeSkillsTerminalStdin: noopOk,
    cancelSkillsTerminal: noopOk,
    getSkillsTerminalState: noopOk,
    onSkillsTerminalEvent: vi.fn().mockReturnValue(() => {}),
    getCredentialsStatus: vi.fn().mockResolvedValue({
      ok: true,
      data: { available: false, backend: 'none', summary: 'Indisponível.' },
    }),
    listCredentials: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    setCredential: noopOk,
    deleteCredential: noopOk,
    getAiConfig: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        config: {
          providerId: 'google-gemini',
          model: 'gemini-4-hydrogen',
          credentialKey: null,
        },
        providers: [],
        cachedModels: null,
      },
    }),
    setAiConfig: noopOk,
    listAiModels: noopOk,
    generateSkillQuestions: noopOk,
    generateSkillMarkdown: noopOk,
    editMarkdownWithAi: noopOk,
    cancelAiRequest: noopOk,
    getHistoryOverview: noopOk,
    compareHistorySessions: noopOk,
    searchHistoryEvents: noopOk,
    getHistoryStorageInfo: noopOk,
    exportHistoryReport: noopOk,
    exportHistoryProjectJson: noopOk,
    deleteHistorySession: noopOk,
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

function setDocumentHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => hidden,
  });
}

afterEach(() => {
  vi.useRealTimers();
  setDocumentHidden(false);
  cleanup();
  setBridge(undefined);
  window.localStorage.clear();
});

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('useLiveCaptureSync (Fase A)', () => {
  it('dispara sync automatico quando integracao Antigravity esta habilitada, pausa com document.hidden e permite pausa/retomada manual na topbar', async () => {
    vi.useFakeTimers();
    setDocumentHidden(false);

    const syncMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        data: {
          eventsAccepted: 2,
          duplicatesSkipped: 0,
          newCursor: 'c-1',
          syncedAt: '2026-12-18T00:00:04.000Z',
          warnings: [],
        },
      })
      .mockResolvedValue({
        ok: true,
        data: {
          eventsAccepted: 0,
          duplicatesSkipped: 0,
          newCursor: 'c-1',
          syncedAt: '2026-12-18T00:00:08.000Z',
          warnings: [],
        },
      });
    const queryEventsMock = vi.fn().mockResolvedValue({ ok: true, data: [] });

    setBridge(
      createLiveSyncBridge({
        syncIntegration: syncMock,
        queryEvents: queryEventsMock,
      }),
    );

    render(<App />);
    await flushMicrotasks();

    // Integração ativa: indicador exibe "Ao vivo"
    const indicator = screen.getByRole('button', {
      name: 'Ao vivo: Captura automática ativa. Clique para pausar',
    });
    expect(indicator.textContent).toContain('Ao vivo');
    const initialQueryCount = queryEventsMock.mock.calls.length;

    // 1. O primeiro disparo não espera o intervalo
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(syncMock).toHaveBeenCalledTimes(1);
    expect(syncMock).toHaveBeenCalledWith('antigravity', {
      projectId: 'proj-live',
    });
    // eventsAccepted > 0 dispara recarregamento de detalhes do projeto
    expect(queryEventsMock.mock.calls.length).toBeGreaterThan(
      initialQueryCount,
    );

    // 2. Pausa automática quando document.hidden === true
    setDocumentHidden(true);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(12000);
    });
    expect(syncMock).toHaveBeenCalledTimes(1);

    // Retoma automaticamente ao voltar para visível
    setDocumentHidden(false);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(syncMock).toHaveBeenCalledTimes(2);

    // 3. Pausa e retomada manual clicando no indicador da topbar
    fireEvent.click(indicator);
    const pausedBtn = screen.getByRole('button', {
      name: 'Pausado: Captura pausada. Clique para retomar',
    });
    expect(pausedBtn.textContent).toContain('Pausado');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(12000);
    });
    expect(syncMock).toHaveBeenCalledTimes(2);

    // Retoma manualmente
    fireEvent.click(pausedBtn);
    expect(
      screen.getByRole('button', {
        name: 'Ao vivo: Captura automática ativa. Clique para pausar',
      }).textContent,
    ).toContain('Ao vivo');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(syncMock).toHaveBeenCalledTimes(3);
  });

  it('sincroniza todas as capturas habilitadas e uma falha nao bloqueia as demais', async () => {
    vi.useFakeTimers();
    const syncMock = vi
      .fn()
      .mockImplementation((harness: string) =>
        harness === 'codex'
          ? Promise.reject(new Error('falha'))
          : Promise.resolve({ ok: true, data: { eventsAccepted: 1 } }),
      );
    const queryEventsMock = vi.fn().mockResolvedValue({ ok: true, data: [] });
    setBridge(
      createLiveSyncBridge({
        getIntegrationStatus: vi.fn().mockImplementation((harness: string) =>
          Promise.resolve({
            ok: true,
            data: { integration: harness === 'antigravity' ? null : {} },
          }),
        ),
        syncIntegration: syncMock,
        queryEvents: queryEventsMock,
      }),
    );
    render(<App />);
    await flushMicrotasks();
    const initialQueryCount = queryEventsMock.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(syncMock.mock.calls).toEqual([
      ['claude-code', { projectId: 'proj-live' }],
      ['codex', { projectId: 'proj-live' }],
    ]);
    expect(queryEventsMock.mock.calls.length).toBeGreaterThan(
      initialQueryCount,
    );

    // A captura saudável segue no ritmo ativo de 1s; a que falhou espera 8s.
    syncMock.mockClear();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(syncMock.mock.calls.map(([harness]) => harness)).toEqual([
      'claude-code',
      'claude-code',
      'claude-code',
      'claude-code',
      'claude-code',
    ]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(
      syncMock.mock.calls.filter(([harness]) => harness === 'codex'),
    ).toHaveLength(1);
  });

  it('continua logo a importação pendente e desacelera quando não há novidades', async () => {
    vi.useFakeTimers();
    setDocumentHidden(false);
    const syncMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        data: { eventsAccepted: 5, hasPendingData: true },
      })
      .mockResolvedValue({ ok: true, data: { eventsAccepted: 0 } });
    setBridge(createLiveSyncBridge({ syncIntegration: syncMock }));
    render(<App />);
    await flushMicrotasks();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(syncMock).toHaveBeenCalledTimes(2);

    // Depois de 30s sem eventos novos, volta ao intervalo de 3s.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(40_000);
    });
    syncMock.mockClear();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9000);
    });
    expect(syncMock).toHaveBeenCalledTimes(3);
  });

  it('mantem botao estavel em Ao vivo e sem mudar classe/cor durante sincronizacao periodica em andamento', async () => {
    vi.useFakeTimers();
    setDocumentHidden(false);

    let resolveSync: ((value: unknown) => void) | undefined;
    const syncMock = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSync = resolve;
        }),
    );

    setBridge(createLiveSyncBridge({ syncIntegration: syncMock }));

    render(<App />);
    await flushMicrotasks();

    const indicator = screen.getByRole('button', {
      name: 'Ao vivo: Captura automática ativa. Clique para pausar',
    });
    expect(indicator.textContent).toContain('Ao vivo');
    expect(indicator.classList.contains('live-sync-btn--live')).toBe(true);

    // Dispara ciclo de 4s deixando a requisição em andamento.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(syncMock).toHaveBeenCalledTimes(1);
    expect(indicator.textContent).toContain('Ao vivo');
    expect(indicator.textContent).not.toContain('Sincronizando');
    expect(indicator.classList.contains('live-sync-btn--live')).toBe(true);
    expect(indicator.classList.contains('live-sync-btn--syncing')).toBe(false);

    await act(async () => {
      resolveSync?.({
        ok: true,
        data: {
          eventsAccepted: 0,
          duplicatesSkipped: 0,
          newCursor: 'c-1',
          syncedAt: '2026-12-18T00:00:04.000Z',
          warnings: [],
        },
      });
      await Promise.resolve();
    });
    expect(indicator.classList.contains('live-sync-btn--live')).toBe(true);
  });

  it('reagenda polling sem deadlock apos pausa/retomada com sync anterior em voo', async () => {
    vi.useFakeTimers();
    setDocumentHidden(false);

    let resolveFirst: ((value: unknown) => void) | undefined;
    const syncMock = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValue({
        ok: true,
        data: {
          eventsAccepted: 0,
          duplicatesSkipped: 0,
          newCursor: 'c-2',
          syncedAt: '2026-12-18T00:00:08.000Z',
          warnings: [],
        },
      });

    setBridge(createLiveSyncBridge({ syncIntegration: syncMock }));
    render(<App />);
    await flushMicrotasks();

    // Dispara 1º sync (em voo).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(syncMock).toHaveBeenCalledTimes(1);

    // Pausa e retoma rapidamente enquanto o 1º sync ainda está em voo.
    const pauseBtn = screen.getByRole('button', {
      name: 'Ao vivo: Captura automática ativa. Clique para pausar',
    });
    fireEvent.click(pauseBtn);
    const resumeBtn = screen.getByRole('button', {
      name: 'Pausado: Captura pausada. Clique para retomar',
    });
    fireEvent.click(resumeBtn);

    // Dispara tick com inFlightRef ainda true (não deve morrer em deadlock).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(syncMock).toHaveBeenCalledTimes(1);

    // Finaliza 1º sync e avança 1s -> deve disparar 2º sync automaticamente!
    await act(async () => {
      resolveFirst?.({
        ok: true,
        data: {
          eventsAccepted: 0,
          duplicatesSkipped: 0,
          newCursor: 'c-1',
          syncedAt: '2026-12-18T00:00:04.000Z',
          warnings: [],
        },
      });
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(syncMock).toHaveBeenCalledTimes(2);
  });
});
