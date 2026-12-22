import { useEffect, useMemo, useRef, useState } from 'react';
import type { LoopSegment } from '../../core/domain/loop-detection';
import { CANONICAL_EVENT_TYPES } from '../../core/events/canonical-event';
import { type TranslationKey, useI18n } from '../../shared/i18n';
import type {
  GraphTimelineItem,
  SessionGraphModel,
} from '../../shared/ipc/contracts';
import type { GraphSelection } from '../graph/SessionGraphCanvas';

const PAGE_SIZE = 60;
/** Linhas mostradas antes do evento em foco, para dar contexto. */
const ROWS_BEFORE_FOCUS = 5;

/** Eventos sem entrada aqui, como mensagens, mostram o próprio resumo. */
const EVENT_LABEL_KEYS: Readonly<Record<string, TranslationKey>> = {
  [CANONICAL_EVENT_TYPES.SESSION_STARTED]: 'usage.event.sessionStarted',
  [CANONICAL_EVENT_TYPES.SESSION_UPDATED]: 'usage.event.sessionUpdated',
  [CANONICAL_EVENT_TYPES.SESSION_COMPLETED]: 'usage.event.sessionCompleted',
  [CANONICAL_EVENT_TYPES.SESSION_FAILED]: 'usage.event.sessionFailed',
  [CANONICAL_EVENT_TYPES.AGENT_STARTED]: 'usage.event.agentStarted',
  [CANONICAL_EVENT_TYPES.AGENT_COMPLETED]: 'usage.event.agentCompleted',
  [CANONICAL_EVENT_TYPES.AGENT_FAILED]: 'usage.event.agentFailed',
  [CANONICAL_EVENT_TYPES.AGENT_DELEGATED]: 'usage.event.delegated',
  [CANONICAL_EVENT_TYPES.TOOL_STARTED]: 'usage.event.toolStarted',
  [CANONICAL_EVENT_TYPES.TOOL_COMPLETED]: 'usage.event.toolCompleted',
  [CANONICAL_EVENT_TYPES.TOOL_FAILED]: 'usage.event.toolFailed',
  [CANONICAL_EVENT_TYPES.FILE_CREATED]: 'usage.event.fileCreated',
  [CANONICAL_EVENT_TYPES.FILE_MODIFIED]: 'usage.event.fileModified',
  [CANONICAL_EVENT_TYPES.FILE_DELETED]: 'usage.event.fileDeleted',
  [CANONICAL_EVENT_TYPES.FILE_RENAMED]: 'usage.event.fileRenamed',
};

function needsSubject(type: string): boolean {
  return /^(?:tool|file)\.|^agent\.delegated$/.test(type);
}

/** Rola só o painel: `scrollIntoView` moveria também a janela do aplicativo. */
function scrollToCenter(row: HTMLElement): void {
  const panel = row.closest<HTMLElement>('.usage-body');
  if (!panel) {
    return;
  }
  const rowBox = row.getBoundingClientRect();
  const panelBox = panel.getBoundingClientRect();
  panel.scrollTop +=
    rowBox.top - panelBox.top - (panelBox.height - rowBox.height) / 2;
}

interface TimelineRange {
  readonly key: string;
  readonly start: number;
  readonly end: number;
}

function findSelection(
  graph: SessionGraphModel,
  item: GraphTimelineItem,
): GraphSelection | null {
  const tool = graph.tools.find(({ invocations }) =>
    invocations.some(({ eventId }) => eventId === item.eventId),
  );
  if (tool) {
    return { kind: 'tool', id: tool.id };
  }
  const message = graph.messages.find(
    ({ eventId }) => eventId === item.eventId,
  );
  const edge = message
    ? graph.edges.find(({ messageIds }) => messageIds.includes(message.id))
    : undefined;
  if (edge) {
    const { id, fromNodeId, toNodeId } = edge;
    return { kind: 'edge', id, fromNodeId, toNodeId };
  }
  return graph.actors.some(({ id }) => id === item.actorId) && item.actorId
    ? { kind: 'actor', id: item.actorId }
    : null;
}

function initialRange(key: string, focusIndex: number): TimelineRange {
  const start = Math.max(0, focusIndex - ROWS_BEFORE_FOCUS);
  return { key, start, end: start + PAGE_SIZE };
}

interface SessionTimelineProps {
  readonly graph: SessionGraphModel;
  readonly loops: readonly LoopSegment[];
  readonly focusedEventId: string | null;
  readonly onSelect: (selection: GraphSelection) => void;
}

/** Eventos da sessão em ordem, com os trechos em loop destacados. */
export function SessionTimeline({
  graph,
  loops,
  focusedEventId,
  onSelect,
}: SessionTimelineProps) {
  const { t } = useI18n();
  const { timeline } = graph;
  const focusRef = useRef<HTMLButtonElement | null>(null);
  const loopEventIds = useMemo(
    () => new Set(loops.flatMap(({ eventIds }) => eventIds)),
    [loops],
  );
  const focusIndex = timeline.findIndex(
    ({ eventId }) => eventId === focusedEventId,
  );
  const key = `${graph.session?.id ?? ''}:${focusIndex >= 0 ? focusedEventId : ''}`;
  const [storedRange, setRange] = useState(() => initialRange(key, focusIndex));
  const range =
    storedRange.key === key ? storedRange : initialRange(key, focusIndex);
  const rows = timeline.slice(range.start, range.end);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` muda quando o foco passa para outro evento
  useEffect(() => {
    const row = focusRef.current;
    if (row) {
      scrollToCenter(row);
      row.focus({ preventScroll: true });
    }
  }, [key]);

  const describe = ({ type, summary, subject }: GraphTimelineItem) => {
    const labelKey = EVENT_LABEL_KEYS[type];
    return labelKey && (subject || !needsSubject(type))
      ? t(labelKey, { subject: subject ?? '' })
      : summary;
  };

  if (timeline.length === 0) {
    return <p className="usage-note">{t('usage.timelineEmpty')}</p>;
  }
  return (
    <>
      {range.start > 0 && (
        <button
          type="button"
          className="rail-link-btn usage-link"
          onClick={() =>
            setRange({ ...range, start: Math.max(0, range.start - PAGE_SIZE) })
          }
        >
          {t('usage.timelineEarlier', { count: range.start })}
        </button>
      )}
      <ol className="usage-timeline">
        {rows.map((item) => {
          const isFocused = item.eventId === focusedEventId;
          const repeats = loopEventIds.has(item.eventId);
          const inLoop = loops.some(
            ({ startedAt, endedAt }) =>
              item.occurredAt >= startedAt && item.occurredAt <= endedAt,
          );
          const selection = findSelection(graph, item);
          const label = describe(item);
          return (
            <li key={item.eventId}>
              <button
                ref={isFocused ? focusRef : undefined}
                type="button"
                className={[
                  'usage-event',
                  inLoop ? 'usage-event--loop' : '',
                  isFocused ? 'usage-event--focused' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                aria-current={isFocused || undefined}
                aria-disabled={selection === null || undefined}
                onClick={() => {
                  if (selection) {
                    onSelect(selection);
                  }
                }}
              >
                <span className="tabular usage-event-time">
                  {item.occurredAt.slice(11, 19)}
                </span>
                <span className="usage-row-label" title={label}>
                  {label}
                </span>
                {repeats && (
                  <span className="usage-event-mark">
                    <span aria-hidden="true">↻</span>
                    <span className="sr-only">{t('usage.timelineRepeat')}</span>
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
      {range.end < timeline.length && (
        <button
          type="button"
          className="rail-link-btn usage-link"
          onClick={() => setRange({ ...range, end: range.end + PAGE_SIZE })}
        >
          {t('usage.timelineLater', { count: timeline.length - range.end })}
        </button>
      )}
    </>
  );
}
