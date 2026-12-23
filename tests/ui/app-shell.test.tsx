// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import {
  BUILTIN_AI_PROVIDERS,
  createDefaultAiConfig,
} from '../../src/core/domain/ai';
import { DEFAULT_USAGE_SETTINGS } from '../../src/core/domain/usage-settings';
import { ProjectFilesPanel } from '../../src/modules/files/ProjectFilesPanel';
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
    relocateProject: vi.fn(),
    pickDirectory: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { canceled: true } }),
    listSessions: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    queryEvents: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    getIntegrationStatus: vi.fn().mockResolvedValue({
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
    previewIntegration: vi.fn().mockResolvedValue({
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
    configureIntegration: vi.fn().mockResolvedValue({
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
    syncIntegration: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        sessionsDiscovered: 1,
        eventsAccepted: 4,
        duplicatesSkipped: 0,
        diagnosticsEmitted: 0,
        sourcesRead: 1,
      },
    }),
    uninstallIntegration: vi.fn().mockResolvedValue({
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
    getTheme: vi.fn().mockResolvedValue({ ok: true, data: { theme: 'dark' } }),
    setTheme: vi.fn().mockImplementation(async ({ theme }) => ({
      ok: true,
      data: { theme },
    })),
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
    setLocale: vi.fn().mockImplementation(async ({ locale }) => ({
      ok: true,
      data: { locale },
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
    getContextStatus: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        scope: 'project',
        projectId: 'proj-1',
        memoryLocation: 'project',
        memoryRootPath: '/repos/agent-control/.agent-control',
        directoriesExist: false,
        onboardingCompleted: false,
        requiredTotal: 7,
        requiredPresent: 0,
        slots: [],
        files: [],
        onboardingPrompt: '# Onboarding',
      },
    }),
    setContextLocation: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        id: 'proj-1',
        name: 'AgentControl',
        rootPath: '/repos/agent-control',
        memoryLocation: 'central',
        createdAt: '2026-12-18T00:00:00.000Z',
        updatedAt: '2026-12-18T00:00:00.000Z',
      },
    }),
    initContextStructure: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        scope: 'project',
        projectId: 'proj-1',
        memoryLocation: 'project',
        memoryRootPath: '/repos/agent-control/.agent-control',
        directoriesExist: true,
        onboardingCompleted: false,
        requiredTotal: 7,
        requiredPresent: 0,
        slots: [],
        files: [],
        onboardingPrompt: '# Onboarding',
      },
    }),
    readContextFile: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        scope: 'project',
        projectId: 'proj-1',
        relativePath: 'README.md',
        absolutePath: '/repos/agent-control/.agent-control/README.md',
        content: '# README\n',
        sizeBytes: 9,
        updatedAt: '2026-12-18T00:00:00.000Z',
      },
    }),
    writeContextFile: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        scope: 'project',
        projectId: 'proj-1',
        relativePath: 'README.md',
        absolutePath: '/repos/agent-control/.agent-control/README.md',
        content: '# README\n',
        sizeBytes: 9,
        updatedAt: '2026-12-18T00:00:00.000Z',
      },
    }),
    validateContextConsistency: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        projectId: 'proj-1',
        memoryRootPath: '/repos/agent-control/.agent-control',
        checkedAt: '2026-12-18T00:00:00.000Z',
        filesChecked: 0,
        findings: [],
        reconciliationPrompt: 'Nenhuma divergência.',
      },
    }),
    listSkills: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        scope: 'project',
        projectId: 'proj-1',
        rootPath: '/repos/agent-control/.agents/skills',
        skills: [],
        conflicts: [],
      },
    }),
    readSkill: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        scope: 'project',
        projectId: 'proj-1',
        relativePath: 'frontend/demo/SKILL.md',
        absolutePath:
          '/repos/agent-control/.agents/skills/frontend/demo/SKILL.md',
        slug: 'demo',
        displayName: 'Demo',
        description: '',
        categoryLabel: 'Frontend',
        categoryFolder: 'frontend',
        sizeBytes: 10,
        updatedAt: '2026-12-18T00:00:00.000Z',
        hasExtraFiles: false,
        content: '# Demo\n',
      },
    }),
    createSkill: vi.fn(),
    writeSkill: vi.fn(),
    duplicateSkill: vi.fn(),
    deleteSkill: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { removed: true } }),
    transferSkill: vi.fn(),
    importSkill: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { canceled: true } }),
    exportSkill: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { canceled: true } }),
    runSkillsTerminal: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        sessionId: 'term-1',
        status: 'running',
        command: 'echo ok',
        cwd: '/repos/agent-control',
        chunks: [],
        truncated: false,
      },
    }),
    writeSkillsTerminalStdin: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { written: true } }),
    cancelSkillsTerminal: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        sessionId: 'term-1',
        status: 'canceled',
        command: 'echo ok',
        cwd: '/repos/agent-control',
        chunks: [],
        truncated: false,
      },
    }),
    getSkillsTerminalState: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        sessionId: null,
        status: 'idle',
        command: '',
        cwd: '',
        chunks: [],
        truncated: false,
      },
    }),
    onSkillsTerminalEvent: vi.fn().mockReturnValue(() => undefined),
    getCredentialsStatus: vi.fn().mockResolvedValue({
      ok: true,
      data: { available: true, backend: 'dpapi', keysCount: 0 },
    }),
    listCredentials: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    setCredential: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        key: 'openai-api-key',
        label: 'OpenAI',
        updatedAt: '2026-12-18T00:00:00.000Z',
      },
    }),
    deleteCredential: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { removed: true } }),
    getAiConfig: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        config: createDefaultAiConfig(),
        providers: BUILTIN_AI_PROVIDERS,
        discoveredModels: {},
      },
    }),
    setAiConfig: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        providerId: 'google-gemini',
        model: 'gemini-4-hydrogen',
        credentialKey: 'gemini-key',
        updatedAt: '2026-12-18T00:00:00.000Z',
      },
    }),
    listAiModels: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        providerId: 'google-gemini',
        models: ['gemini-4-hydrogen', 'gemini-4-neon'],
        fetchedAt: '2026-12-18T00:00:00.000Z',
      },
    }),
    generateSkillQuestions: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        requestId: 'req-q-1',
        providerId: 'google-gemini',
        model: 'gemini-4-hydrogen',
        questions: [
          {
            id: 'q1',
            prompt: 'Qual objetivo principal?',
            kind: 'text',
            required: true,
          },
          {
            id: 'q2',
            prompt: 'Qual ambiente?',
            kind: 'choice',
            options: ['Node.js', 'Electron'],
            required: true,
          },
          {
            id: 'q3',
            prompt: 'Alguma restrição?',
            kind: 'text',
            required: false,
          },
        ],
      },
    }),
    generateSkillMarkdown: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        requestId: 'req-g-1',
        providerId: 'google-gemini',
        model: 'gemini-4-hydrogen',
        title: 'Revisão SQL',
        slug: 'revisao-sql',
        categoryLabel: 'Backend',
        categoryFolder: 'backend',
        isCustomCategory: false,
        summary: 'Checklist de revisão SQL.',
        markdown:
          '---\nname: Revisão SQL\ndescription: Checklist de revisão SQL.\n---\n\n# Revisão SQL\n\nVerifique índices.\n',
      },
    }),
    editMarkdownWithAi: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        requestId: 'req-e-1',
        providerId: 'google-gemini',
        model: 'gemini-4-hydrogen',
        summary: 'Adicionou nota de verificação.',
        updatedMarkdown: '# README\n\nVerificado pela IA.\n',
      },
    }),
    cancelAiRequest: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { canceled: true } }),
    getHistoryOverview: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        projectId: 'proj-1',
        projectName: 'AgentControl',
        generatedAt: '2026-12-18T12:00:00.000Z',
        filter: { projectId: 'proj-1' },
        isTruncated: false,
        analyzedEventCount: 0,
        totalSessionsInProject: 0,
        matchingSessionCount: 0,
        completedSessions: 0,
        failedSessions: 0,
        runningSessions: 0,
        unknownSessions: 0,
        observedLateSessions: 0,
        terminalFailureRate: null,
        avgDurationMs: null,
        medianDurationMs: null,
        maxDurationMs: null,
        totalToolInvocations: 0,
        totalToolFailures: 0,
        totalAgentFailures: 0,
        totalDiagnostics: 0,
        unassignedEventCount: 0,
        unassignedFileChangeCount: 0,
        knownToolNames: [],
        tools: [],
        failures: [],
        sessions: [],
        improvementRecommendations: [],
        markdownReport: '# Relatório\n',
      },
    }),
    compareHistorySessions: vi.fn().mockResolvedValue({
      ok: false,
      error: { code: 'SESSION_NOT_FOUND', message: 'Sessão não encontrada.' },
    }),
    searchHistoryEvents: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        totalMatching: 0,
        limit: 100,
        offset: 0,
        hasMore: false,
        events: [],
      },
    }),
    getHistoryStorageInfo: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        dbFileBytes: 4096,
        walFileBytes: 0,
        shmFileBytes: 0,
        totalSqliteBytes: 4096,
        retentionPolicy: 'indefinite',
        totalProjects: 0,
        totalSessions: 0,
        totalEvents: 0,
      },
    }),
    exportHistoryReport: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { canceled: true } }),
    exportHistoryProjectJson: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { canceled: true } }),
    deleteHistorySession: vi.fn().mockResolvedValue({
      ok: true,
      data: { removed: true, deletedEvents: 0 },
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
  window.localStorage.clear();
});

describe('App shell da Fase 1', () => {
  it('renderiza estado vazio honesto, dados reais de IPC e alterna gaveta direita', async () => {
    setBridge(createBridge());
    render(<App />);

    expect(await screen.findByText('Nenhum projeto ainda')).toBeTruthy();
    expect(await screen.findByText('node:sqlite (WAL)')).toBeTruthy();
    expect(screen.getByText(/v3 · 3 migrações/)).toBeTruthy();
    expect(screen.getByText('Isolado + Sandbox')).toBeTruthy();

    const toggle = screen.getByRole('button', { name: 'Opções' });
    const optionsView = document.getElementById('workspace-options-view');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(optionsView?.getAttribute('aria-hidden')).toBe('true');

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(optionsView?.getAttribute('aria-hidden')).toBe('false');
    expect(optionsView?.classList.contains('options-overlay--open')).toBe(true);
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
    fireEvent.click(screen.getByRole('tab', { name: 'Integração e Eventos' }));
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
    const matches = await screen.findAllByText(
      'Ponte IPC indisponível fora do runtime Electron.',
    );
    expect(matches.length).toBeGreaterThan(0);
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
    const errorMatches = await screen.findAllByText(
      'Falha ao consultar estado local do runtime.',
    );
    expect(errorMatches.length).toBeGreaterThan(0);
    first.unmount();

    setBridge(
      createBridge({
        getSystemStatus: vi.fn().mockRejectedValue(new Error('IPC down')),
      }),
    );
    render(<App />);
    const rejectMatches = await screen.findAllByText(
      'Erro inesperado ao consultar o processo local.',
    );
    expect(rejectMatches.length).toBeGreaterThan(0);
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
        configureIntegration: configureMock,
        syncIntegration: syncMock,
      }),
    );

    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: 'Integração e Eventos' }));

    expect(await screen.findByText(/Integração · Antigravity/)).toBeTruthy();
    expect(await screen.findByText(/Instalação local detectada/)).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Configurar perfil nas Opções' }),
    ).toBeTruthy();
    expect(screen.queryByRole('radio', { name: /Diagnóstico/ })).toBeNull();

    // Abre Opções direto na seção Captura e Detalhamento para configurar o perfil.
    fireEvent.click(
      screen.getByRole('button', { name: 'Configurar perfil nas Opções' }),
    );
    expect(
      await screen.findByRole('radio', { name: /Diagnóstico/ }),
    ).toBeTruthy();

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
    expect(configureMock).toHaveBeenCalledWith('antigravity', {
      projectId: 'proj-1',
      detailProfile: 'diagnostic',
      enableDiagnosticRule: true,
      authorized: true,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Sincronizar agora' }));
    expect(
      await screen.findByText(
        /Sincronização concluída: 5 eventos aceitos, 1 duplicados, 2 sessões descobertas/,
      ),
    ).toBeTruthy();
    expect(syncMock).toHaveBeenCalledWith('antigravity', {
      projectId: 'proj-1',
    });

    // Confirmacao inline antes de remover integracao.
    fireEvent.click(screen.getByRole('button', { name: 'Remover integração' }));
    expect(
      screen.getByRole('button', { name: 'Confirmar remoção' }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar remoção' }));
    expect(await screen.findByText('Não configurada')).toBeTruthy();
  });

  it('autoriza a leitura do Codex sem oferecer regra, prompt nem lista de arquivos', async () => {
    const configureMock = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        projectId: 'proj-1',
        harness: 'codex',
        enabled: true,
        detailProfile: 'diagnostic',
        enableDiagnosticRule: false,
        authorizedAt: '2026-12-22T02:00:00.000Z',
        updatedAt: '2026-12-22T02:00:00.000Z',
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
        getIntegrationStatus: vi.fn().mockImplementation(async () => {
          const result = await createBridge().getIntegrationStatus('codex', {
            projectId: 'proj-1',
          });
          return result.ok
            ? {
                ...result,
                data: { ...result.data, projectFolderExists: false },
              }
            : result;
        }),
        queryEvents: vi.fn().mockImplementation(({ harness }) => {
          const all = [
            ['antigravity', 'read_file'],
            ['codex', 'exec_command'],
          ].map(([source, toolName]) => ({
            rowSeq: 1,
            dedupKey: source,
            event: {
              id: source,
              schemaVersion: 1,
              source: { harness: source, adapterVersion: '0.1.0' },
              projectId: 'proj-1',
              occurredAt: '2026-12-22T02:00:00.000Z',
              receivedAt: '2026-12-22T02:00:00.000Z',
              type: 'tool.completed',
              data: { toolName, status: 'succeeded' },
              fidelity: 'native',
            },
          }));
          return Promise.resolve({
            ok: true,
            data: harness
              ? all.filter(({ event }) => event.source.harness === harness)
              : all,
          });
        }),
        previewIntegration: vi.fn().mockResolvedValue({
          ok: true,
          data: {
            harness: 'codex',
            projectId: 'proj-1',
            detailProfile: 'diagnostic',
            enableDiagnosticRule: false,
            mayIncreaseTokens: false,
            files: [],
            structuredPrompt: '',
          },
        }),
        configureIntegration: configureMock,
      }),
    );

    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: 'Integração e Eventos' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Codex' }));
    expect(await screen.findByText('Integração · Codex')).toBeTruthy();
    expect(
      screen.getByText(/A pasta deste projeto não existe mais/),
    ).toBeTruthy();
    // A lista de eventos acompanha a ferramenta selecionada.
    expect(await screen.findByText('Eventos · Codex (1)')).toBeTruthy();
    expect(screen.getByText('exec_command (succeeded)')).toBeTruthy();
    expect(screen.queryByText('read_file (succeeded)')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Claude Code' }));
    expect(
      await screen.findByText(
        'Sem eventos do Claude Code registrados neste projeto.',
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Codex' }));
    // A escolha acompanha o usuário até as Opções.
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Configurar perfil nas Opções',
      }),
    );
    fireEvent.click(await screen.findByRole('radio', { name: /Diagnóstico/ }));
    expect(screen.queryByLabelText(/Incluir regra opcional/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Revisar acesso' }));
    expect(
      await screen.findByText('Nenhum arquivo será alterado'),
    ).toBeTruthy();
    expect(screen.queryByText('Prompt de referência')).toBeNull();
    fireEvent.click(
      screen.getByLabelText(
        'Autorizo ler os registros locais do Codex deste projeto',
      ),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Autorizar e configurar' }),
    );
    expect(await screen.findByText('Ativa · Diagnóstico')).toBeTruthy();
    expect(configureMock).toHaveBeenCalledWith('codex', {
      projectId: 'proj-1',
      detailProfile: 'diagnostic',
      enableDiagnosticRule: false,
      authorized: true,
    });
  });

  it('troca a pasta do projeto e pede confirmacao antes de juntar dois projetos', async () => {
    const makeProject = (id: string, name: string, rootPath: string) => ({
      id,
      name,
      rootPath,
      memoryLocation: 'project',
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    });
    const relocateMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        data: { relocated: false, otherProjectName: 'Projeto Novo' },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          relocated: true,
          project: makeProject('proj-1', 'Projeto Antigo', '/repos/novo'),
          mergedProjectId: 'proj-2',
        },
      });
    setBridge(
      createBridge({
        listProjects: vi.fn().mockResolvedValue({
          ok: true,
          data: [
            makeProject('proj-1', 'Projeto Antigo', '/repos/antigo'),
            makeProject('proj-2', 'Projeto Novo', '/repos/novo'),
          ],
        }),
        pickDirectory: vi.fn().mockResolvedValue({
          ok: true,
          data: { canceled: false, directoryPath: '/repos/novo' },
        }),
        relocateProject: relocateMock,
      }),
    );
    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: 'Integração e Eventos' }));
    expect(
      await screen.findByText('Pasta do projeto: /repos/antigo'),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Trocar pasta' }));
    const confirm = await screen.findByRole('button', {
      name: 'Juntar os projetos',
    });
    expect(relocateMock).toHaveBeenLastCalledWith({
      projectId: 'proj-1',
      rootPath: '/repos/novo',
      mergeExisting: false,
    });
    fireEvent.click(confirm);
    expect(
      await screen.findByText('Pasta do projeto: /repos/novo'),
    ).toBeTruthy();
    expect(relocateMock).toHaveBeenLastCalledWith({
      projectId: 'proj-1',
      rootPath: '/repos/novo',
      mergeExisting: true,
    });
    expect(screen.queryByRole('button', { name: 'Projeto Novo' })).toBeNull();
  });

  it('nao trava IntegrationPanel em busy ao trocar de projeto com preview pendente', async () => {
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
        previewIntegration: previewMock,
      }),
    );

    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: 'Integração e Eventos' }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Configurar perfil nas Opções',
      }),
    );
    const previewBtn = (await screen.findByRole('button', {
      name: 'Revisar alterações',
    })) as HTMLButtonElement;
    expect(previewBtn.disabled).toBe(false);

    fireEvent.click(previewBtn);
    expect(previewBtn.disabled).toBe(true);

    // Fecha Opções para trocar para o Projeto Dois enquanto o preview do Projeto Um ainda esta pendente.
    fireEvent.click(screen.getByRole('button', { name: 'Fechar opções' }));
    fireEvent.click(screen.getByRole('button', { name: /Projeto Dois/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Opções' }));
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

  it('renderiza fluxograma, alterna layouts persistidos, abre inspetor e navega para Arquivos e Diffs', async () => {
    const setLayoutMock = vi.fn().mockImplementation(async ({ layout }) => ({
      ok: true,
      data: { layout },
    }));
    const longCommand =
      'npm run test -- --runInBand --reporter=verbose tests/node/session-graph.test.ts tests/node/project-files-inspector.test.ts';
    const getDiffMock = vi.fn().mockImplementation(async ({ relativePath }) =>
      relativePath === 'src/parser.ts'
        ? {
            ok: true,
            data: {
              relativePath,
              status: 'available',
              baseLabel: 'HEAD',
              targetLabel: 'Working Tree',
              addedLines: 1,
              removedLines: 1,
              hunks: [
                {
                  header: '@@ -1,1 +1,1 @@',
                  oldStart: 1,
                  oldLines: 1,
                  newStart: 1,
                  newLines: 1,
                  lines: [
                    {
                      kind: 'remove',
                      oldLineNumber: 1,
                      content: 'const x = 1;',
                    },
                    { kind: 'add', newLineNumber: 1, content: 'const x = 2;' },
                  ],
                },
              ],
            },
          }
        : {
            ok: true,
            data: {
              relativePath,
              status: 'unavailable',
              reason: 'NO_PREVIOUS_VERSION',
              message:
                'Diff indisponível: arquivo não possui versão anterior registrada no HEAD.',
              addedLines: 0,
              removedLines: 0,
              hunks: [],
            },
          },
    );

    setBridge(
      createBridge({
        listProjects: vi.fn().mockResolvedValue({
          ok: true,
          data: [
            {
              id: 'proj-1',
              name: 'DemoRepo',
              rootPath: '/workspace/demo',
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
              id: 'sess-done',
              projectId: 'proj-1',
              harness: 'antigravity',
              title: 'Implementar parser',
              status: 'completed',
              observedLate: false,
              firstEventAt: '2026-12-18T10:00:00.000Z',
              lastEventAt: '2026-12-18T10:01:00.000Z',
              eventCount: 10,
              createdAt: '2026-12-18T10:00:00.000Z',
              updatedAt: '2026-12-18T10:01:00.000Z',
            },
          ],
        }),
        getSessionGraph: vi.fn().mockResolvedValue({
          ok: true,
          data: {
            projectId: 'proj-1',
            session: {
              id: 'sess-done',
              projectId: 'proj-1',
              harness: 'antigravity',
              title: 'Implementar parser',
              status: 'completed',
              observedLate: false,
              firstEventAt: '2026-12-18T10:00:00.000Z',
              lastEventAt: '2026-12-18T10:01:00.000Z',
              eventCount: 10,
              createdAt: '2026-12-18T10:00:00.000Z',
              updatedAt: '2026-12-18T10:01:00.000Z',
            },
            state: 'completed',
            incompleteDataReasons: [],
            isTruncated: false,
            actors: [
              {
                id: 'sess-done',
                kind: 'agent',
                label: 'Agente principal',
                status: 'completed',
                phase: 'execution',
                fidelity: 'native',
                isActive: false,
                observedLate: false,
                firstSeenAt: '2026-12-18T10:00:00.000Z',
                lastSeenAt: '2026-12-18T10:01:00.000Z',
                messageSentCount: 1,
                messageReceivedCount: 1,
                toolInvocationCount: 1,
                failedToolCount: 0,
                touchedFileCount: 1,
              },
              {
                id: 'sub-rev',
                kind: 'subagent',
                label: 'Code Reviewer',
                parentAgentId: 'sess-done',
                status: 'completed',
                fidelity: 'native',
                isActive: false,
                observedLate: false,
                firstSeenAt: '2026-12-18T10:00:20.000Z',
                lastSeenAt: '2026-12-18T10:00:50.000Z',
                messageSentCount: 1,
                messageReceivedCount: 1,
                toolInvocationCount: 0,
                failedToolCount: 0,
                touchedFileCount: 0,
              },
            ],
            tools: [
              {
                id: 'tool:sess-done:run_command',
                agentId: 'sess-done',
                toolName: 'run_command',
                invocationCount: 1,
                runningCount: 0,
                succeededCount: 1,
                failedCount: 0,
                latestStatus: 'succeeded',
                lastInvokedAt: '2026-12-18T10:00:10.000Z',
                fidelity: 'native',
                invocations: [
                  {
                    id: 'inv-1',
                    eventId: 'e-tool',
                    agentId: 'sess-done',
                    toolName: 'run_command',
                    status: 'succeeded',
                    startedAt: '2026-12-18T10:00:08.000Z',
                    completedAt: '2026-12-18T10:00:10.000Z',
                    exitCode: 0,
                    commandLine: longCommand,
                    fidelity: 'native',
                  },
                ],
              },
            ],
            edges: [
              {
                id: 'edge:sess-done->sub-rev',
                fromNodeId: 'sess-done',
                toNodeId: 'sub-rev',
                hasOppositePair: true,
                isReturnFlow: false,
                hasDelegation: true,
                messageCount: 1,
                latestAt: '2026-12-18T10:00:20.000Z',
                isActive: false,
                fidelity: 'native',
                messageIds: ['m1'],
              },
              {
                id: 'edge:sub-rev->sess-done',
                fromNodeId: 'sub-rev',
                toNodeId: 'sess-done',
                hasOppositePair: true,
                isReturnFlow: true,
                hasDelegation: false,
                messageCount: 1,
                latestAt: '2026-12-18T10:00:50.000Z',
                isActive: false,
                fidelity: 'native',
                messageIds: ['m2'],
              },
            ],
            messages: [
              {
                id: 'm1',
                eventId: 'e1',
                fromNodeId: 'sess-done',
                toNodeId: 'sub-rev',
                direction: 'outbound',
                kind: 'delegation',
                occurredAt: '2026-12-18T10:00:20.000Z',
                visibility: 'summary',
                summary: 'Revise src/parser.ts',
                fidelity: 'native',
              },
              {
                id: 'm2',
                eventId: 'e2',
                fromNodeId: 'sub-rev',
                toNodeId: 'sess-done',
                direction: 'inbound',
                kind: 'message',
                occurredAt: '2026-12-18T10:00:50.000Z',
                visibility: 'full',
                content: 'Veredito: APROVADO',
                fidelity: 'native',
              },
            ],
            fileChanges: [
              {
                id: 'f1',
                eventId: 'ef1',
                path: '/workspace/demo/src/parser.ts',
                relativePath: 'src/parser.ts',
                isExternalPath: false,
                change: 'modified',
                source: 'harness',
                sessionId: 'sess-done',
                agentId: 'sess-done',
                occurredAt: '2026-12-18T10:00:05.000Z',
                fidelity: 'derived',
              },
              {
                id: 'f2',
                eventId: 'ef2',
                path: 'notes.md',
                relativePath: 'notes.md',
                isExternalPath: false,
                change: 'created',
                source: 'filesystem',
                occurredAt: '2026-12-18T10:00:15.000Z',
                fidelity: 'native',
              },
            ],
            timeline: [
              {
                eventId: 'et1',
                occurredAt: '2026-12-18T10:00:02.000Z',
                type: 'phase.changed',
                actorId: 'sess-done',
                summary: 'Fase alterada para execution',
                fidelity: 'derived',
              },
            ],
          },
        }),
        listProjectFiles: vi.fn().mockResolvedValue({
          ok: true,
          data: {
            projectId: 'proj-1',
            rootPath: '/workspace/demo',
            totalFiles: 2,
            totalDirectories: 1,
            truncated: false,
            entries: [
              {
                name: 'src',
                relativePath: 'src',
                kind: 'directory',
                children: [
                  {
                    name: 'parser.ts',
                    relativePath: 'src/parser.ts',
                    kind: 'file',
                    sizeBytes: 42,
                  },
                ],
              },
              {
                name: 'notes.md',
                relativePath: 'notes.md',
                kind: 'file',
                sizeBytes: 12,
              },
            ],
          },
        }),
        setGraphLayout: setLayoutMock,
        getProjectFileDiff: getDiffMock,
      }),
    );

    render(<App />);

    // Grafo concluido preservado com agente principal e subagente (ferramentas ocultas no canvas).
    expect(await screen.findByTestId('graph-active-canvas')).toBeTruthy();
    expect(screen.getByText('Concluída')).toBeTruthy();
    expect(screen.getByText('Agente principal')).toBeTruthy();
    expect(screen.getByText('Code Reviewer')).toBeTruthy();
    expect(screen.queryByText('run_command')).toBeNull();

    // Alterna layout para Radial na barra e verifica persistencia IPC.
    fireEvent.click(screen.getByRole('button', { name: 'Radial' }));
    expect(setLayoutMock).toHaveBeenCalledWith({ layout: 'radial' });

    // Abre inspetor lateral ao clicar no agente principal (sem faixa de chips duplicada).
    fireEvent.click(
      screen.getByRole('button', { name: 'Agente Agente principal' }),
    );
    expect(await screen.findByText('Veredito: APROVADO')).toBeTruthy();
    const inspector = screen.getByRole('complementary', {
      name: 'Inspetor de Agente principal',
    });
    expect(
      within(inspector).queryByRole('button', { name: 'run_command ×1' }),
    ).toBeNull();

    // Aba Ferramentas: grupo único já aberto; uma única linha expande/recolhe o comando.
    fireEvent.click(
      within(inspector).getByRole('tab', { name: /Ferramentas/ }),
    );
    const groupRow = within(inspector).getByRole('button', {
      name: /run_command/,
    });
    expect(groupRow.getAttribute('aria-expanded')).toBe('true');
    expect(screen.queryByText(longCommand)).toBeNull();
    const invocationRow = within(inspector).getByRole('button', {
      name: /npm run test/,
    });
    expect(invocationRow.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(invocationRow);
    expect(invocationRow.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(longCommand)).toBeTruthy();
    fireEvent.click(invocationRow);
    expect(screen.queryByText(longCommand)).toBeNull();

    // Aba Arquivos -> a própria linha do arquivo abre Arquivos e Diffs com diff unificado.
    fireEvent.click(
      within(inspector).getByRole('tab', { name: 'Arquivos (1)' }),
    );
    fireEvent.click(
      within(inspector).getByRole('button', { name: /^Abrir diff de / }),
    );

    expect(await screen.findByText('@@ -1,1 +1,1 @@')).toBeTruthy();
    expect(screen.getByText('harness')).toBeTruthy();
    expect(screen.getByText('filesystem')).toBeTruthy();

    // Seleciona arquivo sem versao no HEAD -> estado honesto Diff indisponivel.
    const notesButtons = screen.getAllByRole('button', { name: /notes\.md/ });
    fireEvent.click(notesButtons[0] as HTMLElement);
    expect(await screen.findByText('Diff indisponível')).toBeTruthy();
  });

  it('cobre fluxo da aba Memoria: onboarding, escopo/localizacao, editor Visual/Raw, Copiar bruto, Undo/Redo e consistencia', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const project = {
      id: 'proj-1',
      name: 'Demo',
      rootPath: '/workspace/demo',
      memoryLocation: 'project' as const,
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };

    const projectStatus = {
      scope: 'project' as const,
      projectId: 'proj-1',
      memoryLocation: 'project' as const,
      memoryRootPath: '/workspace/demo/.agent-control',
      directoriesExist: false,
      onboardingCompleted: false,
      requiredTotal: 7,
      requiredPresent: 1,
      slots: [
        {
          relativePath: 'TODO.md',
          label: 'TODO',
          kind: 'required' as const,
          purpose: 'Pendências',
          status: 'present' as const,
        },
        {
          relativePath: 'README.md',
          label: 'README',
          kind: 'required' as const,
          purpose: 'Índice',
          status: 'missing' as const,
        },
      ],
      files: [
        {
          relativePath: 'TODO.md',
          name: 'TODO.md',
          sizeBytes: 24,
          updatedAt: '2026-12-18T00:00:00.000Z',
          slotKind: 'required' as const,
        },
      ],
      onboardingPrompt: '# Onboarding Demo\nAguarde confirmação.',
    };

    const initMock = vi.fn().mockResolvedValue({
      ok: true,
      data: { ...projectStatus, directoriesExist: true },
    });
    const setLocationMock = vi.fn().mockResolvedValue({
      ok: true,
      data: { ...project, memoryLocation: 'central' as const },
    });
    const getStatusMock = vi.fn().mockImplementation(async ({ scope }) => {
      if (scope === 'global') {
        return {
          ok: true,
          data: {
            scope: 'global' as const,
            memoryRootPath: '/data/memory/global',
            directoriesExist: true,
            onboardingCompleted: false,
            requiredTotal: 0,
            requiredPresent: 0,
            slots: [],
            files: [],
            onboardingPrompt: '# Contexto Global',
          },
        };
      }
      return { ok: true, data: projectStatus };
    });
    const rawTodo = '# Tarefas\n- [ ] Revisar PR\n';
    const readFileMock = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        scope: 'project' as const,
        projectId: 'proj-1',
        relativePath: 'TODO.md',
        absolutePath: '/workspace/demo/.agent-control/TODO.md',
        content: rawTodo,
        sizeBytes: rawTodo.length,
        updatedAt: '2026-12-18T00:00:00.000Z',
      },
    });
    const writeFileMock = vi.fn().mockImplementation(async ({ content }) => ({
      ok: true,
      data: {
        scope: 'project' as const,
        projectId: 'proj-1',
        relativePath: 'TODO.md',
        absolutePath: '/workspace/demo/.agent-control/TODO.md',
        content,
        sizeBytes: content.length,
        updatedAt: '2026-12-18T01:00:00.000Z',
      },
    }));
    const consistencyMock = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        projectId: 'proj-1',
        memoryRootPath: '/workspace/demo/.agent-control',
        checkedAt: '2026-12-18T01:00:00.000Z',
        filesChecked: 1,
        findings: [
          {
            id: 'cf-1',
            category: 'broken_path' as const,
            severity: 'warning' as const,
            documentPath: 'TODO.md',
            reference: 'src/missing.ts',
            message: 'Caminho ausente.',
          },
        ],
        reconciliationPrompt: '# Revisão\n1. Corrigir',
      },
    });

    setBridge(
      createBridge({
        listProjects: vi.fn().mockResolvedValue({ ok: true, data: [project] }),
        getContextStatus: getStatusMock,
        initContextStructure: initMock,
        setContextLocation: setLocationMock,
        readContextFile: readFileMock,
        writeContextFile: writeFileMock,
        validateContextConsistency: consistencyMock,
      }),
    );

    render(<App />);
    expect(await screen.findByRole('button', { name: /Demo/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Memória' }));
    expect(
      await screen.findByText('Onboarding de Memória · Demo'),
    ).toBeTruthy();
    expect(screen.getByText('1/7 arquivos mínimos')).toBeTruthy();

    // Cria estrutura de pastas (apenas diretórios).
    fireEvent.click(
      screen.getByRole('button', { name: 'Criar estrutura de pastas' }),
    );
    expect(initMock).toHaveBeenCalledWith({
      scope: 'project',
      projectId: 'proj-1',
    });

    // Alterna para Global e volta para Projeto.
    fireEvent.click(screen.getByRole('button', { name: 'Global' }));
    expect(
      await screen.findByText('Onboarding de Memória · Contexto Global'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Projeto' }));
    expect(
      await screen.findByText('Onboarding de Memória · Demo'),
    ).toBeTruthy();

    // Abre TODO.md em modo Visual (sem marcador #).
    fireEvent.click(screen.getByRole('button', { name: /TODO\.md/ }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Tarefas' }),
    ).toBeTruthy();
    expect(screen.queryByText('# Tarefas')).toBeNull();

    // Copiar sempre copia Markdown bruto.
    fireEvent.click(screen.getByRole('button', { name: 'Copiar' }));
    expect(writeTextMock).toHaveBeenCalledWith(rawTodo);

    // Toggle checkbox + Desfazer + Refazer.
    const checkbox = screen.getByRole('checkbox') as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));
    expect(checkbox.checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Refazer' }));
    expect(checkbox.checked).toBe(true);

    // Menu ⋯ -> Alternar para modo Raw -> editar -> Salvar.
    fireEvent.click(
      screen.getByRole('button', { name: 'Mais opções do editor' }),
    );
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Alternar para modo Raw' }),
    );
    const textarea = screen.getByLabelText(
      'Editor Markdown Raw de TODO.md',
    ) as HTMLTextAreaElement;
    expect(textarea.value).toBe('# Tarefas\n- [x] Revisar PR\n');
    fireEvent.change(textarea, {
      target: { value: '# Tarefas\n- [x] Revisar PR\n- [ ] Novo item\n' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(writeFileMock).toHaveBeenCalledWith({
      scope: 'project',
      projectId: 'proj-1',
      relativePath: 'TODO.md',
      content: '# Tarefas\n- [x] Revisar PR\n- [ ] Novo item\n',
    });

    // Validar consistência.
    fireEvent.click(
      screen.getByRole('button', { name: 'Validar consistência' }),
    );
    expect(await screen.findByText('Caminho quebrado')).toBeTruthy();
    expect(screen.getByText('Caminho ausente.')).toBeTruthy();

    // Alterar localização para Pasta central.
    fireEvent.change(
      screen.getByLabelText('Localização da memória do projeto'),
      { target: { value: 'central' } },
    );
    expect(setLocationMock).toHaveBeenCalledWith({
      projectId: 'proj-1',
      memoryLocation: 'central',
    });
  });

  it('preserva edicao concorrente durante save, rascunho ao trocar aba principal, feedback em consistencia e desabilita abrir ausente', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const project = {
      id: 'proj-1',
      name: 'Demo',
      rootPath: '/workspace/demo',
      memoryLocation: 'project' as const,
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };

    const status = {
      scope: 'project' as const,
      projectId: 'proj-1',
      memoryLocation: 'project' as const,
      memoryRootPath: '/workspace/demo/.agent-control',
      directoriesExist: true,
      onboardingCompleted: true,
      requiredTotal: 7,
      requiredPresent: 7,
      slots: [
        {
          relativePath: 'TODO.md',
          label: 'TODO',
          kind: 'required' as const,
          purpose: 'Pendências',
          status: 'present' as const,
        },
      ],
      files: [
        {
          relativePath: 'TODO.md',
          name: 'TODO.md',
          sizeBytes: 10,
          updatedAt: '2026-12-18T00:00:00.000Z',
          slotKind: 'required' as const,
        },
      ],
      onboardingPrompt: '# Prompt',
    };

    const pendingSave: { resolve: ((value: unknown) => void) | null } = {
      resolve: null,
    };
    const writeFileMock = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          pendingSave.resolve = resolve;
        }),
    );

    setBridge(
      createBridge({
        listProjects: vi.fn().mockResolvedValue({ ok: true, data: [project] }),
        getContextStatus: vi.fn().mockResolvedValue({ ok: true, data: status }),
        readContextFile: vi.fn().mockResolvedValue({
          ok: true,
          data: {
            scope: 'project',
            projectId: 'proj-1',
            relativePath: 'TODO.md',
            absolutePath: '/workspace/demo/.agent-control/TODO.md',
            content: 'v1',
            sizeBytes: 2,
            updatedAt: '2026-12-18T00:00:00.000Z',
          },
        }),
        writeContextFile: writeFileMock,
        validateContextConsistency: vi.fn().mockResolvedValue({
          ok: true,
          data: {
            projectId: 'proj-1',
            memoryRootPath: '/workspace/demo/.agent-control',
            checkedAt: '2026-12-18T00:00:00.000Z',
            filesChecked: 1,
            findings: [
              {
                id: 'cf-miss',
                category: 'code_incompatibility',
                severity: 'warning',
                documentPath: 'MISSING.md',
                message: 'Ausente.',
              },
            ],
            reconciliationPrompt: '# Reconciliar',
          },
        }),
      }),
    );

    render(<App />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Memória' }));
    fireEvent.click(await screen.findByRole('button', { name: /TODO\.md/ }));

    fireEvent.click(
      await screen.findByRole('button', { name: 'Mais opções do editor' }),
    );
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Alternar para modo Raw' }),
    );
    const textarea = screen.getByLabelText(
      'Editor Markdown Raw de TODO.md',
    ) as HTMLTextAreaElement;

    fireEvent.change(textarea, { target: { value: 'v2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(writeFileMock).toHaveBeenCalledTimes(1);

    // Edição concorrente enquanto save ainda está em voo.
    fireEvent.change(textarea, { target: { value: 'v3-concorrente' } });
    pendingSave.resolve?.({
      ok: true,
      data: {
        scope: 'project',
        projectId: 'proj-1',
        relativePath: 'TODO.md',
        absolutePath: '/workspace/demo/.agent-control/TODO.md',
        content: 'v2',
        sizeBytes: 2,
        updatedAt: '2026-12-18T00:01:00.000Z',
      },
    });

    expect(await screen.findByText('Salvo.')).toBeTruthy();
    expect(textarea.value).toBe('v3-concorrente');

    // Troca de aba principal e retorno preserva o rascunho.
    fireEvent.click(screen.getByRole('tab', { name: 'Fluxograma' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Memória' }));
    expect(
      (
        screen.getByLabelText(
          'Editor Markdown Raw de TODO.md',
        ) as HTMLTextAreaElement
      ).value,
    ).toBe('v3-concorrente');

    // Consistência desabilita Abrir no editor para ausente e exibe feedback ao copiar prompt.
    fireEvent.click(
      screen.getByRole('button', { name: 'Validar consistência' }),
    );
    const openBtn = (await screen.findByRole('button', {
      name: 'Abrir no editor',
    })) as HTMLButtonElement;
    expect(openBtn.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Copiar prompt' }));
    expect(
      await screen.findByText('Prompt de reconciliação copiado.'),
    ).toBeTruthy();
  });

  it('cobre fluxo da Fase 5: aba Skills, categorias, conflitos, editor Visual/Raw, transferencia, Terminal npx skills add e Credenciais do SO', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const project = {
      id: 'proj-1',
      name: 'Demo',
      rootPath: '/workspace/demo',
      memoryLocation: 'project' as const,
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };

    const rawSkill =
      '---\nname: "React A11y"\n---\n# React A11y\nGaranta WCAG.\n';
    const transferMock = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        mode: 'copy',
        sourceScope: 'project',
        targetScope: 'global',
        sourceRelativePath: 'frontend/react-a11y/SKILL.md',
        document: {
          scope: 'global',
          relativePath: 'frontend/react-a11y/SKILL.md',
          absolutePath: '/data/skills/global/frontend/react-a11y/SKILL.md',
          slug: 'react-a11y',
          displayName: 'React A11y',
          description: 'Garanta WCAG.',
          categoryLabel: 'Frontend',
          categoryFolder: 'frontend',
          sizeBytes: rawSkill.length,
          updatedAt: '2026-12-18T00:00:00.000Z',
          hasExtraFiles: false,
          content: rawSkill,
        },
      },
    });
    const runTermMock = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        sessionId: 'term-1',
        status: 'running',
        command: 'npx skills add vercel-labs/agent-skills',
        cwd: '/workspace/demo',
        chunks: [
          {
            seq: 1,
            stream: 'system',
            text: '$ npx skills add vercel-labs/agent-skills\n',
            timestamp: '2026-12-18T00:00:00.000Z',
          },
        ],
        truncated: false,
      },
    });
    let storedCreds: Array<{
      readonly key: string;
      readonly label: string;
      readonly updatedAt: string;
    }> = [];
    const setCredMock = vi.fn().mockImplementation(async (payload) => {
      const ref = {
        key: payload.key as string,
        label: payload.label as string,
        updatedAt: '2026-12-18T00:00:00.000Z',
      };
      storedCreds = [...storedCreds.filter((c) => c.key !== ref.key), ref];
      return { ok: true, data: ref };
    });
    const deleteCredMock = vi.fn().mockImplementation(async (payload) => {
      storedCreds = storedCreds.filter((c) => c.key !== payload.key);
      return { ok: true, data: { removed: true } };
    });
    const listCredsMock = vi
      .fn()
      .mockImplementation(async () => ({ ok: true, data: [...storedCreds] }));

    setBridge(
      createBridge({
        listProjects: vi.fn().mockResolvedValue({ ok: true, data: [project] }),
        listSkills: vi.fn().mockResolvedValue({
          ok: true,
          data: {
            scope: 'project',
            projectId: 'proj-1',
            rootPath: '/workspace/demo/.agents/skills',
            skills: [
              {
                scope: 'project',
                projectId: 'proj-1',
                relativePath: 'frontend/react-a11y/SKILL.md',
                slug: 'react-a11y',
                displayName: 'React A11y',
                description: 'Garanta WCAG.',
                categoryLabel: 'Frontend',
                categoryFolder: 'frontend',
                sizeBytes: rawSkill.length,
                updatedAt: '2026-12-18T00:00:00.000Z',
                hasExtraFiles: false,
              },
            ],
            conflicts: [
              {
                id: 'sc-1',
                kind: 'cross_scope_duplicate',
                slug: 'react-a11y',
                message:
                  'Duplicidade provável: "react-a11y" também existe no escopo Global.',
                paths: [
                  'frontend/react-a11y/SKILL.md',
                  'global:frontend/react-a11y/SKILL.md',
                ],
              },
            ],
          },
        }),
        readSkill: vi.fn().mockResolvedValue({
          ok: true,
          data: {
            scope: 'project',
            projectId: 'proj-1',
            relativePath: 'frontend/react-a11y/SKILL.md',
            absolutePath:
              '/workspace/demo/.agents/skills/frontend/react-a11y/SKILL.md',
            slug: 'react-a11y',
            displayName: 'React A11y',
            description: 'Garanta WCAG.',
            categoryLabel: 'Frontend',
            categoryFolder: 'frontend',
            sizeBytes: rawSkill.length,
            updatedAt: '2026-12-18T00:00:00.000Z',
            hasExtraFiles: false,
            content: rawSkill,
          },
        }),
        transferSkill: transferMock,
        runSkillsTerminal: runTermMock,
        listCredentials: listCredsMock,
        setCredential: setCredMock,
        deleteCredential: deleteCredMock,
      }),
    );

    render(<App />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Skills' }));

    expect(await screen.findByText('Frontend (1)')).toBeTruthy();
    expect(screen.getByText('Conflitos detectados (1)')).toBeTruthy();

    // Abre SKILL.md em Visual e copia Markdown bruto.
    fireEvent.click(screen.getByRole('button', { name: /React A11y/ }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'React A11y' }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copiar' }));
    expect(writeTextMock).toHaveBeenCalledWith(rawSkill);

    // Copiar para escopo Global.
    fireEvent.click(
      screen.getByRole('button', { name: 'Copiar/Mover escopo' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirmar transferência' }),
    );
    expect(transferMock).toHaveBeenCalledWith({
      sourceScope: 'project',
      targetScope: 'global',
      projectId: 'proj-1',
      relativePath: 'frontend/react-a11y/SKILL.md',
      mode: 'copy',
      targetSlug: 'react-a11y',
    });

    // Abre Terminal e prepara + executa npx skills add.
    fireEvent.click(screen.getByRole('button', { name: /Terminal/ }));
    fireEvent.change(
      screen.getByLabelText('Repositório ou pacote para npx skills add'),
      { target: { value: 'vercel-labs/agent-skills' } },
    );
    const cmdInput = screen.getByLabelText(
      'Comando completo do terminal de skills',
    ) as HTMLInputElement;
    expect(cmdInput.value).toBe('npx skills add vercel-labs/agent-skills');
    fireEvent.click(
      screen.getByRole('button', { name: 'Executar localmente' }),
    );
    expect(runTermMock).toHaveBeenCalledWith({
      scope: 'project',
      projectId: 'proj-1',
      command: 'npx skills add vercel-labs/agent-skills',
      confirmed: true,
    });
    expect(
      await screen.findByText(/\$ npx skills add vercel-labs\/agent-skills/),
    ).toBeTruthy();

    // Abre Opções e salva/remove credencial (SO).
    fireEvent.click(screen.getByRole('button', { name: 'Opções' }));
    fireEvent.change(
      await screen.findByLabelText('Identificador da credencial'),
      { target: { value: 'openai-api-key' } },
    );
    fireEvent.change(screen.getByLabelText('Rótulo da credencial'), {
      target: { value: 'OpenAI' },
    });
    fireEvent.change(screen.getByLabelText('Valor secreto da credencial'), {
      target: { value: 'sk-test-secret' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar credencial' }));
    expect(setCredMock).toHaveBeenCalledWith({
      key: 'openai-api-key',
      label: 'OpenAI',
      secret: 'sk-test-secret',
    });
    expect(await screen.findByText('OpenAI')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remover' }));
    expect(deleteCredMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(deleteCredMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remover' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(deleteCredMock).toHaveBeenCalledTimes(1);
    expect(deleteCredMock).toHaveBeenCalledWith({ key: 'openai-api-key' });
  });

  it('preserva edicoes nao salvas na aba B enquanto exclusao da aba A esta em voo', async () => {
    const project = {
      id: 'proj-1',
      name: 'Demo',
      rootPath: '/workspace/demo',
      memoryLocation: 'project' as const,
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    const pendingDelete: { resolve: ((v: unknown) => void) | null } = {
      resolve: null,
    };
    const makeDoc = (slug: string, content: string) => ({
      scope: 'project' as const,
      projectId: 'proj-1',
      relativePath: `frontend/${slug}/SKILL.md`,
      absolutePath: `/workspace/demo/.agents/skills/frontend/${slug}/SKILL.md`,
      slug,
      displayName: slug.toUpperCase(),
      description: '',
      categoryLabel: 'Frontend',
      categoryFolder: 'frontend',
      sizeBytes: content.length,
      updatedAt: '2026-12-18T00:00:00.000Z',
      hasExtraFiles: false,
      content,
    });

    setBridge(
      createBridge({
        listProjects: vi.fn().mockResolvedValue({ ok: true, data: [project] }),
        listSkills: vi.fn().mockResolvedValue({
          ok: true,
          data: {
            scope: 'project',
            projectId: 'proj-1',
            rootPath: '/workspace/demo/.agents/skills',
            skills: [makeDoc('alpha', 'a'), makeDoc('beta', 'b')],
            conflicts: [],
          },
        }),
        readSkill: vi.fn().mockImplementation(async ({ relativePath }) => ({
          ok: true,
          data: relativePath.includes('alpha')
            ? makeDoc('alpha', 'alpha-initial')
            : makeDoc('beta', 'beta-initial'),
        })),
        deleteSkill: vi.fn().mockImplementation(
          () =>
            new Promise((resolve) => {
              pendingDelete.resolve = resolve;
            }),
        ),
      }),
    );

    render(<App />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Skills' }));
    fireEvent.click(await screen.findByRole('button', { name: /ALPHA/ }));
    expect(await screen.findByText('alpha-initial')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /BETA/ }));
    expect(await screen.findByText('beta-initial')).toBeTruthy();

    // Volta para alpha e dispara exclusão (pendente).
    fireEvent.click(screen.getByRole('tab', { name: 'alpha/SKILL.md' }));
    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar exclusão' }));

    // Enquanto deleteSkill de alpha está em voo, edita beta em modo Raw.
    fireEvent.click(screen.getByRole('tab', { name: 'beta/SKILL.md' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Mais opções do editor' }),
    );
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Alternar para modo Raw' }),
    );
    const betaTextarea = screen.getByLabelText(
      'Editor Markdown Raw de frontend/beta/SKILL.md',
    ) as HTMLTextAreaElement;
    fireEvent.change(betaTextarea, { target: { value: 'beta-rascunho-novo' } });

    // Resolve exclusão de alpha -> rascunho de beta deve permanecer intacto!
    pendingDelete.resolve?.({ ok: true, data: { removed: true } });
    expect(await screen.findByText('Skill excluída.')).toBeTruthy();
    expect(betaTextarea.value).toBe('beta-rascunho-novo');
  });

  it('cobre fluxo da Fase 6: configuração de IA, criação com questionário adaptativo e edição assistida por diff sem questionário', async () => {
    const project = {
      id: 'proj-1',
      name: 'AgentControl',
      rootPath: '/repos/agent-control',
      memoryLocation: 'project' as const,
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    const setAiConfig = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        providerId: 'google-gemini' as const,
        model: 'gemini-4-hydrogen',
        credentialKey: 'gemini-key',
        updatedAt: '2026-12-18T00:00:00.000Z',
      },
    });
    const listAiModels = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        providerId: 'google-gemini' as const,
        models: ['gemini-4-hydrogen', 'gemini-4-neon'],
        fetchedAt: '2026-12-18T00:00:00.000Z',
      },
    });
    const createSkill = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        scope: 'project' as const,
        projectId: 'proj-1',
        relativePath: 'backend/revisao-sql/SKILL.md',
        absolutePath:
          '/repos/agent-control/.agents/skills/backend/revisao-sql/SKILL.md',
        slug: 'revisao-sql',
        displayName: 'Revisão SQL',
        description: 'Checklist de revisão SQL.',
        categoryLabel: 'Backend',
        categoryFolder: 'backend',
        sizeBytes: 50,
        updatedAt: '2026-12-18T00:00:00.000Z',
        hasExtraFiles: false,
        content: '# Revisão SQL\n',
      },
    });
    const writeSkill = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        scope: 'project' as const,
        projectId: 'proj-1',
        relativePath: 'backend/revisao-sql/SKILL.md',
        absolutePath:
          '/repos/agent-control/.agents/skills/backend/revisao-sql/SKILL.md',
        slug: 'revisao-sql',
        displayName: 'Revisão SQL',
        description: 'Checklist de revisão SQL.',
        categoryLabel: 'Backend',
        categoryFolder: 'backend',
        sizeBytes: 120,
        updatedAt: '2026-12-18T00:00:00.000Z',
        hasExtraFiles: false,
        content:
          '---\nname: Revisão SQL\ndescription: Checklist de revisão SQL.\n---\n\n# Revisão SQL\n\nVerifique índices.\n',
      },
    });
    const writeContextFile = vi.fn();
    const editMarkdownWithAi = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        requestId: 'req-edit-1',
        providerId: 'google-gemini' as const,
        model: 'gemini-4-hydrogen',
        summary: 'Adicionou linha de verificação.',
        updatedMarkdown: '# README\n\nLinha verificada pela IA.\n',
      },
    });

    setBridge(
      createBridge({
        listProjects: vi.fn().mockResolvedValue({ ok: true, data: [project] }),
        listCredentials: vi.fn().mockResolvedValue({
          ok: true,
          data: [
            {
              key: 'gemini-key',
              label: 'Google Gemini',
              updatedAt: '2026-12-18T00:00:00.000Z',
            },
          ],
        }),
        getAiConfig: vi.fn().mockResolvedValue({
          ok: true,
          data: {
            config: {
              providerId: 'google-gemini',
              model: 'gemini-4-hydrogen',
              credentialKey: 'gemini-key',
              updatedAt: null,
            },
            providers: BUILTIN_AI_PROVIDERS,
            discoveredModels: {},
          },
        }),
        setAiConfig,
        listAiModels,
        createSkill,
        writeSkill,
        writeContextFile,
        editMarkdownWithAi,
        getContextStatus: vi.fn().mockResolvedValue({
          ok: true,
          data: {
            scope: 'project',
            projectId: 'proj-1',
            memoryLocation: 'project',
            memoryRootPath: '/repos/agent-control/.agent-control',
            directoriesExist: true,
            onboardingCompleted: true,
            requiredTotal: 7,
            requiredPresent: 1,
            slots: [
              {
                relativePath: 'README.md',
                kind: 'required',
                status: 'present',
                purpose: 'Resumo',
                sizeBytes: 9,
              },
            ],
            files: [],
            onboardingPrompt: '',
          },
        }),
      }),
    );

    render(<App />);

    // 1. Configuração de IA em Opções + rejeição de modelo Gemini legado + listagem confirmada.
    fireEvent.click(screen.getByRole('button', { name: 'Opções' }));
    const modelInput = (await screen.findByLabelText(
      'Identificador do modelo de IA',
    )) as HTMLInputElement;
    fireEvent.change(modelInput, { target: { value: 'gemini-2.5-flash' } });
    expect(screen.getByText(/foi descontinuado/i)).toBeTruthy();

    fireEvent.change(modelInput, { target: { value: 'gemini-4-hydrogen' } });
    fireEvent.click(
      screen.getByRole('button', { name: 'Salvar configuração de IA' }),
    );
    expect(
      await screen.findByText('Configuração de IA salva localmente.'),
    ).toBeTruthy();
    expect(setAiConfig).toHaveBeenCalledWith({
      providerId: 'google-gemini',
      model: 'gemini-4-hydrogen',
      credentialKey: 'gemini-key',
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Consultar modelos na API' }),
    );
    expect(
      screen.getByText(/generativelanguage\.googleapis\.com\/v1\/models/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e enviar' }));
    expect(await screen.findByText(/2 modelos retornados/)).toBeTruthy();
    expect(listAiModels).toHaveBeenCalledTimes(1);

    // 2. Atalho Criar skill (IA) -> assistente de 3 etapas com questionário adaptativo.
    fireEvent.click(screen.getByRole('button', { name: /Criar skill \(IA\)/ }));
    const descInput = await screen.findByLabelText('Descrição livre da skill');
    fireEvent.change(descInput, {
      target: { value: 'Revisar migrações SQLite com segurança.' },
    });
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Gerar questionário (3–10 perguntas)',
      }),
    );
    expect(
      await screen.findByText(/Etapa 1: Gerar questionário adaptativo/),
    ).toBeTruthy();
    expect(screen.getByText(/gemini-key \(chave nunca exibida\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e enviar' }));

    const q1Input = await screen.findByLabelText(/Qual objetivo principal\?/);
    fireEvent.change(q1Input, { target: { value: 'Evitar perda de dados' } });
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Revisar escopo e gerar Markdown',
      }),
    );
    expect(
      await screen.findByText(/Etapa 2: Gerar Markdown e classificação/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e enviar' }));

    expect(await screen.findByDisplayValue('revisao-sql')).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirmar e gravar skill' }),
    );
    expect(
      await screen.findByText(
        'Skill criada com IA em backend/revisao-sql/SKILL.md.',
      ),
    ).toBeTruthy();
    expect(createSkill).toHaveBeenCalledTimes(1);
    expect(writeSkill).toHaveBeenCalledTimes(1);

    // 3. Edição assistida em Memória SEM questionário + cancelar antes + diff + aplicar + Desfazer.
    fireEvent.click(screen.getByRole('tab', { name: 'Memória' }));
    fireEvent.click(await screen.findByRole('button', { name: /README\.md/ }));
    fireEvent.click(
      await screen.findByRole('button', { name: /Editar com IA/ }),
    );

    expect(screen.getByText(/Descreva a alteração desejada/)).toBeTruthy();
    const instrInput = screen.getByLabelText('Instrução de edição para a IA');
    fireEvent.change(instrInput, {
      target: { value: 'Adicione uma linha de verificação.' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Revisar escopo e enviar' }),
    );
    // Cancelar antes de enviar não chama a API.
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    expect(editMarkdownWithAi).not.toHaveBeenCalled();

    // Reabre e confirma.
    fireEvent.click(
      screen.getByRole('button', { name: 'Revisar escopo e enviar' }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Confirmar e enviar' }),
    );
    expect(
      await screen.findByText('Adicionou linha de verificação.'),
    ).toBeTruthy();
    expect(screen.getByText('Linha verificada pela IA.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Aplicar ao editor' }));
    expect(writeContextFile).not.toHaveBeenCalled();
    expect(await screen.findByText('Linha verificada pela IA.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));
    expect(screen.queryByText('Linha verificada pela IA.')).toBeNull();
  });

  it('cobre fluxo da Fase 7: aba Histórico, métricas, comparação A vs B, pesquisa de eventos, relatório e exclusão confirmada', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const project = {
      id: 'proj-1',
      name: 'AgentControl',
      rootPath: '/repos/agent-control',
      memoryLocation: 'project' as const,
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    const s1 = {
      id: 'sess-a',
      projectId: 'proj-1',
      harness: 'antigravity' as const,
      title: 'Execução Base',
      status: 'completed' as const,
      startedAt: '2026-12-18T09:00:00.000Z',
      endedAt: '2026-12-18T09:00:10.000Z',
      observedLate: false,
      firstEventAt: '2026-12-18T09:00:00.000Z',
      lastEventAt: '2026-12-18T09:00:10.000Z',
      eventCount: 4,
      createdAt: '2026-12-18T09:00:00.000Z',
      updatedAt: '2026-12-18T09:00:10.000Z',
    };
    const s2 = {
      ...s1,
      id: 'sess-b',
      title: 'Execução Falha',
      status: 'failed' as const,
      lastEventAt: '2026-12-18T10:00:25.000Z',
      endedAt: '2026-12-18T10:00:25.000Z',
      startedAt: '2026-12-18T10:00:00.000Z',
      eventCount: 6,
    };

    const overviewData = {
      projectId: 'proj-1',
      projectName: 'AgentControl',
      generatedAt: '2026-12-18T12:00:00.000Z',
      filter: { projectId: 'proj-1' },
      isTruncated: false,
      analyzedEventCount: 10,
      totalSessionsInProject: 2,
      matchingSessionCount: 2,
      completedSessions: 1,
      failedSessions: 1,
      runningSessions: 0,
      unknownSessions: 0,
      observedLateSessions: 0,
      terminalFailureRate: 0.5,
      avgDurationMs: 17_500,
      medianDurationMs: 17_500,
      maxDurationMs: 25_000,
      totalToolInvocations: 4,
      totalToolFailures: 1,
      totalAgentFailures: 0,
      totalDiagnostics: 0,
      unassignedEventCount: 0,
      unassignedFileChangeCount: 0,
      knownToolNames: ['run_command'],
      tools: [
        {
          toolName: 'run_command',
          invocations: 4,
          succeeded: 3,
          failed: 1,
          failureRate: 0.25,
          running: 0,
          measuredCount: 4,
          totalDurationMs: 1200,
          avgDurationMs: 300,
          maxDurationMs: 600,
        },
      ],
      failures: [
        {
          eventId: 'ev-fail-1',
          sessionId: 'sess-b',
          sessionTitle: 'Execução Falha',
          occurredAt: '2026-12-18T10:00:20.000Z',
          category: 'tool' as const,
          label: 'run_command',
          detail: 'exit code 1',
          fidelity: 'native' as const,
        },
      ],
      sessions: [
        {
          session: s2,
          durationMs: 25_000,
          durationKind: 'native' as const,
          agentCount: 1,
          subagentCount: 0,
          delegationCount: 0,
          messageCount: 0,
          toolInvocationCount: 2,
          toolSucceededCount: 1,
          toolFailedCount: 1,
          toolRunningCount: 0,
          agentFailureCount: 0,
          sessionFailureCount: 1,
          diagnosticCount: 0,
          totalFailureSignals: 2,
          fileChangeCount: 1,
          distinctFilesTouched: ['src/b.ts'],
          inferredEventCount: 0,
          toolsUsed: ['run_command'],
        },
        {
          session: s1,
          durationMs: 10_000,
          durationKind: 'native' as const,
          agentCount: 1,
          subagentCount: 0,
          delegationCount: 0,
          messageCount: 0,
          toolInvocationCount: 2,
          toolSucceededCount: 2,
          toolFailedCount: 0,
          toolRunningCount: 0,
          agentFailureCount: 0,
          sessionFailureCount: 0,
          diagnosticCount: 0,
          totalFailureSignals: 0,
          fileChangeCount: 0,
          distinctFilesTouched: [],
          inferredEventCount: 0,
          toolsUsed: ['run_command'],
        },
      ],
      improvementRecommendations: [
        {
          id: 'tool-failure-run_command',
          priority: 'alta' as const,
          title: 'Reduzir falhas na ferramenta run_command',
          evidence: '1 falha em 4 invocações.',
          action: 'Validar pré-condições.',
        },
      ],
      markdownReport: '# Relatório de Histórico\n\n- Tudo ok.\n',
    };

    const compareMock = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        projectId: 'proj-1',
        projectName: 'AgentControl',
        generatedAt: '2026-12-18T12:00:00.000Z',
        base: overviewData.sessions[1],
        candidate: overviewData.sessions[0],
        deltas: {
          durationDeltaMs: 15_000,
          eventCountDelta: 2,
          toolInvocationDelta: 0,
          toolFailureDelta: 1,
          agentFailureDelta: 0,
          subagentCountDelta: 0,
          delegationCountDelta: 0,
          messageCountDelta: 0,
          fileChangeDelta: 1,
        },
        toolComparisons: [],
        files: { shared: [], onlyBase: [], onlyCandidate: ['src/b.ts'] },
        caveats: [],
        recommendations: overviewData.improvementRecommendations,
        markdownReport: '# Comparação\n',
      },
    });
    const searchEventsMock = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        totalMatching: 1,
        limit: 50,
        offset: 0,
        hasMore: false,
        events: [
          {
            rowSeq: 1,
            dedupKey: 'dk-1',
            event: {
              id: 'ev-fail-1',
              schemaVersion: 1,
              source: { harness: 'antigravity', adapterVersion: '1.0.0' },
              projectId: 'proj-1',
              sessionId: 'sess-b',
              occurredAt: '2026-12-18T10:00:20.000Z',
              receivedAt: '2026-12-18T10:00:20.000Z',
              type: 'tool.failed',
              data: { toolName: 'run_command', message: 'exit code 1' },
              fidelity: 'native',
            },
          },
        ],
      },
    });
    const exportReportMock = vi.fn().mockResolvedValue({
      ok: true,
      data: { canceled: false, exportedPath: '/tmp/relatorio.md' },
    });
    const exportJsonMock = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        canceled: false,
        exportedPath: '/tmp/backup.json',
        sessionCount: 2,
        eventCount: 10,
      },
    });
    const deleteSessionMock = vi.fn().mockResolvedValue({
      ok: true,
      data: { removed: true, deletedEvents: 6 },
    });

    setBridge(
      createBridge({
        listProjects: vi.fn().mockResolvedValue({ ok: true, data: [project] }),
        listSessions: vi.fn().mockResolvedValue({ ok: true, data: [s2, s1] }),
        getHistoryOverview: vi.fn().mockResolvedValue({
          ok: true,
          data: overviewData,
        }),
        compareHistorySessions: compareMock,
        searchHistoryEvents: searchEventsMock,
        exportHistoryReport: exportReportMock,
        exportHistoryProjectJson: exportJsonMock,
        deleteHistorySession: deleteSessionMock,
      }),
    );

    render(<App />);

    // Abre pelo atalho em Opções
    fireEvent.click(screen.getByRole('button', { name: 'Opções' }));
    fireEvent.click(
      await screen.findByRole('button', { name: /Histórico e métricas/ }),
    );

    expect(
      await screen.findByText(/Histórico e métricas · AgentControl/),
    ).toBeTruthy();
    expect(screen.getByText(/Retenção indefinida/)).toBeTruthy();
    expect(screen.getAllByText('run_command').length).toBeGreaterThan(0);

    // Comparar execuções
    fireEvent.click(screen.getByRole('tab', { name: 'Comparar execuções' }));
    expect(await screen.findByText('Deltas (B − A)')).toBeTruthy();
    expect(screen.getByText('+15,0 s')).toBeTruthy();

    // Pesquisa de eventos
    fireEvent.click(screen.getByRole('tab', { name: 'Pesquisa de eventos' }));
    expect(await screen.findByText(/Exibindo 1 de 1 eventos/)).toBeTruthy();

    // Relatório e plano + copiar + exportar
    fireEvent.click(screen.getByRole('tab', { name: 'Relatório e plano' }));
    expect(
      await screen.findByText('Reduzir falhas na ferramenta run_command'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copiar Markdown' }));
    expect(writeTextMock).toHaveBeenCalledWith(overviewData.markdownReport);
    expect(
      await screen.findByText('Markdown bruto do relatório copiado.'),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Exportar relatório (.md)' }),
    );
    expect(
      await screen.findByText('Relatório Markdown exportado.'),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Exportar backup (.json)' }),
    );
    expect(
      await screen.findByText(
        /Backup JSON exportado \(2 sessões, 10 eventos\)/,
      ),
    ).toBeTruthy();

    // Volta à visão geral e exclui sessão com confirmação
    fireEvent.click(screen.getByRole('tab', { name: 'Visão geral' }));
    const deleteButtons = screen.getAllByRole('button', { name: 'Excluir' });
    fireEvent.click(deleteButtons[0] as HTMLElement);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar exclusão' }));
    expect(
      await screen.findByText(/Sessão excluída \(6 evento\(s\) removidos\)/),
    ).toBeTruthy();
    expect(deleteSessionMock).toHaveBeenCalledWith({
      projectId: 'proj-1',
      sessionId: 'sess-b',
      confirmed: true,
    });
  });

  it('alterna ProjectsRail via clique no botao retratil e via Ctrl+B', async () => {
    setBridge(createBridge());
    render(<App />);
    await screen.findByText('node:sqlite (WAL)');

    const rail = document.getElementById('workspace-left-rail');
    const toggleBtn = screen.getByRole('button', {
      name: 'Recolher barra lateral',
    });

    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
    expect(rail?.getAttribute('aria-hidden')).toBe('false');
    expect(rail?.hasAttribute('inert')).toBe(false);
    expect(rail?.classList.contains('projects-rail--collapsed')).toBe(false);

    // Recolhe via clique
    fireEvent.click(toggleBtn);
    const expandBtn = screen.getByRole('button', {
      name: 'Expandir barra lateral',
    });
    expect(expandBtn.getAttribute('aria-expanded')).toBe('false');
    expect(rail?.getAttribute('aria-hidden')).toBe('true');
    expect(rail?.hasAttribute('inert')).toBe(true);
    expect(rail?.classList.contains('projects-rail--collapsed')).toBe(true);

    // Reabre via Ctrl+B
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true });
    expect(
      screen
        .getByRole('button', { name: 'Recolher barra lateral' })
        .getAttribute('aria-expanded'),
    ).toBe('true');
    expect(rail?.getAttribute('aria-hidden')).toBe('false');
    expect(rail?.hasAttribute('inert')).toBe(false);
    expect(rail?.classList.contains('projects-rail--collapsed')).toBe(false);

    // Recolhe novamente via Ctrl+B
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true });
    expect(
      screen
        .getByRole('button', { name: 'Expandir barra lateral' })
        .getAttribute('aria-expanded'),
    ).toBe('false');
    expect(rail?.getAttribute('aria-hidden')).toBe('true');
    expect(rail?.hasAttribute('inert')).toBe(true);
    expect(rail?.classList.contains('projects-rail--collapsed')).toBe(true);
  });

  it('remove barra superior, move controle lateral/ao vivo para a stage-bar e expande Opcoes (60x80) a partir do canto inferior esquerdo', async () => {
    const setContextLocationMock = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        id: 'proj-1',
        name: 'AgentControl',
        rootPath: '/repos/agent-control',
        memoryLocation: 'central',
        createdAt: '2026-12-18T00:00:00.000Z',
        updatedAt: '2026-12-18T00:00:00.000Z',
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
        setContextLocation: setContextLocationMock,
      }),
    );
    render(<App />);
    await screen.findByText('node:sqlite (WAL)');

    // Topbar, ponto laranja e título da marca foram removidos.
    expect(document.querySelector('.topbar')).toBeNull();
    expect(document.querySelector('.brand-mark')).toBeNull();
    expect(screen.queryByText('Agent Control')).toBeNull();

    // Controles de retrair barra lateral e status ao vivo estão na stage-bar.
    const stageBar = document.querySelector('.stage-bar');
    expect(stageBar).not.toBeNull();
    expect(
      stageBar?.querySelector('button[aria-label="Recolher barra lateral"]'),
    ).not.toBeNull();
    expect(stageBar?.querySelector('.live-sync-btn')).not.toBeNull();

    // Ausência de badges de fase na UI principal
    expect(screen.queryByText(/Ativo · F[3-7]/)).toBeNull();
    expect(screen.queryByText(/^Fase \d+$/)).toBeNull();

    // Botão Opções fixo no canto inferior esquerdo permanece visível com barra lateral recolhida.
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true });
    const optionsView = document.getElementById('workspace-options-view');
    const optionsToggle = screen.getByRole('button', { name: 'Opções' });
    expect(optionsToggle.closest('.app-bottom-bar')).not.toBeNull();
    expect(optionsToggle.getAttribute('aria-expanded')).toBe('false');
    expect(optionsView?.getAttribute('aria-hidden')).toBe('true');
    expect(optionsView?.hasAttribute('inert')).toBe(true);

    // Abre via Ctrl+. e verifica isolamento modal (inert/aria-hidden no fundo)
    fireEvent.keyDown(window, { key: '.', ctrlKey: true });
    expect(optionsToggle.getAttribute('aria-expanded')).toBe('true');
    expect(optionsView?.getAttribute('aria-hidden')).toBe('false');
    expect(optionsView?.hasAttribute('inert')).toBe(false);
    expect(optionsView?.classList.contains('options-overlay--open')).toBe(true);
    expect(
      document.querySelector('.workspace-body')?.hasAttribute('inert'),
    ).toBe(true);
    expect(
      document.querySelector('.app-bottom-bar')?.hasAttribute('inert'),
    ).toBe(true);

    // Permite alterar a localização da memória operacional dentro de Opções.
    fireEvent.click(
      screen.getByRole('radio', { name: /Pasta central do aplicativo/ }),
    );
    expect(setContextLocationMock).toHaveBeenCalledWith({
      projectId: 'proj-1',
      memoryLocation: 'central',
    });
    expect(
      await screen.findByText(
        'Localização da memória alterada para a pasta central.',
      ),
    ).toBeTruthy();

    // Expande <details> de Diagnósticos e verifica detalhes técnicos
    const diagnosticsDetails = optionsView?.querySelector(
      'details.drawer-diagnostics',
    ) as HTMLDetailsElement | null;
    expect(diagnosticsDetails).not.toBeNull();
    expect(diagnosticsDetails?.open).toBe(false);

    const summary = diagnosticsDetails?.querySelector('summary');
    expect(summary).not.toBeNull();
    fireEvent.click(summary as HTMLElement);
    expect(diagnosticsDetails?.open).toBe(true);
    expect(screen.getByText('node:sqlite (WAL)')).toBeTruthy();
    expect(screen.getByText(/v3 · 3 migrações/)).toBeTruthy();
    expect(screen.getByText('Isolado + Sandbox')).toBeTruthy();
    expect(screen.getByText('Electron 45.8.2 · Node 24.22.3')).toBeTruthy();
    expect(screen.getByText('Saudável')).toBeTruthy();

    // Move foco para dentro de Opções e fecha via Escape, restaurando foco no botão Opções
    (summary as HTMLElement).focus();
    expect(document.activeElement).not.toBe(optionsToggle);
    fireEvent.keyDown(window, { key: 'Escape' });
    await act(async () => {
      await Promise.resolve();
    });
    expect(optionsToggle.getAttribute('aria-expanded')).toBe('false');
    expect(optionsView?.getAttribute('aria-hidden')).toBe('true');
    expect(optionsView?.hasAttribute('inert')).toBe(true);
    expect(document.activeElement).toBe(optionsToggle);

    // Reabre, confirma dialog modal e que clicar dentro não fecha, depois fecha pelo botão Fechar opções.
    fireEvent.click(optionsToggle);
    expect(optionsView?.classList.contains('options-overlay--open')).toBe(true);
    const panel = optionsView?.querySelector('.options-panel');
    expect(panel).not.toBeNull();
    const dialog = screen.getByRole('dialog', { name: 'Opções do aplicativo' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    fireEvent.click(panel as HTMLElement);
    expect(optionsView?.classList.contains('options-overlay--open')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Fechar opções' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(optionsView?.classList.contains('options-overlay--open')).toBe(
      false,
    );
    expect(document.activeElement).toBe(optionsToggle);

    // Reabre e fecha clicando no backdrop fora do painel 60x80.
    fireEvent.click(optionsToggle);
    expect(optionsView?.classList.contains('options-overlay--open')).toBe(true);
    const backdrop = optionsView?.querySelector('.options-backdrop');
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop as HTMLElement);
    await act(async () => {
      await Promise.resolve();
    });
    expect(optionsView?.classList.contains('options-overlay--open')).toBe(
      false,
    );
    expect(document.activeElement).toBe(optionsToggle);
  });

  it('troca entre as 7 abas via Ctrl+1..7 e ignora Ctrl+1 quando foco esta em input', async () => {
    setBridge(createBridge());
    render(<App />);
    await screen.findByText('node:sqlite (WAL)');

    const expectedTabs = [
      { key: '1', name: 'Fluxograma' },
      { key: '2', name: 'Arquivos e Diffs' },
      { key: '3', name: 'Memória' },
      { key: '4', name: 'Skills' },
      { key: '5', name: 'Histórico' },
      { key: '6', name: 'Consumo' },
      { key: '7', name: 'Integração e Eventos' },
    ] as const;

    // Percorre Ctrl+2..Ctrl+7 e volta para Ctrl+1
    for (const tab of expectedTabs.slice(1)) {
      fireEvent.keyDown(window, { key: tab.key, ctrlKey: true });
      expect(
        screen
          .getByRole('tab', { name: tab.name })
          .getAttribute('aria-selected'),
      ).toBe('true');
    }

    fireEvent.keyDown(window, { key: '1', ctrlKey: true });
    expect(
      screen
        .getByRole('tab', { name: 'Fluxograma' })
        .getAttribute('aria-selected'),
    ).toBe('true');

    // Vai para a aba 7 e foca um <input>; Ctrl+1 não deve trocar de aba
    fireEvent.keyDown(window, { key: '7', ctrlKey: true });
    expect(
      screen
        .getByRole('tab', { name: 'Integração e Eventos' })
        .getAttribute('aria-selected'),
    ).toBe('true');

    fireEvent.click(
      screen.getByRole('button', { name: 'Informar caminho manual' }),
    );
    const input = screen.getByLabelText('Caminho do diretório do projeto');
    input.focus();
    fireEvent.keyDown(input, { key: '1', ctrlKey: true, bubbles: true });

    expect(
      screen
        .getByRole('tab', { name: 'Integração e Eventos' })
        .getAttribute('aria-selected'),
    ).toBe('true');
    expect(
      screen
        .getByRole('tab', { name: 'Fluxograma' })
        .getAttribute('aria-selected'),
    ).toBe('false');
  });

  it('navega pelas abas seguindo o padrao APG (ArrowRight/Left com wrap, Home/End, tabIndex e aria-controls/tabpanel)', async () => {
    setBridge(createBridge());
    render(<App />);
    await screen.findByText('node:sqlite (WAL)');

    const tabs = [
      { id: 'graph', name: 'Fluxograma' },
      { id: 'files', name: 'Arquivos e Diffs' },
      { id: 'memory', name: 'Memória' },
      { id: 'skills', name: 'Skills' },
      { id: 'history', name: 'Histórico' },
      { id: 'usage', name: 'Consumo' },
      { id: 'integration', name: 'Integração e Eventos' },
    ] as const;

    const getTab = (name: string) => screen.getByRole('tab', { name });

    const assertActiveTab = (activeId: string, activeName: string) => {
      for (const tab of tabs) {
        const el = getTab(tab.name);
        const isActive = tab.id === activeId;
        expect(el.getAttribute('aria-selected')).toBe(String(isActive));
        expect(el.tabIndex).toBe(isActive ? 0 : -1);
        expect(el.getAttribute('aria-controls')).toBe(`stage-panel-${tab.id}`);
      }
      const panel = screen.getByRole('tabpanel');
      expect(panel.id).toBe(`stage-panel-${activeId}`);
      expect(panel.getAttribute('aria-labelledby')).toBe(
        `stage-tab-${activeId}`,
      );
      expect(document.activeElement).toBe(getTab(activeName));
    };

    // Estado inicial na primeira aba (Fluxograma)
    const firstTab = getTab('Fluxograma');
    firstTab.focus();
    assertActiveTab('graph', 'Fluxograma');

    // ArrowRight avança para Arquivos e Diffs
    fireEvent.keyDown(firstTab, { key: 'ArrowRight' });
    assertActiveTab('files', 'Arquivos e Diffs');

    // End vai para a última aba (Integração e Eventos)
    fireEvent.keyDown(getTab('Arquivos e Diffs'), { key: 'End' });
    assertActiveTab('integration', 'Integração e Eventos');

    // ArrowRight na última aba faz wrap para a primeira (Fluxograma)
    fireEvent.keyDown(getTab('Integração e Eventos'), { key: 'ArrowRight' });
    assertActiveTab('graph', 'Fluxograma');

    // ArrowLeft na primeira aba faz wrap para a última (Integração e Eventos)
    fireEvent.keyDown(getTab('Fluxograma'), { key: 'ArrowLeft' });
    assertActiveTab('integration', 'Integração e Eventos');

    // ArrowLeft recua para Consumo
    fireEvent.keyDown(getTab('Integração e Eventos'), { key: 'ArrowLeft' });
    assertActiveTab('usage', 'Consumo');

    // Home volta para a primeira aba (Fluxograma)
    fireEvent.keyDown(getTab('Consumo'), { key: 'Home' });
    assertActiveTab('graph', 'Fluxograma');
  });

  it('prioriza Escape em OptionsView sem fechar GraphInspectorPanel e fecha inspetor no segundo Escape', async () => {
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
              id: 'sess-1',
              projectId: 'proj-1',
              harness: 'antigravity',
              title: 'Sessão Ativa',
              status: 'running',
              observedLate: false,
              firstEventAt: '2026-12-18T10:00:00.000Z',
              lastEventAt: '2026-12-18T10:05:00.000Z',
              eventCount: 1,
              createdAt: '2026-12-18T10:00:00.000Z',
              updatedAt: '2026-12-18T10:05:00.000Z',
            },
          ],
        }),
        getSessionGraph: vi.fn().mockResolvedValue({
          ok: true,
          data: {
            projectId: 'proj-1',
            session: {
              id: 'sess-1',
              projectId: 'proj-1',
              harness: 'antigravity',
              title: 'Sessão Ativa',
              status: 'running',
              observedLate: false,
              firstEventAt: '2026-12-18T10:00:00.000Z',
              lastEventAt: '2026-12-18T10:05:00.000Z',
              eventCount: 1,
              createdAt: '2026-12-18T10:00:00.000Z',
              updatedAt: '2026-12-18T10:05:00.000Z',
            },
            state: 'active',
            incompleteDataReasons: [],
            isTruncated: false,
            actors: [
              {
                id: 'sess-1',
                kind: 'agent',
                label: 'Agente principal',
                status: 'running',
                fidelity: 'native',
                isActive: true,
                observedLate: false,
                firstSeenAt: '2026-12-18T10:00:00.000Z',
                lastSeenAt: '2026-12-18T10:05:00.000Z',
                messageSentCount: 0,
                messageReceivedCount: 0,
                toolInvocationCount: 0,
                failedToolCount: 0,
                touchedFileCount: 0,
              },
            ],
            tools: [],
            edges: [],
            messages: [],
            fileChanges: [],
            timeline: [],
          },
        }),
      }),
    );

    render(<App />);
    expect(await screen.findByTestId('graph-active-canvas')).toBeTruthy();

    // 1. Abre GraphInspectorPanel primeiro.
    fireEvent.click(
      screen.getByRole('button', { name: 'Agente Agente principal' }),
    );
    expect(
      screen.getByRole('complementary', {
        name: 'Inspetor de Agente principal',
      }),
    ).toBeTruthy();

    // 2. Abre OptionsView por cima.
    fireEvent.click(screen.getByRole('button', { name: 'Opções' }));
    const optionsView = document.getElementById('workspace-options-view');
    expect(optionsView?.classList.contains('options-overlay--open')).toBe(true);

    // 3. Primeiro Escape fecha APENAS OptionsView; o inspetor permanece montado.
    fireEvent.keyDown(window, { key: 'Escape' });
    await act(async () => {
      await Promise.resolve();
    });
    expect(optionsView?.classList.contains('options-overlay--open')).toBe(
      false,
    );
    expect(
      screen.getByRole('complementary', {
        name: 'Inspetor de Agente principal',
      }),
    ).toBeTruthy();

    // 4. Segundo Escape fecha o GraphInspectorPanel.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(
      screen.queryByRole('complementary', {
        name: 'Inspetor de Agente principal',
      }),
    ).toBeNull();
  });

  it('abre Opcoes direto em Diagnosticos com foco na categoria alvo e estado vazio honesto sem projeto', async () => {
    setBridge(createBridge());
    render(<App />);
    await screen.findByText('node:sqlite (WAL)');

    fireEvent.click(screen.getByRole('button', { name: 'Diagnósticos' }));
    const optionsView = document.getElementById('workspace-options-view');
    expect(optionsView?.classList.contains('options-overlay--open')).toBe(true);

    const diagnosticsBtn = screen.getByRole('button', {
      name: 'Diagnósticos e Atalhos',
    });
    expect(diagnosticsBtn.getAttribute('aria-current')).toBe('true');
    expect(document.activeElement).toBe(diagnosticsBtn);

    const diagnosticsDetails = optionsView?.querySelector(
      'details.drawer-diagnostics',
    ) as HTMLDetailsElement | null;
    expect(diagnosticsDetails?.open).toBe(true);

    expect(
      screen.getByText(
        'Selecione ou registre um projeto na barra lateral para configurar o perfil de detalhamento da captura.',
      ),
    ).toBeTruthy();
  });

  it('rola apenas .options-content sem scrollIntoView (sem area preta) e acompanha scroll nas categorias', async () => {
    setBridge(createBridge());
    render(<App />);
    await screen.findByText('node:sqlite (WAL)');

    fireEvent.click(screen.getByRole('button', { name: 'Opções' }));
    const optionsView = document.getElementById('workspace-options-view');
    const content = optionsView?.querySelector(
      '.options-content',
    ) as HTMLElement | null;
    const captureSection = document.getElementById('options-section-capture');
    const aiSection = document.getElementById('options-section-ai');
    const diagSection = document.getElementById('options-section-diagnostics');
    if (!content || !captureSection || !aiSection || !diagSection) {
      throw new Error('Estrutura de Opções incompleta');
    }

    const scrollToSpy = vi.fn();
    Object.defineProperty(content, 'scrollTo', {
      configurable: true,
      value: scrollToSpy,
    });
    Object.defineProperty(content, 'scrollHeight', {
      configurable: true,
      value: 1400,
    });
    Object.defineProperty(content, 'clientHeight', {
      configurable: true,
      value: 500,
    });
    Object.defineProperty(content, 'scrollTop', {
      configurable: true,
      writable: true,
      value: 0,
    });
    Object.defineProperty(content, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({
        top: 100,
        left: 0,
        right: 800,
        bottom: 600,
        width: 800,
        height: 500,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      }),
    });

    const sectionScrollIntoViewSpy = vi.fn();
    const sectionTops: Record<string, number> = {
      'options-section-capture': 100,
      'options-section-general': 400,
      'options-section-usage': 560,
      'options-section-ai': 700,
      'options-section-credentials': 1020,
      'options-section-diagnostics': 1350,
    };
    for (const [id, baseTop] of Object.entries(sectionTops)) {
      const el = document.getElementById(id);
      if (!el) {
        throw new Error(`Secao ausente: ${id}`);
      }
      el.scrollIntoView = sectionScrollIntoViewSpy;
      Object.defineProperty(el, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({
          top: baseTop - content.scrollTop,
          left: 0,
          right: 800,
          bottom: baseTop + 260 - content.scrollTop,
          width: 800,
          height: 260,
          x: 0,
          y: baseTop - content.scrollTop,
          toJSON: () => ({}),
        }),
      });
    }

    const aiNavBtn = screen.getByRole('button', { name: 'Provedor de IA' });
    const diagNavBtn = screen.getByRole('button', {
      name: 'Diagnósticos e Atalhos',
    });

    // 1. Clicar em categoria usa container.scrollTo (sem scrollIntoView em ancestrais).
    fireEvent.click(aiNavBtn);
    expect(sectionScrollIntoViewSpy).not.toHaveBeenCalled();
    expect(scrollToSpy).toHaveBeenCalledWith(
      expect.objectContaining({ top: 584 }),
    );
    expect(aiNavBtn.getAttribute('aria-current')).toBe('true');

    // 2. Clicar na ultima categoria faz clamp em maxScrollTop = 900 (nunca expoe area preta abaixo).
    fireEvent.click(diagNavBtn);
    expect(sectionScrollIntoViewSpy).not.toHaveBeenCalled();
    expect(scrollToSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ top: 900 }),
    );

    // 3. Scroll manual ate o fim atualiza categoria ativa para Diagnosticos e Atalhos.
    vi.useFakeTimers();
    try {
      vi.advanceTimersByTime(500);
      content.scrollTop = 900;
      fireEvent.scroll(content);
      expect(diagNavBtn.getAttribute('aria-current')).toBe('true');

      // 4. Scroll manual de volta ao topo volta para Captura e Detalhamento.
      content.scrollTop = 0;
      fireEvent.scroll(content);
      expect(
        screen
          .getByRole('button', { name: 'Captura e Detalhamento' })
          .getAttribute('aria-current'),
      ).toBe('true');
    } finally {
      vi.useRealTimers();
    }
  });

  it('normaliza escala CSS scale(0.08) e aguarda expansao de <details> ao abrir direto em Diagnosticos', async () => {
    setBridge(createBridge());

    render(<App />);
    await screen.findByText('node:sqlite (WAL)');

    const content = document.querySelector<HTMLElement>('.options-content');
    const diagnosticsDetails = document.querySelector<HTMLDetailsElement>(
      '.drawer-diagnostics',
    );
    if (!content || !diagnosticsDetails) {
      throw new Error('Estrutura de Opções/Diagnósticos ausente.');
    }

    const scrollToSpy = vi.fn();
    Object.defineProperty(content, 'scrollTo', {
      configurable: true,
      value: scrollToSpy,
    });
    Object.defineProperty(content, 'clientHeight', {
      configurable: true,
      value: 500,
    });
    Object.defineProperty(content, 'scrollHeight', {
      configurable: true,
      get: () => (diagnosticsDetails.open ? 1520 : 1200),
    });
    Object.defineProperty(content, 'scrollTop', {
      configurable: true,
      writable: true,
      value: 0,
    });

    const scale = 0.08;
    const containerBaseTop = 100;
    Object.defineProperty(content, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({
        top: containerBaseTop,
        left: 0,
        right: 800 * scale,
        bottom: containerBaseTop + 500 * scale,
        width: 800 * scale,
        height: 500 * scale,
        x: 0,
        y: containerBaseTop,
        toJSON: () => ({}),
      }),
    });

    const sectionScrollIntoViewSpy = vi.fn();
    const sectionOffsets: Record<string, number> = {
      'options-section-capture': 0,
      'options-section-general': 280,
      'options-section-ai': 580,
      'options-section-credentials': 880,
      'options-section-diagnostics': 1180,
    };
    for (const [id, offset] of Object.entries(sectionOffsets)) {
      const el = document.getElementById(id);
      if (!el) {
        throw new Error(`Secao ausente: ${id}`);
      }
      el.scrollIntoView = sectionScrollIntoViewSpy;
      Object.defineProperty(el, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({
          top: containerBaseTop + (offset - content.scrollTop) * scale,
          left: 0,
          right: 800 * scale,
          bottom: containerBaseTop + (offset + 260 - content.scrollTop) * scale,
          width: 800 * scale,
          height: 260 * scale,
          x: 0,
          y: containerBaseTop + (offset - content.scrollTop) * scale,
          toJSON: () => ({}),
        }),
      });
    }

    const rafCallbacks: FrameRequestCallback[] = [];
    const origRaf = globalThis.requestAnimationFrame;
    const origCancelRaf = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = (cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    };
    globalThis.cancelAnimationFrame = vi.fn();

    try {
      const diagTrigger = screen.getByRole('button', { name: 'Diagnósticos' });
      fireEvent.click(diagTrigger);

      // No frame 0, o <details> ainda pode nao estar expandido; após rAF e commit React:
      expect(diagnosticsDetails.open).toBe(true);
      await act(async () => {
        const pending = rafCallbacks.splice(0, rafCallbacks.length);
        for (const cb of pending) {
          cb(performance.now());
        }
      });

      expect(sectionScrollIntoViewSpy).not.toHaveBeenCalled();
      expect(scrollToSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({ top: 1020 }),
      );
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancelRaf;
    }
  });

  it('permite redimensionar as barras laterais esquerda e direita por arraste, teclado e duplo clique com persistencia', async () => {
    window.localStorage.removeItem('agent-control:rail-width');
    window.localStorage.removeItem('agent-control:inspector-width');
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 1440,
    });

    setBridge(
      createBridge({
        listProjects: vi.fn().mockResolvedValue({
          ok: true,
          data: [
            {
              id: 'proj-1',
              name: 'DemoRepo',
              rootPath: '/workspace/demo',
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
              id: 'sess-1',
              projectId: 'proj-1',
              harness: 'antigravity',
              status: 'completed',
              observedLate: false,
              firstEventAt: '2026-12-18T10:00:00.000Z',
              lastEventAt: '2026-12-18T10:01:00.000Z',
              eventCount: 2,
              createdAt: '2026-12-18T10:00:00.000Z',
              updatedAt: '2026-12-18T10:01:00.000Z',
            },
          ],
        }),
        getSessionGraph: vi.fn().mockResolvedValue({
          ok: true,
          data: {
            projectId: 'proj-1',
            session: {
              id: 'sess-1',
              projectId: 'proj-1',
              harness: 'antigravity',
              status: 'completed',
              observedLate: false,
              firstEventAt: '2026-12-18T10:00:00.000Z',
              lastEventAt: '2026-12-18T10:01:00.000Z',
              eventCount: 2,
              createdAt: '2026-12-18T10:00:00.000Z',
              updatedAt: '2026-12-18T10:01:00.000Z',
            },
            state: 'completed',
            incompleteDataReasons: [],
            isTruncated: false,
            actors: [
              {
                id: 'sess-1',
                kind: 'agent',
                label: 'Agente principal',
                status: 'completed',
                fidelity: 'native',
                isActive: false,
                observedLate: false,
                firstSeenAt: '2026-12-18T10:00:00.000Z',
                lastSeenAt: '2026-12-18T10:01:00.000Z',
                messageSentCount: 0,
                messageReceivedCount: 0,
                toolInvocationCount: 1,
                failedToolCount: 0,
                touchedFileCount: 0,
              },
            ],
            tools: [
              {
                id: 'tool:sess-1:read_file',
                agentId: 'sess-1',
                toolName: 'read_file',
                invocationCount: 1,
                runningCount: 0,
                succeededCount: 1,
                failedCount: 0,
                latestStatus: 'succeeded',
                lastInvokedAt: '2026-12-18T10:00:10.000Z',
                fidelity: 'native',
                invocations: [],
              },
            ],
            edges: [],
            messages: [],
            fileChanges: [],
            timeline: [],
          },
        }),
      }),
    );

    render(<App />);
    expect(await screen.findByTestId('graph-active-canvas')).toBeTruthy();

    // Redimensiona barra esquerda via arraste e valida CSS var + localStorage.
    const leftHandle = screen.getByRole('separator', {
      name: 'Redimensionar barra lateral esquerda',
    });
    fireEvent.pointerDown(leftHandle, {
      button: 0,
      pointerId: 1,
      clientX: 248,
    });
    fireEvent.pointerMove(leftHandle, { pointerId: 1, clientX: 308 });
    fireEvent.pointerUp(leftHandle, { pointerId: 1, clientX: 308 });
    expect(leftHandle.getAttribute('aria-valuenow')).toBe('308');
    expect(window.localStorage.getItem('agent-control:rail-width')).toBe('308');

    // Duplo clique restaura largura padrão (248).
    fireEvent.doubleClick(leftHandle);
    expect(leftHandle.getAttribute('aria-valuenow')).toBe('248');

    // Abre barra direita clicando no agente (só ferramentas -> sem abas, lista direta).
    fireEvent.click(
      screen.getByRole('button', { name: 'Agente Agente principal' }),
    );
    const toolsOnlyInspector = screen.getByRole('complementary', {
      name: 'Inspetor de Agente principal',
    });
    expect(
      within(toolsOnlyInspector).queryByRole('tablist', {
        name: 'Seções do inspetor',
      }),
    ).toBeNull();
    expect(within(toolsOnlyInspector).getByText('read_file')).toBeTruthy();

    const rightHandle = screen.getByRole('separator', {
      name: 'Redimensionar barra lateral direita',
    });
    // Arrastar divisor direito para esquerda (-80px) aumenta a largura da barra direita.
    fireEvent.pointerDown(rightHandle, {
      button: 0,
      pointerId: 2,
      clientX: 1120,
    });
    fireEvent.pointerMove(rightHandle, { pointerId: 2, clientX: 1040 });
    fireEvent.pointerUp(rightHandle, { pointerId: 2, clientX: 1040 });
    expect(rightHandle.getAttribute('aria-valuenow')).toBe('400');
    expect(window.localStorage.getItem('agent-control:inspector-width')).toBe(
      '400',
    );

    // Teclado ArrowLeft aumenta (+16px) e Home aplica mínimo (240px).
    fireEvent.keyDown(rightHandle, { key: 'ArrowLeft' });
    expect(rightHandle.getAttribute('aria-valuenow')).toBe('416');
    fireEvent.keyDown(rightHandle, { key: 'Home' });
    expect(rightHandle.getAttribute('aria-valuenow')).toBe('240');

    // Viewport médio (1024px) com ambas as barras abertas preserva >= 320px para o palco.
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 1024,
    });
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    fireEvent.keyDown(leftHandle, { key: 'End' });
    fireEvent.keyDown(rightHandle, { key: 'End' });
    const leftFinal = Number(leftHandle.getAttribute('aria-valuenow'));
    const rightFinal = Number(rightHandle.getAttribute('aria-valuenow'));
    expect(leftFinal + rightFinal).toBeLessThanOrEqual(1024 - 320);

    // Desmontar divisor durante arraste ativo (Ctrl+B) restaura body.style e limpa isResizing.
    fireEvent.pointerDown(leftHandle, {
      button: 0,
      pointerId: 9,
      clientX: leftFinal,
    });
    // Segundo pointerdown concorrente deve ser ignorado sem corromper prevCursor.
    fireEvent.pointerDown(leftHandle, {
      button: 0,
      pointerId: 10,
      clientX: leftFinal,
    });
    expect(document.body.style.cursor).toBe('col-resize');

    fireEvent.keyDown(window, { key: 'b', ctrlKey: true });
    expect(document.body.style.cursor).toBe('');
    expect(document.body.style.userSelect).toBe('');

    // Reabrir barra esquerda confirma que isResizing foi zerado (sem classe --resizing presa).
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true });
    const rail = document.getElementById('workspace-left-rail');
    expect(rail?.classList.contains('projects-rail--resizing')).toBe(false);
  });

  it('M-24: preserva subagente inspecionado pelo Historico mesmo apos refresh do live-sync', async () => {
    const parentSession = {
      id: 'sess-parent',
      projectId: 'proj-1',
      harness: 'antigravity' as const,
      title: 'Sessão principal',
      status: 'completed' as const,
      observedLate: false,
      firstEventAt: '2026-12-19T10:00:00.000Z',
      lastEventAt: '2026-12-19T10:01:00.000Z',
      eventCount: 2,
      createdAt: '2026-12-19T10:00:00.000Z',
      updatedAt: '2026-12-19T10:01:00.000Z',
    };
    const subSession = {
      ...parentSession,
      id: 'sub-hidden',
      title: 'Subagente oculto',
    };
    const getSessionGraphMock = vi
      .fn()
      .mockImplementation(async ({ sessionId }) => ({
        ok: true,
        data: {
          projectId: 'proj-1',
          session: sessionId === 'sub-hidden' ? subSession : parentSession,
          state: 'completed',
          incompleteDataReasons: [],
          isTruncated: false,
          actors: [
            {
              id: sessionId,
              kind: 'agent',
              label: sessionId === 'sub-hidden' ? 'Subagente oculto' : 'Main',
              status: 'completed',
              fidelity: 'native',
              isActive: false,
              observedLate: false,
              firstSeenAt: '2026-12-19T10:00:00.000Z',
              lastSeenAt: '2026-12-19T10:01:00.000Z',
              messageSentCount: 0,
              messageReceivedCount: 0,
              toolInvocationCount: 0,
              failedToolCount: 0,
              touchedFileCount: 0,
            },
          ],
          tools: [],
          edges: [],
          messages: [],
          fileChanges: [],
          timeline: [],
        },
      }));

    setBridge(
      createBridge({
        listProjects: vi.fn().mockResolvedValue({
          ok: true,
          data: [
            {
              id: 'proj-1',
              name: 'DemoRepo',
              rootPath: '/workspace/demo',
              memoryLocation: 'project',
              createdAt: '2026-12-19T00:00:00.000Z',
              updatedAt: '2026-12-19T00:00:00.000Z',
            },
          ],
        }),
        listSessions: vi.fn().mockResolvedValue({
          ok: true,
          data: [parentSession],
        }),
        getSessionGraph: getSessionGraphMock,
        getHistoryOverview: vi.fn().mockResolvedValue({
          ok: true,
          data: {
            projectId: 'proj-1',
            projectName: 'DemoRepo',
            generatedAt: '2026-12-19T10:02:00.000Z',
            filter: { projectId: 'proj-1' },
            totalSessionsInProject: 2,
            matchingSessionCount: 1,
            completedSessions: 1,
            failedSessions: 0,
            runningSessions: 0,
            unknownSessions: 0,
            terminalFailureRate: 0,
            observedLateSessions: 0,
            analyzedEventCount: 2,
            unassignedEventCount: 0,
            unassignedFileChangeCount: 0,
            isTruncated: false,
            avgDurationMs: 60_000,
            medianDurationMs: 60_000,
            maxDurationMs: 60_000,
            totalToolInvocations: 0,
            totalToolFailures: 0,
            totalAgentFailures: 0,
            totalDiagnostics: 0,
            knownToolNames: [],
            tools: [],
            failures: [],
            sessions: [
              {
                session: subSession,
                durationMs: 60_000,
                durationKind: 'native',
                agentCount: 1,
                subagentCount: 0,
                delegationCount: 0,
                messageCount: 0,
                toolInvocationCount: 0,
                toolSucceededCount: 0,
                toolFailedCount: 0,
                toolRunningCount: 0,
                agentFailureCount: 0,
                sessionFailureCount: 0,
                diagnosticCount: 0,
                totalFailureSignals: 0,
                fileChangeCount: 0,
                distinctFilesTouched: [],
                inferredEventCount: 0,
                toolsUsed: [],
              },
            ],
            files: [],
            harnessBreakdown: [],
            fidelityBreakdown: [],
            dailyActivity: [],
            dataGaps: [],
          },
        }),
      }),
    );

    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: 'Histórico' }));
    const inspectBtn = await screen.findByRole('button', {
      name: 'Ver grafo',
    });
    fireEvent.click(inspectBtn);

    await waitFor(() => {
      expect(getSessionGraphMock).toHaveBeenCalledWith({
        projectId: 'proj-1',
        sessionId: 'sub-hidden',
      });
    });

    // Atualiza projetos/sessoes (como o live-sync faz) -> deve manter sub-hidden fixado.
    getSessionGraphMock.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }));
    await waitFor(() => {
      expect(getSessionGraphMock).toHaveBeenCalledWith({
        projectId: 'proj-1',
        sessionId: 'sub-hidden',
      });
    });
  });

  it('alterna tema Escuro/Claro nas Opções e persiste em localStorage e IPC', async () => {
    window.localStorage.removeItem('agent-control.ui.theme');
    delete document.documentElement.dataset.theme;
    const setThemeMock = vi.fn().mockImplementation(async ({ theme }) => ({
      ok: true,
      data: { theme },
    }));
    setBridge(createBridge({ setTheme: setThemeMock }));

    render(<App />);
    expect(document.documentElement.dataset.theme).toBe('dark');

    fireEvent.click(screen.getByRole('button', { name: 'Opções' }));
    const lightRadio = screen.getByRole('radio', { name: /Claro/i });
    const darkRadio = screen.getByRole('radio', { name: /Escuro/i });
    expect((darkRadio as HTMLInputElement).checked).toBe(true);

    fireEvent.click(lightRadio);
    await waitFor(() => {
      expect(setThemeMock).toHaveBeenCalledWith({ theme: 'light' });
    });
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(window.localStorage.getItem('agent-control.ui.theme')).toBe('light');

    fireEvent.click(darkRadio);
    await waitFor(() => {
      expect(setThemeMock).toHaveBeenCalledWith({ theme: 'dark' });
    });
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem('agent-control.ui.theme')).toBe('dark');
  });

  it('hidrata tema inicial via getTheme() sem sobrescrever escolha manual anterior', async () => {
    window.localStorage.removeItem('agent-control.ui.theme');
    delete document.documentElement.dataset.theme;
    setBridge(
      createBridge({
        getTheme: vi
          .fn()
          .mockResolvedValue({ ok: true, data: { theme: 'light' } }),
      }),
    );

    const first = render(<App />);
    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('light');
    });
    expect(window.localStorage.getItem('agent-control.ui.theme')).toBe('light');
    first.unmount();

    // Se o usuario alterar antes da resposta assincrona de getTheme(), preserva escolha manual.
    window.localStorage.removeItem('agent-control.ui.theme');
    delete document.documentElement.dataset.theme;
    let resolveTheme: ((val: unknown) => void) | null = null;
    const pendingGetTheme = new Promise((resolve) => {
      resolveTheme = resolve;
    });
    setBridge(
      createBridge({
        getTheme: vi.fn().mockReturnValue(pendingGetTheme),
      }),
    );

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Opções' }));
    fireEvent.click(screen.getByRole('radio', { name: /Claro/i }));
    expect(document.documentElement.dataset.theme).toBe('light');

    await act(async () => {
      resolveTheme?.({ ok: true, data: { theme: 'dark' } });
      await pendingGetTheme;
    });
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(window.localStorage.getItem('agent-control.ui.theme')).toBe('light');
  });
});

describe('Polimento de navegação', () => {
  const projectRecord = (id: string, name: string) => ({
    id,
    name,
    rootPath: `/repos/${id}`,
    memoryLocation: 'project' as const,
    createdAt: '2026-12-18T00:00:00.000Z',
    updatedAt: '2026-12-18T00:00:00.000Z',
  });

  it('cada aba aponta para um painel existente e só o clique anima a troca', async () => {
    setBridge(createBridge());
    render(<App />);
    await screen.findByText('Nenhum projeto ainda');

    const stageTabs = screen.getByRole('tablist', {
      name: 'Visões do projeto',
    });
    for (const tab of within(stageTabs).getAllByRole('tab')) {
      const panelId = tab.getAttribute('aria-controls') ?? '';
      expect(document.getElementById(panelId)).not.toBeNull();
    }

    fireEvent.click(screen.getByRole('tab', { name: 'Memória' }), {
      detail: 1,
    });
    expect(stageTabs.classList.contains('stage-tabs--animated')).toBe(true);

    fireEvent.keyDown(screen.getByRole('tab', { name: 'Memória' }), {
      key: 'ArrowRight',
    });
    expect(stageTabs.classList.contains('stage-tabs--animated')).toBe(false);
  });

  it('sem projetos, o estado vazio oferece adicionar o primeiro', async () => {
    const pickDirectory = vi
      .fn()
      .mockResolvedValue({ ok: true, data: { canceled: true } });
    setBridge(createBridge({ pickDirectory }));
    render(<App />);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Adicionar projeto' }),
    );
    expect(pickDirectory).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Abrir integração' })).toBe(
      null,
    );
  });

  it('mantém arquivo e pastas da aba Arquivos ao sair e voltar, relendo os dados', async () => {
    const file = (relativePath: string) => ({
      kind: 'file' as const,
      name: relativePath.split('/').pop() ?? relativePath,
      relativePath,
    });
    const listProjectFiles = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        projectId: 'proj-1',
        rootPath: '/repos/proj-1',
        entries: [
          {
            kind: 'directory',
            name: 'src',
            relativePath: 'src',
            children: [file('src/main.ts')],
          },
          file('LEIAME.md'),
        ],
        totalFiles: 2,
        totalDirectories: 1,
        truncated: false,
      },
    });
    setBridge(
      createBridge({
        listProjects: vi.fn().mockResolvedValue({
          ok: true,
          data: [projectRecord('proj-1', 'Loja')],
        }),
        listProjectFiles,
      }),
    );
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Loja' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Arquivos e Diffs' }));
    fireEvent.click(await screen.findByRole('button', { name: 'LEIAME.md' }));
    fireEvent.click(screen.getByRole('button', { name: /src/ }));
    const readsBefore = listProjectFiles.mock.calls.length;

    fireEvent.click(screen.getByRole('tab', { name: 'Histórico' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Arquivos e Diffs' }));

    expect(screen.getByRole('heading', { name: 'LEIAME.md' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /src/ }).getAttribute('aria-expanded'),
    ).toBe('false');
    await waitFor(() =>
      expect(listProjectFiles.mock.calls.length).toBe(readsBefore + 1),
    );
  });

  it('troca de projeto mostra carregamento, e não o estado vazio, até as sessões chegarem', async () => {
    let resolveSecond: (value: unknown) => void = () => undefined;
    const second = new Promise((resolve) => {
      resolveSecond = resolve;
    });
    setBridge(
      createBridge({
        listProjects: vi.fn().mockResolvedValue({
          ok: true,
          data: [
            projectRecord('proj-1', 'Loja'),
            projectRecord('proj-2', 'API'),
          ],
        }),
        listSessions: vi
          .fn()
          .mockImplementation(({ projectId }) =>
            projectId === 'proj-2'
              ? second
              : Promise.resolve({ ok: true, data: [] }),
          ),
      }),
    );
    render(<App />);
    expect(await screen.findByText('Sem agentes ativos')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'API' }));
    expect(screen.queryByText('Sem agentes ativos')).toBeNull();
    expect(screen.getByText('Carregando…')).toBeTruthy();

    await act(async () => resolveSecond({ ok: true, data: [] }));
    expect(screen.getByText('Sem agentes ativos')).toBeTruthy();
  });

  it('abre a integração já configurada no projeto e respeita a escolha manual', async () => {
    const base = createBridge();
    setBridge(
      createBridge({
        listProjects: vi.fn().mockResolvedValue({
          ok: true,
          data: [projectRecord('proj-1', 'Loja')],
        }),
        getIntegrationStatus: vi
          .fn()
          .mockImplementation(async (harness, input) => {
            const result = await base.getIntegrationStatus(harness, input);
            return result.ok && harness === 'codex'
              ? {
                  ...result,
                  data: {
                    ...result.data,
                    integration: {
                      projectId: 'proj-1',
                      harness: 'codex',
                      enabled: true,
                      detailProfile: 'essential',
                      enableDiagnosticRule: false,
                      authorizedAt: '2026-12-18T02:00:00.000Z',
                      updatedAt: '2026-12-18T02:00:00.000Z',
                    },
                  },
                }
              : result;
          }),
      }),
    );
    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: 'Integração e Eventos' }));
    expect(await screen.findByText('Integração · Codex')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Claude Code' }));
    expect(await screen.findByText('Integração · Claude Code')).toBeTruthy();
  });

  it('falha ao listar projetos não vira "Nenhum projeto ainda"', async () => {
    setBridge(
      createBridge({
        listProjects: vi.fn().mockResolvedValue({
          ok: false,
          error: { code: 'INTERNAL', message: 'Banco indisponível' },
        }),
      }),
    );
    render(<App />);
    expect(await screen.findByText('Banco indisponível')).toBeTruthy();
    expect(screen.queryByText('Nenhum projeto ainda')).toBeNull();
    expect(screen.queryByText('Carregando…')).toBeNull();
  });

  it('voltar ao projeto anterior antes de o outro carregar não pisca o estado vazio', async () => {
    const pending = new Promise(() => undefined);
    const listSessions = vi.fn().mockResolvedValue({ ok: true, data: [] });
    setBridge(
      createBridge({
        listProjects: vi.fn().mockResolvedValue({
          ok: true,
          data: [
            projectRecord('proj-1', 'Loja'),
            projectRecord('proj-2', 'API'),
          ],
        }),
        listSessions,
      }),
    );
    render(<App />);
    await screen.findByText('Sem agentes ativos');
    listSessions.mockReturnValue(pending);
    fireEvent.click(screen.getByRole('button', { name: 'API' }));
    fireEvent.click(screen.getByRole('button', { name: 'Loja' }));
    expect(screen.queryByText('Sem agentes ativos')).toBeNull();
  });

  it('diff interrompido ao sair da aba não aparece sob o nome de outro arquivo', async () => {
    const diffOf = (relativePath: string, content: string) => ({
      ok: true as const,
      data: {
        relativePath,
        status: 'available' as const,
        baseLabel: 'HEAD',
        targetLabel: 'Working Tree',
        addedLines: 1,
        removedLines: 0,
        hunks: [
          {
            header: '@@ -0,0 +1 @@',
            lines: [{ kind: 'add' as const, newLineNumber: 1, content }],
          },
        ],
      },
    });
    const getProjectFileDiff = vi
      .fn()
      .mockResolvedValueOnce(diffOf('a.md', 'conteúdo de A'))
      .mockReturnValue(new Promise(() => undefined));
    const props = {
      project: projectRecord('proj-1', 'Loja'),
      fileChanges: [],
    };
    setBridge(createBridge({ getProjectFileDiff }));
    const view = render(
      <ProjectFilesPanel {...props} initialSelectedPath="a.md" />,
    );
    expect(await screen.findByText('conteúdo de A')).toBeTruthy();

    view.rerender(<ProjectFilesPanel {...props} initialSelectedPath="b.md" />);
    view.rerender(<ProjectFilesPanel {...props} active={false} />);
    view.rerender(<ProjectFilesPanel {...props} active />);

    expect(screen.getByRole('heading', { name: 'b.md' })).toBeTruthy();
    expect(screen.queryByText('conteúdo de A')).toBeNull();
    expect(screen.getByText('Calculando diff…')).toBeTruthy();
  });

  it('realocação concluída após trocar de projeto não prende o carregamento', async () => {
    let finishRelocation: (value: unknown) => void = () => undefined;
    const listSessions = vi.fn().mockResolvedValue({ ok: true, data: [] });
    const first = projectRecord('proj-1', 'Loja');
    setBridge(
      createBridge({
        listProjects: vi.fn().mockResolvedValue({
          ok: true,
          data: [first, projectRecord('proj-2', 'API')],
        }),
        listSessions,
        pickDirectory: vi.fn().mockResolvedValue({
          ok: true,
          data: { canceled: false, directoryPath: '/repos/nova' },
        }),
        relocateProject: vi.fn().mockReturnValue(
          new Promise((resolve) => {
            finishRelocation = resolve;
          }),
        ),
      }),
    );
    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: 'Integração e Eventos' }));
    const [changeFolder] = await screen.findAllByRole('button', {
      name: 'Trocar pasta',
    });
    if (!changeFolder) {
      throw new Error('Botão de trocar pasta ausente');
    }
    fireEvent.click(changeFolder);
    await waitFor(() =>
      expect(window.agentControl?.relocateProject).toHaveBeenCalled(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'API' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Fluxograma' }));
    expect(await screen.findByText('Sem agentes ativos')).toBeTruthy();
    const callsBefore = listSessions.mock.calls.length;

    await act(async () =>
      finishRelocation({
        ok: true,
        data: { relocated: true, project: first },
      }),
    );
    expect(listSessions.mock.calls.length).toBe(callsBefore);
    expect(screen.getByText('Sem agentes ativos')).toBeTruthy();
  });
});
