import {
  EVENT_CATEGORY_FILTERS,
  type EventCategoryFilter,
  UNASSIGNED_SESSION_FILTER,
} from '../../core/domain/history-analytics';
import {
  buildUsageComparisonRows,
  type UsageComparisonMetric,
} from '../../core/domain/usage-format';
import {
  EVENT_FIDELITIES,
  type EventFidelity,
} from '../../core/events/canonical-event';
import { MarkdownRenderer } from '../../shared/components/MarkdownRenderer';
import {
  formatSignedDurationMsLocale,
  formatSignedNumberLocale,
  getEventCategoryLabel,
  getEventFidelityLabel,
  getRecommendationPriorityLabel,
  getSessionStatusLabel,
  type TranslationKey,
  useI18n,
} from '../../shared/i18n';
import type {
  HistoryEventSearchResult,
  ProjectAnalyticsOverview,
  SessionComparisonReport,
} from '../../shared/ipc/contracts';
import { formatShortIso, summarizeEvent } from './history-formatters';

const USAGE_METRIC_KEYS: Readonly<
  Record<UsageComparisonMetric, TranslationKey>
> = {
  tokens: 'history.metric.tokens',
  cacheRead: 'history.metric.cacheRead',
  cost: 'history.metric.cost',
  loops: 'history.metric.loops',
  loopTokens: 'history.metric.loopTokens',
};

interface HistoryCompareSectionProps {
  readonly sessions: ProjectAnalyticsOverview['sessions'];
  readonly baseSessionId: string;
  readonly candidateSessionId: string;
  readonly comparison: SessionComparisonReport | null;
  readonly loading: boolean;
  readonly exporting: boolean;
  readonly onChangeBase: (id: string) => void;
  readonly onChangeCandidate: (id: string) => void;
  readonly onSwap: () => void;
  readonly onExportComparison: () => void;
}

export function HistoryCompareSection({
  sessions,
  baseSessionId,
  candidateSessionId,
  comparison,
  loading,
  exporting,
  onChangeBase,
  onChangeCandidate,
  onSwap,
  onExportComparison,
}: HistoryCompareSectionProps) {
  const { locale, t, formatDurationMs } = useI18n();
  const formatSignedDurationMs = (deltaMs: number | null) =>
    formatSignedDurationMsLocale(locale, deltaMs);
  const formatSignedNumber = (delta: number) =>
    formatSignedNumberLocale(locale, delta);
  const usageRows = comparison?.insights
    ? buildUsageComparisonRows(
        comparison.insights.base,
        comparison.insights.candidate,
        locale,
      )
    : [];
  return (
    <div className="history-section-stack">
      <div className="history-compare-controls">
        <label className="ai-field">
          <span className="memory-field-caption">
            {t('history.compareBaseLabel')}
          </span>
          <select
            className="memory-location-select"
            aria-label={t('history.compareBaseAria')}
            value={baseSessionId}
            onChange={(e) => onChangeBase(e.target.value)}
          >
            <option value="">{t('history.compareSelectPlaceholder')}</option>
            {sessions.map((item) => (
              <option key={item.session.id} value={item.session.id}>
                {item.session.title ?? item.session.id} (
                {getSessionStatusLabel(locale, item.session.status)})
              </option>
            ))}
          </select>
        </label>
        <label className="ai-field">
          <span className="memory-field-caption">
            {t('history.compareTargetLabel')}
          </span>
          <select
            className="memory-location-select"
            aria-label={t('history.compareTargetAria')}
            value={candidateSessionId}
            onChange={(e) => onChangeCandidate(e.target.value)}
          >
            <option value="">{t('history.compareSelectPlaceholder')}</option>
            {sessions.map((item) => (
              <option key={item.session.id} value={item.session.id}>
                {item.session.title ?? item.session.id} (
                {getSessionStatusLabel(locale, item.session.status)})
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="rail-action-btn"
          disabled={!baseSessionId || !candidateSessionId}
          onClick={onSwap}
        >
          {t('history.compareSwap')}
        </button>
        <button
          type="button"
          className="rail-action-btn"
          disabled={
            !comparison ||
            exporting ||
            !baseSessionId ||
            !candidateSessionId ||
            baseSessionId === candidateSessionId
          }
          onClick={onExportComparison}
        >
          {t('history.compareExport')}
        </button>
      </div>

      {loading && (
        <p className="diagnostics-message">{t('history.compareLoading')}</p>
      )}

      {!loading && comparison && (
        <>
          {comparison.caveats.length > 0 && (
            <div className="history-caveats" role="status">
              {comparison.caveats.map((c) => (
                <p key={c} className="memory-field-caption">
                  {t('history.caveatPrefix', { text: c })}
                </p>
              ))}
            </div>
          )}

          <section className="history-card">
            <h3 className="panel-heading">{t('history.deltasHeading')}</h3>
            <section
              className="history-table-wrap"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable table region must be keyboard-focusable
              tabIndex={0}
              aria-label={t('history.deltasTableAria')}
            >
              <table className="history-table">
                <caption className="sr-only">
                  {t('history.deltasCaption')}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{t('history.col.metric')}</th>
                    <th scope="col" className="num">
                      {t('history.col.baseA')}
                    </th>
                    <th scope="col" className="num">
                      {t('history.col.targetB')}
                    </th>
                    <th scope="col" className="num">
                      {t('history.col.delta')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row">{t('history.metric.duration')}</th>
                    <td className="num tabular">
                      {formatDurationMs(comparison.base.durationMs)}
                    </td>
                    <td className="num tabular">
                      {formatDurationMs(comparison.candidate.durationMs)}
                    </td>
                    <td className="num tabular">
                      {formatSignedDurationMs(
                        comparison.deltas.durationDeltaMs,
                      )}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">{t('history.metric.events')}</th>
                    <td className="num tabular">
                      {comparison.base.session.eventCount}
                    </td>
                    <td className="num tabular">
                      {comparison.candidate.session.eventCount}
                    </td>
                    <td className="num tabular">
                      {formatSignedNumber(comparison.deltas.eventCountDelta)}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">{t('history.metric.tools')}</th>
                    <td className="num tabular">
                      {comparison.base.toolInvocationCount}
                    </td>
                    <td className="num tabular">
                      {comparison.candidate.toolInvocationCount}
                    </td>
                    <td className="num tabular">
                      {formatSignedNumber(
                        comparison.deltas.toolInvocationDelta,
                      )}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">{t('history.metric.toolFailures')}</th>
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
                      {formatSignedNumber(comparison.deltas.toolFailureDelta)}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">{t('history.metric.agentFailures')}</th>
                    <td className="num tabular">
                      {comparison.base.agentFailureCount}
                    </td>
                    <td className="num tabular">
                      {comparison.candidate.agentFailureCount}
                    </td>
                    <td className="num tabular">
                      {formatSignedNumber(comparison.deltas.agentFailureDelta)}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">{t('history.metric.subagents')}</th>
                    <td className="num tabular">
                      {comparison.base.subagentCount} /{' '}
                      {comparison.base.delegationCount}
                    </td>
                    <td className="num tabular">
                      {comparison.candidate.subagentCount} /{' '}
                      {comparison.candidate.delegationCount}
                    </td>
                    <td className="num tabular">
                      {formatSignedNumber(comparison.deltas.subagentCountDelta)}{' '}
                      /{' '}
                      {formatSignedNumber(
                        comparison.deltas.delegationCountDelta,
                      )}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">{t('history.metric.touchedFiles')}</th>
                    <td className="num tabular">
                      {comparison.base.fileChangeCount}
                    </td>
                    <td className="num tabular">
                      {comparison.candidate.fileChangeCount}
                    </td>
                    <td className="num tabular">
                      {formatSignedNumber(comparison.deltas.fileChangeDelta)}
                    </td>
                  </tr>
                  {usageRows.map((row) => (
                    <tr key={row.metric}>
                      <th scope="row">{t(USAGE_METRIC_KEYS[row.metric])}</th>
                      <td className="num tabular">
                        {row.base ?? t('usage.noDataShort')}
                      </td>
                      <td className="num tabular">
                        {row.candidate ?? t('usage.noDataShort')}
                      </td>
                      <td
                        className={
                          row.isWorse && row.metric !== 'tokens'
                            ? 'num tabular history-text-warn'
                            : 'num tabular'
                        }
                      >
                        {row.delta ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </section>

          {comparison.toolComparisons.length > 0 && (
            <section className="history-card">
              <h3 className="panel-heading">
                {t('history.compareToolsHeading')}
              </h3>
              <section
                className="history-table-wrap"
                // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable table region must be keyboard-focusable
                tabIndex={0}
                aria-label={t('history.compareToolsTableAria')}
              >
                <table className="history-table">
                  <caption className="sr-only">
                    {t('history.compareToolsCaption')}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">{t('history.col.tool')}</th>
                      <th scope="col" className="num">
                        A
                      </th>
                      <th scope="col" className="num">
                        B
                      </th>
                      <th scope="col" className="num">
                        {t('history.col.delta')}
                      </th>
                      <th scope="col" className="num">
                        {t('history.col.failuresAB')}
                      </th>
                      <th scope="col" className="num">
                        {t('history.col.avgAB')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparison.toolComparisons.map((row) => (
                      <tr key={row.toolName}>
                        <th scope="row" className="tabular">
                          {row.toolName}
                        </th>
                        <td className="num tabular">{row.baseInvocations}</td>
                        <td className="num tabular">
                          {row.candidateInvocations}
                        </td>
                        <td className="num tabular">
                          {formatSignedNumber(row.invocationDelta)}
                        </td>
                        <td
                          className={
                            row.failureDelta > 0
                              ? 'num tabular history-text-warn'
                              : 'num tabular'
                          }
                        >
                          {row.baseFailed} / {row.candidateFailed}
                        </td>
                        <td className="num tabular">
                          {formatDurationMs(row.baseAvgDurationMs)} /{' '}
                          {formatDurationMs(row.candidateAvgDurationMs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </section>
          )}

          <section className="history-card">
            <h3 className="panel-heading">{t('history.overlapHeading')}</h3>
            <p className="memory-field-caption tabular">
              {t('history.overlapSummary', {
                shared: comparison.files.shared.length,
                onlyA: comparison.files.onlyBase.length,
                onlyB: comparison.files.onlyCandidate.length,
              })}
            </p>
          </section>
        </>
      )}
    </div>
  );
}

interface HistoryEventsSectionProps {
  readonly sessions: ProjectAnalyticsOverview['sessions'];
  readonly query: string;
  readonly sessionId: string;
  readonly category: EventCategoryFilter;
  readonly fidelity: '' | EventFidelity;
  readonly onlyFailures: boolean;
  readonly offset: number;
  readonly pageSize: number;
  readonly result: HistoryEventSearchResult | null;
  readonly loading: boolean;
  readonly onChangeQuery: (value: string) => void;
  readonly onChangeSessionId: (value: string) => void;
  readonly onChangeCategory: (value: EventCategoryFilter) => void;
  readonly onChangeFidelity: (value: '' | EventFidelity) => void;
  readonly onChangeOnlyFailures: (value: boolean) => void;
  readonly onSearch: (nextOffset: number) => void;
}

export function HistoryEventsSection({
  sessions,
  query,
  sessionId,
  category,
  fidelity,
  onlyFailures,
  offset,
  pageSize,
  result,
  loading,
  onChangeQuery,
  onChangeSessionId,
  onChangeCategory,
  onChangeFidelity,
  onChangeOnlyFailures,
  onSearch,
}: HistoryEventsSectionProps) {
  const { locale, t } = useI18n();
  return (
    <div className="history-section-stack">
      <form
        className="history-filter-bar"
        onSubmit={(e) => {
          e.preventDefault();
          onSearch(0);
        }}
      >
        <input
          type="search"
          className="memory-new-file-input history-search-input"
          aria-label={t('history.eventsSearchAria')}
          placeholder={t('history.eventsSearchPlaceholder')}
          value={query}
          onChange={(e) => onChangeQuery(e.target.value)}
        />
        <select
          className="memory-location-select"
          aria-label={t('history.eventsSessionAria')}
          value={sessionId}
          onChange={(e) => onChangeSessionId(e.target.value)}
        >
          <option value="">{t('history.eventsSessionAll')}</option>
          <option value={UNASSIGNED_SESSION_FILTER}>
            {t('history.eventsSessionNone')}
          </option>
          {sessions.map((item) => (
            <option key={item.session.id} value={item.session.id}>
              {item.session.title ?? item.session.id}
            </option>
          ))}
        </select>
        <select
          className="memory-location-select"
          aria-label={t('history.eventsCategoryAria')}
          value={category}
          onChange={(e) =>
            onChangeCategory(e.target.value as EventCategoryFilter)
          }
        >
          {EVENT_CATEGORY_FILTERS.map((cat) => (
            <option key={cat} value={cat}>
              {getEventCategoryLabel(locale, cat)}
            </option>
          ))}
        </select>
        <select
          className="memory-location-select"
          aria-label={t('history.eventsFidelityAria')}
          value={fidelity}
          onChange={(e) =>
            onChangeFidelity(e.target.value as '' | EventFidelity)
          }
        >
          <option value="">{t('history.eventsFidelityAll')}</option>
          {EVENT_FIDELITIES.map((f) => (
            <option key={f} value={f}>
              {getEventFidelityLabel(locale, f)}
            </option>
          ))}
        </select>
        <label className="history-checkbox-label">
          <input
            type="checkbox"
            checked={onlyFailures}
            onChange={(e) => onChangeOnlyFailures(e.target.checked)}
          />
          <span>{t('history.onlyFailures')}</span>
        </label>
        <button
          type="submit"
          className="rail-action-btn rail-action-btn--primary"
          disabled={loading}
        >
          {loading
            ? t('history.eventsSearching')
            : t('history.eventsSearchBtn')}
        </button>
      </form>

      {result && (
        <section className="history-card">
          <div className="ai-scope-header">
            <span className="memory-field-caption tabular">
              {result.totalMatching === 0
                ? t('history.eventsZero')
                : t('history.eventsCount', {
                    shown: result.events.length,
                    total: result.totalMatching,
                    start: result.offset + 1,
                  })}
            </span>
            <div className="history-row-actions">
              <button
                type="button"
                className="rail-action-btn"
                disabled={loading || offset === 0}
                onClick={() => onSearch(Math.max(0, offset - pageSize))}
              >
                {t('history.prevPage')}
              </button>
              <button
                type="button"
                className="rail-action-btn"
                disabled={loading || !result.hasMore}
                onClick={() => onSearch(offset + pageSize)}
              >
                {t('history.nextPage')}
              </button>
            </div>
          </div>

          {result.events.length === 0 ? (
            <p className="diagnostics-message">{t('history.eventsEmpty')}</p>
          ) : (
            <ul className="events-list">
              {result.events.map((record) => (
                <li
                  key={record.event.id}
                  className="event-row event-row--history-search"
                >
                  <span className="event-time tabular">
                    {formatShortIso(record.event.occurredAt)}
                  </span>
                  <span className="event-type tabular">
                    {record.event.type}
                  </span>
                  <span
                    className="event-source tabular"
                    title={record.event.sessionId ?? undefined}
                  >
                    {record.event.sessionId ?? t('history.eventsNoSession')}
                  </span>
                  <span className="fidelity-badge tabular">
                    {getEventFidelityLabel(locale, record.event.fidelity)}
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
  );
}

interface HistoryReportSectionProps {
  readonly overview: ProjectAnalyticsOverview;
  readonly mode: 'visual' | 'raw';
  readonly exporting: boolean;
  readonly onChangeMode: (mode: 'visual' | 'raw') => void;
  readonly onCopyMarkdown: () => void;
  readonly onExportReport: () => void;
}

export function HistoryReportSection({
  overview,
  mode,
  exporting,
  onChangeMode,
  onCopyMarkdown,
  onExportReport,
}: HistoryReportSectionProps) {
  const { locale, t } = useI18n();
  return (
    <div className="history-section-stack">
      <section className="history-card">
        <h3 className="panel-heading">{t('history.recommendationsHeading')}</h3>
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
                  {getRecommendationPriorityLabel(locale, rec.priority)}
                </span>
              </div>
              <p className="memory-field-caption">
                <strong>{t('history.evidenceLabel')}</strong> {rec.evidence}
              </p>
              <p className="memory-field-caption">
                <strong>{t('history.actionLabel')}</strong> {rec.action}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section className="history-card">
        <div className="ai-scope-header">
          <h3 className="panel-heading">{t('history.reportHeading')}</h3>
          <div className="history-row-actions">
            <fieldset
              className="memory-segmented"
              aria-label={t('history.reportViewAria')}
            >
              <button
                type="button"
                aria-pressed={mode === 'visual'}
                className={
                  mode === 'visual'
                    ? 'memory-seg-btn memory-seg-btn--active'
                    : 'memory-seg-btn'
                }
                onClick={() => onChangeMode('visual')}
              >
                {t('common.visual')}
              </button>
              <button
                type="button"
                aria-pressed={mode === 'raw'}
                className={
                  mode === 'raw'
                    ? 'memory-seg-btn memory-seg-btn--active'
                    : 'memory-seg-btn'
                }
                onClick={() => onChangeMode('raw')}
              >
                {t('common.raw')}
              </button>
            </fieldset>
            <button
              type="button"
              className="rail-action-btn"
              onClick={onCopyMarkdown}
            >
              {t('history.copyMarkdown')}
            </button>
            <button
              type="button"
              className="rail-action-btn rail-action-btn--primary"
              disabled={exporting}
              onClick={onExportReport}
            >
              {t('history.exportReport')}
            </button>
          </div>
        </div>

        {mode === 'visual' ? (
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
  );
}
