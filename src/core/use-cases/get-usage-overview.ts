import {
  buildDelegationGraph,
  type DelegationGraph,
} from '../domain/session-delegations';
import { extractPromptTitleFromEvent } from '../domain/session-turns';
import {
  buildUsageOverview,
  type UsageOverview,
  type UsageOverviewFilter,
  type UsageSessionGroup,
} from '../domain/usage-overview';
import type { PersistencePort } from '../ports/persistence-port';
import { loadUsageSettings } from './manage-usage-settings';
import { loadSessionDelegations, loadUserPromptEvents } from './query-events';

/** Sobe até a sessão que a pessoa abriu; um ciclo nos vínculos não prende a busca. */
function findRoot(sessionId: string, graph: DelegationGraph): string {
  const visited = new Set<string>();
  let current = sessionId;
  while (!visited.has(current)) {
    visited.add(current);
    const [parent] = graph.parentsByChild.get(current) ?? [];
    if (!parent) {
      return current;
    }
    current = parent;
  }
  return sessionId;
}

/** Consumo de todas as sessões em um período, de um projeto ou de todos. */
export class GetUsageOverviewUseCase {
  readonly #persistence: PersistencePort;

  constructor(persistence: PersistencePort) {
    this.#persistence = persistence;
  }

  execute(filter: UsageOverviewFilter): UsageOverview {
    const { usage, projects, preferences, events } = this.#persistence;
    const buckets = usage.listBuckets(filter);
    const graphs = new Map(
      [...new Set(buckets.map(({ projectId }) => projectId))].map((id) => [
        id,
        buildDelegationGraph(loadSessionDelegations(events, id)),
      ]),
    );
    const rootBySession = new Map<string, string>();
    for (const { sessionId, projectId } of buckets) {
      const graph = graphs.get(projectId);
      if (graph && !rootBySession.has(sessionId)) {
        rootBySession.set(sessionId, findRoot(sessionId, graph));
      }
    }
    const overview = buildUsageOverview({
      filter,
      buckets,
      settings: loadUsageSettings(preferences),
      rootBySession,
      projectNames: new Map(
        projects.listAll().map(({ id, name }) => [id, name]),
      ),
    });
    return {
      ...overview,
      topSessions: overview.topSessions.map((session) => {
        const label = this.#findTitle(session);
        return label ? { ...session, label } : session;
      }),
    };
  }

  #findTitle({ id, projectId }: UsageSessionGroup): string | undefined {
    const title = this.#persistence.sessions.findById(id)?.title;
    if (title) {
      return title;
    }
    const [prompt] = loadUserPromptEvents(
      this.#persistence.events,
      projectId,
      id,
    );
    return prompt && extractPromptTitleFromEvent(prompt.event);
  }
}
