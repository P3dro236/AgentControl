// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HistoryWorkspacePanel } from '../../src/modules/history/HistoryWorkspacePanel';
import type {
  AgentControlBridge,
  HistoryEventSearchResult,
  HistoryStorageInfo,
  ProjectAnalyticsOverview,
  ProjectRecord,
  SessionComparisonReport,
  SessionRecord,
} from '../../src/shared/ipc/contracts';

function setBridge(bridge: Partial<AgentControlBridge>): void {
  Object.defineProperty(window, 'agentControl', {
    configurable: true,
    writable: true,
    value: bridge,
  });
}

function createProjectFixture(): ProjectRecord {
  return {
    id: 'proj-1',
    name: 'AgentControl',
    rootPath: '/workspace/agent-control',
    memoryLocation: 'project',
    createdAt: '2026-12-18T00:00:00.000Z',
    updatedAt: '2026-12-18T12:00:00.000Z',
  };
}

function createSessionsFixture(): [SessionRecord, SessionRecord] {
  const s1: SessionRecord = {
    id: 'sess-a',
    projectId: 'proj-1',
    harness: 'antigravity',
    title: 'Execução Base',
    status: 'completed',
    startedAt: '2026-12-18T09:00:00.000Z',
    endedAt: '2026-12-18T09:00:10.000Z',
    observedLate: false,
    firstEventAt: '2026-12-18T09:00:00.000Z',
    lastEventAt: '2026-12-18T09:00:10.000Z',
    eventCount: 4,
    createdAt: '2026-12-18T09:00:00.000Z',
    updatedAt: '2026-12-18T09:00:10.000Z',
  };
  const s2: SessionRecord = {
    id: 'sess-b',
    projectId: 'proj-1',
    harness: 'antigravity',
    title: 'Execução Falha',
    status: 'failed',
    startedAt: '2026-12-18T10:00:00.000Z',
    endedAt: '2026-12-18T10:00:25.000Z',
    observedLate: false,
    firstEventAt: '2026-12-18T10:00:00.000Z',
    lastEventAt: '2026-12-18T10:00:25.000Z',
    eventCount: 6,
    createdAt: '2026-12-18T10:00:00.000Z',
    updatedAt: '2026-12-18T10:00:25.000Z',
  };
  return [s1, s2];
}

function createOverviewFixture(
  s1: SessionRecord,
  s2: SessionRecord,
): ProjectAnalyticsOverview {
  return {
    projectId: 'proj-1',
    projectName: 'AgentControl',
    generatedAt: '2026-12-18T12:00:00.000Z',
    filter: { projectId: 'proj-1' },
    totalSessionsInProject: 2,
    matchingSessionCount: 2,
    completedSessions: 1,
    failedSessions: 1,
    runningSessions: 0,
    unknownSessions: 0,
    terminalFailureRate: 0.5,
    observedLateSessions: 0,
    analyzedEventCount: 10,
    unassignedEventCount: 0,
    unassignedFileChangeCount: 0,
    isTruncated: false,
    avgDurationMs: 17_500,
    medianDurationMs: 17_500,
    maxDurationMs: 25_000,
    totalToolInvocations: 4,
    totalToolFailures: 1,
    totalAgentFailures: 0,
    totalDiagnostics: 0,
    knownToolNames: ['run_command', 'read_file'],
    tools: [
      {
        toolName: 'run_command',
        invocations: 4,
        succeeded: 3,
        failed: 1,
        running: 0,
        failureRate: 0.25,
        measuredCount: 4,
        totalDurationMs: 8_000,
        avgDurationMs: 2_000,
        maxDurationMs: 4_000,
      },
    ],
    failures: [
      {
        eventId: 'ev-fail-1',
        sessionId: 'sess-b',
        sessionTitle: 'Execução Falha',
        occurredAt: '2026-12-18T10:00:20.000Z',
        category: 'tool',
        label: 'run_command',
        detail: 'exit code 1',
        fidelity: 'native',
      },
    ],
    sessions: [
      {
        session: s2,
        durationMs: 25_000,
        durationKind: 'native',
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
        durationKind: 'native',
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
        priority: 'alta',
        title: 'Reduzir falhas na ferramenta run_command',
        evidence: '1 falha em 4 invocações.',
        action: 'Validar pré-condições.',
      },
    ],
    markdownReport: '# Relatório de Histórico\n\n- Tudo ok.\n',
  };
}

function createStorageFixture(): HistoryStorageInfo {
  return {
    dbFileBytes: 20_480,
    walFileBytes: 4_096,
    shmFileBytes: 0,
    totalSqliteBytes: 24_576,
    retentionPolicy: 'indefinite',
    totalProjects: 1,
    totalEvents: 42,
    totalSessions: 5,
    projectId: 'proj-1',
    projectEvents: 10,
    projectSessions: 2,
  };
}

function createComparisonFixture(
  overview: ProjectAnalyticsOverview,
): SessionComparisonReport {
  const [candidate, base] = overview.sessions;
  if (!base || !candidate) {
    throw new Error('Expected at least two sessions in overview fixture');
  }
  return {
    projectId: 'proj-1',
    projectName: 'AgentControl',
    generatedAt: '2026-12-18T12:00:00.000Z',
    base,
    candidate,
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
    recommendations: overview.improvementRecommendations,
    markdownReport: '# Comparação\n',
  };
}

function createEventRecord(id: string, message: string) {
  return {
    rowSeq: 1,
    dedupKey: `dk-${id}`,
    event: {
      id,
      schemaVersion: 1 as const,
      source: { harness: 'antigravity' as const, adapterVersion: '1.0.0' },
      projectId: 'proj-1',
      sessionId: 'sess-b',
      occurredAt: '2026-12-18T10:00:20.000Z',
      receivedAt: '2026-12-18T10:00:20.000Z',
      type: 'tool.failed' as const,
      data: { toolName: 'run_command', message },
      fidelity: 'native' as const,
    },
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('HistoryWorkspacePanel', () => {
  it('renderiza KPI principal destacado e faixa de armazenamento local sem prefixo SQLite', async () => {
    const project = createProjectFixture();
    const [s1, s2] = createSessionsFixture();
    const overview = createOverviewFixture(s1, s2);
    const storageInfo = createStorageFixture();

    setBridge({
      getHistoryOverview: vi
        .fn()
        .mockResolvedValue({ ok: true, data: overview }),
      getHistoryStorageInfo: vi
        .fn()
        .mockResolvedValue({ ok: true, data: storageInfo }),
      compareHistorySessions: vi.fn(),
      searchHistoryEvents: vi.fn(),
      exportHistoryReport: vi.fn(),
      exportHistoryProjectJson: vi.fn(),
      deleteHistorySession: vi.fn(),
    });

    const { container } = render(
      <HistoryWorkspacePanel
        project={project}
        onInspectSessionInGraph={vi.fn()}
        onSessionDeleted={vi.fn()}
      />,
    );

    expect(
      await screen.findByText(/Armazenamento local:.*· Retenção indefinida/),
    ).toBeTruthy();
    expect(screen.getByText(/10 eventos · Retenção indefinida/)).toBeTruthy();
    expect(screen.queryByText(/SQLite:/i)).toBeNull();

    const primaryKpi = container.querySelector('.history-kpi-cell--primary');
    expect(primaryKpi).not.toBeNull();
    expect(primaryKpi?.textContent).toContain('Sessões no recorte');
    expect(primaryKpi?.textContent).toContain('2');
  });

  it('suporta navegação APG via teclado nas 4 subvisões com wrap e tabIndex rotativo', async () => {
    const project = createProjectFixture();
    const [s1, s2] = createSessionsFixture();
    const overview = createOverviewFixture(s1, s2);

    setBridge({
      getHistoryOverview: vi
        .fn()
        .mockResolvedValue({ ok: true, data: overview }),
      getHistoryStorageInfo: vi
        .fn()
        .mockResolvedValue({ ok: true, data: createStorageFixture() }),
      compareHistorySessions: vi.fn().mockResolvedValue({
        ok: true,
        data: createComparisonFixture(overview),
      }),
      searchHistoryEvents: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          totalMatching: 0,
          limit: 50,
          offset: 0,
          hasMore: false,
          events: [],
        },
      }),
      exportHistoryReport: vi.fn(),
      exportHistoryProjectJson: vi.fn(),
      deleteHistorySession: vi.fn(),
    });

    render(
      <HistoryWorkspacePanel
        project={project}
        onInspectSessionInGraph={vi.fn()}
        onSessionDeleted={vi.fn()}
      />,
    );

    await screen.findByText(/Armazenamento local:/);

    const overviewTab = screen.getByRole('tab', { name: 'Visão geral' });
    const compareTab = screen.getByRole('tab', { name: 'Comparar execuções' });
    const eventsTab = screen.getByRole('tab', { name: 'Pesquisa de eventos' });
    const reportTab = screen.getByRole('tab', { name: 'Relatório e plano' });

    expect(overviewTab.getAttribute('aria-selected')).toBe('true');
    expect(overviewTab.getAttribute('tabindex')).toBe('0');
    expect(compareTab.getAttribute('tabindex')).toBe('-1');
    expect(eventsTab.getAttribute('tabindex')).toBe('-1');
    expect(reportTab.getAttribute('tabindex')).toBe('-1');

    // ArrowRight: Visão geral -> Comparar execuções
    fireEvent.keyDown(overviewTab, { key: 'ArrowRight' });
    expect(compareTab.getAttribute('aria-selected')).toBe('true');
    expect(compareTab.getAttribute('tabindex')).toBe('0');
    expect(overviewTab.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(compareTab);

    // End: -> Relatório e plano
    fireEvent.keyDown(compareTab, { key: 'End' });
    expect(reportTab.getAttribute('aria-selected')).toBe('true');
    expect(reportTab.getAttribute('tabindex')).toBe('0');
    expect(document.activeElement).toBe(reportTab);

    // ArrowRight com wrap: Relatório e plano -> Visão geral
    fireEvent.keyDown(reportTab, { key: 'ArrowRight' });
    expect(overviewTab.getAttribute('aria-selected')).toBe('true');
    expect(overviewTab.getAttribute('tabindex')).toBe('0');
    expect(document.activeElement).toBe(overviewTab);

    // ArrowLeft com wrap: Visão geral -> Relatório e plano
    fireEvent.keyDown(overviewTab, { key: 'ArrowLeft' });
    expect(reportTab.getAttribute('aria-selected')).toBe('true');
    expect(reportTab.getAttribute('tabindex')).toBe('0');
    expect(document.activeElement).toBe(reportTab);

    // ArrowLeft: Relatório e plano -> Pesquisa de eventos
    fireEvent.keyDown(reportTab, { key: 'ArrowLeft' });
    expect(eventsTab.getAttribute('aria-selected')).toBe('true');
    expect(eventsTab.getAttribute('tabindex')).toBe('0');
    expect(document.activeElement).toBe(eventsTab);

    // Home: Pesquisa de eventos -> Visão geral
    fireEvent.keyDown(eventsTab, { key: 'Home' });
    expect(overviewTab.getAttribute('aria-selected')).toBe('true');
    expect(overviewTab.getAttribute('tabindex')).toBe('0');
    expect(document.activeElement).toBe(overviewTab);
  });

  it('aplica filtros, pagina pesquisa de eventos, confirma exclusão inline e exporta backup .json', async () => {
    const project = createProjectFixture();
    const [s1, s2] = createSessionsFixture();
    const overview = createOverviewFixture(s1, s2);
    const onSessionDeleted = vi.fn();

    const getHistoryOverviewMock = vi
      .fn()
      .mockResolvedValue({ ok: true, data: overview });
    const searchEventsMock = vi.fn().mockImplementation(
      async (params: {
        offset?: number;
      }): Promise<{
        ok: true;
        data: HistoryEventSearchResult;
      }> => {
        const offset = params.offset ?? 0;
        if (offset === 0) {
          return {
            ok: true,
            data: {
              totalMatching: 75,
              limit: 50,
              offset: 0,
              hasMore: true,
              events: [createEventRecord('ev-page-1', 'falha página 1')],
            },
          };
        }
        return {
          ok: true,
          data: {
            totalMatching: 75,
            limit: 50,
            offset: 50,
            hasMore: false,
            events: [createEventRecord('ev-page-2', 'falha página 2')],
          },
        };
      },
    );
    const deleteSessionMock = vi.fn().mockResolvedValue({
      ok: true,
      data: { removed: true, deletedEvents: 6 },
    });
    const exportJsonMock = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        canceled: false,
        exportedPath: '/tmp/backup-proj-1.json',
        sessionCount: 2,
        eventCount: 10,
      },
    });

    setBridge({
      getHistoryOverview: getHistoryOverviewMock,
      getHistoryStorageInfo: vi
        .fn()
        .mockResolvedValue({ ok: true, data: createStorageFixture() }),
      compareHistorySessions: vi.fn(),
      searchHistoryEvents: searchEventsMock,
      exportHistoryReport: vi.fn(),
      exportHistoryProjectJson: exportJsonMock,
      deleteHistorySession: deleteSessionMock,
    });

    render(
      <HistoryWorkspacePanel
        project={project}
        onInspectSessionInGraph={vi.fn()}
        onSessionDeleted={onSessionDeleted}
      />,
    );

    await screen.findByText(/Armazenamento local:/);

    // 1) Filtros da visão geral
    fireEvent.change(
      screen.getByLabelText(
        'Pesquisar sessões, ferramentas, atores ou arquivos',
      ),
      { target: { value: 'run_command' } },
    );
    fireEvent.change(screen.getByLabelText('Filtrar por status da sessão'), {
      target: { value: 'failed' },
    });
    fireEvent.click(screen.getByLabelText('Somente falhas'));
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar filtros' }));

    await waitFor(() => {
      expect(getHistoryOverviewMock).toHaveBeenCalledWith({
        projectId: 'proj-1',
        query: 'run_command',
        status: 'failed',
        onlyFailures: true,
      });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Limpar' }));
    await waitFor(() => {
      expect(getHistoryOverviewMock).toHaveBeenLastCalledWith({
        projectId: 'proj-1',
      });
    });

    // 2) Exportação de backup .json
    fireEvent.click(
      screen.getByRole('button', { name: 'Exportar backup (.json)' }),
    );
    expect(
      await screen.findByText('Backup JSON exportado (2 sessões, 10 eventos).'),
    ).toBeTruthy();
    expect(exportJsonMock).toHaveBeenCalledWith({ projectId: 'proj-1' });

    // 3) Confirmação inline de exclusão de sessão (cancelar e confirmar)
    const deleteButtons = screen.getAllByRole('button', { name: 'Excluir' });
    fireEvent.click(deleteButtons[0] as HTMLElement);
    expect(
      screen.getByRole('button', { name: 'Confirmar exclusão' }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(
      screen.queryByRole('button', { name: 'Confirmar exclusão' }),
    ).toBeNull();

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Excluir' })[0] as HTMLElement,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar exclusão' }));
    expect(
      await screen.findByText('Sessão excluída (6 evento(s) removidos).'),
    ).toBeTruthy();
    expect(deleteSessionMock).toHaveBeenCalledWith({
      projectId: 'proj-1',
      sessionId: 'sess-b',
      confirmed: true,
    });
    expect(onSessionDeleted).toHaveBeenCalledWith('sess-b');

    // 4) Pesquisa paginada de eventos
    fireEvent.click(screen.getByRole('tab', { name: 'Pesquisa de eventos' }));
    expect(
      await screen.findByText(
        /Exibindo 1 de 75 eventos \(a partir do item 1\)/,
      ),
    ).toBeTruthy();
    expect(screen.getByText(/falha página 1/)).toBeTruthy();

    const prevBtn = screen.getByRole('button', {
      name: 'Anterior',
    }) as HTMLButtonElement;
    const nextBtn = screen.getByRole('button', {
      name: 'Próxima página',
    }) as HTMLButtonElement;
    expect(prevBtn.disabled).toBe(true);
    expect(nextBtn.disabled).toBe(false);

    fireEvent.click(nextBtn);
    expect(
      await screen.findByText(
        /Exibindo 1 de 75 eventos \(a partir do item 51\)/,
      ),
    ).toBeTruthy();
    expect(screen.getByText(/falha página 2/)).toBeTruthy();
    expect(prevBtn.disabled).toBe(false);
    expect(nextBtn.disabled).toBe(true);

    fireEvent.click(prevBtn);
    expect(
      await screen.findByText(
        /Exibindo 1 de 75 eventos \(a partir do item 1\)/,
      ),
    ).toBeTruthy();
    expect(searchEventsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        projectId: 'proj-1',
        limit: 50,
        offset: 0,
      }),
    );
  });

  it('exibe barra de filtros gerais apenas em Visão geral evitando filtros duplicados nas subvisões e preserva estado ao retornar', async () => {
    const project = createProjectFixture();
    const [s1, s2] = createSessionsFixture();
    const overview = createOverviewFixture(s1, s2);

    setBridge({
      getHistoryOverview: vi
        .fn()
        .mockResolvedValue({ ok: true, data: overview }),
      getHistoryStorageInfo: vi
        .fn()
        .mockResolvedValue({ ok: true, data: createStorageFixture() }),
      compareHistorySessions: vi.fn().mockResolvedValue({
        ok: true,
        data: createComparisonFixture(overview),
      }),
      searchHistoryEvents: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          totalMatching: 0,
          limit: 50,
          offset: 0,
          hasMore: false,
          events: [],
        },
      }),
      exportHistoryReport: vi.fn(),
      exportHistoryProjectJson: vi.fn(),
      deleteHistorySession: vi.fn(),
    });

    render(
      <HistoryWorkspacePanel
        project={project}
        onInspectSessionInGraph={vi.fn()}
        onSessionDeleted={vi.fn()}
      />,
    );

    await screen.findByText(/Armazenamento local:/);
    const overviewSearch = screen.getByLabelText(
      'Pesquisar sessões, ferramentas, atores ou arquivos',
    ) as HTMLInputElement;
    fireEvent.change(overviewSearch, { target: { value: 'filtro-salvo' } });

    // Em Pesquisa de eventos, apenas 1 barra de filtros existe (a específica de eventos).
    fireEvent.click(screen.getByRole('tab', { name: 'Pesquisa de eventos' }));
    expect(
      screen.queryByLabelText(
        'Pesquisar sessões, ferramentas, atores ou arquivos',
      ),
    ).toBeNull();
    expect(document.querySelectorAll('.history-filter-bar').length).toBe(1);

    // Em Comparar execuções e Relatório e plano, nenhuma barra de filtros geral polui a tela.
    fireEvent.click(screen.getByRole('tab', { name: 'Comparar execuções' }));
    expect(document.querySelectorAll('.history-filter-bar').length).toBe(0);

    fireEvent.click(screen.getByRole('tab', { name: 'Relatório e plano' }));
    expect(document.querySelectorAll('.history-filter-bar').length).toBe(0);

    // Ao voltar para Visão geral, a barra retorna com o valor digitado preservado.
    fireEvent.click(screen.getByRole('tab', { name: 'Visão geral' }));
    expect(
      (
        screen.getByLabelText(
          'Pesquisar sessões, ferramentas, atores ou arquivos',
        ) as HTMLInputElement
      ).value,
    ).toBe('filtro-salvo');
  });

  it('isola rascunhos não aplicados na exportação/pesquisa e exibe chip Filtro ativo + Limpar filtro nas subvisões quando há recorte aplicado', async () => {
    const project = createProjectFixture();
    const [s1, s2] = createSessionsFixture();
    const unfilteredOverview = createOverviewFixture(s1, s2);
    const filteredOverview: ProjectAnalyticsOverview = {
      ...unfilteredOverview,
      filter: {
        projectId: 'proj-1',
        query: 'falha',
        fromDate: '2026-12-18',
      },
      matchingSessionCount: 1,
      sessions: [
        unfilteredOverview
          .sessions[0] as (typeof unfilteredOverview.sessions)[number],
      ],
    };

    const getHistoryOverviewMock = vi
      .fn()
      .mockImplementation(async (filter: { query?: string }) => ({
        ok: true,
        data: filter.query ? filteredOverview : unfilteredOverview,
      }));
    const searchEventsMock = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        totalMatching: 0,
        limit: 50,
        offset: 0,
        hasMore: false,
        events: [],
      },
    });
    const exportReportMock = vi.fn().mockResolvedValue({
      ok: true,
      data: { canceled: true },
    });

    setBridge({
      getHistoryOverview: getHistoryOverviewMock,
      getHistoryStorageInfo: vi
        .fn()
        .mockResolvedValue({ ok: true, data: createStorageFixture() }),
      compareHistorySessions: vi.fn().mockResolvedValue({
        ok: true,
        data: createComparisonFixture(unfilteredOverview),
      }),
      searchHistoryEvents: searchEventsMock,
      exportHistoryReport: exportReportMock,
      exportHistoryProjectJson: vi.fn(),
      deleteHistorySession: vi.fn(),
    });

    render(
      <HistoryWorkspacePanel
        project={project}
        onInspectSessionInGraph={vi.fn()}
        onSessionDeleted={vi.fn()}
      />,
    );

    await screen.findByText(/Armazenamento local:/);

    // 1. Digitar rascunho SEM clicar em Aplicar filtros não marca Filtro ativo nem contamina exportação/pesquisa.
    fireEvent.change(
      screen.getByLabelText(
        'Pesquisar sessões, ferramentas, atores ou arquivos',
      ),
      { target: { value: 'rascunho-nao-aplicado' } },
    );
    fireEvent.change(screen.getByLabelText('Data inicial'), {
      target: { value: '2026-12-01' },
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Relatório e plano' }));
    expect(screen.queryByText('Filtro ativo')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Exportar relatório (.md)' }),
    );
    await waitFor(() => {
      expect(exportReportMock).toHaveBeenCalledWith({
        projectId: 'proj-1',
        mode: 'overview',
        filter: {},
      });
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Pesquisa de eventos' }));
    await waitFor(() => {
      expect(searchEventsMock).toHaveBeenCalledTimes(1);
    });
    expect(searchEventsMock.mock.calls[0]?.[0]).not.toHaveProperty('fromDate');

    // 2. Ao aplicar filtro em Visão geral e navegar para Relatório e plano, exibe Filtro ativo + Limpar filtro.
    fireEvent.click(screen.getByRole('tab', { name: 'Visão geral' }));
    fireEvent.change(
      screen.getByLabelText(
        'Pesquisar sessões, ferramentas, atores ou arquivos',
      ),
      { target: { value: 'falha' } },
    );
    fireEvent.change(screen.getByLabelText('Data inicial'), {
      target: { value: '2026-12-18' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar filtros' }));
    await waitFor(() => {
      expect(getHistoryOverviewMock).toHaveBeenLastCalledWith({
        projectId: 'proj-1',
        query: 'falha',
        fromDate: '2026-12-18',
      });
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Relatório e plano' }));
    expect(screen.getByText('Filtro ativo')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtro' }));
    await waitFor(() => {
      expect(getHistoryOverviewMock).toHaveBeenLastCalledWith({
        projectId: 'proj-1',
      });
    });
    expect(screen.queryByText('Filtro ativo')).toBeNull();
  });
});
