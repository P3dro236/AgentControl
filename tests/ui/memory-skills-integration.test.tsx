// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_AI_PROVIDERS,
  createDefaultAiConfig,
} from '../../src/core/domain/ai';
import { AntigravityPanel } from '../../src/modules/monitoring/AntigravityPanel';
import {
  MonitoringStage,
  type WorkspaceTab,
} from '../../src/modules/monitoring/MonitoringStage';
import { SkillsWorkspacePanel } from '../../src/modules/skills/SkillsWorkspacePanel';
import type {
  AgentControlBridge,
  ProjectRecord,
  SystemStatus,
} from '../../src/shared/ipc/contracts';

const PROJECT: ProjectRecord = {
  id: 'proj-1',
  name: 'AgentControl',
  rootPath: '/repos/agent-control',
  memoryLocation: 'project',
  createdAt: '2026-12-18T00:00:00.000Z',
  updatedAt: '2026-12-18T00:00:00.000Z',
};

const SYSTEM_STATUS: SystemStatus = {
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
};

function createBridge(
  overrides: Partial<AgentControlBridge> = {},
): AgentControlBridge {
  return {
    getSystemStatus: vi
      .fn()
      .mockResolvedValue({ ok: true, data: SYSTEM_STATUS }),
    listProjects: vi.fn().mockResolvedValue({ ok: true, data: [PROJECT] }),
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
        integration: {
          projectId: 'proj-1',
          harness: 'antigravity',
          enabled: true,
          detailProfile: 'detailed',
          enableDiagnosticRule: false,
          authorizedAt: '2026-12-18T02:00:00.000Z',
          updatedAt: '2026-12-18T02:00:00.000Z',
        },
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
    previewAntigravityConfiguration: vi.fn(),
    configureAntigravity: vi.fn(),
    syncAntigravity: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        sessionsDiscovered: 2,
        eventsAccepted: 7,
        duplicatesSkipped: 1,
        diagnosticsEmitted: 0,
        sourcesRead: 1,
      },
    }),
    uninstallAntigravity: vi.fn(),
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
    setGraphLayout: vi.fn().mockResolvedValue({
      ok: true,
      data: { layout: 'hierarchy' },
    }),
    listProjectFiles: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        projectId: 'proj-1',
        rootPath: PROJECT.rootPath,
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
        directoriesExist: true,
        onboardingCompleted: true,
        requiredPresent: 2,
        requiredTotal: 2,
        slots: [
          {
            relativePath: 'README.md',
            absolutePath: '/repos/agent-control/.agent-control/README.md',
            kind: 'required',
            status: 'present',
            purpose: 'Visão geral da memória.',
            sizeBytes: 42,
            updatedAt: '2026-12-18T01:00:00.000Z',
          },
          {
            relativePath: 'AGENTS.md',
            absolutePath: '/repos/agent-control/.agent-control/AGENTS.md',
            kind: 'required',
            status: 'present',
            purpose: 'Instruções de agentes.',
            sizeBytes: 30,
            updatedAt: '2026-12-18T01:00:00.000Z',
          },
        ],
        files: [
          {
            relativePath: 'README.md',
            absolutePath: '/repos/agent-control/.agent-control/README.md',
            category: 'root',
            sizeBytes: 42,
            updatedAt: '2026-12-18T01:00:00.000Z',
          },
          {
            relativePath: 'AGENTS.md',
            absolutePath: '/repos/agent-control/.agent-control/AGENTS.md',
            category: 'root',
            sizeBytes: 30,
            updatedAt: '2026-12-18T01:00:00.000Z',
          },
        ],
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
        content: '# Memória Inicial\n\nConteúdo original.',
        sizeBytes: 42,
        updatedAt: '2026-12-18T01:00:00.000Z',
      },
    }),
    writeContextFile: vi.fn(),
    initContextStructure: vi.fn(),
    setContextLocation: vi.fn(),
    validateContextConsistency: vi.fn(),
    listSkills: vi.fn().mockImplementation(async (req) => ({
      ok: true,
      data: {
        scope: req.scope,
        projectId: req.scope === 'project' ? 'proj-1' : null,
        rootPath:
          req.scope === 'global'
            ? '/home/user/.agents/skills'
            : '/repos/agent-control/.agents/skills',
        skills: [
          {
            relativePath: 'workflow/deploy/SKILL.md',
            absolutePath:
              req.scope === 'global'
                ? '/home/user/.agents/skills/workflow/deploy/SKILL.md'
                : '/repos/agent-control/.agents/skills/workflow/deploy/SKILL.md',
            scope: req.scope,
            categoryFolder: 'workflow',
            categoryLabel: 'Workflow',
            slug: 'deploy',
            displayName:
              req.scope === 'global' ? 'Deploy Global' : 'Deploy Projeto',
            description: 'Fluxo de deploy',
            hasExtraFiles: false,
            sizeBytes: 120,
            updatedAt: '2026-12-18T01:00:00.000Z',
          },
        ],
        conflicts:
          req.scope === 'project'
            ? [
                {
                  id: 'conflict-1',
                  kind: 'shadow-global',
                  slug: 'deploy',
                  message:
                    'A skill "deploy" do projeto sobrescreve a skill global equivalente.',
                },
              ]
            : [],
      },
    })),
    readSkill: vi.fn(),
    createSkill: vi.fn().mockImplementation(async (req) => ({
      ok: true,
      data: {
        scope: req.scope,
        projectId: req.scope === 'project' ? 'proj-1' : null,
        relativePath: `${req.categoryFolder}/${req.slug}/SKILL.md`,
        absolutePath: `/repos/agent-control/.agents/skills/${req.categoryFolder}/${req.slug}/SKILL.md`,
        slug: req.slug,
        displayName: req.name,
        description: req.description ?? '',
        categoryLabel: 'Workflow',
        categoryFolder: req.categoryFolder,
        sizeBytes: 50,
        updatedAt: '2026-12-18T03:00:00.000Z',
        hasExtraFiles: false,
        content: '# Nova\n',
      },
    })),
    writeSkill: vi.fn().mockImplementation(async (req) => ({
      ok: true,
      data: {
        scope: req.scope,
        projectId: req.scope === 'project' ? 'proj-1' : null,
        relativePath: req.relativePath,
        absolutePath: `/repos/agent-control/.agents/skills/${req.relativePath}`,
        slug: 'revisao-pr',
        displayName: 'Revisão PR',
        description: 'Checklist de revisão.',
        categoryLabel: 'Workflow',
        categoryFolder: 'workflow',
        sizeBytes: req.content.length,
        updatedAt: '2026-12-18T03:00:00.000Z',
        hasExtraFiles: false,
        content: req.content,
      },
    })),
    duplicateSkill: vi.fn(),
    deleteSkill: vi.fn(),
    transferSkill: vi.fn(),
    importSkill: vi.fn(),
    exportSkill: vi.fn(),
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
    runSkillsTerminal: vi.fn(),
    writeSkillsTerminalStdin: vi.fn(),
    cancelSkillsTerminal: vi.fn(),
    onSkillsTerminalEvent: vi.fn().mockReturnValue(() => undefined),
    getCredentialsStatus: vi.fn().mockResolvedValue({
      ok: true,
      data: { available: true, backend: 'dpapi', keysCount: 0 },
    }),
    listCredentials: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    setCredential: vi.fn(),
    deleteCredential: vi.fn(),
    getAiConfig: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        config: {
          ...createDefaultAiConfig(),
          credentialKey: 'gemini-key',
        },
        providers: BUILTIN_AI_PROVIDERS,
        discoveredModels: {},
      },
    }),
    setAiConfig: vi.fn(),
    listAiModels: vi.fn(),
    generateSkillQuestions: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        requestId: 'req-q-1',
        providerId: 'google-gemini',
        model: 'gemini-4-hydrogen',
        questions: [
          {
            id: 'q1',
            prompt: 'Qual objetivo principal da skill?',
            kind: 'text',
            required: true,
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
        title: 'Revisão PR',
        slug: 'revisao-pr',
        categoryLabel: 'Workflow',
        categoryFolder: 'workflow',
        isCustomCategory: false,
        summary: 'Checklist de revisão.',
        markdown: '---\nname: Revisão PR\n---\n# Revisão PR\n\nChecklist.',
      },
    }),
    editMarkdownWithAi: vi.fn(),
    cancelAiRequest: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { canceled: true } }),
    getHistoryOverview: vi.fn(),
    compareHistorySessions: vi.fn(),
    searchHistoryEvents: vi.fn(),
    getHistoryStorageInfo: vi.fn(),
    exportHistoryReport: vi.fn(),
    exportHistoryProjectJson: vi.fn(),
    deleteHistorySession: vi.fn(),
    ...overrides,
  };
}

function setBridge(bridge: AgentControlBridge) {
  Object.defineProperty(window, 'agentControl', {
    value: bridge,
    writable: true,
    configurable: true,
  });
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function StageHarness({ initialTab }: { readonly initialTab: WorkspaceTab }) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialTab);
  return (
    <MonitoringStage
      railOpen={true}
      liveSyncState="manual"
      liveSyncPaused={false}
      selectedProject={PROJECT}
      events={[]}
      graph={null}
      graphLoading={false}
      graphLayout="hierarchy"
      activeTab={activeTab}
      focusedDiffPath={null}
      onToggleRail={vi.fn()}
      onLiveSyncClick={vi.fn()}
      onChangeTab={setActiveTab}
      onChangeGraphLayout={vi.fn()}
      onOpenFileDiff={vi.fn()}
      onRefreshEvents={vi.fn()}
      onClearSession={vi.fn()}
    />
  );
}

describe('Fase C — Memória, Skills & Integração', () => {
  it('MemoryWorkspacePanel: carrega status, edita em Raw/Visual, preserva rascunho ao trocar aba no MonitoringStage e fecha menu ⋯ com Escape restaurando foco', async () => {
    const bridge = createBridge();
    setBridge(bridge);

    render(<StageHarness initialTab="memory" />);

    expect(
      await screen.findByText('/repos/agent-control/.agent-control'),
    ).toBeTruthy();
    expect(screen.getByText('2/2 arquivos mínimos')).toBeTruthy();
    expect(screen.getByText('Concluído')).toBeTruthy();

    fireEvent.click(await screen.findByRole('button', { name: /README\.md/ }));
    expect(await screen.findByText('Conteúdo original.')).toBeTruthy();

    // Abre menu ⋯ e testa Escape + restauração de foco.
    const menuTrigger = screen.getByRole('button', {
      name: 'Mais opções do editor',
    });
    menuTrigger.focus();
    fireEvent.click(menuTrigger);
    expect(screen.getByRole('menu')).toBeTruthy();
    expect(menuTrigger.getAttribute('aria-expanded')).toBe('true');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(menuTrigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(menuTrigger);

    // Alterna para modo Raw via menu ⋯ e edita rascunho.
    fireEvent.click(menuTrigger);
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Alternar para modo Raw' }),
    );
    const textarea = screen.getByLabelText(
      'Editor Markdown Raw de README.md',
    ) as HTMLTextAreaElement;
    fireEvent.change(textarea, {
      target: { value: '# Rascunho não salvo\n\nEditado em Raw.' },
    });
    expect(textarea.value).toContain('Rascunho não salvo');

    // Troca de aba para Integração e Eventos e volta para Memória: rascunho e modo Raw preservados.
    fireEvent.click(screen.getByRole('tab', { name: 'Integração e Eventos' }));
    expect(await screen.findByText('Ativa · Detalhado')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Memória' }));
    const preservedTextarea = screen.getByLabelText(
      'Editor Markdown Raw de README.md',
    ) as HTMLTextAreaElement;
    expect(preservedTextarea.value).toBe(
      '# Rascunho não salvo\n\nEditado em Raw.',
    );

    // Alterna de volta para modo Visual e verifica conteúdo renderizado.
    fireEvent.click(
      screen.getByRole('button', { name: 'Mais opções do editor' }),
    );
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Alternar para modo Visual' }),
    );
    expect(screen.getByText('Editado em Raw.')).toBeTruthy();
  });

  it('SkillsWorkspacePanel + SkillsTerminalPanel + AiCreateSkillPanel: alterna Global/Projeto, exibe conflitos, abre/fecha terminal e avança etapas com aria-current="step"', async () => {
    const bridge = createBridge();
    setBridge(bridge);

    render(<SkillsWorkspacePanel project={PROJECT} />);

    // Inicia em Projeto com conflito exibido.
    expect(await screen.findByText('Deploy Projeto')).toBeTruthy();
    expect(screen.getByText('Conflitos detectados (1)')).toBeTruthy();
    expect(
      screen.getByText(/sobrescreve a skill global equivalente/),
    ).toBeTruthy();

    // Alterna para Global e volta para Projeto.
    const globalBtn = screen.getByRole('button', { name: 'Global' });
    fireEvent.click(globalBtn);
    await waitFor(() => {
      expect(globalBtn.getAttribute('aria-pressed')).toBe('true');
    });
    expect(await screen.findByText('Deploy Global')).toBeTruthy();
    expect(screen.queryByText('Conflitos detectados (1)')).toBeNull();

    const projectBtn = screen.getByRole('button', { name: 'Projeto' });
    fireEvent.click(projectBtn);
    expect(await screen.findByText('Deploy Projeto')).toBeTruthy();

    // Abre e fecha terminal integrado.
    fireEvent.click(screen.getByRole('button', { name: /Terminal/ }));
    expect(
      await screen.findByRole('heading', { name: 'Terminal de Skills' }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar' }));
    expect(
      screen.queryByRole('heading', { name: 'Terminal de Skills' }),
    ).toBeNull();

    // Assistente AiCreateSkillPanel com aria-current="step" nas etapas.
    fireEvent.click(screen.getByRole('button', { name: /Criar com IA/ }));
    expect(
      await screen.findByRole('region', {
        name: 'Assistente de criação de skill com IA',
      }),
    ).toBeTruthy();

    const step1 = screen.getByText('1. Descrição e escopo');
    const step2 = screen.getByText('2. Questionário adaptativo');
    const step3 = screen.getByText('3. Revisão e gravação');
    expect(step1.getAttribute('aria-current')).toBe('step');
    expect(step2.getAttribute('aria-current')).toBeNull();
    expect(step3.getAttribute('aria-current')).toBeNull();

    fireEvent.change(screen.getByLabelText('Descrição livre da skill'), {
      target: { value: 'Criar checklist de revisão de PR.' },
    });
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Gerar questionário (3–10 perguntas)',
      }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Confirmar e enviar' }),
    );

    await waitFor(() => {
      expect(step2.getAttribute('aria-current')).toBe('step');
    });
    expect(step1.getAttribute('aria-current')).toBeNull();

    fireEvent.change(
      await screen.findByLabelText(/Qual objetivo principal da skill\?/),
      { target: { value: 'Padronizar revisões' } },
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Revisar escopo e gerar Markdown' }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Confirmar e enviar' }),
    );

    await waitFor(() => {
      expect(step3.getAttribute('aria-current')).toBe('step');
    });
    expect(step2.getAttribute('aria-current')).toBeNull();

    fireEvent.click(
      screen.getByRole('button', { name: 'Confirmar e gravar skill' }),
    );
    await waitFor(() => {
      expect(bridge.writeSkill).toHaveBeenCalledTimes(1);
    });
  });

  it('AntigravityPanel: exibe status conectado com nota de sincronização ao vivo e aciona Sincronizar agora', async () => {
    const bridge = createBridge();
    setBridge(bridge);
    const onSynced = vi.fn();

    render(<AntigravityPanel project={PROJECT} onSynced={onSynced} />);

    expect(await screen.findByText('Ativa · Detalhado')).toBeTruthy();
    expect(
      screen.getByText(
        'Sincronização automática ao vivo ativa enquanto o projeto estiver selecionado.',
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Sincronizar agora' }));

    expect(
      await screen.findByText(
        /Sincronização concluída: 7 eventos aceitos, 1 duplicados, 2 sessões descobertas/,
      ),
    ).toBeTruthy();
    expect(bridge.syncAntigravity).toHaveBeenCalledWith({
      projectId: 'proj-1',
    });
    expect(onSynced).toHaveBeenCalledTimes(1);
  });
});
