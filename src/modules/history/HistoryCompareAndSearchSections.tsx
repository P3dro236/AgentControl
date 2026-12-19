import {
  EVENT_CATEGORY_FILTERS,
  type EventCategoryFilter,
  UNASSIGNED_SESSION_FILTER,
} from '../../core/domain/history-analytics';
import {
  EVENT_FIDELITIES,
  type EventFidelity,
} from '../../core/events/canonical-event';
import { MarkdownRenderer } from '../../shared/components/MarkdownRenderer';
import type {
  HistoryEventSearchResult,
  ProjectAnalyticsOverview,
  SessionComparisonReport,
} from '../../shared/ipc/contracts';
import {
  CATEGORY_LABELS,
  formatDurationMs,
  formatShortIso,
  formatSignedDurationMs,
  formatSignedNumber,
  summarizeEvent,
} from './history-formatters';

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
  return (
    <div className="history-section-stack">
      <div className="history-compare-controls">
        <label className="ai-field">
          <span className="memory-field-caption">Sessão A (base)</span>
          <select
            className="memory-location-select"
            aria-label="Selecionar Sessão A (base)"
            value={baseSessionId}
            onChange={(e) => onChangeBase(e.target.value)}
          >
            <option value="">Selecione…</option>
            {sessions.map((item) => (
              <option key={item.session.id} value={item.session.id}>
                {item.session.title ?? item.session.id} ({item.session.status})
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
            onChange={(e) => onChangeCandidate(e.target.value)}
          >
            <option value="">Selecione…</option>
            {sessions.map((item) => (
              <option key={item.session.id} value={item.session.id}>
                {item.session.title ?? item.session.id} ({item.session.status})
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
          Inverter A ↔ B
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
          Exportar comparação (.md)
        </button>
      </div>

      {loading && <p className="diagnostics-message">Calculando comparação…</p>}

      {!loading && comparison && (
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
            <section
              className="history-table-wrap"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable table region must be keyboard-focusable
              tabIndex={0}
              aria-label="Tabela de deltas entre sessões"
            >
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
                      {formatSignedDurationMs(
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
                      {formatSignedNumber(comparison.deltas.eventCountDelta)}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">Ferramentas</th>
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
                      {formatSignedNumber(comparison.deltas.toolFailureDelta)}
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
                      {formatSignedNumber(comparison.deltas.agentFailureDelta)}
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
                      {formatSignedNumber(comparison.deltas.subagentCountDelta)}{' '}
                      /{' '}
                      {formatSignedNumber(
                        comparison.deltas.delegationCountDelta,
                      )}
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
                      {formatSignedNumber(comparison.deltas.fileChangeDelta)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </section>
          </section>

          {comparison.toolComparisons.length > 0 && (
            <section className="history-card">
              <h3 className="panel-heading">Comparação por ferramenta</h3>
              <section
                className="history-table-wrap"
                // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable table region must be keyboard-focusable
                tabIndex={0}
                aria-label="Tabela comparativa por ferramenta"
              >
                <table className="history-table">
                  <caption className="sr-only">
                    Invocações, falhas e duração média por ferramenta entre A e
                    B
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Ferramenta</th>
                      <th scope="col" className="num">
                        A
                      </th>
                      <th scope="col" className="num">
                        B
                      </th>
                      <th scope="col" className="num">
                        Delta
                      </th>
                      <th scope="col" className="num">
                        Falhas A / B
                      </th>
                      <th scope="col" className="num">
                        Média A / B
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
          aria-label="Pesquisar texto nos eventos"
          placeholder="Texto literal (ex.: run_command, 100%)…"
          value={query}
          onChange={(e) => onChangeQuery(e.target.value)}
        />
        <select
          className="memory-location-select"
          aria-label="Filtrar eventos por sessão"
          value={sessionId}
          onChange={(e) => onChangeSessionId(e.target.value)}
        >
          <option value="">Sessão: todas</option>
          <option value={UNASSIGNED_SESSION_FILTER}>
            Sem sessão (filesystem)
          </option>
          {sessions.map((item) => (
            <option key={item.session.id} value={item.session.id}>
              {item.session.title ?? item.session.id}
            </option>
          ))}
        </select>
        <select
          className="memory-location-select"
          aria-label="Filtrar eventos por categoria"
          value={category}
          onChange={(e) =>
            onChangeCategory(e.target.value as EventCategoryFilter)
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
          value={fidelity}
          onChange={(e) =>
            onChangeFidelity(e.target.value as '' | EventFidelity)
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
            checked={onlyFailures}
            onChange={(e) => onChangeOnlyFailures(e.target.checked)}
          />
          <span>Somente falhas</span>
        </label>
        <button
          type="submit"
          className="rail-action-btn rail-action-btn--primary"
          disabled={loading}
        >
          {loading ? 'Buscando…' : 'Pesquisar eventos'}
        </button>
      </form>

      {result && (
        <section className="history-card">
          <div className="ai-scope-header">
            <span className="memory-field-caption tabular">
              {result.totalMatching === 0
                ? '0 eventos encontrados'
                : `Exibindo ${result.events.length} de ${result.totalMatching} eventos (a partir do item ${result.offset + 1})`}
            </span>
            <div className="history-row-actions">
              <button
                type="button"
                className="rail-action-btn"
                disabled={loading || offset === 0}
                onClick={() => onSearch(Math.max(0, offset - pageSize))}
              >
                Anterior
              </button>
              <button
                type="button"
                className="rail-action-btn"
                disabled={loading || !result.hasMore}
                onClick={() => onSearch(offset + pageSize)}
              >
                Próxima página
              </button>
            </div>
          </div>

          {result.events.length === 0 ? (
            <p className="diagnostics-message">Nenhum evento encontrado.</p>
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
  return (
    <div className="history-section-stack">
      <section className="history-card">
        <h3 className="panel-heading">Recomendações</h3>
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
          <h3 className="panel-heading">Relatório</h3>
          <div className="history-row-actions">
            <fieldset
              className="memory-segmented"
              aria-label="Modo de exibição do relatório"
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
                Visual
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
                Raw
              </button>
            </fieldset>
            <button
              type="button"
              className="rail-action-btn"
              onClick={onCopyMarkdown}
            >
              Copiar Markdown
            </button>
            <button
              type="button"
              className="rail-action-btn rail-action-btn--primary"
              disabled={exporting}
              onClick={onExportReport}
            >
              Exportar relatório (.md)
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
