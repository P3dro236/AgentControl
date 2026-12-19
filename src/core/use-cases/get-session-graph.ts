import type { PersistedEvent } from '../domain/event-query';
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
import { loadUserPromptEvents, queryAllEventsByType } from './query-events';

const PAGE_SIZE = 500;
const MAX_SESSION_GRAPH_EVENTS = 5_000;
const FILE_EVENT_LIMIT_PER_TYPE = 200;

const FILE_EVENT_TYPES = [
  CANONICAL_EVENT_TYPES.FILE_CREATED,
  CANONICAL_EVENT_TYPES.FILE_MODIFIED,
  CANONICAL_EVENT_TYPES.FILE_DELETED,
  CANONICAL_EVENT_TYPES.FILE_RENAMED,
] as const;

export interface GetSessionGraphInput {
  readonly projectId: string;
  readonly sessionId: string;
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
      const { events, isTruncated } = this.#loadSessionEvents(
        project.id,
        baseSession.id,
      );
      let firstUserPrompt: PersistedEvent | undefined;
      for (const record of events) {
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
      const resolvedSession =
        !baseSession.title && derivedTitle
          ? { ...baseSession, title: derivedTitle }
          : baseSession;

      return projectSessionGraph({
        projectId: project.id,
        projectRootPath: project.rootPath,
        session: resolvedSession,
        rootActorId: baseSession.id,
        sessionEvents: events,
        projectFileEvents,
        isTruncated,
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

    return projectSessionGraph({
      projectId: project.id,
      projectRootPath: project.rootPath,
      session: targetWindow.session,
      rootActorId: baseSession.id,
      knownSubagentLabels,
      sessionEvents: scopedEvents,
      projectFileEvents,
      isTruncated,
    });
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
