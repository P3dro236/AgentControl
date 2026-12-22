import {
  CANONICAL_EVENT_TYPES,
  type CanonicalEvent,
  maskSecrets,
  SECRET_LOOKAHEAD_CHARS,
} from '../events';
import type { PersistedEvent, SessionEventMeta } from './event-query';
import { cleanAgentMessageText } from './message-text';
import type { SessionRecord, SessionStatus } from './session';

export const SESSION_TURN_SEPARATOR = '::turn::';
const DEFAULT_MAX_SESSION_TITLE_CHARS = 64;
const MIN_WORD_BOUNDARY_RATIO = 0.6;
const MARKDOWN_HEADING_PREFIX_REGEX = /^(?:#+\s+|[-*•]\s+)+/;

export interface ParsedTurnSessionId {
  readonly baseSessionId: string;
  readonly turnEventId: string;
}

export function formatTurnSessionId(
  baseSessionId: string,
  turnEventId: string,
): string {
  return `${baseSessionId}${SESSION_TURN_SEPARATOR}${turnEventId}`;
}

export function parseTurnSessionId(
  sessionId: string,
): ParsedTurnSessionId | null {
  const idx = sessionId.indexOf(SESSION_TURN_SEPARATOR);
  if (idx <= 0) {
    return null;
  }
  const baseSessionId = sessionId.slice(0, idx);
  const turnEventId = sessionId.slice(idx + SESSION_TURN_SEPARATOR.length);
  if (
    baseSessionId.length === 0 ||
    turnEventId.length === 0 ||
    turnEventId.includes(SESSION_TURN_SEPARATOR)
  ) {
    return null;
  }
  return { baseSessionId, turnEventId };
}

function normalizePromptText(rawText: string | undefined): string | undefined {
  if (!rawText) {
    return undefined;
  }
  const cleaned = cleanAgentMessageText(rawText)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(MARKDOWN_HEADING_PREFIX_REGEX, '')
    .trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

export function deriveSessionTitleFromPrompt(
  rawText: string | undefined,
  maxChars: number = DEFAULT_MAX_SESSION_TITLE_CHARS,
): string | undefined {
  const normalized = normalizePromptText(rawText);
  if (!normalized) {
    return undefined;
  }
  const cleaned = maskSecrets(normalized.slice(0, SECRET_LOOKAHEAD_CHARS));
  const safeMax = Number.isFinite(maxChars)
    ? Math.max(12, Math.trunc(maxChars))
    : DEFAULT_MAX_SESSION_TITLE_CHARS;
  if (cleaned.length <= safeMax) {
    return cleaned;
  }
  const slice = cleaned.slice(0, safeMax);
  const lastSpace = slice.lastIndexOf(' ');
  const cut =
    lastSpace >= Math.floor(safeMax * MIN_WORD_BOUNDARY_RATIO)
      ? slice.slice(0, lastSpace)
      : slice;
  return `${cut.trimEnd()}…`;
}

export function isUserPromptEvent(event: CanonicalEvent): boolean {
  return (
    event.type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED &&
    event.actor?.kind === 'user'
  );
}

export function extractNormalizedPromptText(
  event: CanonicalEvent,
): string | undefined {
  const contentNorm =
    typeof event.data.content === 'string'
      ? normalizePromptText(event.data.content)
      : undefined;
  if (contentNorm) {
    return contentNorm;
  }
  return typeof event.data.summary === 'string'
    ? normalizePromptText(event.data.summary)
    : undefined;
}

export function extractPromptTitleFromEvent(
  event: CanonicalEvent,
  maxChars: number = DEFAULT_MAX_SESSION_TITLE_CHARS,
): string | undefined {
  const contentTitle =
    typeof event.data.content === 'string'
      ? deriveSessionTitleFromPrompt(event.data.content, maxChars)
      : undefined;
  if (contentTitle) {
    return contentTitle;
  }
  return typeof event.data.summary === 'string'
    ? deriveSessionTitleFromPrompt(event.data.summary, maxChars)
    : undefined;
}

function eventOrderRank(type: string, actorKind?: string): number {
  if (type === CANONICAL_EVENT_TYPES.SESSION_STARTED) {
    return 0;
  }
  if (
    type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED &&
    actorKind === 'user'
  ) {
    return 1;
  }
  if (
    type === CANONICAL_EVENT_TYPES.SESSION_COMPLETED ||
    type === CANONICAL_EVENT_TYPES.SESSION_FAILED
  ) {
    return 3;
  }
  return 2;
}

export interface ChronologicalEventRef {
  readonly rowSeq: number;
  readonly id: string;
  readonly occurredAt: string;
  readonly sequence?: number;
  readonly type: string;
  readonly actorKind?: string;
}

export function toChronologicalRef(
  record: PersistedEvent,
): ChronologicalEventRef {
  return {
    rowSeq: record.rowSeq,
    id: record.event.id,
    occurredAt: record.event.occurredAt,
    ...(record.event.sequence !== undefined
      ? { sequence: record.event.sequence }
      : {}),
    type: record.event.type,
    ...(record.event.actor?.kind ? { actorKind: record.event.actor.kind } : {}),
  };
}

/**
 * Ordenação cronológica total e estritamente transitiva compartilhada entre
 * particionamento de turnos e projeção de grafo:
 * tupla lexicográfica `(occurredAtMs, sequence ?? MAX_SAFE_INTEGER, eventOrderRank, rowSeq)`.
 */
export function compareChronologicalRefs(
  a: ChronologicalEventRef,
  b: ChronologicalEventRef,
): number {
  const ta = Date.parse(a.occurredAt);
  const tb = Date.parse(b.occurredAt);
  if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) {
    return ta - tb;
  }
  const sa = a.sequence ?? Number.MAX_SAFE_INTEGER;
  const sb = b.sequence ?? Number.MAX_SAFE_INTEGER;
  if (sa !== sb) {
    return sa - sb;
  }
  const rankA = eventOrderRank(a.type, a.actorKind);
  const rankB = eventOrderRank(b.type, b.actorKind);
  if (rankA !== rankB) {
    return rankA - rankB;
  }
  return a.rowSeq - b.rowSeq;
}

export interface TurnSlice {
  readonly turnEventId: string;
  readonly turnIndex: number;
  readonly totalTurns: number;
  readonly promptRef: ChronologicalEventRef;
  readonly startRef: ChronologicalEventRef;
  readonly lastRef: ChronologicalEventRef;
  readonly nextStartRef?: ChronologicalEventRef;
  readonly fromOccurredAt: string;
  readonly toOccurredAt?: string;
  readonly eventCount: number;
  readonly hasFailed: boolean;
  readonly derivedTitle?: string;
}

export interface TurnBoundaryWindow extends TurnSlice {
  readonly session: SessionRecord;
  readonly baseSessionId: string;
}

function isUserPromptRef(ref: ChronologicalEventRef): boolean {
  return (
    ref.type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED &&
    ref.actorKind === 'user'
  );
}

/**
 * Calcula fatias estruturais de turnos (1 por prompt do usuário) sem depender de `SessionRecord`,
 * mesclando apenas reenvios consecutivos com texto normalizado idêntico (sem truncamento) e
 * sem atividade intermediária.
 */
export function computeTurnSlices(
  userPromptEvents: readonly PersistedEvent[],
  sessionEventMetas?: readonly SessionEventMeta[],
): readonly TurnSlice[] {
  if (userPromptEvents.length === 0) {
    return [];
  }

  const promptById = new Map<string, PersistedEvent>();
  for (const record of userPromptEvents) {
    promptById.set(record.event.id, record);
  }

  const hasFullTimeline = Boolean(
    sessionEventMetas && sessionEventMetas.length > 0,
  );
  const timeline: ChronologicalEventRef[] = hasFullTimeline
    ? [...(sessionEventMetas ?? [])].sort(compareChronologicalRefs)
    : userPromptEvents.map(toChronologicalRef).sort(compareChronologicalRefs);

  const rawPromptIndices: number[] = [];
  for (let i = 0; i < timeline.length; i += 1) {
    const ref = timeline[i];
    if (ref && isUserPromptRef(ref) && promptById.has(ref.id)) {
      rawPromptIndices.push(i);
    }
  }
  if (rawPromptIndices.length === 0) {
    return [];
  }

  const turnStartIndices: number[] = [];
  let prevPromptNormalized: string | undefined;
  let prevPromptPos = -1;
  for (const pos of rawPromptIndices) {
    const ref = timeline[pos];
    const promptRecord = ref ? promptById.get(ref.id) : undefined;
    const normalizedText = promptRecord
      ? extractNormalizedPromptText(promptRecord.event)
      : undefined;

    let hasActivityBetween = false;
    if (prevPromptPos >= 0) {
      for (let k = prevPromptPos + 1; k < pos; k += 1) {
        const between = timeline[k];
        if (between && !isUserPromptRef(between)) {
          hasActivityBetween = true;
          break;
        }
      }
    }

    if (
      hasFullTimeline &&
      prevPromptPos >= 0 &&
      !hasActivityBetween &&
      normalizedText !== undefined &&
      normalizedText === prevPromptNormalized
    ) {
      continue;
    }
    turnStartIndices.push(pos);
    prevPromptPos = pos;
    prevPromptNormalized = normalizedText;
  }

  const totalTurns = turnStartIndices.length;
  const slices: TurnSlice[] = [];

  for (let turnIndex = 0; turnIndex < totalTurns; turnIndex += 1) {
    const promptPos = turnStartIndices[turnIndex] ?? 0;
    const sliceStart = turnIndex === 0 ? 0 : promptPos;
    const nextPromptPos =
      turnIndex + 1 < totalTurns
        ? (turnStartIndices[turnIndex + 1] ?? timeline.length)
        : timeline.length;
    const promptRef = timeline[promptPos];
    if (!promptRef) {
      continue;
    }

    const firstRef = timeline[sliceStart] ?? promptRef;
    const lastRef = timeline[nextPromptPos - 1] ?? promptRef;
    const nextStartRef =
      turnIndex + 1 < totalTurns ? timeline[nextPromptPos] : undefined;

    let hasFailed = false;
    for (let k = sliceStart; k < nextPromptPos; k += 1) {
      // Vale o último encerramento: o agente pode se recuperar de uma falha no mesmo turno.
      const type = timeline[k]?.type;
      if (type === CANONICAL_EVENT_TYPES.SESSION_FAILED) {
        hasFailed = true;
      } else if (type === CANONICAL_EVENT_TYPES.SESSION_COMPLETED) {
        hasFailed = false;
      }
    }

    const promptRecord = promptById.get(promptRef.id);
    const derivedTitle = promptRecord
      ? extractPromptTitleFromEvent(promptRecord.event)
      : undefined;

    slices.push({
      turnEventId: promptRef.id,
      turnIndex,
      totalTurns,
      promptRef,
      startRef: firstRef,
      lastRef,
      ...(nextStartRef ? { nextStartRef } : {}),
      fromOccurredAt: firstRef.occurredAt,
      ...(nextStartRef ? { toOccurredAt: nextStartRef.occurredAt } : {}),
      eventCount: nextPromptPos - sliceStart,
      hasFailed,
      ...(derivedTitle !== undefined ? { derivedTitle } : {}),
    });
  }

  return slices;
}

export function buildTurnWindows(
  baseSession: SessionRecord,
  userPromptEvents: readonly PersistedEvent[],
  sessionEventMetas?: readonly SessionEventMeta[],
): readonly TurnBoundaryWindow[] {
  const slices = computeTurnSlices(userPromptEvents, sessionEventMetas);
  if (slices.length === 0) {
    return [];
  }

  return slices.map((slice) => {
    const isLatestTurn = slice.turnIndex === slice.totalTurns - 1;

    if (slice.totalTurns === 1) {
      const resolvedTitle = baseSession.title ?? slice.derivedTitle;
      const singleSession: SessionRecord =
        resolvedTitle !== undefined
          ? { ...baseSession, title: resolvedTitle }
          : baseSession;
      return {
        ...slice,
        session: singleSession,
        baseSessionId: baseSession.id,
      };
    }

    const status: SessionStatus = isLatestTurn
      ? baseSession.status
      : slice.hasFailed
        ? 'failed'
        : 'completed';

    const turnTitle =
      slice.derivedTitle ??
      (baseSession.title
        ? `${baseSession.title} (#${slice.turnIndex + 1})`
        : `Prompt ${slice.turnIndex + 1}`);

    const lastEventAt =
      isLatestTurn &&
      Date.parse(baseSession.lastEventAt) > Date.parse(slice.lastRef.occurredAt)
        ? baseSession.lastEventAt
        : slice.lastRef.occurredAt;

    const sessionRecord: SessionRecord = {
      id: formatTurnSessionId(baseSession.id, slice.turnEventId),
      projectId: baseSession.projectId,
      harness: baseSession.harness,
      title: turnTitle,
      status,
      startedAt: slice.promptRef.occurredAt,
      ...(status !== 'running'
        ? {
            endedAt: isLatestTurn
              ? (baseSession.endedAt ?? lastEventAt)
              : lastEventAt,
          }
        : {}),
      observedLate: slice.turnIndex === 0 ? baseSession.observedLate : false,
      firstEventAt: slice.startRef.occurredAt,
      lastEventAt,
      eventCount: slice.eventCount,
      createdAt: baseSession.createdAt,
      updatedAt: isLatestTurn ? baseSession.updatedAt : lastEventAt,
    };

    return {
      ...slice,
      session: sessionRecord,
      baseSessionId: baseSession.id,
    };
  });
}

export function eventBelongsToTurnWindow(
  record: PersistedEvent,
  slice: Pick<TurnSlice, 'turnIndex' | 'startRef' | 'nextStartRef'>,
): boolean {
  const ref = toChronologicalRef(record);
  if (
    slice.turnIndex > 0 &&
    compareChronologicalRefs(ref, slice.startRef) < 0
  ) {
    return false;
  }
  if (
    slice.nextStartRef &&
    compareChronologicalRefs(ref, slice.nextStartRef) >= 0
  ) {
    return false;
  }
  return true;
}
