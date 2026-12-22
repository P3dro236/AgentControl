import { useCallback, useEffect, useRef, useState } from 'react';
import { cleanOptionalMessageText } from '../../core/domain/message-text';
import { useI18n } from '../../shared/i18n';
import {
  INTEGRATION_HARNESS_LABELS,
  type IntegrationHarnessId,
  type PersistedEvent,
} from '../../shared/ipc/contracts';

const EVENT_LIMIT = 100;

interface HarnessEventsSectionProps {
  readonly projectId: string;
  readonly harness: IntegrationHarnessId;
  /** Muda a cada recarga do projeto; a lista é consultada de novo. */
  readonly refreshToken: unknown;
  readonly onRefresh: () => void;
}

function summarizeEventPayload(record: PersistedEvent): string {
  const { data } = record.event;
  if (typeof data.path === 'string') {
    if (typeof data.previousPath === 'string') {
      return `${data.previousPath} → ${data.path}`;
    }
    return data.path;
  }
  if (typeof data.toolName === 'string') {
    const status = typeof data.status === 'string' ? ` (${data.status})` : '';
    return `${data.toolName}${status}`;
  }
  const cleanedSummary =
    cleanOptionalMessageText(data.summary) ??
    cleanOptionalMessageText(data.content);
  if (cleanedSummary) {
    return cleanedSummary;
  }
  if (typeof data.code === 'string') {
    return data.code;
  }
  return '—';
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toISOString().slice(11, 23);
}

/** Eventos mais recentes de um único harness no projeto. */
export function HarnessEventsSection({
  projectId,
  harness,
  refreshToken,
  onRefresh,
}: HarnessEventsSectionProps) {
  const { t } = useI18n();
  const [events, setEvents] = useState<readonly PersistedEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    const result = await bridge
      .queryEvents({ projectId, harness, order: 'desc', limit: EVENT_LIMIT })
      .catch(() => null);
    if (requestIdRef.current !== requestId) {
      return;
    }
    setFailed(!result?.ok);
    setEvents(result?.ok ? result.data : []);
  }, [projectId, harness]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshToken dispara a nova consulta.
  useEffect(() => {
    void load();
    return () => {
      requestIdRef.current += 1;
    };
  }, [load, refreshToken]);

  return (
    <section className="events-panel" aria-labelledby="events-heading">
      <div className="diagnostics-header">
        <h2 id="events-heading" className="panel-heading">
          {t(
            events?.length === EVENT_LIMIT
              ? 'monitoring.eventsHeadingRecent'
              : 'monitoring.eventsHeading',
            {
              harness: INTEGRATION_HARNESS_LABELS[harness],
              count: events?.length ?? 0,
            },
          )}
        </h2>
        <button type="button" className="rail-action-btn" onClick={onRefresh}>
          {t('common.refresh')}
        </button>
      </div>

      {failed ? (
        <p
          className="diagnostics-message diagnostics-message--error"
          role="alert"
        >
          {t('monitoring.eventsError')}
        </p>
      ) : events?.length === 0 ? (
        <p className="diagnostics-message">
          {t('monitoring.eventsEmpty', {
            harness: INTEGRATION_HARNESS_LABELS[harness],
          })}
        </p>
      ) : (
        <ul className="events-list">
          {events?.map((record) => (
            <li key={record.event.id} className="event-row">
              <span className="event-time tabular">
                {formatTime(record.event.occurredAt)}
              </span>
              <span className="event-type tabular">{record.event.type}</span>
              <span className="event-source tabular">
                {record.event.source.harness}
              </span>
              <span
                className={
                  record.event.fidelity === 'inferred'
                    ? 'fidelity-badge fidelity-badge--inferred tabular'
                    : 'fidelity-badge fidelity-badge--observed tabular'
                }
              >
                {record.event.fidelity === 'inferred'
                  ? t('common.inferredCap')
                  : t('common.observed')}
              </span>
              <span className="event-summary tabular">
                {summarizeEventPayload(record)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
