import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  EVENT_CATEGORY_FILTERS,
  type EventCategoryFilter,
  formatDurationKindLabel,
  formatDurationMs,
  UNASSIGNED_SESSION_FILTER,
} from '../../core/domain/history-analytics';
import {
  SESSION_STATUSES,
  type SessionStatus,
} from '../../core/domain/session';
import {
  EVENT_FIDELITIES,
  type EventFidelity,
  HARNESS_SOURCES,
  type HarnessSourceId,
} from '../../core/events/canonical-event';
import { HistoryIcon } from '../../shared/components/Icons';
import { MarkdownRenderer } from '../../shared/components/MarkdownRenderer';
import type {
  HistoryEventSearchResult,
  HistoryStorageInfo,
  PersistedEvent,
  ProjectAnalyticsOverview,
  ProjectRecord,
  SessionComparisonReport,
} from '../../shared/ipc/contracts';

type HistorySubView = 'overview' | 'compare' | 'events' | 'report';

interface HistoryWorkspacePanelProps {
  readonly project: ProjectRecord | null;
  readonly onInspectSessionInGraph: (sessionId: string) => void;
  readonly onSessionDeleted: (sessionId: string) => void;
}

const EVENT_PAGE_SIZE = 50;

const CATEGORY_LABELS: Readonly<Record<EventCategoryFilter, string>> = {
  all: 'Todas',
  session: 'Sessão',
  agent: 'Agente',
  tool: 'Ferramenta',
  file: 'Arquivo',
  phase: 'Fase',
  diagnostic: 'Diagnóstico',
};

const FAILURE_CATEGORY_LABELS = {
  session: 'Sessão',
  agent: 'Agente',
  tool: 'Ferramenta',
  diagnostic: 'Diagnóstico',
} as const;

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatPercent(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) {
    return '—';
  }
  return `${(ratio * 100).toFixed(1)}%`;
}

function formatSigned(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

function formatSignedDuration(value: number): string {
  if (value === 0) {
    return '0 ms';
  }
  return `${value > 0 ? '+' : '-'}${formatDurationMs(Math.abs(value))}`;
}

function formatShortIso(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return iso;
  }
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 19)}`;
}

function summarizeEvent(record: PersistedEvent): string {
  const { data } = record.event;
  if (typeof data.toolName === 'string') {
    const msg =
      typeof data.message === 'string' && data.message.trim().length > 0
        ? ` — ${data.message.trim()}`
        : '';
    return `${data.toolName}${msg}`;
  }
  if (typeof data.path === 'string') {
    return data.path;
  }
  if (typeof data.message === 'string' && data.message.trim().length > 0) {
    return data.message.trim();
  }
  if (typeof data.summary === 'string' && data.summary.trim().length > 0) {
    return data.summary.trim();
  }
  if (typeof data.code === 'string') {
    return data.code;
  }
  return '—';
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (!navigator.clipboard?.writeText) {
    return false;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function HistoryWorkspacePanel({
  project,
  onInspectSessionInGraph,
  onSessionDeleted,
}: HistoryWorkspacePanelProps) {
  const [subView, setSubView] = useState<HistorySubView>('overview');

  // Filtros da visão geral
  const [queryInput, setQueryInput] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | SessionStatus>('');
  const [harnessFilter, setHarnessFilter] = useState<'' | HarnessSourceId>('');
  const [toolFilter, setToolFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [onlyFailures, setOnlyFailures] = useState(false);

  // Dados carregados
  const [overview, setOverview] = useState<ProjectAnalyticsOverview | null>(
    null,
  );
  const [storageInfo, setStorageInfo] = useState<HistoryStorageInfo | null>(
    null,
  );
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Exclusão de sessão
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Comparação
  const [baseSessionId, setBaseSessionId] = useState('');
  const [candidateSessionId, setCandidateSessionId] = useState('');
  const [comparison, setComparison] = useState<SessionComparisonReport | null>(
    null,
  );
  const [loadingCompare, setLoadingCompare] = useState(false);

  // Pesquisa de eventos
  const [evSessionId, setEvSessionId] = useState('');
  const [evCategory, setEvCategory] = useState<EventCategoryFilter>('all');
  const [evFidelity, setEvFidelity] = useState<'' | EventFidelity>('');
  const [evOnlyFailures, setEvOnlyFailures] = useState(false);
  const [evQuery, setEvQuery] = useState('');
  const [evOffset, setEvOffset] = useState(0);
  const [eventsResult, setEventsResult] =
    useState<HistoryEventSearchResult | null>(null);
  const [loadingEvents, setLoadingEvents] = useState(false);

  // Relatório
  const [reportMode, setReportMode] = useState<'visual' | 'raw'>('visual');

  const mountedRef = useRef(true);
  const projectVersionRef = useRef(0);
  const overviewReqRef = useRef(0);
  const compareReqRef = useRef(0);
  const eventsReqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const currentFilterPayload = useCallback(
    (projectId: string) => ({
      projectId,
      ...(queryInput.trim() ? { query: queryInput.trim() } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(harnessFilter ? { harness: harnessFilter } : {}),
      ...(toolFilter ? { toolName: toolFilter } : {}),
      ...(onlyFailures ? { onlyFailures: true } : {}),
      ...(fromDate ? { fromDate } : {}),
      ...(toDate ? { toDate } : {}),
    }),
    [
      queryInput,
      statusFilter,
      harnessFilter,
      toolFilter,
      onlyFailures,
      fromDate,
      toDate,
    ],
  );

  const loadOverviewAndStorage = useCallback(
    async (
      targetProjectId: string,
      overrideFilter?: ReturnType<typeof currentFilterPayload>,
    ) => {
      const bridge = window.agentControl;
      if (!bridge) {
        return;
      }
      const version = projectVersionRef.current;
      const reqId = overviewReqRef.current + 1;
      overviewReqRef.current = reqId;
      setLoadingOverview(true);
      setErrorMessage(null);
      try {
        const [ovRes, stRes] = await Promise.all([
          bridge.getHistoryOverview(
            overrideFilter ?? currentFilterPayload(targetProjectId),
          ),
          bridge.getHistoryStorageInfo({ projectId: targetProjectId }),
        ]);
        if (
          !mountedRef.current ||
          projectVersionRef.current !== version ||
          overviewReqRef.current !== reqId
        ) {
          return;
        }
        if (ovRes.ok) {
          setOverview(ovRes.data);
          setBaseSessionId((prev) => {
            if (
              prev &&
              ovRes.data.sessions.some((s) => s.session.id === prev)
            ) {
              return prev;
            }
            return (
              ovRes.data.sessions[1]?.session.id ??
              ovRes.data.sessions[0]?.session.id ??
              ''
            );
          });
          setCandidateSessionId((prev) => {
            if (
              prev &&
              ovRes.data.sessions.some((s) => s.session.id === prev)
            ) {
              return prev;
            }
            return ovRes.data.sessions[0]?.session.id ?? '';
          });
        } else {
          setErrorMessage(ovRes.error.message);
        }
        if (stRes.ok) {
          setStorageInfo(stRes.data);
        }
      } catch {
        if (
          mountedRef.current &&
          projectVersionRef.current === version &&
          overviewReqRef.current === reqId
        ) {
          setErrorMessage('Erro inesperado ao carregar histórico analítico.');
        }
      } finally {
        if (
          mountedRef.current &&
          projectVersionRef.current === version &&
          overviewReqRef.current === reqId
        ) {
          setLoadingOverview(false);
        }
      }
    },
    [currentFilterPayload],
  );

  // Reset e recarga ao trocar de projeto.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset explícito apenas quando project?.id muda.
  useEffect(() => {
    projectVersionRef.current += 1;
    overviewReqRef.current += 1;
    compareReqRef.current += 1;
    eventsReqRef.current += 1;

    setOverview(null);
    setStorageInfo(null);
    setComparison(null);
    setEventsResult(null);
    setConfirmDeleteId(null);
    setErrorMessage(null);
    setFeedback(null);
    setQueryInput('');
    setStatusFilter('');
    setHarnessFilter('');
    setToolFilter('');
    setFromDate('');
    setToDate('');
    setOnlyFailures(false);
    setBaseSessionId('');
    setCandidateSessionId('');
    setEvSessionId('');
    setEvCategory('all');
    setEvFidelity('');
    setEvOnlyFailures(false);
    setEvQuery('');
    setEvOffset(0);

    if (project) {
      void loadOverviewAndStorage(project.id, { projectId: project.id });
    }
  }, [project?.id]);

  const loadComparison = useCallback(
    async (projectId: string, baseId: string, candId: string) => {
      const bridge = window.agentControl;
      if (!bridge || !baseId || !candId) {
        return;
      }
      const version = projectVersionRef.current;
      const reqId = compareReqRef.current + 1;
      compareReqRef.current = reqId;
      setLoadingCompare(true);
      setErrorMessage(null);
      try {
        const res = await bridge.compareHistorySessions({
          projectId,
          baseSessionId: baseId,
          candidateSessionId: candId,
        });
        if (
          !mountedRef.current ||
          projectVersionRef.current !== version ||
          compareReqRef.current !== reqId
        ) {
          return;
        }
        if (res.ok) {
          setComparison(res.data);
        } else {
          setComparison(null);
          setErrorMessage(res.error.message);
        }
      } catch {
        if (
          mountedRef.current &&
          projectVersionRef.current === version &&
          compareReqRef.current === reqId
        ) {
          setErrorMessage('Erro inesperado ao comparar execuções.');
        }
      } finally {
        if (
          mountedRef.current &&
          projectVersionRef.current === version &&
          compareReqRef.current === reqId
        ) {
          setLoadingCompare(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (
      project &&
      subView === 'compare' &&
      baseSessionId &&
      candidateSessionId
    ) {
      void loadComparison(project.id, baseSessionId, candidateSessionId);
    }
  }, [project, subView, baseSessionId, candidateSessionId, loadComparison]);

  const loadEvents = useCallback(
    async (projectId: string, offset: number) => {
      const bridge = window.agentControl;
      if (!bridge) {
        return;
      }
      const version = projectVersionRef.current;
      const reqId = eventsReqRef.current + 1;
      eventsReqRef.current = reqId;
      setLoadingEvents(true);
      setErrorMessage(null);
      try {
        const res = await bridge.searchHistoryEvents({
          projectId,
          ...(evSessionId ? { sessionId: evSessionId } : {}),
          category: evCategory,
          ...(evFidelity ? { fidelity: evFidelity } : {}),
          ...(evOnlyFailures ? { onlyFailures: true } : {}),
          ...(evQuery.trim() ? { query: evQuery.trim() } : {}),
          ...(fromDate ? { fromDate } : {}),
          ...(toDate ? { toDate } : {}),
          limit: EVENT_PAGE_SIZE,
          offset,
        });
        if (
          !mountedRef.current ||
          projectVersionRef.current !== version ||
          eventsReqRef.current !== reqId
        ) {
          return;
        }
        if (res.ok) {
          setEventsResult(res.data);
          setEvOffset(offset);
        } else {
          setErrorMessage(res.error.message);
        }
      } catch {
        if (
          mountedRef.current &&
          projectVersionRef.current === version &&
          eventsReqRef.current === reqId
        ) {
          setErrorMessage('Erro inesperado ao pesquisar eventos.');
        }
      } finally {
        if (
          mountedRef.current &&
          projectVersionRef.current === version &&
          eventsReqRef.current === reqId
        ) {
          setLoadingEvents(false);
        }
      }
    },
    [
      evSessionId,
      evCategory,
      evFidelity,
      evOnlyFailures,
      evQuery,
      fromDate,
      toDate,
    ],
  );

  useEffect(() => {
    if (project && subView === 'events' && eventsResult === null) {
      void loadEvents(project.id, 0);
    }
  }, [project, subView, eventsResult, loadEvents]);

  const handleClearFilters = () => {
    setQueryInput('');
    setStatusFilter('');
    setHarnessFilter('');
    setToolFilter('');
    setFromDate('');
    setToDate('');
    setOnlyFailures(false);
    if (project) {
      void loadOverviewAndStorage(project.id, { projectId: project.id });
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    const bridge = window.agentControl;
    if (!bridge || !project) {
      return;
    }
    const version = projectVersionRef.current;
    setDeletingId(sessionId);
    setErrorMessage(null);
    setFeedback(null);
    try {
      const res = await bridge.deleteHistorySession({
        projectId: project.id,
        sessionId,
        confirmed: true,
      });
      if (!mountedRef.current || projectVersionRef.current !== version) {
        return;
      }
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      setConfirmDeleteId(null);
      setFeedback(
        `Sessão excluída (${res.data.deletedEvents} evento(s) removidos).`,
      );
      if (baseSessionId === sessionId) {
        setBaseSessionId('');
        setComparison(null);
      }
      if (candidateSessionId === sessionId) {
        setCandidateSessionId('');
        setComparison(null);
      }
      onSessionDeleted(sessionId);
      void loadOverviewAndStorage(project.id);
    } catch {
      if (mountedRef.current && projectVersionRef.current === version) {
        setErrorMessage('Erro inesperado ao excluir sessão.');
      }
    } finally {
      if (mountedRef.current && projectVersionRef.current === version) {
        setDeletingId(null);
      }
    }
  };

  const handleExportReport = async (mode: 'overview' | 'comparison') => {
    const bridge = window.agentControl;
    if (!bridge || !project) {
      return;
    }
    setErrorMessage(null);
    setFeedback(null);
    try {
      const payload =
        mode === 'comparison'
          ? {
              projectId: project.id,
              mode: 'comparison' as const,
              baseSessionId,
              candidateSessionId,
            }
          : {
              projectId: project.id,
              mode: 'overview' as const,
              filter: {
                ...(queryInput.trim() ? { query: queryInput.trim() } : {}),
                ...(statusFilter ? { status: statusFilter } : {}),
                ...(harnessFilter ? { harness: harnessFilter } : {}),
                ...(toolFilter ? { toolName: toolFilter } : {}),
                ...(onlyFailures ? { onlyFailures: true } : {}),
                ...(fromDate ? { fromDate } : {}),
                ...(toDate ? { toDate } : {}),
              },
            };
      const res = await bridge.exportHistoryReport(payload);
      if (!mountedRef.current) {
        return;
      }
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      if (!res.data.canceled) {
        setFeedback('Relatório Markdown exportado.');
      }
    } catch {
      if (mountedRef.current) {
        setErrorMessage('Erro inesperado ao exportar relatório.');
      }
    }
  };

  const handleExportJson = async () => {
    const bridge = window.agentControl;
    if (!bridge || !project) {
      return;
    }
    setErrorMessage(null);
    setFeedback(null);
    try {
      const res = await bridge.exportHistoryProjectJson({
        projectId: project.id,
      });
      if (!mountedRef.current) {
        return;
      }
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      if (!res.data.canceled) {
        setFeedback(
          `Backup JSON exportado (${res.data.sessionCount} sessões, ${res.data.eventCount} eventos).`,
        );
      }
    } catch {
      if (mountedRef.current) {
        setErrorMessage('Erro inesperado ao exportar backup JSON.');
      }
    }
  };

  const maxToolInvocations = useMemo(() => {
    if (!overview || overview.tools.length === 0) {
      return 1;
    }
    return Math.max(1, ...overview.tools.map((t) => t.invocations));
  }, [overview]);

  if (!project) {
    return (
      <div className="stage-surface stage-surface--scroll">
        <div className="empty-stage-card">
          <HistoryIcon size={18} />
          <h2 className="panel-heading">Histórico e métricas</h2>
          <p className="diagnostics-message">
            Selecione ou registre um projeto na barra lateral para consultar
            duração, falhas, ferramentas, comparações e relatórios.
          </p>
        </div>
      </div>
    );
  }

  return (
    <section
      className="stage-surface stage-surface--scroll history-workspace"
      aria-label="Histórico e métricas do projeto"
    >
      <header className="history-header">
        <div className="history-header-top">
          <div className="rail-section-header">
            <HistoryIcon size={15} />
            <h2 className="panel-heading">
              Histórico e métricas · {project.name}
            </h2>
          </div>

          <div className="history-storage-strip tabular">
            {storageInfo && (
              <span className="memory-field-caption">
                SQLite: {formatBytes(storageInfo.totalSqliteBytes)} ·{' '}
                {storageInfo.projectEvents ?? storageInfo.totalEvents} eventos ·
                Retenção indefinida
              </span>
            )}
            <button
              type="button"
              className="rail-action-btn"
              onClick={() => void handleExportJson()}
            >
              Exportar backup (.json)
            </button>
          </div>
        </div>

        <form
          className="history-filter-bar"
          onSubmit={(e) => {
            e.preventDefault();
            void loadOverviewAndStorage(project.id);
          }}
        >
          <input
            type="search"
            className="memory-new-file-input history-search-input"
            aria-label="Pesquisar sessões, ferramentas, atores ou arquivos"
            placeholder="Pesquisar sessões, ferramentas, atores..."
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
          />
          <select
            className="memory-location-select"
            aria-label="Filtrar por status da sessão"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as '' | SessionStatus)
            }
          >
            <option value="">Status: todos</option>
            {SESSION_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          <select
            className="memory-location-select"
            aria-label="Filtrar por harness"
            value={harnessFilter}
            onChange={(e) =>
              setHarnessFilter(e.target.value as '' | HarnessSourceId)
            }
          >
            <option value="">Harness: todos</option>
            {HARNESS_SOURCES.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
          <select
            className="memory-location-select"
            aria-label="Filtrar por ferramenta"
            value={toolFilter}
            onChange={(e) => setToolFilter(e.target.value)}
          >
            <option value="">Ferramenta: todas</option>
            {(overview?.knownToolNames ?? []).map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <input
            type="date"
            className="memory-new-file-input tabular"
            aria-label="Data inicial"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
          <input
            type="date"
            className="memory-new-file-input tabular"
            aria-label="Data final"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
          <label className="history-checkbox-label">
            <input
              type="checkbox"
              checked={onlyFailures}
              onChange={(e) => setOnlyFailures(e.target.checked)}
            />
            <span>Somente falhas</span>
          </label>
          <button
            type="submit"
            className="rail-action-btn rail-action-btn--primary"
            disabled={loadingOverview}
          >
            {loadingOverview ? 'Carregando...' : 'Aplicar filtros'}
          </button>
          <button
            type="button"
            className="rail-action-btn"
            onClick={handleClearFilters}
          >
            Limpar
          </button>
        </form>

        <div className="history-subnav-row">
          <fieldset
            className="memory-segmented"
            aria-label="Subvisões de histórico e métricas"
          >
            {(
              [
                ['overview', 'Visão geral'],
                ['compare', 'Comparar execuções'],
                ['events', 'Pesquisa de eventos'],
                ['report', 'Relatório e plano'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={subView === id}
                className={
                  subView === id
                    ? 'memory-seg-btn memory-seg-btn--active'
                    : 'memory-seg-btn'
                }
                onClick={() => setSubView(id)}
              >
                {label}
              </button>
            ))}
          </fieldset>

          {feedback && (
            <span className="memory-feedback" role="status">
              {feedback}
            </span>
          )}
        </div>

        {errorMessage && (
          <p className="rail-error" role="alert">
            {errorMessage}
          </p>
        )}
      </header>

      {subView === 'overview' && (
        <div className="history-section-stack">
          {overview && (
            <>
              <p className="history-insight-text">
                Recorte com{' '}
                <strong className="tabular">
                  {overview.matchingSessionCount}
                </strong>{' '}
                de{' '}
                <strong className="tabular">
                  {overview.totalSessionsInProject}
                </strong>{' '}
                sessões ({overview.analyzedEventCount} eventos analisados).
                {overview.terminalFailureRate !== null
                  ? ` Taxa de falha nas encerradas: ${formatPercent(overview.terminalFailureRate)}.`
                  : ''}
                {overview.observedLateSessions > 0
                  ? ` ${overview.observedLateSessions} sessão(ões) observada(s) tardiamente.`
                  : ''}
                {overview.unassignedEventCount > 0
                  ? ` ${overview.unassignedEventCount} evento(s) sem sessão associada.`
                  : ''}{' '}
                Tokens, custo estimado e métricas de skills não são coletados.
              </p>

              {overview.isTruncated && (
                <p className="rail-error" role="status">
                  Varredura analítica truncada no limite de 25.000 eventos.
                  Aplique filtros de data para inspecionar períodos completos.
                </p>
              )}

              <section
                className="history-kpi-strip"
                aria-label="Indicadores principais do recorte"
              >
                <div className="history-kpi-cell">
                  <span className="memory-field-caption">Sessões</span>
                  <strong className="history-kpi-value tabular">
                    {overview.matchingSessionCount}
                  </strong>
                  <span className="tree-file-meta tabular">
                    {overview.completedSessions} ok · {overview.failedSessions}{' '}
                    falha · {overview.runningSessions} ativa
                  </span>
                </div>
                <div className="history-kpi-cell">
                  <span className="memory-field-caption">
                    Duração (mediana)
                  </span>
                  <strong className="history-kpi-value tabular">
                    {formatDurationMs(overview.medianDurationMs)}
                  </strong>
                  <span className="tree-file-meta tabular">
                    média {formatDurationMs(overview.avgDurationMs)} · máx{' '}
                    {formatDurationMs(overview.maxDurationMs)}
                  </span>
                </div>
                <div className="history-kpi-cell">
                  <span className="memory-field-caption">Ferramentas</span>
                  <strong className="history-kpi-value tabular">
                    {overview.totalToolInvocations}
                  </strong>
                  <span className="tree-file-meta tabular">
                    {overview.totalToolFailures} falha(s) de ferramenta
                  </span>
                </div>
                <div className="history-kpi-cell">
                  <span className="memory-field-caption">
                    Agentes / Diagnósticos
                  </span>
                  <strong className="history-kpi-value tabular">
                    {overview.totalAgentFailures} / {overview.totalDiagnostics}
                  </strong>
                  <span className="tree-file-meta">
                    falhas de agente · diagnósticos
                  </span>
                </div>
              </section>

              <section className="history-card">
                <h3 className="panel-heading">Ferramentas</h3>
                {overview.tools.length === 0 ? (
                  <p className="diagnostics-message">
                    Nenhuma invocação de ferramenta registrada no recorte.
                  </p>
                ) : (
                  <div className="history-table-wrap">
                    <table className="history-table">
                      <caption className="sr-only">
                        Invocações, falhas e duração média por ferramenta
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Ferramenta</th>
                          <th scope="col">Volume (sucesso / falha)</th>
                          <th scope="col" className="num">
                            Total
                          </th>
                          <th scope="col" className="num">
                            Falhas
                          </th>
                          <th scope="col" className="num">
                            Média
                          </th>
                          <th scope="col" className="num">
                            Máx
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {overview.tools.slice(0, 20).map((tool) => {
                          const totalPct =
                            (tool.invocations / maxToolInvocations) * 100;
                          const okPct =
                            tool.invocations > 0
                              ? (tool.succeeded / tool.invocations) * totalPct
                              : 0;
                          const failPct =
                            tool.invocations > 0
                              ? (tool.failed / tool.invocations) * totalPct
                              : 0;
                          return (
                            <tr key={tool.toolName}>
                              <th scope="row" className="tabular">
                                {tool.toolName}
                              </th>
                              <td>
                                <div
                                  className="history-bar-track"
                                  aria-hidden="true"
                                >
                                  <span
                                    className="history-bar-ok"
                                    style={{ width: `${okPct}%` }}
                                  />
                                  <span
                                    className="history-bar-fail"
                                    style={{ width: `${failPct}%` }}
                                  />
                                </div>
                              </td>
                              <td className="num tabular">
                                {tool.invocations}
                              </td>
                              <td
                                className={
                                  tool.failed > 0
                                    ? 'num tabular history-text-warn'
                                    : 'num tabular'
                                }
                              >
                                {tool.failed} ({formatPercent(tool.failureRate)}
                                )
                              </td>
                              <td className="num tabular">
                                {formatDurationMs(tool.avgDurationMs)}
                              </td>
                              <td className="num tabular">
                                {formatDurationMs(tool.maxDurationMs)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="history-card">
                <h3 className="panel-heading">Sessões no recorte</h3>
                {confirmDeleteId && (
                  <div className="memory-confirm-bar" role="alert">
                    <span>
                      Excluir permanentemente a sessão{' '}
                      <code className="tabular">{confirmDeleteId}</code> e todos
                      os seus eventos? (Os cursores de ingestão são
                      preservados.)
                    </span>
                    <div className="memory-confirm-actions">
                      <button
                        type="button"
                        className="rail-action-btn rail-action-btn--primary"
                        disabled={deletingId !== null}
                        onClick={() =>
                          void handleDeleteSession(confirmDeleteId)
                        }
                      >
                        {deletingId === confirmDeleteId
                          ? 'Excluindo...'
                          : 'Confirmar exclusão'}
                      </button>
                      <button
                        type="button"
                        className="rail-action-btn"
                        disabled={deletingId !== null}
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}

                {overview.sessions.length === 0 ? (
                  <p className="diagnostics-message">
                    Nenhuma sessão encontrada para os filtros selecionados.
                  </p>
                ) : (
                  <div className="history-table-wrap">
                    <table className="history-table">
                      <caption className="sr-only">
                        Sessões filtradas com duração, falhas e ações
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Sessão</th>
                          <th scope="col">Status</th>
                          <th scope="col">Duração</th>
                          <th scope="col" className="num">
                            Ferramentas / Falhas
                          </th>
                          <th scope="col" className="num">
                            Arquivos
                          </th>
                          <th scope="col">Ações</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overview.sessions.map((item) => {
                          const s = item.session;
                          return (
                            <tr key={s.id}>
                              <th scope="row">
                                <div className="history-session-title">
                                  <span>{s.title ?? s.id}</span>
                                  <span className="tree-file-meta tabular">
                                    {s.harness} ·{' '}
                                    {formatShortIso(s.lastEventAt)}
                                    {s.observedLate ? ' · tardia' : ''}
                                  </span>
                                </div>
                              </th>
                              <td>
                                <span
                                  className={
                                    s.status === 'running'
                                      ? 'module-badge module-badge--active tabular'
                                      : 'module-badge tabular'
                                  }
                                >
                                  {s.status}
                                </span>
                              </td>
                              <td className="tabular">
                                {formatDurationMs(item.durationMs)}{' '}
                                <span className="tree-file-meta">
                                  ({formatDurationKindLabel(item.durationKind)})
                                </span>
                              </td>
                              <td className="num tabular">
                                {item.toolInvocationCount} /{' '}
                                <span
                                  className={
                                    item.totalFailureSignals > 0
                                      ? 'history-text-warn'
                                      : undefined
                                  }
                                >
                                  {item.totalFailureSignals}
                                </span>
                              </td>
                              <td className="num tabular">
                                {item.distinctFilesTouched.length}
                              </td>
                              <td>
                                <div className="history-row-actions">
                                  <button
                                    type="button"
                                    className="rail-action-btn"
                                    onClick={() =>
                                      onInspectSessionInGraph(s.id)
                                    }
                                  >
                                    Ver grafo
                                  </button>
                                  <button
                                    type="button"
                                    className="rail-action-btn"
                                    onClick={() => {
                                      setBaseSessionId(s.id);
                                      setSubView('compare');
                                    }}
                                  >
                                    Base (A)
                                  </button>
                                  <button
                                    type="button"
                                    className="rail-action-btn"
                                    onClick={() => {
                                      setCandidateSessionId(s.id);
                                      setSubView('compare');
                                    }}
                                  >
                                    Comparar (B)
                                  </button>
                                  <button
                                    type="button"
                                    className="rail-action-btn"
                                    onClick={() => setConfirmDeleteId(s.id)}
                                  >
                                    Excluir
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {overview.failures.length > 0 && (
                <section className="history-card">
                  <h3 className="panel-heading">
                    Falhas e diagnósticos recentes ({overview.failures.length})
                  </h3>
                  <ul className="events-list">
                    {overview.failures.map((f) => (
                      <li key={f.eventId} className="event-row">
                        <span className="event-time tabular">
                          {formatShortIso(f.occurredAt)}
                        </span>
                        <span className="module-badge tabular">
                          {FAILURE_CATEGORY_LABELS[f.category]}
                        </span>
                        <span className="event-type tabular">{f.label}</span>
                        <span className="event-summary">{f.detail}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {subView === 'compare' && (
        <div className="history-section-stack">
          <div className="history-compare-controls">
            <label className="ai-field">
              <span className="memory-field-caption">Sessão A (base)</span>
              <select
                className="memory-location-select"
                aria-label="Selecionar Sessão A (base)"
                value={baseSessionId}
                onChange={(e) => setBaseSessionId(e.target.value)}
              >
                <option value="">Selecione...</option>
                {(overview?.sessions ?? []).map((item) => (
                  <option key={item.session.id} value={item.session.id}>
                    {item.session.title ?? item.session.id} (
                    {item.session.status})
                  </option>
                ))}
              </select>
            </label>
            <label className="ai-field">
              <span className="memory-field-caption">Sessão B (comparada)</span>
              <select
                className="memory-location-select"
                aria-label="Selecionar Sessão B (comparada)"
                value={candidateSessionId}
                onChange={(e) => setCandidateSessionId(e.target.value)}
              >
                <option value="">Selecione...</option>
                {(overview?.sessions ?? []).map((item) => (
                  <option key={item.session.id} value={item.session.id}>
                    {item.session.title ?? item.session.id} (
                    {item.session.status})
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="rail-action-btn"
              disabled={!baseSessionId || !candidateSessionId}
              onClick={() => {
                setBaseSessionId(candidateSessionId);
                setCandidateSessionId(baseSessionId);
              }}
            >
              Inverter A ↔ B
            </button>
            <button
              type="button"
              className="rail-action-btn"
              disabled={!comparison}
              onClick={() => void handleExportReport('comparison')}
            >
              Exportar comparação (.md)
            </button>
          </div>

          {loadingCompare && (
            <p className="diagnostics-message">Calculando comparação...</p>
          )}

          {!loadingCompare && comparison && (
            <>
              {comparison.caveats.length > 0 && (
                <div className="history-caveats" role="status">
                  {comparison.caveats.map((c) => (
                    <p key={c} className="memory-field-caption">
                      Ressalva: {c}
                    </p>
                  ))}
                </div>
              )}

              <section className="history-card">
                <h3 className="panel-heading">Deltas (B − A)</h3>
                <div className="history-table-wrap">
                  <table className="history-table">
                    <caption className="sr-only">
                      Diferenças entre a sessão base A e a sessão comparada B
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Métrica</th>
                        <th scope="col" className="num">
                          Base (A)
                        </th>
                        <th scope="col" className="num">
                          Comparada (B)
                        </th>
                        <th scope="col" className="num">
                          Delta
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <th scope="row">Duração</th>
                        <td className="num tabular">
                          {formatDurationMs(comparison.base.durationMs)}
                        </td>
                        <td className="num tabular">
                          {formatDurationMs(comparison.candidate.durationMs)}
                        </td>
                        <td className="num tabular">
                          {formatSignedDuration(
                            comparison.deltas.durationDeltaMs,
                          )}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">Eventos</th>
                        <td className="num tabular">
                          {comparison.base.session.eventCount}
                        </td>
                        <td className="num tabular">
                          {comparison.candidate.session.eventCount}
                        </td>
                        <td className="num tabular">
                          {formatSigned(comparison.deltas.eventCountDelta)}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">Invocações de ferramentas</th>
                        <td className="num tabular">
                          {comparison.base.toolInvocationCount}
                        </td>
                        <td className="num tabular">
                          {comparison.candidate.toolInvocationCount}
                        </td>
                        <td className="num tabular">
                          {formatSigned(comparison.deltas.toolInvocationDelta)}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">Falhas de ferramenta</th>
                        <td className="num tabular">
                          {comparison.base.toolFailedCount}
                        </td>
                        <td className="num tabular">
                          {comparison.candidate.toolFailedCount}
                        </td>
                        <td
                          className={
                            comparison.deltas.toolFailureDelta > 0
                              ? 'num tabular history-text-warn'
                              : 'num tabular'
                          }
                        >
                          {formatSigned(comparison.deltas.toolFailureDelta)}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">Falhas de agente</th>
                        <td className="num tabular">
                          {comparison.base.agentFailureCount}
                        </td>
                        <td className="num tabular">
                          {comparison.candidate.agentFailureCount}
                        </td>
                        <td className="num tabular">
                          {formatSigned(comparison.deltas.agentFailureDelta)}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">Subagentes / Delegações</th>
                        <td className="num tabular">
                          {comparison.base.subagentCount} /{' '}
                          {comparison.base.delegationCount}
                        </td>
                        <td className="num tabular">
                          {comparison.candidate.subagentCount} /{' '}
                          {comparison.candidate.delegationCount}
                        </td>
                        <td className="num tabular">
                          {formatSigned(comparison.deltas.subagentCountDelta)} /{' '}
                          {formatSigned(comparison.deltas.delegationCountDelta)}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">Arquivos tocados</th>
                        <td className="num tabular">
                          {comparison.base.fileChangeCount}
                        </td>
                        <td className="num tabular">
                          {comparison.candidate.fileChangeCount}
                        </td>
                        <td className="num tabular">
                          {formatSigned(comparison.deltas.fileChangeDelta)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="history-card">
                <h3 className="panel-heading">Sobreposição de arquivos</h3>
                <p className="memory-field-caption tabular">
                  Em ambas: {comparison.files.shared.length} · Somente em A:{' '}
                  {comparison.files.onlyBase.length} · Somente em B:{' '}
                  {comparison.files.onlyCandidate.length}
                </p>
              </section>
            </>
          )}
        </div>
      )}

      {subView === 'events' && (
        <div className="history-section-stack">
          <form
            className="history-filter-bar"
            onSubmit={(e) => {
              e.preventDefault();
              void loadEvents(project.id, 0);
            }}
          >
            <input
              type="search"
              className="memory-new-file-input history-search-input"
              aria-label="Pesquisar texto nos eventos"
              placeholder="Texto literal (ex.: run_command, 100%)..."
              value={evQuery}
              onChange={(e) => setEvQuery(e.target.value)}
            />
            <select
              className="memory-location-select"
              aria-label="Filtrar eventos por sessão"
              value={evSessionId}
              onChange={(e) => setEvSessionId(e.target.value)}
            >
              <option value="">Sessão: todas</option>
              <option value={UNASSIGNED_SESSION_FILTER}>
                Sem sessão (filesystem)
              </option>
              {(overview?.sessions ?? []).map((item) => (
                <option key={item.session.id} value={item.session.id}>
                  {item.session.title ?? item.session.id}
                </option>
              ))}
            </select>
            <select
              className="memory-location-select"
              aria-label="Filtrar eventos por categoria"
              value={evCategory}
              onChange={(e) =>
                setEvCategory(e.target.value as EventCategoryFilter)
              }
            >
              {EVENT_CATEGORY_FILTERS.map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
            <select
              className="memory-location-select"
              aria-label="Filtrar eventos por fidelidade"
              value={evFidelity}
              onChange={(e) =>
                setEvFidelity(e.target.value as '' | EventFidelity)
              }
            >
              <option value="">Fidelidade: todas</option>
              {EVENT_FIDELITIES.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
            <label className="history-checkbox-label">
              <input
                type="checkbox"
                checked={evOnlyFailures}
                onChange={(e) => setEvOnlyFailures(e.target.checked)}
              />
              <span>Somente falhas</span>
            </label>
            <button
              type="submit"
              className="rail-action-btn rail-action-btn--primary"
              disabled={loadingEvents}
            >
              {loadingEvents ? 'Buscando...' : 'Pesquisar eventos'}
            </button>
          </form>

          {eventsResult && (
            <section className="history-card">
              <div className="ai-scope-header">
                <span className="memory-field-caption tabular">
                  Exibindo {eventsResult.events.length} de{' '}
                  {eventsResult.totalMatching} eventos (offset{' '}
                  {eventsResult.offset})
                </span>
                <div className="history-row-actions">
                  <button
                    type="button"
                    className="rail-action-btn"
                    disabled={loadingEvents || evOffset === 0}
                    onClick={() =>
                      void loadEvents(
                        project.id,
                        Math.max(0, evOffset - EVENT_PAGE_SIZE),
                      )
                    }
                  >
                    Anterior
                  </button>
                  <button
                    type="button"
                    className="rail-action-btn"
                    disabled={loadingEvents || !eventsResult.hasMore}
                    onClick={() =>
                      void loadEvents(project.id, evOffset + EVENT_PAGE_SIZE)
                    }
                  >
                    Próxima página
                  </button>
                </div>
              </div>

              {eventsResult.events.length === 0 ? (
                <p className="diagnostics-message">
                  Nenhum evento encontrado para os critérios informados.
                </p>
              ) : (
                <ul className="events-list">
                  {eventsResult.events.map((record) => (
                    <li key={record.event.id} className="event-row">
                      <span className="event-time tabular">
                        {formatShortIso(record.event.occurredAt)}
                      </span>
                      <span className="event-type tabular">
                        {record.event.type}
                      </span>
                      <span className="event-source tabular">
                        {record.event.sessionId ?? 'sem-sessão'}
                      </span>
                      <span className="fidelity-badge tabular">
                        {record.event.fidelity}
                      </span>
                      <span className="event-summary tabular">
                        {summarizeEvent(record)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      )}

      {subView === 'report' && overview && (
        <div className="history-section-stack">
          <section className="history-card">
            <h3 className="panel-heading">
              Plano de melhoria baseado em evidências
            </h3>
            <ul className="history-rec-list">
              {overview.improvementRecommendations.map((rec) => (
                <li key={rec.id} className="history-rec-item">
                  <div className="ai-scope-header">
                    <strong>{rec.title}</strong>
                    <span
                      className={
                        rec.priority === 'alta'
                          ? 'module-badge module-badge--active tabular'
                          : 'module-badge tabular'
                      }
                    >
                      {rec.priority}
                    </span>
                  </div>
                  <p className="memory-field-caption">
                    <strong>Evidência:</strong> {rec.evidence}
                  </p>
                  <p className="memory-field-caption">
                    <strong>Ação:</strong> {rec.action}
                  </p>
                </li>
              ))}
            </ul>
          </section>

          <section className="history-card">
            <div className="ai-scope-header">
              <h3 className="panel-heading">Relatório Markdown completo</h3>
              <div className="history-row-actions">
                <fieldset
                  className="memory-segmented"
                  aria-label="Modo de exibição do relatório"
                >
                  <button
                    type="button"
                    aria-pressed={reportMode === 'visual'}
                    className={
                      reportMode === 'visual'
                        ? 'memory-seg-btn memory-seg-btn--active'
                        : 'memory-seg-btn'
                    }
                    onClick={() => setReportMode('visual')}
                  >
                    Visual
                  </button>
                  <button
                    type="button"
                    aria-pressed={reportMode === 'raw'}
                    className={
                      reportMode === 'raw'
                        ? 'memory-seg-btn memory-seg-btn--active'
                        : 'memory-seg-btn'
                    }
                    onClick={() => setReportMode('raw')}
                  >
                    Raw
                  </button>
                </fieldset>
                <button
                  type="button"
                  className="rail-action-btn"
                  onClick={() => {
                    void copyToClipboard(overview.markdownReport).then((ok) => {
                      if (mountedRef.current) {
                        setFeedback(
                          ok
                            ? 'Markdown bruto do relatório copiado.'
                            : 'Área de transferência indisponível.',
                        );
                      }
                    });
                  }}
                >
                  Copiar Markdown
                </button>
                <button
                  type="button"
                  className="rail-action-btn rail-action-btn--primary"
                  onClick={() => void handleExportReport('overview')}
                >
                  Exportar relatório (.md)
                </button>
              </div>
            </div>

            {reportMode === 'visual' ? (
              <div className="history-report-preview">
                <MarkdownRenderer markdown={overview.markdownReport} />
              </div>
            ) : (
              <pre className="memory-prompt-pre tabular history-report-preview">
                {overview.markdownReport}
              </pre>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
