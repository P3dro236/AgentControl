import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  type EventCategoryFilter,
  UNASSIGNED_SESSION_FILTER,
} from '../../core/domain/history-analytics';
import {
  SESSION_STATUSES,
  type SessionStatus,
} from '../../core/domain/session';
import {
  type EventFidelity,
  HARNESS_SOURCES,
  type HarnessSourceId,
} from '../../core/events/canonical-event';
import { HistoryIcon } from '../../shared/components/Icons';
import { getSessionStatusLabel, useI18n } from '../../shared/i18n';
import type {
  HistoryEventSearchResult,
  HistoryStorageInfo,
  ProjectAnalyticsOverview,
  ProjectRecord,
  SessionComparisonReport,
} from '../../shared/ipc/contracts';
import {
  HistoryCompareSection,
  HistoryEventsSection,
  HistoryReportSection,
} from './HistoryCompareAndSearchSections';
import { HistoryOverviewSection } from './HistoryOverviewSection';
import { copyToClipboard } from './history-formatters';

type HistorySubView = 'overview' | 'compare' | 'events' | 'report';

const HISTORY_SUBVIEW_KEYS: ReadonlyArray<
  readonly [
    HistorySubView,
    (
      | 'history.subview.overview'
      | 'history.subview.compare'
      | 'history.subview.events'
      | 'history.subview.report'
    ),
  ]
> = [
  ['overview', 'history.subview.overview'],
  ['compare', 'history.subview.compare'],
  ['events', 'history.subview.events'],
  ['report', 'history.subview.report'],
];

interface HistoryWorkspacePanelProps {
  readonly project: ProjectRecord | null;
  readonly localeVersion?: number;
  readonly onInspectSessionInGraph: (sessionId: string) => void;
  readonly onSessionDeleted: (sessionId: string) => void;
}

const EVENT_PAGE_SIZE = 50;

export function HistoryWorkspacePanel({
  project,
  localeVersion = 0,
  onInspectSessionInGraph,
  onSessionDeleted,
}: HistoryWorkspacePanelProps) {
  const { locale, t, formatBytes } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  const prevLocaleVersionRef = useRef(localeVersion);
  const [subView, setSubView] = useState<HistorySubView>('overview');
  const [animateSubView, setAnimateSubView] = useState(false);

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

  // Exclusão de sessão e exportação
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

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
  const baseSessionIdRef = useRef(baseSessionId);
  baseSessionIdRef.current = baseSessionId;
  const candidateSessionIdRef = useRef(candidateSessionId);
  candidateSessionIdRef.current = candidateSessionId;
  const clearedFilterPendingRef = useRef(false);
  const prevOverviewSessionIdsRef = useRef<Set<string>>(new Set());
  const appliedDatesRef = useRef<{
    readonly fromDate?: string;
    readonly toDate?: string;
  }>({});
  appliedDatesRef.current = {
    fromDate: overview?.filter.fromDate,
    toDate: overview?.filter.toDate,
  };
  const submittedEventFilterRef = useRef<{
    readonly query: string;
    readonly sessionId: string;
    readonly category: EventCategoryFilter;
    readonly fidelity: '' | EventFidelity;
    readonly onlyFailures: boolean;
    readonly fromDate?: string;
    readonly toDate?: string;
  } | null>(null);
  const tabRefs = useRef<
    Partial<Record<HistorySubView, HTMLButtonElement | null>>
  >({});

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % HISTORY_SUBVIEW_KEYS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex =
        (currentIndex - 1 + HISTORY_SUBVIEW_KEYS.length) %
        HISTORY_SUBVIEW_KEYS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = HISTORY_SUBVIEW_KEYS.length - 1;
    }
    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    const target = HISTORY_SUBVIEW_KEYS[nextIndex];
    if (!target) {
      return;
    }
    const [nextId] = target;
    setAnimateSubView(false);
    setSubView(nextId);
    tabRefs.current[nextId]?.focus();
  };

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

  const appliedFromDate = overview?.filter.fromDate;
  const appliedToDate = overview?.filter.toDate;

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
          clearedFilterPendingRef.current = false;
          setOverview(ovRes.data);
          const sessionIds = new Set(
            ovRes.data.sessions.map((s) => s.session.id),
          );
          const prevIds = prevOverviewSessionIdsRef.current;
          const sessionsChanged =
            sessionIds.size !== prevIds.size ||
            [...sessionIds].some((id) => !prevIds.has(id));
          prevOverviewSessionIdsRef.current = sessionIds;

          setEvSessionId((prev) =>
            prev && prev !== UNASSIGNED_SESSION_FILTER && !sessionIds.has(prev)
              ? ''
              : prev,
          );
          const submittedSid = submittedEventFilterRef.current?.sessionId;
          const submittedMissing = Boolean(
            submittedSid &&
              submittedSid !== UNASSIGNED_SESSION_FILTER &&
              !sessionIds.has(submittedSid),
          );
          if (submittedMissing) {
            submittedEventFilterRef.current = null;
          }
          const datesChanged =
            ovRes.data.filter.fromDate !== appliedDatesRef.current.fromDate ||
            ovRes.data.filter.toDate !== appliedDatesRef.current.toDate;
          if (datesChanged || sessionsChanged || submittedMissing) {
            setEventsResult(null);
            setEvOffset(0);
          }

          // Lê refs sincronizadas após `await` para nunca sobrescrever escolha manual em voo.
          const currentCand = candidateSessionIdRef.current;
          const currentBase = baseSessionIdRef.current;
          const nextFirst = ovRes.data.sessions[0]?.session.id ?? '';
          const nextSecond = ovRes.data.sessions[1]?.session.id ?? '';
          const nextCandidate = sessionIds.has(currentCand)
            ? currentCand
            : nextFirst;
          const nextBase =
            sessionIds.has(currentBase) && currentBase !== nextCandidate
              ? currentBase
              : (ovRes.data.sessions.find((s) => s.session.id !== nextCandidate)
                  ?.session.id ?? nextSecond);
          const resolvedBase = nextBase === nextCandidate ? '' : nextBase;
          candidateSessionIdRef.current = nextCandidate;
          baseSessionIdRef.current = resolvedBase;
          setCandidateSessionId(nextCandidate);
          setBaseSessionId(resolvedBase);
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
          setErrorMessage(tRef.current('history.errorOverview'));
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
    setDeletingId(null);
    setLoadingOverview(false);
    setLoadingCompare(false);
    setLoadingEvents(false);
    setExporting(false);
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
    submittedEventFilterRef.current = null;
    clearedFilterPendingRef.current = false;
    prevOverviewSessionIdsRef.current = new Set();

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
          setErrorMessage(tRef.current('history.errorCompare'));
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
      candidateSessionId &&
      baseSessionId !== candidateSessionId
    ) {
      void loadComparison(project.id, baseSessionId, candidateSessionId);
    } else {
      compareReqRef.current += 1;
      setComparison(null);
      setLoadingCompare(false);
    }
  }, [project, subView, baseSessionId, candidateSessionId, loadComparison]);

  const hasAppliedOverviewFilter = Boolean(
    overview &&
      (overview.filter.query ||
        overview.filter.status ||
        overview.filter.harness ||
        overview.filter.toolName ||
        overview.filter.onlyFailures ||
        overview.filter.fromDate ||
        overview.filter.toDate),
  );

  const loadEvents = useCallback(
    async (
      projectId: string,
      offset: number,
      options?: {
        readonly useSubmitted?: boolean;
        readonly forceClearDates?: boolean;
      },
    ) => {
      const bridge = window.agentControl;
      if (!bridge) {
        return;
      }
      const filterSnapshot =
        options?.useSubmitted && submittedEventFilterRef.current
          ? submittedEventFilterRef.current
          : {
              query: evQuery.trim(),
              sessionId: evSessionId,
              category: evCategory,
              fidelity: evFidelity,
              onlyFailures: evOnlyFailures,
              fromDate: options?.forceClearDates ? undefined : appliedFromDate,
              toDate: options?.forceClearDates ? undefined : appliedToDate,
            };
      if (!options?.useSubmitted) {
        submittedEventFilterRef.current = filterSnapshot;
      }
      const version = projectVersionRef.current;
      const reqId = eventsReqRef.current + 1;
      eventsReqRef.current = reqId;
      setLoadingEvents(true);
      setErrorMessage(null);
      try {
        const res = await bridge.searchHistoryEvents({
          projectId,
          ...(filterSnapshot.sessionId
            ? { sessionId: filterSnapshot.sessionId }
            : {}),
          category: filterSnapshot.category,
          ...(filterSnapshot.fidelity
            ? { fidelity: filterSnapshot.fidelity }
            : {}),
          ...(filterSnapshot.onlyFailures ? { onlyFailures: true } : {}),
          ...(filterSnapshot.query ? { query: filterSnapshot.query } : {}),
          ...(filterSnapshot.fromDate
            ? { fromDate: filterSnapshot.fromDate }
            : {}),
          ...(filterSnapshot.toDate ? { toDate: filterSnapshot.toDate } : {}),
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
          setErrorMessage(tRef.current('history.errorSearch'));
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
      appliedFromDate,
      appliedToDate,
    ],
  );

  useEffect(() => {
    if (
      project &&
      subView === 'events' &&
      eventsResult === null &&
      !loadingOverview
    ) {
      const forceClearDates = clearedFilterPendingRef.current;
      clearedFilterPendingRef.current = false;
      void loadEvents(project.id, 0, { forceClearDates });
    }
  }, [project, subView, eventsResult, loadingOverview, loadEvents]);

  const handleClearFilters = () => {
    setQueryInput('');
    setStatusFilter('');
    setHarnessFilter('');
    setToolFilter('');
    setFromDate('');
    setToDate('');
    setOnlyFailures(false);
    submittedEventFilterRef.current = null;
    clearedFilterPendingRef.current = true;
    eventsReqRef.current += 1;
    setEventsResult(null);
    setEvOffset(0);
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
        tRef.current('history.sessionDeleted', {
          count: res.data.deletedEvents,
        }),
      );
      if (baseSessionId === sessionId) {
        setBaseSessionId('');
        setComparison(null);
      }
      if (candidateSessionId === sessionId) {
        setCandidateSessionId('');
        setComparison(null);
      }
      setEventsResult(null);
      setEvOffset(0);
      if (submittedEventFilterRef.current?.sessionId === sessionId) {
        submittedEventFilterRef.current = null;
      }
      if (evSessionId === sessionId) {
        setEvSessionId('');
      }
      onSessionDeleted(sessionId);
      void loadOverviewAndStorage(
        project.id,
        overview?.filter ?? { projectId: project.id },
      );
    } catch {
      if (mountedRef.current && projectVersionRef.current === version) {
        setErrorMessage(tRef.current('history.errorDelete'));
      }
    } finally {
      if (mountedRef.current && projectVersionRef.current === version) {
        setDeletingId(null);
      }
    }
  };

  const handleExportReport = async (mode: 'overview' | 'comparison') => {
    const bridge = window.agentControl;
    if (!bridge || !project || exporting) {
      return;
    }
    const version = projectVersionRef.current;
    setExporting(true);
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
              filter: overview
                ? {
                    ...(overview.filter.query
                      ? { query: overview.filter.query }
                      : {}),
                    ...(overview.filter.status
                      ? { status: overview.filter.status }
                      : {}),
                    ...(overview.filter.harness
                      ? { harness: overview.filter.harness }
                      : {}),
                    ...(overview.filter.toolName
                      ? { toolName: overview.filter.toolName }
                      : {}),
                    ...(overview.filter.onlyFailures
                      ? { onlyFailures: true }
                      : {}),
                    ...(overview.filter.fromDate
                      ? { fromDate: overview.filter.fromDate }
                      : {}),
                    ...(overview.filter.toDate
                      ? { toDate: overview.filter.toDate }
                      : {}),
                  }
                : {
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
      if (!mountedRef.current || projectVersionRef.current !== version) {
        return;
      }
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      if (!res.data.canceled) {
        setFeedback(tRef.current('history.reportExported'));
      }
    } catch {
      if (mountedRef.current && projectVersionRef.current === version) {
        setErrorMessage(tRef.current('history.errorExportReport'));
      }
    } finally {
      if (mountedRef.current && projectVersionRef.current === version) {
        setExporting(false);
      }
    }
  };

  const handleExportJson = async () => {
    const bridge = window.agentControl;
    if (!bridge || !project || exporting) {
      return;
    }
    const version = projectVersionRef.current;
    setExporting(true);
    setErrorMessage(null);
    setFeedback(null);
    try {
      const res = await bridge.exportHistoryProjectJson({
        projectId: project.id,
      });
      if (!mountedRef.current || projectVersionRef.current !== version) {
        return;
      }
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      if (!res.data.canceled) {
        setFeedback(
          tRef.current('history.backupExported', {
            sessions: res.data.sessionCount,
            events: res.data.eventCount,
          }),
        );
      }
    } catch {
      if (mountedRef.current && projectVersionRef.current === version) {
        setErrorMessage(tRef.current('history.errorExportBackup'));
      }
    } finally {
      if (mountedRef.current && projectVersionRef.current === version) {
        setExporting(false);
      }
    }
  };

  useEffect(() => {
    if (prevLocaleVersionRef.current === localeVersion) {
      return;
    }
    prevLocaleVersionRef.current = localeVersion;
    if (project) {
      void loadOverviewAndStorage(project.id);
      if (
        subView === 'compare' &&
        baseSessionIdRef.current &&
        candidateSessionIdRef.current &&
        baseSessionIdRef.current !== candidateSessionIdRef.current
      ) {
        void loadComparison(
          project.id,
          baseSessionIdRef.current,
          candidateSessionIdRef.current,
        );
      }
    }
  }, [localeVersion, project, subView, loadOverviewAndStorage, loadComparison]);

  if (!project) {
    return (
      <div className="stage-surface stage-surface--scroll">
        <p className="diagnostics-message">{t('common.selectProject')}</p>
      </div>
    );
  }

  return (
    <section
      className="stage-surface stage-surface--scroll history-workspace"
      aria-label={t('history.ariaLabel')}
    >
      <header className="history-header">
        <div className="history-header-top">
          <div className="rail-section-header">
            <HistoryIcon size={15} />
            <h2 className="panel-heading">
              {t('history.heading', { project: project.name })}
            </h2>
          </div>

          <div className="history-storage-strip tabular">
            {storageInfo && (
              <span className="memory-field-caption">
                {t('history.storage', {
                  bytes: formatBytes(storageInfo.totalSqliteBytes),
                  events: storageInfo.projectEvents ?? storageInfo.totalEvents,
                })}
              </span>
            )}
            <button
              type="button"
              className="rail-action-btn"
              disabled={exporting}
              onClick={() => void handleExportJson()}
            >
              {t('history.exportBackup')}
            </button>
          </div>
        </div>

        {subView === 'overview' && (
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
              aria-label={t('history.searchAria')}
              placeholder={t('history.searchPlaceholder')}
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
            />
            <select
              className="memory-location-select"
              aria-label={t('history.statusFilterAria')}
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as '' | SessionStatus)
              }
            >
              <option value="">{t('history.statusAll')}</option>
              {SESSION_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {getSessionStatusLabel(locale, st)}
                </option>
              ))}
            </select>
            <select
              className="memory-location-select"
              aria-label={t('history.harnessFilterAria')}
              value={harnessFilter}
              onChange={(e) =>
                setHarnessFilter(e.target.value as '' | HarnessSourceId)
              }
            >
              <option value="">{t('history.harnessAll')}</option>
              {HARNESS_SOURCES.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
            <select
              className="memory-location-select"
              aria-label={t('history.toolFilterAria')}
              value={toolFilter}
              onChange={(e) => setToolFilter(e.target.value)}
            >
              <option value="">{t('history.toolAll')}</option>
              {(overview?.knownToolNames ?? []).map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <input
              type="date"
              className="memory-new-file-input tabular"
              aria-label={t('history.dateFromAria')}
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
            <input
              type="date"
              className="memory-new-file-input tabular"
              aria-label={t('history.dateToAria')}
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
            <label className="history-checkbox-label">
              <input
                type="checkbox"
                checked={onlyFailures}
                onChange={(e) => setOnlyFailures(e.target.checked)}
              />
              <span>{t('history.onlyFailures')}</span>
            </label>
            <button
              type="submit"
              className="rail-action-btn rail-action-btn--primary"
              disabled={loadingOverview}
            >
              {loadingOverview
                ? t('common.loading')
                : t('history.applyFilters')}
            </button>
            <button
              type="button"
              className="rail-action-btn"
              onClick={handleClearFilters}
            >
              {t('common.clear')}
            </button>
          </form>
        )}

        <div className="history-subnav-row">
          <div
            className="memory-segmented history-tablist"
            role="tablist"
            aria-label={t('history.subviewsAria')}
          >
            {HISTORY_SUBVIEW_KEYS.map(([id, labelKey], index) => {
              const selected = subView === id;
              return (
                <button
                  key={id}
                  id={`history-tab-${id}`}
                  ref={(el) => {
                    tabRefs.current[id] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={selected ? `history-panel-${id}` : undefined}
                  tabIndex={selected ? 0 : -1}
                  className={
                    selected
                      ? 'memory-seg-btn memory-seg-btn--active'
                      : 'memory-seg-btn'
                  }
                  onClick={(event) => {
                    if (id !== subView) {
                      setAnimateSubView(event.detail > 0);
                    }
                    setSubView(id);
                  }}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                >
                  {t(labelKey)}
                </button>
              );
            })}
          </div>

          {subView !== 'overview' && hasAppliedOverviewFilter && (
            <div className="history-active-filter">
              <span className="module-badge module-badge--active tabular">
                {t('history.activeFilter')}
              </span>
              <button
                type="button"
                className="rail-link-btn history-clear-filter-link"
                onClick={handleClearFilters}
              >
                {t('history.clearFilter')}
              </button>
            </div>
          )}

          <span
            className="memory-feedback memory-feedback--success history-status-region"
            role="status"
            aria-live="polite"
          >
            {feedback ?? ''}
          </span>
        </div>

        {errorMessage && (
          <p className="rail-error" role="alert">
            {errorMessage}
          </p>
        )}
      </header>

      <div
        id={`history-panel-${subView}`}
        role="tabpanel"
        aria-labelledby={`history-tab-${subView}`}
        key={subView}
        className={
          animateSubView
            ? 'history-tabpanel history-tabpanel--animated'
            : 'history-tabpanel'
        }
      >
        {subView === 'overview' && (
          <HistoryOverviewSection
            overview={overview}
            confirmDeleteId={confirmDeleteId}
            deletingId={deletingId}
            onInspectSessionInGraph={onInspectSessionInGraph}
            onSelectBase={(sessionId) => {
              setBaseSessionId(sessionId);
              setAnimateSubView(false);
              setSubView('compare');
            }}
            onSelectCandidate={(sessionId) => {
              setCandidateSessionId(sessionId);
              setAnimateSubView(false);
              setSubView('compare');
            }}
            onRequestDelete={(sessionId) => setConfirmDeleteId(sessionId)}
            onConfirmDelete={(sessionId) => void handleDeleteSession(sessionId)}
            onCancelDelete={() => setConfirmDeleteId(null)}
          />
        )}

        {subView === 'compare' && (
          <HistoryCompareSection
            sessions={overview?.sessions ?? []}
            baseSessionId={baseSessionId}
            candidateSessionId={candidateSessionId}
            comparison={comparison}
            loading={loadingCompare}
            exporting={exporting}
            onChangeBase={setBaseSessionId}
            onChangeCandidate={setCandidateSessionId}
            onSwap={() => {
              setBaseSessionId(candidateSessionId);
              setCandidateSessionId(baseSessionId);
            }}
            onExportComparison={() => void handleExportReport('comparison')}
          />
        )}

        {subView === 'events' && (
          <HistoryEventsSection
            sessions={overview?.sessions ?? []}
            query={evQuery}
            sessionId={evSessionId}
            category={evCategory}
            fidelity={evFidelity}
            onlyFailures={evOnlyFailures}
            offset={evOffset}
            pageSize={EVENT_PAGE_SIZE}
            result={eventsResult}
            loading={loadingEvents}
            onChangeQuery={setEvQuery}
            onChangeSessionId={setEvSessionId}
            onChangeCategory={setEvCategory}
            onChangeFidelity={setEvFidelity}
            onChangeOnlyFailures={setEvOnlyFailures}
            onSearch={(nextOffset) =>
              void loadEvents(project.id, nextOffset, {
                useSubmitted: nextOffset > 0,
              })
            }
          />
        )}

        {subView === 'report' && overview && (
          <HistoryReportSection
            overview={overview}
            mode={reportMode}
            exporting={exporting}
            onChangeMode={setReportMode}
            onCopyMarkdown={() => {
              const version = projectVersionRef.current;
              void copyToClipboard(overview.markdownReport).then((ok) => {
                if (
                  mountedRef.current &&
                  projectVersionRef.current === version
                ) {
                  if (ok) {
                    setErrorMessage(null);
                    setFeedback(tRef.current('history.reportCopied'));
                  } else {
                    setFeedback(null);
                    setErrorMessage(
                      tRef.current('common.clipboardUnavailable'),
                    );
                  }
                }
              });
            }}
            onExportReport={() => void handleExportReport('overview')}
          />
        )}
      </div>
    </section>
  );
}
