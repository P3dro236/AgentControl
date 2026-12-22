import type { PersistedEvent } from '../domain/event-query';
import type { AppLocaleId } from '../domain/locale';
import { listProjectRoots } from '../domain/project';
import type { SessionRecord, SessionStatus } from '../domain/session';
import {
  buildDelegationGraph,
  computeDescendantEffectiveStatuses,
} from '../domain/session-delegations';
import {
  type KnownSubagentMetadata,
  projectSessionGraph,
  type SessionGraphModel,
} from '../domain/session-graph';
import {
  buildTurnWindows,
  compareChronologicalRefs,
  eventBelongsToTurnWindow,
  extractPromptTitleFromEvent,
  isUserPromptEvent,
  parseTurnSessionId,
  type TurnSlice,
  toChronologicalRef,
} from '../domain/session-turns';
import { CANONICAL_EVENT_TYPES } from '../events/canonical-event';
import type { PersistencePort } from '../ports/persistence-port';
import {
  loadSessionDelegations,
  loadUserPromptEvents,
  queryAllEventsByType,
} from './query-events';

const PAGE_SIZE = 500;
const MAX_SESSION_GRAPH_EVENTS = 5_000;
const FILE_EVENT_LIMIT_PER_TYPE = 200;
const CHILD_ANSWER_SCAN_LIMIT = 20;
const ANSWER_COMPARED_CHARS = 200;

const FILE_EVENT_TYPES = [
  CANONICAL_EVENT_TYPES.FILE_CREATED,
  CANONICAL_EVENT_TYPES.FILE_MODIFIED,
  CANONICAL_EVENT_TYPES.FILE_DELETED,
  CANONICAL_EVENT_TYPES.FILE_RENAMED,
] as const;

export interface GetSessionGraphInput {
  readonly projectId: string;
  readonly sessionId: string;
  readonly locale?: AppLocaleId;
}

function comparableMessageText({ event }: PersistedEvent): string {
  const text = event.data.content ?? event.data.summary;
  return typeof text === 'string'
    ? text.replace(/\s+/g, ' ').trim().slice(0, ANSWER_COMPARED_CHARS)
    : '';
}

export class GetSessionGraphUseCase {
  readonly #persistence: PersistencePort;

  constructor(persistence: PersistencePort) {
    this.#persistence = persistence;
  }

  execute(input: GetSessionGraphInput): SessionGraphModel | null {
    const project = this.#persistence.projects.findById(input.projectId);
    if (!project) {
      return null;
    }

    const parsedTurn = parseTurnSessionId(input.sessionId);
    const baseSessionId = parsedTurn
      ? parsedTurn.baseSessionId
      : input.sessionId;
    const baseSession = this.#persistence.sessions.findById(baseSessionId);
    if (!baseSession || baseSession.projectId !== project.id) {
      return null;
    }

    const projectFileEvents = this.#loadProjectFileEvents(project.id);

    if (!parsedTurn) {
      const { events, isTruncated } = this.#loadLatestSessionEvents(
        project.id,
        baseSession.id,
      );
      let firstUserPrompt: PersistedEvent | undefined;
      const promptPool = isTruncated
        ? loadUserPromptEvents(
            this.#persistence.events,
            project.id,
            baseSession.id,
          )
        : events;
      for (const record of promptPool) {
        if (!isUserPromptEvent(record.event)) {
          continue;
        }
        if (
          !firstUserPrompt ||
          compareChronologicalRefs(
            toChronologicalRef(record),
            toChronologicalRef(firstUserPrompt),
          ) < 0
        ) {
          firstUserPrompt = record;
        }
      }
      const derivedTitle = firstUserPrompt
        ? extractPromptTitleFromEvent(firstUserPrompt.event)
        : undefined;
      const knownSubagentLabels = isTruncated
        ? this.#loadKnownSubagentLabels(project.id, baseSession.id)
        : undefined;
      const childSessionStatuses = this.#loadChildSessionStatuses(
        project.id,
        baseSession.id,
        events,
        { includeAllDescendants: isTruncated },
      );
      const titledSession: SessionRecord =
        !baseSession.title && derivedTitle
          ? { ...baseSession, title: derivedTitle }
          : baseSession;
      const resolvedSession = this.#promoteSessionIfRunningChild(
        titledSession,
        childSessionStatuses,
      );

      return projectSessionGraph({
        projectId: project.id,
        projectRootPath: listProjectRoots(project),
        session: resolvedSession,
        rootActorId: baseSession.id,
        ...(knownSubagentLabels ? { knownSubagentLabels } : {}),
        childSessionStatuses,
        sessionEvents: [
          ...events,
          ...this.#loadChildAnswers(
            project.id,
            baseSession.id,
            events,
            childSessionStatuses,
          ),
        ],
        projectFileEvents,
        isTruncated,
        locale: input.locale,
      });
    }

    const userPrompts = loadUserPromptEvents(
      this.#persistence.events,
      project.id,
      baseSession.id,
    );
    const metas = this.#persistence.events.listSessionEventMetas?.(
      project.id,
      baseSession.id,
    );
    const windows = buildTurnWindows(baseSession, userPrompts, metas);
    const targetWindow = windows.find(
      (window) => window.turnEventId === parsedTurn.turnEventId,
    );
    if (!targetWindow) {
      return null;
    }

    const { events: scopedEvents, isTruncated } = this.#loadSessionEvents(
      project.id,
      baseSession.id,
      targetWindow.fromOccurredAt,
      targetWindow.toOccurredAt,
      targetWindow,
    );
    const knownSubagentLabels = this.#loadKnownSubagentLabels(
      project.id,
      baseSession.id,
    );
    const childSessionStatuses = this.#loadChildSessionStatuses(
      project.id,
      baseSession.id,
      scopedEvents,
      {
        restrictToDelegationsOnly: true,
        ...(isTruncated ? { turnWindow: targetWindow } : {}),
      },
    );
    const scopedSession = this.#promoteSessionIfRunningChild(
      targetWindow.session,
      childSessionStatuses,
    );

    return projectSessionGraph({
      projectId: project.id,
      projectRootPath: listProjectRoots(project),
      session: scopedSession,
      rootActorId: baseSession.id,
      knownSubagentLabels,
      childSessionStatuses,
      sessionEvents: [
        ...scopedEvents,
        ...this.#loadChildAnswers(
          project.id,
          baseSession.id,
          scopedEvents,
          childSessionStatuses,
          targetWindow.toOccurredAt,
        ),
      ],
      projectFileEvents,
      isTruncated,
      locale: input.locale,
    });
  }

  #loadLatestSessionEvents(
    projectId: string,
    sessionId: string,
  ): {
    readonly events: readonly PersistedEvent[];
    readonly isTruncated: boolean;
  } {
    const rows = this.#persistence.events.query({
      projectId,
      sessionId,
      order: 'desc',
      limit: MAX_SESSION_GRAPH_EVENTS + 1,
    });
    const isTruncated = rows.length > MAX_SESSION_GRAPH_EVENTS;
    const bounded = isTruncated
      ? rows.slice(0, MAX_SESSION_GRAPH_EVENTS)
      : rows;
    return { events: [...bounded].reverse(), isTruncated };
  }

  #loadSessionEvents(
    projectId: string,
    sessionId: string,
    fromOccurredAt?: string,
    toOccurredAt?: string,
    turnSlice?: TurnSlice,
  ): {
    readonly events: readonly PersistedEvent[];
    readonly isTruncated: boolean;
  } {
    const collected: PersistedEvent[] = [];
    let afterRowSeq = 0;
    let isTruncated = false;

    while (collected.length < MAX_SESSION_GRAPH_EVENTS) {
      const remaining = MAX_SESSION_GRAPH_EVENTS - collected.length;
      const limit = turnSlice ? PAGE_SIZE : Math.min(PAGE_SIZE, remaining);
      const batch = this.#persistence.events.query({
        projectId,
        sessionId,
        ...(fromOccurredAt !== undefined ? { fromOccurredAt } : {}),
        ...(toOccurredAt !== undefined ? { toOccurredAt } : {}),
        afterRowSeq,
        limit,
      });
      if (batch.length === 0) {
        break;
      }

      let overflowedInBatch = false;
      for (const record of batch) {
        if (turnSlice && !eventBelongsToTurnWindow(record, turnSlice)) {
          continue;
        }
        if (collected.length >= MAX_SESSION_GRAPH_EVENTS) {
          overflowedInBatch = true;
          break;
        }
        collected.push(record);
      }

      if (overflowedInBatch) {
        isTruncated = true;
        break;
      }

      const last = batch.at(-1);
      if (!last) {
        break;
      }
      afterRowSeq = last.rowSeq;
      if (batch.length < limit) {
        break;
      }

      if (collected.length >= MAX_SESSION_GRAPH_EVENTS) {
        if (!turnSlice) {
          const probe = this.#persistence.events.query({
            projectId,
            sessionId,
            ...(fromOccurredAt !== undefined ? { fromOccurredAt } : {}),
            ...(toOccurredAt !== undefined ? { toOccurredAt } : {}),
            afterRowSeq,
            limit: 1,
          });
          if (probe.length > 0) {
            isTruncated = true;
          }
        } else {
          // Em janela de turno, verifica se ainda existe evento pertencente a este turno (evita falso-positivo na borda).
          let probeAfter = afterRowSeq;
          while (true) {
            const probeBatch = this.#persistence.events.query({
              projectId,
              sessionId,
              ...(fromOccurredAt !== undefined ? { fromOccurredAt } : {}),
              ...(toOccurredAt !== undefined ? { toOccurredAt } : {}),
              afterRowSeq: probeAfter,
              limit: PAGE_SIZE,
            });
            if (probeBatch.length === 0) {
              break;
            }
            if (
              probeBatch.some((record) =>
                eventBelongsToTurnWindow(record, turnSlice),
              )
            ) {
              isTruncated = true;
              break;
            }
            const probeLast = probeBatch.at(-1);
            if (!probeLast || probeBatch.length < PAGE_SIZE) {
              break;
            }
            probeAfter = probeLast.rowSeq;
          }
        }
      }
    }

    return { events: collected, isTruncated };
  }

  /**
   * A resposta do subagente fica na sessão dele. Traz a última para o grafo do pai, a menos
   * que o harness já a tenha repetido na sessão do pai.
   */
  #loadChildAnswers(
    projectId: string,
    parentSessionId: string,
    parentEvents: readonly PersistedEvent[],
    childStatuses: ReadonlyMap<string, SessionStatus>,
    nextTurnAt?: string,
  ): readonly PersistedEvent[] {
    const answers: PersistedEvent[] = [];
    for (const [childId, status] of childStatuses) {
      if (status === 'running') {
        continue;
      }
      const childAnswers = this.#persistence.events
        .query({
          projectId,
          sessionId: childId,
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT,
          order: 'desc',
          limit: CHILD_ANSWER_SCAN_LIMIT,
        })
        .filter(({ event }) => event.data.toAgentId === parentSessionId);
      // Um filho em segundo plano pode responder só depois do turno que o criou.
      const answer =
        childAnswers.find(
          ({ event }) =>
            nextTurnAt === undefined || event.occurredAt < nextTurnAt,
        ) ?? childAnswers.at(-1);
      if (!answer) {
        continue;
      }
      const answerText = comparableMessageText(answer);
      const alreadyInParent = parentEvents.some(
        (record) =>
          record.event.data.fromAgentId === childId &&
          record.event.data.toAgentId === parentSessionId &&
          comparableMessageText(record) === answerText,
      );
      if (!alreadyInParent) {
        answers.push({
          ...answer,
          event: { ...answer.event, actor: { id: childId, kind: 'subagent' } },
        });
      }
    }
    return answers;
  }

  #promoteSessionIfRunningChild(
    session: SessionRecord,
    childSessionStatuses: ReadonlyMap<string, SessionStatus>,
  ): SessionRecord {
    const hasRunningChild = [...childSessionStatuses.values()].some(
      (status) => status === 'running',
    );
    if (!hasRunningChild || session.status === 'running') {
      return session;
    }
    const { endedAt: _endedAt, ...rest } = session;
    return { ...rest, status: 'running' };
  }

  #loadChildSessionStatuses(
    projectId: string,
    baseSessionId: string,
    events: readonly PersistedEvent[],
    options: {
      readonly restrictToDelegationsOnly?: boolean;
      readonly includeAllDescendants?: boolean;
      readonly turnWindow?: TurnSlice;
    } = {},
  ): ReadonlyMap<string, SessionStatus> {
    // Usa exclusivamente relações direcionadas de delegação do projeto (e seus descendentes transitivos)
    // para nunca confundir pai ou peer em mensagens como se fossem subagentes filhos.
    const delegationLinks = loadSessionDelegations(
      this.#persistence.events,
      projectId,
    );
    const delegationGraph = buildDelegationGraph(delegationLinks);
    const projectSessions = this.#persistence.sessions.listByProject(projectId);
    const sessionStatusById = new Map<string, SessionStatus>();
    for (const record of projectSessions) {
      sessionStatusById.set(record.id, record.status);
    }

    const descendantStatuses = computeDescendantEffectiveStatuses(
      baseSessionId,
      delegationGraph,
      sessionStatusById,
    );
    if (descendantStatuses.size === 0) {
      return descendantStatuses;
    }
    if (options.includeAllDescendants) {
      return descendantStatuses;
    }

    // Restringe aos descendentes efetivamente referenciados nos eventos deste turno/sessão.
    // Em multi-turno, apenas delegações/inícios de subagente promovem o turno (reuso via mensagem não promove).
    const referencedIds = new Set<string>();
    const addRef = (value: unknown) => {
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed.length > 0) {
          referencedIds.add(trimmed);
        }
      }
    };
    for (const { event } of events) {
      if (event.type === CANONICAL_EVENT_TYPES.AGENT_DELEGATED) {
        addRef(event.data.toAgentId);
      } else if (
        event.type === CANONICAL_EVENT_TYPES.AGENT_STARTED &&
        event.actor?.kind === 'subagent'
      ) {
        addRef(event.actor.id);
      } else if (
        !options.restrictToDelegationsOnly &&
        (event.type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT ||
          event.type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED)
      ) {
        addRef(event.data.toAgentId);
        addRef(event.data.fromAgentId);
      }
    }
    if (options.turnWindow) {
      for (const link of delegationLinks) {
        if (link.parentSessionId !== baseSessionId || !link.occurredAt) {
          continue;
        }
        const synthetic: PersistedEvent = {
          rowSeq: link.rowSeq ?? Number.MAX_SAFE_INTEGER,
          dedupKey: '',
          event: {
            id: `delegation:${link.parentSessionId}:${link.childAgentId}`,
            schemaVersion: 1,
            source: { harness: 'agent-control', adapterVersion: '0.0.0' },
            projectId,
            sessionId: baseSessionId,
            occurredAt: link.occurredAt,
            receivedAt: link.occurredAt,
            ...(link.sequence !== undefined ? { sequence: link.sequence } : {}),
            type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
            data: { toAgentId: link.childAgentId },
            fidelity: 'derived',
          },
        };
        if (eventBelongsToTurnWindow(synthetic, options.turnWindow)) {
          referencedIds.add(link.childAgentId);
        }
      }
    }

    const scopedStatuses = new Map<string, SessionStatus>();
    for (const [descendantId, status] of descendantStatuses.entries()) {
      if (referencedIds.has(descendantId)) {
        scopedStatuses.set(descendantId, status);
      }
    }
    return scopedStatuses;
  }

  #loadKnownSubagentLabels(
    projectId: string,
    sessionId: string,
  ): ReadonlyMap<string, KnownSubagentMetadata> {
    const map = new Map<string, KnownSubagentMetadata>();
    const delegations = queryAllEventsByType(
      this.#persistence.events,
      projectId,
      CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
      sessionId,
    );
    for (const record of delegations) {
      const toId = record.event.data.toAgentId;
      if (typeof toId !== 'string' || toId.trim().length === 0) {
        continue;
      }
      const role =
        typeof record.event.data.role === 'string' &&
        record.event.data.role.trim().length > 0
          ? record.event.data.role.trim()
          : undefined;
      const typeName =
        typeof record.event.data.typeName === 'string' &&
        record.event.data.typeName.trim().length > 0
          ? record.event.data.typeName.trim()
          : undefined;
      if (role || typeName) {
        map.set(toId.trim(), {
          ...(role ? { label: role } : {}),
          ...(typeName ? { sublabel: typeName } : {}),
        });
      }
    }
    return map;
  }

  #loadProjectFileEvents(projectId: string): readonly PersistedEvent[] {
    const projectFileEvents: PersistedEvent[] = [];
    for (const type of FILE_EVENT_TYPES) {
      const rows = this.#persistence.events.query({
        projectId,
        type,
        order: 'desc',
        limit: FILE_EVENT_LIMIT_PER_TYPE,
      });
      projectFileEvents.push(...rows);
    }
    return projectFileEvents;
  }
}
