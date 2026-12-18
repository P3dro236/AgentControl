import type { EventQueryFilter, PersistedEvent } from '../domain/event-query';
import type { SessionRecord } from '../domain/session';
import type {
  EventRepositoryPort,
  SessionRepositoryPort,
} from '../ports/persistence-port';

const DEFAULT_LIMIT = 100;
const MIN_LIMIT = 1;
const MAX_LIMIT = 500;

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

    return this.#events.query({
      ...filter,
      limit: clampedLimit,
    });
  }
}

export class ListSessionsUseCase {
  readonly #sessions: SessionRepositoryPort;

  constructor(sessions: SessionRepositoryPort) {
    this.#sessions = sessions;
  }

  execute(projectId: string): readonly SessionRecord[] {
    if (projectId.trim().length === 0) {
      throw new Error('O campo projectId é obrigatório para listar sessões.');
    }
    return this.#sessions.listByProject(projectId);
  }
}
