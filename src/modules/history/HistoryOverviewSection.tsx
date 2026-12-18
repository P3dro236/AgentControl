import { useMemo } from 'react';
import { formatDurationKindLabel } from '../../core/domain/history-analytics';
import type { ProjectAnalyticsOverview } from '../../shared/ipc/contracts';
import {
  FAILURE_CATEGORY_LABELS,
  formatDurationMs,
  formatPercent,
  formatShortIso,
} from './history-formatters';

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
      <p className="history-insight-text">
        Recorte com{' '}
        <strong className="tabular">{overview.matchingSessionCount}</strong> de{' '}
        <strong className="tabular">{overview.totalSessionsInProject}</strong>{' '}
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
          Varredura analítica truncada nos 25.000 eventos mais recentes. Aplique
          filtros de data para inspecionar períodos completos.
        </p>
      )}

      <section
        className="history-kpi-strip"
        aria-label="Indicadores principais do recorte"
      >
        <div className="history-kpi-cell history-kpi-cell--primary">
          <span className="memory-field-caption">Sessões no recorte</span>
          <strong className="history-kpi-value history-kpi-value--primary tabular">
            {overview.matchingSessionCount}
          </strong>
          <span className="tree-file-meta tabular">
            {overview.completedSessions} ok · {overview.failedSessions} falha ·{' '}
            {overview.runningSessions} ativa
          </span>
        </div>
        <div className="history-kpi-cell">
          <span className="memory-field-caption">Duração (mediana)</span>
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
          <span className="memory-field-caption">Agentes / Diagnósticos</span>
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
          <section
            className="history-table-wrap"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable table region must be keyboard-focusable
            tabIndex={0}
            aria-label="Tabela de ferramentas"
          >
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
        <h3 className="panel-heading">Sessões no recorte</h3>
        {confirmDeleteId && (
          <div className="memory-confirm-bar" role="alert">
            <span>
              Excluir permanentemente a sessão{' '}
              <code className="tabular">{confirmDeleteId}</code> e os eventos
              associados? Esta ação não pode ser desfeita.
            </span>
            <div className="memory-confirm-actions">
              <button
                type="button"
                className="rail-action-btn rail-action-btn--primary"
                disabled={deletingId !== null}
                onClick={() => onConfirmDelete(confirmDeleteId)}
              >
                {deletingId === confirmDeleteId
                  ? 'Excluindo…'
                  : 'Confirmar exclusão'}
              </button>
              <button
                type="button"
                className="rail-action-btn"
                disabled={deletingId !== null}
                onClick={onCancelDelete}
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
          <section
            className="history-table-wrap"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable table region must be keyboard-focusable
            tabIndex={0}
            aria-label="Tabela de sessões"
          >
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
                  const omitted = Boolean(item.eventsOmittedByTruncation);
                  return (
                    <tr key={s.id}>
                      <th scope="row">
                        <div className="history-session-title">
                          <span>{s.title ?? s.id}</span>
                          <span className="tree-file-meta tabular">
                            {s.harness} · {formatShortIso(s.lastEventAt)}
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
                        {omitted ? (
                          <span className="tree-file-meta">— (truncado)</span>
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
                            Ver grafo
                          </button>
                          <button
                            type="button"
                            className="rail-action-btn"
                            onClick={() => onSelectBase(s.id)}
                          >
                            Base (A)
                          </button>
                          <button
                            type="button"
                            className="rail-action-btn"
                            onClick={() => onSelectCandidate(s.id)}
                          >
                            Comparar (B)
                          </button>
                          <button
                            type="button"
                            className="rail-action-btn"
                            onClick={() => onRequestDelete(s.id)}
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
          </section>
        )}
      </section>

      {overview.failures.length > 0 && (
        <section className="history-card">
          <h3 className="panel-heading">
            Falhas e diagnósticos recentes (
            <span className="tabular">{overview.failures.length}</span>)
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
    </div>
  );
}
