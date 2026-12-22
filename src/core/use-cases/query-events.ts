import type {
  EventQueryFilter,
  PersistedEvent,
  SessionDelegationLink,
} from '../domain/event-query';
import type { SessionRecord } from '../domain/session';
import {
  buildDelegationGraph,
  computeEffectivelyRunningIds,
  findTurnIndicesWithRunningChildren,
  normalizeDelegationLinks,
} from '../domain/session-delegations';
import type { KnownSubagentMetadata } from '../domain/session-graph';
import {
  buildTurnWindows,
  compareChronologicalRefs,
  computeTurnSlices,
  eventBelongsToTurnWindow,
  isUserPromptEvent,
  parseTurnSessionId,
  type TurnSlice,
  toChronologicalRef,
} from '../domain/session-turns';
import { CANONICAL_EVENT_TYPES } from '../events/canonical-event';
import type {
  EventRepositoryPort,
  SessionRepositoryPort,
} from '../ports/persistence-port';

const DEFAULT_LIMIT = 100;
const MIN_LIMIT = 1;
const MAX_LIMIT = 500;
const SCAN_PAGE_SIZE = 500;
const MAX_FALLBACK_SCAN_EVENTS = 25_000;
const EMPTY_STUB_MAX_EVENTS = 10;

const LIFECYCLE_OR_DIAGNOSTIC_TYPES = new Set<string>([
  CANONICAL_EVENT_TYPES.ADAPTER_DIAGNOSTIC,
  CANONICAL_EVENT_TYPES.SESSION_STARTED,
  CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
  CANONICAL_EVENT_TYPES.SESSION_FAILED,
  CANONICAL_EVENT_TYPES.PHASE_CHANGED,
]);

export function queryAllEventsByType(
  events: EventRepositoryPort,
  projectId: string,
  type: string,
  sessionId?: string,
): PersistedEvent[] {
  const collected: PersistedEvent[] = [];
  let afterRowSeq = 0;

  while (collected.length < MAX_FALLBACK_SCAN_EVENTS) {
    const remaining = MAX_FALLBACK_SCAN_EVENTS - collected.length;
    const limit = Math.min(SCAN_PAGE_SIZE, remaining);
    const batch = events.query({
      projectId,
      ...(sessionId !== undefined ? { sessionId } : {}),
      type,
      afterRowSeq,
      limit,
    });
    if (batch.length === 0) {
      break;
    }
    collected.push(...batch);
    const last = batch.at(-1);
    if (!last || batch.length < limit) {
      break;
    }
    afterRowSeq = last.rowSeq;
  }

  return collected;
}

export function loadSessionDelegations(
  events: EventRepositoryPort,
  projectId: string,
): readonly SessionDelegationLink[] {
  if (events.listSessionDelegations) {
    return normalizeDelegationLinks(events.listSessionDelegations(projectId));
  }
  const delegatedEvents = queryAllEventsByType(
    events,
    projectId,
    CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
  );
  const rawLinks: SessionDelegationLink[] = [];
  for (const record of delegatedEvents) {
    const parentId = record.event.sessionId;
    const toId = record.event.data.toAgentId;
    if (typeof parentId === 'string' && typeof toId === 'string') {
      rawLinks.push({
        parentSessionId: parentId,
        childAgentId: toId,
        occurredAt: record.event.occurredAt,
        ...(record.event.sequence !== undefined
          ? { sequence: record.event.sequence }
          : {}),
        rowSeq: record.rowSeq,
      });
    }
  }
  return normalizeDelegationLinks(rawLinks);
}

function readTrimmed(value: unknown): string | undefined {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed.length > 0 ? trimmed : undefined;
}

/** Papel e tipo dos subagentes que `sessionId` criou, pelos eventos de delegação. */
export function loadKnownSubagentLabels(
  events: EventRepositoryPort,
  projectId: string,
  sessionId: string,
): ReadonlyMap<string, KnownSubagentMetadata> {
  const labels = new Map<string, KnownSubagentMetadata>();
  const delegations = queryAllEventsByType(
    events,
    projectId,
    CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
    sessionId,
  );
  for (const { event } of delegations) {
    const childId = readTrimmed(event.data.toAgentId);
    const role = readTrimmed(event.data.role);
    const typeName = readTrimmed(event.data.typeName);
    if (childId && (role || typeName)) {
      labels.set(childId, {
        ...(role ? { label: role } : {}),
        ...(typeName ? { sublabel: typeName } : {}),
      });
    }
  }
  return labels;
}

export function loadUserPromptEvents(
  events: EventRepositoryPort,
  projectId: string,
  sessionId?: string,
): readonly PersistedEvent[] {
  if (events.listUserPromptEvents) {
    return events.listUserPromptEvents(projectId, sessionId);
  }
  return queryAllEventsByType(
    events,
    projectId,
    CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
    sessionId,
  ).filter((record) => isUserPromptEvent(record.event));
}

export function resolveSessionTurnSlice(
  events: EventRepositoryPort,
  projectId: string,
  baseSessionId: string,
  turnEventId: string,
): TurnSlice | null {
  const userPrompts = loadUserPromptEvents(events, projectId, baseSessionId);
  if (userPrompts.length === 0) {
    return null;
  }
  const metas = events.listSessionEventMetas?.(projectId, baseSessionId);
  const slices = computeTurnSlices(userPrompts, metas);
  return slices.find((slice) => slice.turnEventId === turnEventId) ?? null;
}

function normalizeIsoTimestamp(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? value : new Date(ms).toISOString();
}

function intersectTimeBounds(
  filterFrom: string | undefined,
  filterTo: string | undefined,
  windowFrom: string,
  windowTo: string | undefined,
): {
  readonly empty: boolean;
  readonly fromOccurredAt?: string;
  readonly toOccurredAt?: string;
} {
  const normFilterFrom = normalizeIsoTimestamp(filterFrom);
  const normFilterTo = normalizeIsoTimestamp(filterTo);
  const normWindowFrom = normalizeIsoTimestamp(windowFrom) ?? windowFrom;
  const normWindowTo = normalizeIsoTimestamp(windowTo);

  let effectiveFrom: string | undefined = normWindowFrom;
  if (normFilterFrom !== undefined) {
    const fMs = Date.parse(normFilterFrom);
    const wMs = Date.parse(normWindowFrom);
    if (!Number.isNaN(fMs) && !Number.isNaN(wMs)) {
      effectiveFrom = fMs >= wMs ? normFilterFrom : normWindowFrom;
    } else if (normFilterFrom >= normWindowFrom) {
      effectiveFrom = normFilterFrom;
    } else {
      effectiveFrom = normWindowFrom;
    }
  }

  let effectiveTo: string | undefined = normWindowTo;
  if (normFilterTo !== undefined) {
    if (normWindowTo === undefined) {
      effectiveTo = normFilterTo;
    } else {
      const fMs = Date.parse(normFilterTo);
      const wMs = Date.parse(normWindowTo);
      if (!Number.isNaN(fMs) && !Number.isNaN(wMs)) {
        effectiveTo = fMs <= wMs ? normFilterTo : normWindowTo;
      } else if (normFilterTo <= normWindowTo) {
        effectiveTo = normFilterTo;
      } else {
        effectiveTo = normWindowTo;
      }
    }
  }

  if (effectiveFrom !== undefined && effectiveTo !== undefined) {
    const startMs = Date.parse(effectiveFrom);
    const endMs = Date.parse(effectiveTo);
    const isEmpty =
      !Number.isNaN(startMs) && !Number.isNaN(endMs)
        ? startMs > endMs
        : effectiveFrom > effectiveTo;
    if (isEmpty) {
      return { empty: true };
    }
  }

  return {
    empty: false,
    ...(effectiveFrom !== undefined ? { fromOccurredAt: effectiveFrom } : {}),
    ...(effectiveTo !== undefined ? { toOccurredAt: effectiveTo } : {}),
  };
}

export class QueryEventsUseCase {
  readonly #events: EventRepositoryPort;

  constructor(events: EventRepositoryPort) {
    this.#events = events;
  }

  execute(filter: EventQueryFilter): readonly PersistedEvent[] {
    if (filter.projectId.trim().length === 0) {
      throw new Error(
        'O campo projectId é obrigatório para consultar eventos.',
      );
    }

    const rawLimit = filter.limit ?? DEFAULT_LIMIT;
    const safeLimit = Number.isFinite(rawLimit) ? rawLimit : DEFAULT_LIMIT;
    const clampedLimit = Math.min(
      MAX_LIMIT,
      Math.max(MIN_LIMIT, Math.trunc(safeLimit)),
    );

    const normalizedFrom = normalizeIsoTimestamp(filter.fromOccurredAt);
    const normalizedTo = normalizeIsoTimestamp(filter.toOccurredAt);
    const normalizedFilter: EventQueryFilter = {
      ...filter,
      ...(normalizedFrom !== undefined
        ? { fromOccurredAt: normalizedFrom }
        : {}),
      ...(normalizedTo !== undefined ? { toOccurredAt: normalizedTo } : {}),
    };

    const parsedTurn =
      normalizedFilter.sessionId !== undefined
        ? parseTurnSessionId(normalizedFilter.sessionId)
        : null;
    if (!parsedTurn) {
      return this.#events.query({
        ...normalizedFilter,
        limit: clampedLimit,
      });
    }

    const { baseSessionId, turnEventId } = parsedTurn;
    const targetSlice = resolveSessionTurnSlice(
      this.#events,
      normalizedFilter.projectId,
      baseSessionId,
      turnEventId,
    );
    if (!targetSlice) {
      return [];
    }

    const bounds = intersectTimeBounds(
      normalizedFilter.fromOccurredAt,
      normalizedFilter.toOccurredAt,
      targetSlice.fromOccurredAt,
      targetSlice.toOccurredAt,
    );
    if (bounds.empty) {
      return [];
    }

    // Modo incremental por afterRowSeq: pagina em rowid_seq ASC ate preencher clampedLimit.
    if (normalizedFilter.afterRowSeq !== undefined) {
      const matched: PersistedEvent[] = [];
      let cursorAfterRowSeq = normalizedFilter.afterRowSeq;
      while (matched.length < clampedLimit) {
        const batch = this.#events.query({
          ...normalizedFilter,
          sessionId: baseSessionId,
          ...(bounds.fromOccurredAt !== undefined
            ? { fromOccurredAt: bounds.fromOccurredAt }
            : {}),
          ...(bounds.toOccurredAt !== undefined
            ? { toOccurredAt: bounds.toOccurredAt }
            : {}),
          afterRowSeq: cursorAfterRowSeq,
          limit: SCAN_PAGE_SIZE,
        });
        if (batch.length === 0) {
          break;
        }
        for (const record of batch) {
          if (eventBelongsToTurnWindow(record, targetSlice)) {
            matched.push(record);
            if (matched.length >= clampedLimit) {
              break;
            }
          }
        }
        const last = batch.at(-1);
        if (!last || batch.length < SCAN_PAGE_SIZE) {
          break;
        }
        cursorAfterRowSeq = last.rowSeq;
      }
      return matched;
    }

    // Caminho rapido para desc: evita perder eventos recentes em turnos com >25k registros.
    // Usa clampedLimit + 1 para que limit === MAX_LIMIT (500) tambem ative o fast path.
    if (normalizedFilter.order === 'desc') {
      const descLimit = Math.max(SCAN_PAGE_SIZE, clampedLimit + 1);
      const descBatch = this.#events.query({
        ...normalizedFilter,
        sessionId: baseSessionId,
        ...(bounds.fromOccurredAt !== undefined
          ? { fromOccurredAt: bounds.fromOccurredAt }
          : {}),
        ...(bounds.toOccurredAt !== undefined
          ? { toOccurredAt: bounds.toOccurredAt }
          : {}),
        order: 'desc',
        limit: descLimit,
      });
      const isNonIncreasing = descBatch.every((record, index) => {
        if (index === 0) {
          return true;
        }
        const prev = descBatch[index - 1];
        if (!prev) {
          return true;
        }
        const prevMs = Date.parse(prev.event.occurredAt);
        const curMs = Date.parse(record.event.occurredAt);
        if (!Number.isNaN(prevMs) && !Number.isNaN(curMs)) {
          return prevMs >= curMs;
        }
        return prev.event.occurredAt >= record.event.occurredAt;
      });
      if (isNonIncreasing) {
        if (descBatch.length < descLimit) {
          const descMatched = descBatch
            .filter((record) => eventBelongsToTurnWindow(record, targetSlice))
            .sort(
              (a, b) =>
                -compareChronologicalRefs(
                  toChronologicalRef(a),
                  toChronologicalRef(b),
                ),
            );
          return descMatched.slice(0, clampedLimit);
        }
        const oldest = descBatch.at(-1);
        if (oldest) {
          const oldestMs = Date.parse(oldest.event.occurredAt);
          const strictlyNewer = descBatch.filter((record) => {
            if (!eventBelongsToTurnWindow(record, targetSlice)) {
              return false;
            }
            const curMs = Date.parse(record.event.occurredAt);
            if (!Number.isNaN(curMs) && !Number.isNaN(oldestMs)) {
              return curMs > oldestMs;
            }
            return record.event.occurredAt > oldest.event.occurredAt;
          });
          if (strictlyNewer.length >= clampedLimit) {
            strictlyNewer.sort(
              (a, b) =>
                -compareChronologicalRefs(
                  toChronologicalRef(a),
                  toChronologicalRef(b),
                ),
            );
            return strictlyNewer.slice(0, clampedLimit);
          }
        }
      }
    }

    // Modo ordenado (asc/desc) sobre a janela temporal do turno: coleta paginando por rowid_seq
    // sem truncamento nas fronteiras de segundo e aplica a ordenacao solicitada.
    const matched: PersistedEvent[] = [];
    let cursorAfterRowSeq = 0;
    while (matched.length < MAX_FALLBACK_SCAN_EVENTS) {
      const batch = this.#events.query({
        ...normalizedFilter,
        sessionId: baseSessionId,
        ...(bounds.fromOccurredAt !== undefined
          ? { fromOccurredAt: bounds.fromOccurredAt }
          : {}),
        ...(bounds.toOccurredAt !== undefined
          ? { toOccurredAt: bounds.toOccurredAt }
          : {}),
        afterRowSeq: cursorAfterRowSeq,
        limit: SCAN_PAGE_SIZE,
      });
      if (batch.length === 0) {
        break;
      }
      for (const record of batch) {
        if (eventBelongsToTurnWindow(record, targetSlice)) {
          matched.push(record);
        }
      }
      const last = batch.at(-1);
      if (!last || batch.length < SCAN_PAGE_SIZE) {
        break;
      }
      cursorAfterRowSeq = last.rowSeq;
    }

    matched.sort((a, b) => {
      const cmp = compareChronologicalRefs(
        toChronologicalRef(a),
        toChronologicalRef(b),
      );
      return normalizedFilter.order === 'desc' ? -cmp : cmp;
    });
    return matched.slice(0, clampedLimit);
  }
}

export class ListSessionsUseCase {
  readonly #sessions: SessionRepositoryPort;
  readonly #events?: EventRepositoryPort;

  constructor(sessions: SessionRepositoryPort, events?: EventRepositoryPort) {
    this.#sessions = sessions;
    this.#events = events;
  }

  execute(projectId: string): readonly SessionRecord[] {
    if (projectId.trim().length === 0) {
      throw new Error('O campo projectId é obrigatório para listar sessões.');
    }
    const rawSessions = this.#sessions.listByProject(projectId);
    if (!this.#events || rawSessions.length === 0) {
      return rawSessions;
    }

    // 1. Grafo unificado de delegações (ignora self-loops, oculta subagentes e propaga status `running` transitivamente).
    const delegationGraph = buildDelegationGraph(
      loadSessionDelegations(this.#events, projectId),
    );
    const rawRunningIds = new Set<string>(
      rawSessions
        .filter((session) => session.status === 'running')
        .map((session) => session.id),
    );
    const effectivelyRunningIds = computeEffectivelyRunningIds(
      delegationGraph,
      rawRunningIds,
    );

    // 2. Apenas prompts reais do usuario (actor_kind = 'user') sem carregar mensagens de sistema/subagente.
    const userPromptEvents = loadUserPromptEvents(this.#events, projectId);
    const userPromptsBySession = new Map<string, PersistedEvent[]>();
    for (const record of userPromptEvents) {
      const sid = record.event.sessionId;
      if (!sid) {
        continue;
      }
      const list = userPromptsBySession.get(sid) ?? [];
      list.push(record);
      userPromptsBySession.set(sid, list);
    }

    // 3. Estatisticas leves por sessao para identificar subagentes orfaos e stubs apenas diagnosticos
    // sem acoplar a strings internas de adaptador e sem ocultar sessoes tardias com atividade propria.
    const visibilityStats =
      this.#events.listSessionVisibilityStats?.(projectId);

    const promoteToRunning = (record: SessionRecord): SessionRecord => {
      if (record.status === 'running') {
        return record;
      }
      const { endedAt: _endedAt, ...rest } = record;
      return { ...rest, status: 'running' };
    };

    const expanded: SessionRecord[] = [];
    for (const session of rawSessions) {
      const userPrompts = userPromptsBySession.get(session.id) ?? [];
      if (
        userPrompts.length === 0 &&
        delegationGraph.delegatedSubagentIds.has(session.id)
      ) {
        continue;
      }

      if (userPrompts.length === 0) {
        const effectiveSession = effectivelyRunningIds.has(session.id)
          ? promoteToRunning(session)
          : session;
        if (
          this.#shouldHidePromptlessSession(
            projectId,
            effectiveSession,
            visibilityStats,
          )
        ) {
          continue;
        }
        expanded.push(effectiveSession);
        continue;
      }

      const metas =
        userPrompts.length >= 2
          ? this.#events.listSessionEventMetas?.(projectId, session.id)
          : undefined;
      const windows = buildTurnWindows(session, userPrompts, metas);
      if (windows.length === 0) {
        expanded.push(
          effectivelyRunningIds.has(session.id)
            ? promoteToRunning(session)
            : session,
        );
        continue;
      }

      // Em sessões multi-turno, promove apenas o(s) turno(s) que delegaram subagente(s) efetivamente ativos
      // (alinhado 1:1 com GetSessionGraphUseCase, evitando falso positivo em turnos posteriores concluídos).
      const parentLinks = delegationGraph.linksByParent.get(session.id) ?? [];
      const activeTurnIndices = findTurnIndicesWithRunningChildren(
        windows,
        parentLinks,
        effectivelyRunningIds,
      );

      for (const window of windows) {
        const shouldRun =
          activeTurnIndices.has(window.turnIndex) ||
          (windows.length === 1 && effectivelyRunningIds.has(session.id));
        expanded.push(
          shouldRun ? promoteToRunning(window.session) : window.session,
        );
      }
    }

    expanded.sort((a, b) => {
      const cmp = b.lastEventAt.localeCompare(a.lastEventAt);
      return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
    });
    return expanded;
  }

  #shouldHidePromptlessSession(
    projectId: string,
    session: SessionRecord,
    visibilityStats?: ReadonlyMap<
      string,
      {
        readonly hasNonDiagnosticActivity: boolean;
        readonly hasSessionStarted: boolean;
        readonly hasDiagnostic: boolean;
        readonly firstEventType?: string;
        readonly firstEventActorKind?: string;
      }
    >,
  ): boolean {
    const stats = visibilityStats?.get(session.id);
    if (stats) {
      // Subagente orfao: primeiro evento de atividade da sessao e uma mensagem inbound de subagent/pai
      // (ignora `session.started`/`adapter.diagnostic`/`phase.changed` que podem chegar antes via hook).
      if (
        stats.firstEventType === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED &&
        stats.firstEventActorKind === 'subagent'
      ) {
        return true;
      }
      // Stub vazio apenas de diagnostico + encerramento (sem session.started nem atividade de ferramenta/mensagem).
      if (
        session.eventCount <= EMPTY_STUB_MAX_EVENTS &&
        stats.hasDiagnostic &&
        !stats.hasSessionStarted &&
        !stats.hasNonDiagnosticActivity
      ) {
        return true;
      }
      return false;
    }

    if (!this.#events) {
      return false;
    }
    const sample = this.#events.query({
      projectId,
      sessionId: session.id,
      order: 'asc',
      limit: EMPTY_STUB_MAX_EVENTS + 1,
    });
    if (sample.length === 0) {
      return false;
    }
    const first =
      sample.find(
        (record) =>
          record.event.type !== CANONICAL_EVENT_TYPES.SESSION_STARTED &&
          record.event.type !== CANONICAL_EVENT_TYPES.ADAPTER_DIAGNOSTIC &&
          record.event.type !== CANONICAL_EVENT_TYPES.PHASE_CHANGED,
      )?.event ?? sample[0]?.event;
    if (
      first?.type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED &&
      first.actor?.kind === 'subagent'
    ) {
      return true;
    }
    const hasDiagnostic = sample.some(
      (record) =>
        record.event.type === CANONICAL_EVENT_TYPES.ADAPTER_DIAGNOSTIC,
    );
    const hasSessionStarted = sample.some(
      (record) => record.event.type === CANONICAL_EVENT_TYPES.SESSION_STARTED,
    );
    const hasNonDiagnosticActivity = sample.some(
      (record) => !LIFECYCLE_OR_DIAGNOSTIC_TYPES.has(record.event.type),
    );
    return (
      session.eventCount <= EMPTY_STUB_MAX_EVENTS &&
      hasDiagnostic &&
      !hasSessionStarted &&
      !hasNonDiagnosticActivity
    );
  }
}
