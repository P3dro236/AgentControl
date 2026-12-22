import { useEffect, useMemo, useRef, useState } from 'react';
import type { LoopSegment } from '../../core/domain/loop-detection';
import { useI18n } from '../../shared/i18n';
import type {
  GraphTimelineItem,
  SessionGraphModel,
} from '../../shared/ipc/contracts';
import type { GraphSelection } from '../graph/SessionGraphCanvas';

const PAGE_SIZE = 60;
/** Linhas mostradas antes do evento em foco, para dar contexto. */
const ROWS_BEFORE_FOCUS = 5;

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
    focusRef.current?.scrollIntoView?.({ block: 'center' });
    focusRef.current?.focus({ preventScroll: true });
  }, [key]);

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
                <span className="usage-row-label">{item.summary}</span>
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
