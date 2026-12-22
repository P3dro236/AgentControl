import { useMemo } from 'react';
import {
  getDurationKindLabel,
  getEventCategoryLabel,
  getSessionStatusLabel,
  useI18n,
} from '../../shared/i18n';
import type { ProjectAnalyticsOverview } from '../../shared/ipc/contracts';
import { formatShortIso } from './history-formatters';

interface HistoryOverviewSectionProps {
  readonly overview: ProjectAnalyticsOverview | null;
  readonly confirmDeleteId: string | null;
  readonly deletingId: string | null;
  readonly onInspectSessionInGraph: (sessionId: string) => void;
  readonly onSelectBase: (sessionId: string) => void;
  readonly onSelectCandidate: (sessionId: string) => void;
  readonly onRequestDelete: (sessionId: string) => void;
  readonly onConfirmDelete: (sessionId: string) => void;
  readonly onCancelDelete: () => void;
}

export function HistoryOverviewSection({
  overview,
  confirmDeleteId,
  deletingId,
  onInspectSessionInGraph,
  onSelectBase,
  onSelectCandidate,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}: HistoryOverviewSectionProps) {
  const { locale, t, formatInteger, formatDurationMs, formatPercent } =
    useI18n();
  const maxToolInvocations = useMemo(() => {
    if (!overview || overview.tools.length === 0) {
      return 1;
    }
    return Math.max(1, ...overview.tools.map((t) => t.invocations));
  }, [overview]);

  if (!overview) {
    return <div className="history-section-stack" />;
  }

  return (
    <div className="history-section-stack">
      {overview.isTruncated && (
        <p className="rail-error" role="status">
          {t('history.truncationWarning', { limit: formatInteger(25000) })}
        </p>
      )}

      <section className="history-kpi-strip" aria-label={t('history.kpiAria')}>
        <div className="history-kpi-cell history-kpi-cell--primary">
          <span className="memory-field-caption">
            {t('history.kpiSessions')}
          </span>
          <strong className="history-kpi-value history-kpi-value--primary tabular">
            {overview.matchingSessionCount}
          </strong>
          <span className="tree-file-meta tabular">
            {t('history.kpiSessionsSub', {
              ok: overview.completedSessions,
              failed: overview.failedSessions,
              running: overview.runningSessions,
            })}
          </span>
        </div>
        <div className="history-kpi-cell">
          <span className="memory-field-caption">
            {t('history.kpiDuration')}
          </span>
          <strong className="history-kpi-value tabular">
            {formatDurationMs(overview.medianDurationMs)}
          </strong>
          <span className="tree-file-meta tabular">
            {t('history.kpiDurationSub', {
              avg: formatDurationMs(overview.avgDurationMs),
              max: formatDurationMs(overview.maxDurationMs),
            })}
          </span>
        </div>
        <div className="history-kpi-cell">
          <span className="memory-field-caption">{t('history.kpiTools')}</span>
          <strong className="history-kpi-value tabular">
            {overview.totalToolInvocations}
          </strong>
          <span className="tree-file-meta tabular">
            {t('history.kpiToolsSub', { count: overview.totalToolFailures })}
          </span>
        </div>
        <div className="history-kpi-cell">
          <span className="memory-field-caption">
            {t('history.kpiAgentsDiag')}
          </span>
          <strong className="history-kpi-value tabular">
            {overview.totalAgentFailures} / {overview.totalDiagnostics}
          </strong>
          <span className="tree-file-meta">
            {t('history.kpiAgentsDiagSub')}
          </span>
        </div>
      </section>

      <p className="history-insight-text tabular">
        {t('history.insightBase', { count: overview.totalSessionsInProject })}
        {overview.terminalFailureRate !== null
          ? t('history.insightFailureRate', {
              pct: formatPercent(overview.terminalFailureRate),
            })
          : ''}
        {overview.observedLateSessions > 0
          ? t('history.insightLate', { count: overview.observedLateSessions })
          : ''}
        {t('history.insightNoTokens')}
      </p>

      <section className="history-card">
        <h3 className="panel-heading">{t('history.toolsHeading')}</h3>
        {overview.tools.length === 0 ? (
          <p className="diagnostics-message">{t('history.toolsEmpty')}</p>
        ) : (
          <section
            className="history-table-wrap"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable table region must be keyboard-focusable
            tabIndex={0}
            aria-label={t('history.toolsTableAria')}
          >
            <table className="history-table">
              <caption className="sr-only">{t('history.toolsCaption')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('history.col.tool')}</th>
                  <th scope="col">{t('history.col.successFail')}</th>
                  <th scope="col" className="num">
                    {t('history.col.total')}
                  </th>
                  <th scope="col" className="num">
                    {t('history.col.failures')}
                  </th>
                  <th scope="col" className="num">
                    {t('history.col.avg')}
                  </th>
                  <th scope="col" className="num">
                    {t('history.col.max')}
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
                        <div className="history-bar-track" aria-hidden="true">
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
                      <td className="num tabular">{tool.invocations}</td>
                      <td
                        className={
                          tool.failed > 0
                            ? 'num tabular history-text-warn'
                            : 'num tabular'
                        }
                      >
                        {tool.failed} ({formatPercent(tool.failureRate)})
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
          </section>
        )}
      </section>

      <section className="history-card">
        <h3 className="panel-heading">{t('history.sessionsHeading')}</h3>
        {confirmDeleteId && (
          <div className="memory-confirm-bar" role="alert">
            <span>
              {t('history.confirmDeletePrompt', { id: confirmDeleteId })}
            </span>
            <div className="memory-confirm-actions">
              <button
                type="button"
                className="rail-action-btn rail-action-btn--primary"
                disabled={deletingId !== null}
                onClick={() => onConfirmDelete(confirmDeleteId)}
              >
                {deletingId === confirmDeleteId
                  ? t('history.deleting')
                  : t('skills.confirmDelete')}
              </button>
              <button
                type="button"
                className="rail-action-btn"
                disabled={deletingId !== null}
                onClick={onCancelDelete}
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        )}

        {overview.sessions.length === 0 ? (
          <p className="diagnostics-message">{t('history.sessionsEmpty')}</p>
        ) : (
          <section
            className="history-table-wrap"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable table region must be keyboard-focusable
            tabIndex={0}
            aria-label={t('history.sessionsTableAria')}
          >
            <table className="history-table">
              <caption className="sr-only">
                {t('history.sessionsCaption')}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t('history.col.session')}</th>
                  <th scope="col">{t('history.col.status')}</th>
                  <th scope="col">{t('history.col.duration')}</th>
                  <th scope="col" className="num">
                    {t('history.col.toolsFailures')}
                  </th>
                  <th scope="col" className="num">
                    {t('history.col.files')}
                  </th>
                  <th scope="col">{t('history.col.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {overview.sessions.map((item) => {
                  const s = item.session;
                  const omitted = Boolean(item.eventsOmittedByTruncation);
                  return (
                    <tr key={s.id}>
                      <th scope="row">
                        <div className="history-session-title">
                          <span>{s.title ?? s.id}</span>
                          <span className="tree-file-meta tabular">
                            {s.harness} · {formatShortIso(s.lastEventAt)}
                            {s.observedLate ? t('history.lateSuffix') : ''}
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
                          {getSessionStatusLabel(locale, s.status)}
                        </span>
                      </td>
                      <td className="tabular">
                        {formatDurationMs(item.durationMs)}{' '}
                        <span className="tree-file-meta">
                          ({getDurationKindLabel(locale, item.durationKind)})
                        </span>
                      </td>
                      <td className="num tabular">
                        {omitted ? (
                          <span className="tree-file-meta">
                            {t('history.truncatedCell')}
                          </span>
                        ) : (
                          <>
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
                          </>
                        )}
                      </td>
                      <td className="num tabular">
                        {omitted ? '—' : item.distinctFilesTouched.length}
                      </td>
                      <td>
                        <div className="history-row-actions">
                          <button
                            type="button"
                            className="rail-action-btn"
                            onClick={() => onInspectSessionInGraph(s.id)}
                          >
                            {t('history.viewGraph')}
                          </button>
                          <button
                            type="button"
                            className="rail-action-btn rail-action-btn--quiet"
                            onClick={() => onSelectBase(s.id)}
                          >
                            {t('history.baseA')}
                          </button>
                          <button
                            type="button"
                            className="rail-action-btn rail-action-btn--quiet"
                            onClick={() => onSelectCandidate(s.id)}
                          >
                            {t('history.compareB')}
                          </button>
                          <button
                            type="button"
                            className="rail-action-btn rail-action-btn--quiet rail-action-btn--danger"
                            onClick={() => onRequestDelete(s.id)}
                          >
                            {t('common.delete')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}
      </section>

      {overview.failures.length > 0 && (
        <section className="history-card">
          <h3 className="panel-heading">
            {t('history.recentFailuresHeading', {
              count: overview.failures.length,
            })}
          </h3>
          <ul className="events-list">
            {overview.failures.map((f) => (
              <li
                key={f.eventId}
                className="event-row event-row--history-failure"
              >
                <span className="event-time tabular">
                  {formatShortIso(f.occurredAt)}
                </span>
                <span className="module-badge tabular">
                  {getEventCategoryLabel(locale, f.category)}
                </span>
                <span className="event-type tabular">{f.label}</span>
                <span className="event-summary">{f.detail}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
