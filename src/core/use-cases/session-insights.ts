import type { PersistedEvent } from '../domain/event-query';
import { detectLoops, type LoopSegment } from '../domain/loop-detection';
import { listProjectRoots, type ProjectRecord } from '../domain/project';
import type { SessionRecord } from '../domain/session';
import {
  buildDelegationGraph,
  type DelegationGraph,
} from '../domain/session-delegations';
import { describeToolCall } from '../domain/session-graph';
import {
  buildTurnWindows,
  type ChronologicalEventRef,
  compareChronologicalRefs,
  type TurnBoundaryWindow,
} from '../domain/session-turns';
import {
  buildSessionUsage,
  type SessionInsights,
  type SessionUsage,
  sumUsage,
  type UsageAgentRef,
  type UsageRecord,
  type UsageStep,
  type UsageTurnRef,
} from '../domain/session-usage';
import type { UsageSettings } from '../domain/usage-settings';
import { CANONICAL_EVENT_TYPES } from '../events/canonical-event';
import type { PersistencePort } from '../ports/persistence-port';
import { loadUsageSettings } from './manage-usage-settings';
import {
  loadKnownSubagentLabels,
  loadSessionDelegations,
  loadUserPromptEvents,
} from './query-events';

const MAX_LOOP_EVENTS_PER_AGENT = 5_000;
const MAX_EVENTS_PER_STEP = 200;
const MAX_CACHED_SESSIONS = 500;

export interface ReadSessionInsightsInput {
  readonly project: ProjectRecord;
  /** Sessão inteira, nunca a de um turno. */
  readonly session: SessionRecord;
  /** Eventos do agente principal já carregados, limitados ao turno quando houver um. */
  readonly rootEvents?: readonly PersistedEvent[];
  readonly turnEventId?: string;
  readonly windows?: readonly TurnBoundaryWindow[];
}

interface CachedLoops {
  readonly key: string;
  readonly loops: readonly LoopSegment[];
}

function findTurnIndex(
  ref: ChronologicalEventRef,
  windows: readonly TurnBoundaryWindow[],
): number {
  const next = windows.findIndex(
    ({ nextStartRef }) =>
      nextStartRef && compareChronologicalRefs(ref, nextStartRef) < 0,
  );
  return next === -1 ? windows.length - 1 : next;
}

/** Um subagente pertence por inteiro ao turno que o criou, mesmo que termine depois. */
function mapAgentTurns(
  rootId: string,
  graph: DelegationGraph,
  windows: readonly TurnBoundaryWindow[],
): ReadonlyMap<string, number> {
  const turns = new Map<string, number>();
  const visit = (agentId: string, turnIndex: number) => {
    if (agentId === rootId || turns.has(agentId)) {
      return;
    }
    turns.set(agentId, turnIndex);
    for (const childId of graph.childrenByParent.get(agentId) ?? []) {
      visit(childId, turnIndex);
    }
  };
  for (const link of graph.linksByParent.get(rootId) ?? []) {
    const turnIndex = link.occurredAt
      ? findTurnIndex(
          {
            rowSeq: link.rowSeq ?? Number.MAX_SAFE_INTEGER,
            id: '',
            occurredAt: link.occurredAt,
            ...(link.sequence !== undefined ? { sequence: link.sequence } : {}),
            type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
          },
          windows,
        )
      : windows.length - 1;
    visit(link.childAgentId, turnIndex);
  }
  return turns;
}

/** Soma o consumo e procura loops na sessão e em todos os subagentes dela. */
export class SessionInsightsReader {
  readonly #persistence: PersistencePort;
  readonly #loops = new Map<string, CachedLoops>();

  constructor(persistence: PersistencePort) {
    this.#persistence = persistence;
  }

  read(input: ReadSessionInsightsInput): SessionInsights {
    const { project, session, turnEventId } = input;
    const settings = loadUsageSettings(this.#persistence.preferences);
    const graph = buildDelegationGraph(
      loadSessionDelegations(this.#persistence.events, project.id),
    );
    const windows = input.windows ?? this.#loadWindows(project.id, session);
    const agentTurns = mapAgentTurns(session.id, graph, windows);
    const selectedTurn = windows.find(
      (window) => window.turnEventId === turnEventId,
    )?.turnIndex;
    const isSelected = (turnIndex: number | undefined) =>
      selectedTurn === undefined || turnIndex === selectedTurn;

    const agents: UsageAgentRef[] = this.#labelAgents(
      project.id,
      [session.id, ...agentTurns.keys()],
      graph,
    );
    const allRecords = this.#persistence.usage.listBySessions(
      project.id,
      agents.map(({ id }) => id),
    );
    const recordTurn = (record: UsageRecord) =>
      record.sessionId === session.id
        ? findTurnIndex(
            { ...record, id: '', type: CANONICAL_EVENT_TYPES.USAGE_REPORTED },
            windows,
          )
        : agentTurns.get(record.sessionId);
    const records = allRecords.filter((record) =>
      isSelected(recordTurn(record)),
    );
    const selectedAgents = agents.filter(
      ({ id }) => id === session.id || isSelected(agentTurns.get(id)),
    );
    const turns: readonly UsageTurnRef[] =
      windows.length > 1
        ? windows.map((window) => ({
            turnSessionId: window.session.id,
            turnNumber: window.turnIndex + 1,
            ...(window.session.title ? { title: window.session.title } : {}),
            records: allRecords.filter(
              (record) => recordTurn(record) === window.turnIndex,
            ),
          }))
        : [];

    const usage = buildSessionUsage({
      rootAgentId: session.id,
      agents: selectedAgents,
      records,
      turns,
      settings,
    });
    const loops = selectedAgents.flatMap((agent) =>
      this.#findLoops(
        project,
        agent,
        settings,
        agent.id === session.id ? input.rootEvents : undefined,
      ),
    );
    const inLoop = (record: UsageRecord, loop: LoopSegment) =>
      record.sessionId === loop.agentId &&
      record.occurredAt >= loop.startedAt &&
      record.occurredAt <= loop.endedAt;
    const loopUsage = sumUsage(
      records.filter((record) => loops.some((loop) => inLoop(record, loop))),
      settings,
    );

    return {
      ...(usage ? { usage: this.#describeSteps(project, usage, records) } : {}),
      loops: loops.map((loop) => {
        const segmentUsage = sumUsage(
          records.filter((record) => inLoop(record, loop)),
          settings,
        );
        return segmentUsage ? { ...loop, usage: segmentUsage } : loop;
      }),
      ...(loopUsage ? { loopUsage } : {}),
    };
  }

  #loadWindows(
    projectId: string,
    session: SessionRecord,
  ): readonly TurnBoundaryWindow[] {
    const { events } = this.#persistence;
    return buildTurnWindows(
      session,
      loadUserPromptEvents(events, projectId, session.id),
      events.listSessionEventMetas?.(projectId, session.id),
    );
  }

  #labelAgents(
    projectId: string,
    agentIds: readonly string[],
    graph: DelegationGraph,
  ): UsageAgentRef[] {
    const labels = new Map<string, string>();
    for (const agentId of agentIds) {
      if (!graph.childrenByParent.has(agentId)) {
        continue;
      }
      const known = loadKnownSubagentLabels(
        this.#persistence.events,
        projectId,
        agentId,
      );
      for (const [childId, { label, sublabel }] of known) {
        const name = label ?? sublabel;
        if (name) {
          labels.set(childId, name);
        }
      }
    }
    return agentIds.map((id) => {
      const label = labels.get(id);
      return { id, ...(label ? { label } : {}) };
    });
  }

  #findLoops(
    project: ProjectRecord,
    agent: UsageAgentRef,
    settings: UsageSettings,
    loadedEvents: readonly PersistedEvent[] | undefined,
  ): readonly LoopSegment[] {
    const detect = (events: readonly PersistedEvent[]) =>
      detectLoops({
        agentId: agent.id,
        events,
        thresholds: settings.loops,
        projectRootPath: listProjectRoots(project),
      });
    if (loadedEvents) {
      return detect(loadedEvents);
    }

    const record = this.#persistence.sessions.findById(agent.id);
    if (!record) {
      return [];
    }
    // Reler os eventos de cada subagente a cada atualização do grafo seria caro.
    const key = `${record.eventCount}:${JSON.stringify(settings.loops)}`;
    const cached = this.#loops.get(agent.id);
    const loops =
      cached?.key === key
        ? cached.loops
        : detect(
            this.#persistence.events.query({
              projectId: project.id,
              sessionId: agent.id,
              order: 'desc',
              limit: MAX_LOOP_EVENTS_PER_AGENT,
            }),
          );
    if (cached?.key !== key) {
      if (this.#loops.size >= MAX_CACHED_SESSIONS) {
        this.#loops.clear();
      }
      this.#loops.set(agent.id, { key, loops });
    }
    const { label } = agent;
    return label
      ? loops.map((loop) => ({ ...loop, agentLabel: label }))
      : loops;
  }

  /** Diz o que a resposta fez: as ferramentas que ela chamou. */
  #describeSteps(
    project: ProjectRecord,
    usage: SessionUsage,
    records: readonly UsageRecord[],
  ): SessionUsage {
    const bySession = new Map<string, UsageRecord[]>();
    for (const record of records) {
      const list = bySession.get(record.sessionId) ?? [];
      list.push(record);
      bySession.set(record.sessionId, list);
    }
    return {
      ...usage,
      topSteps: usage.topSteps.map((step) => {
        const siblings = bySession.get(step.agentId) ?? [];
        const index = siblings.findIndex(
          ({ rowSeq }) => step.id === `usage:${rowSeq}`,
        );
        const record = siblings[index];
        return record
          ? {
              ...step,
              ...this.#findStepActions(
                project,
                record,
                siblings[index - 1],
                siblings[index + 1],
              ),
            }
          : step;
      }),
    };
  }

  #findStepActions(
    project: ProjectRecord,
    record: UsageRecord,
    previous: UsageRecord | undefined,
    next: UsageRecord | undefined,
  ): Partial<Pick<UsageStep, 'toolCalls' | 'eventId'>> {
    const { sequence, harness } = record;
    if (sequence === undefined) {
      return {};
    }
    // O Codex informa o consumo depois das ações da resposta; o Claude Code, junto da primeira.
    const belongs: (candidate: number) => boolean =
      harness === 'codex'
        ? (candidate) =>
            candidate <= sequence && candidate > (previous?.sequence ?? -1)
        : harness === 'claude-code'
          ? (candidate) =>
              candidate >= sequence &&
              candidate < (next?.sequence ?? Number.MAX_SAFE_INTEGER)
          : (candidate) => candidate === sequence;
    const actions = this.#persistence.events
      .query({
        projectId: project.id,
        sessionId: record.sessionId,
        fromOccurredAt:
          harness === 'codex' && previous
            ? previous.occurredAt
            : record.occurredAt,
        ...(harness === 'codex'
          ? { toOccurredAt: record.occurredAt }
          : next
            ? { toOccurredAt: next.occurredAt }
            : {}),
        limit: MAX_EVENTS_PER_STEP,
      })
      .map(({ event }) => event)
      .filter(
        (event) =>
          event.sequence !== undefined &&
          belongs(event.sequence) &&
          (event.type === CANONICAL_EVENT_TYPES.TOOL_STARTED ||
            event.type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT),
      );
    const toolCalls = actions.flatMap(({ data }) =>
      typeof data.toolName === 'string'
        ? [
            describeToolCall(
              data.toolName,
              data.input,
              listProjectRoots(project),
            ),
          ]
        : [],
    );
    const eventId = actions[0]?.id;
    return {
      toolCalls: [...new Set(toolCalls)],
      ...(eventId ? { eventId } : {}),
    };
  }
}
