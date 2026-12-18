import type { PersistedEvent } from '../domain/event-query';
import {
  projectSessionGraph,
  type SessionGraphModel,
} from '../domain/session-graph';
import { CANONICAL_EVENT_TYPES } from '../events/canonical-event';
import type { PersistencePort } from '../ports/persistence-port';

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

    const session = this.#persistence.sessions.findById(input.sessionId);
    if (!session || session.projectId !== project.id) {
      return null;
    }

    const sessionEvents: PersistedEvent[] = [];
    let afterRowSeq = 0;
    let isTruncated = false;

    while (sessionEvents.length < MAX_SESSION_GRAPH_EVENTS) {
      const remaining = MAX_SESSION_GRAPH_EVENTS - sessionEvents.length;
      const limit = Math.min(PAGE_SIZE, remaining);
      const batch = this.#persistence.events.query({
        projectId: project.id,
        sessionId: session.id,
        afterRowSeq,
        limit,
      });
      if (batch.length === 0) {
        break;
      }
      sessionEvents.push(...batch);
      const last = batch.at(-1);
      if (!last) {
        break;
      }
      afterRowSeq = last.rowSeq;
      if (batch.length < limit) {
        break;
      }
      if (sessionEvents.length >= MAX_SESSION_GRAPH_EVENTS) {
        const probe = this.#persistence.events.query({
          projectId: project.id,
          sessionId: session.id,
          afterRowSeq,
          limit: 1,
        });
        if (probe.length > 0) {
          isTruncated = true;
        }
      }
    }

    const projectFileEvents: PersistedEvent[] = [];
    for (const type of FILE_EVENT_TYPES) {
      const rows = this.#persistence.events.query({
        projectId: project.id,
        type,
        order: 'desc',
        limit: FILE_EVENT_LIMIT_PER_TYPE,
      });
      projectFileEvents.push(...rows);
    }

    return projectSessionGraph({
      projectId: project.id,
      projectRootPath: project.rootPath,
      session,
      sessionEvents,
      projectFileEvents,
      isTruncated,
    });
  }
}
