import type { SessionDelegationLink } from './event-query';
import type { SessionStatus } from './session';
import {
  type ChronologicalEventRef,
  compareChronologicalRefs,
  type TurnBoundaryWindow,
} from './session-turns';

export interface DelegationGraph {
  readonly links: readonly SessionDelegationLink[];
  readonly delegatedSubagentIds: ReadonlySet<string>;
  readonly childrenByParent: ReadonlyMap<string, ReadonlySet<string>>;
  readonly parentsByChild: ReadonlyMap<string, ReadonlySet<string>>;
  readonly linksByParent: ReadonlyMap<string, readonly SessionDelegationLink[]>;
}

/**
 * Normaliza vínculos de delegação descartando IDs vazios e self-loops (`A -> A`).
 */
export function normalizeDelegationLinks(
  links: readonly SessionDelegationLink[],
): readonly SessionDelegationLink[] {
  const normalized: SessionDelegationLink[] = [];
  for (const link of links) {
    const parentSessionId = link.parentSessionId.trim();
    const childAgentId = link.childAgentId.trim();
    if (
      parentSessionId.length === 0 ||
      childAgentId.length === 0 ||
      parentSessionId === childAgentId
    ) {
      continue;
    }
    normalized.push({
      parentSessionId,
      childAgentId,
      ...(link.occurredAt !== undefined ? { occurredAt: link.occurredAt } : {}),
      ...(link.sequence !== undefined ? { sequence: link.sequence } : {}),
      ...(link.rowSeq !== undefined ? { rowSeq: link.rowSeq } : {}),
    });
  }
  return normalized;
}

export function buildDelegationGraph(
  rawLinks: readonly SessionDelegationLink[],
): DelegationGraph {
  const links = normalizeDelegationLinks(rawLinks);
  const delegatedSubagentIds = new Set<string>();
  const childrenByParent = new Map<string, Set<string>>();
  const parentsByChild = new Map<string, Set<string>>();
  const linksByParent = new Map<string, SessionDelegationLink[]>();

  for (const link of links) {
    delegatedSubagentIds.add(link.childAgentId);

    const children =
      childrenByParent.get(link.parentSessionId) ?? new Set<string>();
    children.add(link.childAgentId);
    childrenByParent.set(link.parentSessionId, children);

    const parents = parentsByChild.get(link.childAgentId) ?? new Set<string>();
    parents.add(link.parentSessionId);
    parentsByChild.set(link.childAgentId, parents);

    const list = linksByParent.get(link.parentSessionId) ?? [];
    list.push(link);
    linksByParent.set(link.parentSessionId, list);
  }

  return {
    links,
    delegatedSubagentIds,
    childrenByParent,
    parentsByChild,
    linksByParent,
  };
}

/**
 * Retorna o conjunto de sessões que estão em `running` diretamente OU possuem
 * qualquer descendente delegado em `running` em qualquer profundidade (resistente a ciclos).
 */
export function computeEffectivelyRunningIds(
  graph: DelegationGraph,
  rawRunningIds: ReadonlySet<string>,
): ReadonlySet<string> {
  const effective = new Set<string>(rawRunningIds);
  const queue = [...rawRunningIds];

  while (queue.length > 0) {
    const activeId = queue.pop();
    if (!activeId) {
      continue;
    }
    const parents = graph.parentsByChild.get(activeId);
    if (!parents) {
      continue;
    }
    for (const parentId of parents) {
      if (!effective.has(parentId)) {
        effective.add(parentId);
        queue.push(parentId);
      }
    }
  }

  return effective;
}

/**
 * Verifica transitivamente (com proteção contra ciclos) se `sessionId` possui algum
 * descendente delegado presente em `activeRunningIds` (ignorando opcionalmente um conjunto de nós).
 */
export function hasActiveRunningDescendant(
  sessionId: string,
  graph: DelegationGraph,
  activeRunningIds: ReadonlySet<string>,
  ignoreIds?: ReadonlySet<string>,
): boolean {
  const visited = new Set<string>([sessionId]);
  const stack: string[] = [];
  const direct = graph.childrenByParent.get(sessionId);
  if (!direct) {
    return false;
  }
  for (const childId of direct) {
    if (!visited.has(childId)) {
      visited.add(childId);
      stack.push(childId);
    }
  }

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) {
      continue;
    }
    if (activeRunningIds.has(current) && !ignoreIds?.has(current)) {
      return true;
    }
    const nextChildren = graph.childrenByParent.get(current);
    if (!nextChildren) {
      continue;
    }
    for (const nextId of nextChildren) {
      if (!visited.has(nextId)) {
        visited.add(nextId);
        stack.push(nextId);
      }
    }
  }

  return false;
}

/**
 * Calcula o status efetivo de todos os descendentes delegados a partir de `baseSessionId`
 * (nunca inclui o próprio `baseSessionId`, ancestrais nem peers sem relação de delegação).
 * Um filho cujo próprio registro esteja `completed`, mas possua um neto `running`,
 * recebe status efetivo `'running'`.
 */
export function computeDescendantEffectiveStatuses(
  baseSessionId: string,
  graph: DelegationGraph,
  sessionStatusById: ReadonlyMap<string, SessionStatus>,
): ReadonlyMap<string, SessionStatus> {
  // Propaga status `running` para cima a partir de outros nós sem atravessar `baseSessionId`,
  // evitando auto-realimentação ou poluição entre ramos em ciclos (2 ou 3+ nós).
  const effectivelyRunning = new Set<string>();
  const queue: string[] = [];
  for (const [id, status] of sessionStatusById.entries()) {
    if (id !== baseSessionId && status === 'running') {
      effectivelyRunning.add(id);
      queue.push(id);
    }
  }
  while (queue.length > 0) {
    const currentId = queue.pop();
    if (!currentId) {
      continue;
    }
    const parents = graph.parentsByChild.get(currentId);
    if (!parents) {
      continue;
    }
    for (const parentId of parents) {
      if (parentId === baseSessionId || effectivelyRunning.has(parentId)) {
        continue;
      }
      effectivelyRunning.add(parentId);
      queue.push(parentId);
    }
  }

  const descendants = new Map<string, SessionStatus>();
  const visited = new Set<string>([baseSessionId]);
  const stack = [...(graph.childrenByParent.get(baseSessionId) ?? [])];

  while (stack.length > 0) {
    const childId = stack.pop();
    if (!childId || visited.has(childId)) {
      continue;
    }
    visited.add(childId);

    const persistedStatus = sessionStatusById.get(childId);
    if (effectivelyRunning.has(childId)) {
      descendants.set(childId, 'running');
    } else if (persistedStatus !== undefined) {
      descendants.set(childId, persistedStatus);
    }

    const grandChildren = graph.childrenByParent.get(childId);
    if (grandChildren) {
      for (const nextId of grandChildren) {
        if (!visited.has(nextId)) {
          stack.push(nextId);
        }
      }
    }
  }

  return descendants;
}

/**
 * Identifica os índices de turno de `windows` que delegaram ao menos um subagente
 * presente em `effectivelyRunningIds`. Garante consistência exata entre `ListSessionsUseCase`
 * e `GetSessionGraphUseCase` em conversas multi-turno.
 */
export function findTurnIndicesWithRunningChildren(
  windows: readonly TurnBoundaryWindow[],
  parentLinks: readonly SessionDelegationLink[],
  effectivelyRunningIds: ReadonlySet<string>,
): ReadonlySet<number> {
  const activeIndices = new Set<number>();
  if (windows.length === 0 || parentLinks.length === 0) {
    return activeIndices;
  }

  for (const link of parentLinks) {
    if (!effectivelyRunningIds.has(link.childAgentId)) {
      continue;
    }
    if (!link.occurredAt) {
      activeIndices.add(windows.length - 1);
      continue;
    }
    const linkRef: ChronologicalEventRef = {
      rowSeq: link.rowSeq ?? Number.MAX_SAFE_INTEGER,
      id: `delegation:${link.parentSessionId}:${link.childAgentId}`,
      occurredAt: link.occurredAt,
      ...(link.sequence !== undefined ? { sequence: link.sequence } : {}),
      type: 'agent.delegated',
    };
    let matched = false;
    for (const window of windows) {
      const afterStart =
        window.turnIndex === 0 ||
        compareChronologicalRefs(linkRef, window.startRef) >= 0;
      const beforeNext =
        !window.nextStartRef ||
        compareChronologicalRefs(linkRef, window.nextStartRef) < 0;
      if (afterStart && beforeNext) {
        activeIndices.add(window.turnIndex);
        matched = true;
        break;
      }
    }
    if (!matched) {
      activeIndices.add(windows.length - 1);
    }
  }

  return activeIndices;
}
