import {
  type ActorKind,
  CANONICAL_EVENT_TYPES,
  type EventFidelity,
  type HarnessSourceId,
} from '../events/canonical-event';
import type { PersistedEvent } from './event-query';
import type { SessionRecord, SessionStatus } from './session';
import { normalizeProjectRelativePath } from './session-graph';

export const MAX_ANALYTICS_EVENTS = 25_000;
export const MAX_HISTORY_SEARCH_QUERY_LENGTH = 200;
export const DEFAULT_EVENT_SEARCH_LIMIT = 100;
export const MAX_EVENT_SEARCH_LIMIT = 500;
export const UNASSIGNED_SESSION_FILTER = '__unassigned__';
const MAX_DISTINCT_FILES_PER_SESSION = 200;
const MAX_RECENT_FAILURES = 50;
const MAX_FAILURE_DETAIL_LENGTH = 300;
const MAX_TOOL_NAME_LENGTH = 128;

export const EVENT_CATEGORY_FILTERS = [
  'all',
  'session',
  'agent',
  'tool',
  'file',
  'phase',
  'diagnostic',
] as const;

export type EventCategoryFilter = (typeof EVENT_CATEGORY_FILTERS)[number];

export type SessionDurationKind = 'native' | 'elapsed_active' | 'observed_span';

export interface AnalyticsEventFact {
  readonly rowSeq: number;
  readonly id: string;
  readonly sessionId?: string;
  readonly harness: HarnessSourceId;
  readonly occurredAt: string;
  readonly correlationId?: string;
  readonly actorId?: string;
  readonly actorLabel?: string;
  readonly actorKind?: ActorKind;
  readonly type: string;
  readonly fidelity: EventFidelity;
  readonly toolName?: string;
  readonly invocationId?: string;
  readonly toolStartedAt?: string;
  readonly toolCompletedAt?: string;
  readonly filePath?: string;
  readonly failureDetail?: string;
}

export interface HistoryFilterCriteria {
  readonly projectId: string;
  readonly query?: string;
  readonly status?: SessionStatus;
  readonly harness?: HarnessSourceId;
  readonly toolName?: string;
  readonly onlyFailures?: boolean;
  readonly observedLate?: boolean;
  readonly fromDate?: string;
  readonly toDate?: string;
}

export type DateRangeValidationResult =
  | {
      readonly ok: true;
      readonly fromIso?: string;
      readonly toIso?: string;
    }
  | {
      readonly ok: false;
      readonly message: string;
    };

export interface ToolMetricSummary {
  readonly toolName: string;
  readonly invocations: number;
  readonly succeeded: number;
  readonly failed: number;
  readonly running: number;
  readonly failureRate: number | null;
  readonly measuredCount: number;
  readonly totalDurationMs: number;
  readonly avgDurationMs: number | null;
  readonly maxDurationMs: number | null;
}

export type FailureCategory = 'session' | 'agent' | 'tool' | 'diagnostic';

export interface FailureRecord {
  readonly eventId: string;
  readonly sessionId?: string;
  readonly sessionTitle?: string;
  readonly occurredAt: string;
  readonly category: FailureCategory;
  readonly label: string;
  readonly detail: string;
  readonly fidelity: EventFidelity;
}

export interface SessionAnalyticsSummary {
  readonly session: SessionRecord;
  readonly durationMs: number;
  readonly durationKind: SessionDurationKind;
  readonly agentCount: number;
  readonly subagentCount: number;
  readonly delegationCount: number;
  readonly messageCount: number;
  readonly toolInvocationCount: number;
  readonly toolSucceededCount: number;
  readonly toolFailedCount: number;
  readonly toolRunningCount: number;
  readonly agentFailureCount: number;
  readonly sessionFailureCount: number;
  readonly diagnosticCount: number;
  readonly totalFailureSignals: number;
  readonly fileChangeCount: number;
  readonly distinctFilesTouched: readonly string[];
  readonly inferredEventCount: number;
  readonly toolsUsed: readonly string[];
}

export type RecommendationPriority = 'alta' | 'media' | 'informativa';

export interface ImprovementRecommendation {
  readonly id: string;
  readonly priority: RecommendationPriority;
  readonly title: string;
  readonly evidence: string;
  readonly action: string;
}

export interface ProjectAnalyticsOverview {
  readonly projectId: string;
  readonly projectName: string;
  readonly generatedAt: string;
  readonly filter: HistoryFilterCriteria;
  readonly isTruncated: boolean;
  readonly analyzedEventCount: number;
  readonly totalSessionsInProject: number;
  readonly matchingSessionCount: number;
  readonly completedSessions: number;
  readonly failedSessions: number;
  readonly runningSessions: number;
  readonly unknownSessions: number;
  readonly observedLateSessions: number;
  readonly terminalFailureRate: number | null;
  readonly avgDurationMs: number | null;
  readonly medianDurationMs: number | null;
  readonly maxDurationMs: number | null;
  readonly totalToolInvocations: number;
  readonly totalToolFailures: number;
  readonly totalAgentFailures: number;
  readonly totalDiagnostics: number;
  readonly unassignedEventCount: number;
  readonly unassignedFileChangeCount: number;
  readonly knownToolNames: readonly string[];
  readonly tools: readonly ToolMetricSummary[];
  readonly failures: readonly FailureRecord[];
  readonly sessions: readonly SessionAnalyticsSummary[];
  readonly improvementRecommendations: readonly ImprovementRecommendation[];
  readonly markdownReport: string;
}

export interface ToolComparisonRow {
  readonly toolName: string;
  readonly baseInvocations: number;
  readonly candidateInvocations: number;
  readonly invocationDelta: number;
  readonly baseFailed: number;
  readonly candidateFailed: number;
  readonly failureDelta: number;
  readonly baseAvgDurationMs: number | null;
  readonly candidateAvgDurationMs: number | null;
  readonly avgDurationDeltaMs: number | null;
}

export interface SessionComparisonDeltas {
  readonly durationDeltaMs: number;
  readonly eventCountDelta: number;
  readonly toolInvocationDelta: number;
  readonly toolFailureDelta: number;
  readonly agentFailureDelta: number;
  readonly subagentCountDelta: number;
  readonly delegationCountDelta: number;
  readonly messageCountDelta: number;
  readonly fileChangeDelta: number;
}

export interface SessionComparisonReport {
  readonly projectId: string;
  readonly projectName: string;
  readonly generatedAt: string;
  readonly base: SessionAnalyticsSummary;
  readonly candidate: SessionAnalyticsSummary;
  readonly deltas: SessionComparisonDeltas;
  readonly toolComparisons: readonly ToolComparisonRow[];
  readonly files: {
    readonly shared: readonly string[];
    readonly onlyBase: readonly string[];
    readonly onlyCandidate: readonly string[];
  };
  readonly caveats: readonly string[];
  readonly recommendations: readonly ImprovementRecommendation[];
  readonly markdownReport: string;
}

export interface HistoryEventSearchFilter {
  readonly projectId: string;
  readonly sessionId?: string;
  readonly category?: EventCategoryFilter;
  readonly type?: string;
  readonly fidelity?: EventFidelity;
  readonly harness?: HarnessSourceId;
  readonly toolName?: string;
  readonly onlyFailures?: boolean;
  readonly query?: string;
  readonly fromDate?: string;
  readonly toDate?: string;
  readonly limit?: number;
  readonly offset?: number;
}

export interface HistoryEventSearchResult {
  readonly totalMatching: number;
  readonly limit: number;
  readonly offset: number;
  readonly hasMore: boolean;
  readonly events: readonly PersistedEvent[];
}

export interface HistoryStorageInfo {
  readonly dbFileBytes: number;
  readonly walFileBytes: number;
  readonly shmFileBytes: number;
  readonly totalSqliteBytes: number;
  readonly retentionPolicy: 'indefinite';
  readonly totalProjects: number;
  readonly totalSessions: number;
  readonly totalEvents: number;
  readonly projectId?: string;
  readonly projectSessions?: number;
  readonly projectEvents?: number;
}

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function parseValidIsoMs(raw: string | undefined): number | null {
  if (!raw) {
    return null;
  }
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

function normalizeDateBound(raw: string, endOfDay: boolean): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (DATE_ONLY_REGEX.test(trimmed)) {
    const suffix = endOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z';
    const candidate = `${trimmed}${suffix}`;
    const parsed = new Date(candidate);
    if (
      Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== trimmed
    ) {
      return null;
    }
    return candidate;
  }
  const parsedMs = parseValidIsoMs(trimmed);
  if (parsedMs === null) {
    return null;
  }
  return new Date(parsedMs).toISOString();
}

export function normalizeHistoryDateRange(
  fromDate?: string,
  toDate?: string,
): DateRangeValidationResult {
  let fromIso: string | undefined;
  let toIso: string | undefined;

  if (fromDate !== undefined && fromDate.trim().length > 0) {
    const parsed = normalizeDateBound(fromDate, false);
    if (!parsed) {
      return {
        ok: false,
        message: 'Data inicial inválida. Use o formato AAAA-MM-DD ou ISO 8601.',
      };
    }
    fromIso = parsed;
  }

  if (toDate !== undefined && toDate.trim().length > 0) {
    const parsed = normalizeDateBound(toDate, true);
    if (!parsed) {
      return {
        ok: false,
        message: 'Data final inválida. Use o formato AAAA-MM-DD ou ISO 8601.',
      };
    }
    toIso = parsed;
  }

  if (fromIso && toIso && fromIso > toIso) {
    return {
      ok: false,
      message: 'A data inicial não pode ser posterior à data final.',
    };
  }

  return {
    ok: true,
    ...(fromIso ? { fromIso } : {}),
    ...(toIso ? { toIso } : {}),
  };
}

function readTrimmedString(
  value: unknown,
  maxLength: number,
): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  return trimmed.slice(0, maxLength);
}

export function toAnalyticsEventFact(
  record: PersistedEvent,
): AnalyticsEventFact {
  const { event, rowSeq } = record;
  const { data } = event;
  const isTool = event.type.startsWith('tool.');
  const isFile = event.type.startsWith('file.');
  const isFailureOrDiag =
    event.type === CANONICAL_EVENT_TYPES.SESSION_FAILED ||
    event.type === CANONICAL_EVENT_TYPES.AGENT_FAILED ||
    event.type === CANONICAL_EVENT_TYPES.TOOL_FAILED ||
    event.type === CANONICAL_EVENT_TYPES.ADAPTER_DIAGNOSTIC;

  const toolName = isTool
    ? readTrimmedString(data.toolName, MAX_TOOL_NAME_LENGTH)
    : undefined;
  const invocationId = isTool
    ? readTrimmedString(data.invocationId, 160)
    : undefined;
  const toolStartedAt = isTool
    ? readTrimmedString(data.startedAt, 64)
    : undefined;
  const toolCompletedAt = isTool
    ? readTrimmedString(data.completedAt, 64)
    : undefined;
  const filePath = isFile ? readTrimmedString(data.path, 512) : undefined;
  const failureDetail = isFailureOrDiag
    ? (readTrimmedString(data.message, MAX_FAILURE_DETAIL_LENGTH) ??
      readTrimmedString(data.error, MAX_FAILURE_DETAIL_LENGTH) ??
      readTrimmedString(data.summary, MAX_FAILURE_DETAIL_LENGTH) ??
      readTrimmedString(data.code, MAX_FAILURE_DETAIL_LENGTH))
    : undefined;

  return {
    rowSeq,
    id: event.id,
    ...(event.sessionId ? { sessionId: event.sessionId } : {}),
    harness: event.source.harness,
    occurredAt: event.occurredAt,
    ...(event.correlationId ? { correlationId: event.correlationId } : {}),
    ...(event.actor?.id ? { actorId: event.actor.id } : {}),
    ...(event.actor?.label ? { actorLabel: event.actor.label } : {}),
    ...(event.actor?.kind ? { actorKind: event.actor.kind } : {}),
    type: event.type,
    fidelity: event.fidelity,
    ...(toolName ? { toolName } : {}),
    ...(invocationId ? { invocationId } : {}),
    ...(toolStartedAt ? { toolStartedAt } : {}),
    ...(toolCompletedAt ? { toolCompletedAt } : {}),
    ...(filePath ? { filePath } : {}),
    ...(failureDetail ? { failureDetail } : {}),
  };
}

export function computeSessionDuration(session: SessionRecord): {
  readonly durationMs: number;
  readonly durationKind: SessionDurationKind;
} {
  const startedMs = parseValidIsoMs(session.startedAt);
  const endedMs = parseValidIsoMs(session.endedAt);
  const firstMs = parseValidIsoMs(session.firstEventAt);
  const lastMs = parseValidIsoMs(session.lastEventAt);

  if (
    session.status !== 'running' &&
    startedMs !== null &&
    endedMs !== null &&
    endedMs >= startedMs
  ) {
    return { durationMs: endedMs - startedMs, durationKind: 'native' };
  }

  const originMs = startedMs ?? firstMs ?? lastMs ?? 0;
  const targetMs = lastMs ?? originMs;
  const durationMs = Math.max(0, targetMs - originMs);

  return {
    durationMs,
    durationKind:
      session.status === 'running' ? 'elapsed_active' : 'observed_span',
  };
}

interface MutableInvocation {
  toolName: string;
  status: 'running' | 'succeeded' | 'failed';
  startedAt?: string;
  completedAt?: string;
}

interface MutableToolAgg {
  invocations: number;
  succeeded: number;
  failed: number;
  running: number;
  measuredCount: number;
  totalDurationMs: number;
  maxDurationMs: number;
}

interface ComputedSessionBundle {
  readonly summary: SessionAnalyticsSummary;
  readonly invocations: readonly MutableInvocation[];
  readonly failures: readonly FailureRecord[];
  readonly searchableText: string;
}

function finalizeToolMetrics(
  map: ReadonlyMap<string, MutableToolAgg>,
): readonly ToolMetricSummary[] {
  const list: ToolMetricSummary[] = [];
  for (const [toolName, agg] of map.entries()) {
    const terminal = agg.succeeded + agg.failed;
    list.push({
      toolName,
      invocations: agg.invocations,
      succeeded: agg.succeeded,
      failed: agg.failed,
      running: agg.running,
      failureRate: terminal > 0 ? agg.failed / terminal : null,
      measuredCount: agg.measuredCount,
      totalDurationMs: agg.totalDurationMs,
      avgDurationMs:
        agg.measuredCount > 0 ? agg.totalDurationMs / agg.measuredCount : null,
      maxDurationMs: agg.measuredCount > 0 ? agg.maxDurationMs : null,
    });
  }
  return list.sort((a, b) => {
    if (b.invocations !== a.invocations) {
      return b.invocations - a.invocations;
    }
    if (b.failed !== a.failed) {
      return b.failed - a.failed;
    }
    return a.toolName.localeCompare(b.toolName);
  });
}

function accumulateToolInvocations(
  invocations: readonly MutableInvocation[],
  target: Map<string, MutableToolAgg>,
): void {
  for (const inv of invocations) {
    let agg = target.get(inv.toolName);
    if (!agg) {
      agg = {
        invocations: 0,
        succeeded: 0,
        failed: 0,
        running: 0,
        measuredCount: 0,
        totalDurationMs: 0,
        maxDurationMs: 0,
      };
      target.set(inv.toolName, agg);
    }
    agg.invocations += 1;
    if (inv.status === 'succeeded') {
      agg.succeeded += 1;
    } else if (inv.status === 'failed') {
      agg.failed += 1;
    } else {
      agg.running += 1;
    }
    const startMs = parseValidIsoMs(inv.startedAt);
    const endMs = parseValidIsoMs(inv.completedAt);
    if (startMs !== null && endMs !== null && endMs >= startMs) {
      const elapsed = endMs - startMs;
      agg.measuredCount += 1;
      agg.totalDurationMs += elapsed;
      if (elapsed > agg.maxDurationMs) {
        agg.maxDurationMs = elapsed;
      }
    }
  }
}

function computeSessionBundle(
  session: SessionRecord,
  facts: readonly AnalyticsEventFact[],
  projectRootPath?: string,
): ComputedSessionBundle {
  const { durationMs, durationKind } = computeSessionDuration(session);
  const invocationsByKey = new Map<string, MutableInvocation>();
  const agents = new Set<string>();
  const subagents = new Set<string>();
  const files = new Set<string>();
  const failures: FailureRecord[] = [];
  const searchTokens = new Set<string>([
    session.id.toLowerCase(),
    session.harness.toLowerCase(),
    session.status.toLowerCase(),
  ]);
  if (session.title) {
    searchTokens.add(session.title.toLowerCase());
  }

  let delegationCount = 0;
  let messageCount = 0;
  let agentFailureCount = 0;
  let sessionFailureCount = 0;
  let diagnosticCount = 0;
  let fileChangeCount = 0;
  let inferredEventCount = 0;

  for (const fact of facts) {
    if (fact.fidelity === 'inferred') {
      inferredEventCount += 1;
    }
    if (fact.actorKind === 'subagent') {
      const actorKey = fact.actorId ?? fact.actorLabel ?? fact.id;
      subagents.add(actorKey);
    } else if (fact.actorKind === 'agent') {
      const actorKey = fact.actorId ?? fact.actorLabel ?? session.id;
      agents.add(actorKey);
    }
    if (fact.actorLabel) {
      searchTokens.add(fact.actorLabel.toLowerCase());
    }

    if (fact.type === CANONICAL_EVENT_TYPES.AGENT_DELEGATED) {
      delegationCount += 1;
    } else if (
      fact.type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT ||
      fact.type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED
    ) {
      messageCount += 1;
    } else if (fact.type === CANONICAL_EVENT_TYPES.SESSION_FAILED) {
      sessionFailureCount += 1;
      failures.push({
        eventId: fact.id,
        sessionId: session.id,
        ...(session.title ? { sessionTitle: session.title } : {}),
        occurredAt: fact.occurredAt,
        category: 'session',
        label: session.title ?? session.id,
        detail: fact.failureDetail ?? 'Sessão encerrada com falha.',
        fidelity: fact.fidelity,
      });
      if (fact.failureDetail) {
        searchTokens.add(fact.failureDetail.toLowerCase());
      }
    } else if (fact.type === CANONICAL_EVENT_TYPES.AGENT_FAILED) {
      agentFailureCount += 1;
      const label = fact.actorLabel ?? fact.actorId ?? 'Agente';
      failures.push({
        eventId: fact.id,
        sessionId: session.id,
        ...(session.title ? { sessionTitle: session.title } : {}),
        occurredAt: fact.occurredAt,
        category: 'agent',
        label,
        detail: fact.failureDetail ?? 'Falha reportada pelo agente.',
        fidelity: fact.fidelity,
      });
      if (fact.failureDetail) {
        searchTokens.add(fact.failureDetail.toLowerCase());
      }
    } else if (fact.type === CANONICAL_EVENT_TYPES.ADAPTER_DIAGNOSTIC) {
      diagnosticCount += 1;
      failures.push({
        eventId: fact.id,
        sessionId: session.id,
        ...(session.title ? { sessionTitle: session.title } : {}),
        occurredAt: fact.occurredAt,
        category: 'diagnostic',
        label: fact.harness,
        detail: fact.failureDetail ?? 'Diagnóstico emitido pelo adaptador.',
        fidelity: fact.fidelity,
      });
      if (fact.failureDetail) {
        searchTokens.add(fact.failureDetail.toLowerCase());
      }
    } else if (
      fact.type === CANONICAL_EVENT_TYPES.TOOL_STARTED ||
      fact.type === CANONICAL_EVENT_TYPES.TOOL_COMPLETED ||
      fact.type === CANONICAL_EVENT_TYPES.TOOL_FAILED
    ) {
      const toolName = fact.toolName ?? 'unknown_tool';
      searchTokens.add(toolName.toLowerCase());
      const key = fact.correlationId ?? fact.invocationId ?? fact.id;
      const existing = invocationsByKey.get(key);

      if (fact.type === CANONICAL_EVENT_TYPES.TOOL_STARTED) {
        const startedAt = fact.toolStartedAt ?? fact.occurredAt;
        if (existing) {
          existing.startedAt = existing.startedAt ?? startedAt;
          if (
            existing.toolName === 'unknown_tool' &&
            toolName !== 'unknown_tool'
          ) {
            existing.toolName = toolName;
          }
        } else {
          invocationsByKey.set(key, {
            toolName,
            status: 'running',
            startedAt,
          });
        }
      } else {
        const nextStatus =
          fact.type === CANONICAL_EVENT_TYPES.TOOL_FAILED
            ? 'failed'
            : 'succeeded';
        const completedAt = fact.toolCompletedAt ?? fact.occurredAt;
        if (existing) {
          existing.status = nextStatus;
          existing.completedAt = completedAt;
          if (fact.toolStartedAt && !existing.startedAt) {
            existing.startedAt = fact.toolStartedAt;
          }
          if (
            existing.toolName === 'unknown_tool' &&
            toolName !== 'unknown_tool'
          ) {
            existing.toolName = toolName;
          }
        } else {
          invocationsByKey.set(key, {
            toolName,
            status: nextStatus,
            ...(fact.toolStartedAt ? { startedAt: fact.toolStartedAt } : {}),
            completedAt,
          });
        }

        if (nextStatus === 'failed') {
          failures.push({
            eventId: fact.id,
            sessionId: session.id,
            ...(session.title ? { sessionTitle: session.title } : {}),
            occurredAt: fact.occurredAt,
            category: 'tool',
            label: toolName,
            detail: fact.failureDetail ?? `Falha ao executar ${toolName}.`,
            fidelity: fact.fidelity,
          });
          if (fact.failureDetail) {
            searchTokens.add(fact.failureDetail.toLowerCase());
          }
        }
      }
    } else if (fact.type.startsWith('file.')) {
      fileChangeCount += 1;
      if (fact.filePath && files.size < MAX_DISTINCT_FILES_PER_SESSION) {
        const normalized =
          normalizeProjectRelativePath(fact.filePath, projectRootPath)
            .relativePath || fact.filePath;
        files.add(normalized);
        searchTokens.add(normalized.toLowerCase());
      }
    }
  }

  const invocations = Array.from(invocationsByKey.values());
  let toolSucceededCount = 0;
  let toolFailedCount = 0;
  let toolRunningCount = 0;
  const toolsSet = new Set<string>();
  for (const inv of invocations) {
    toolsSet.add(inv.toolName);
    if (inv.status === 'succeeded') {
      toolSucceededCount += 1;
    } else if (inv.status === 'failed') {
      toolFailedCount += 1;
    } else {
      toolRunningCount += 1;
    }
  }

  const effectiveSessionFailures =
    sessionFailureCount > 0 || session.status === 'failed'
      ? Math.max(1, sessionFailureCount)
      : 0;
  const totalFailureSignals =
    toolFailedCount +
    agentFailureCount +
    (effectiveSessionFailures > 0 ? 1 : 0);

  const agentCount = Math.max(1, agents.size + subagents.size);

  return {
    summary: {
      session,
      durationMs,
      durationKind,
      agentCount,
      subagentCount: subagents.size,
      delegationCount,
      messageCount,
      toolInvocationCount: invocations.length,
      toolSucceededCount,
      toolFailedCount,
      toolRunningCount,
      agentFailureCount,
      sessionFailureCount: effectiveSessionFailures,
      diagnosticCount,
      totalFailureSignals,
      fileChangeCount,
      distinctFilesTouched: Array.from(files).sort((a, b) =>
        a.localeCompare(b),
      ),
      inferredEventCount,
      toolsUsed: Array.from(toolsSet).sort((a, b) => a.localeCompare(b)),
    },
    invocations,
    failures,
    searchableText: Array.from(searchTokens).join(' '),
  };
}

export function formatDurationMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) {
    return '—';
  }
  const rounded = Math.max(0, Math.round(ms));
  if (rounded < 1000) {
    return `${rounded} ms`;
  }
  const seconds = rounded / 1000;
  if (seconds < 60) {
    return `${seconds.toFixed(1)} s`;
  }
  const totalMinutes = Math.floor(seconds / 60);
  const remSeconds = Math.round(seconds % 60);
  if (totalMinutes < 60) {
    return `${totalMinutes}m ${remSeconds}s`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;
  return `${hours}h ${remMinutes}m`;
}

export function formatDurationKindLabel(kind: SessionDurationKind): string {
  if (kind === 'native') {
    return 'nativa';
  }
  if (kind === 'elapsed_active') {
    return 'em andamento';
  }
  return 'intervalo observado';
}

function formatPercent(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) {
    return '—';
  }
  return `${(ratio * 100).toFixed(1)}%`;
}

function computeMedian(sortedAsc: readonly number[]): number | null {
  if (sortedAsc.length === 0) {
    return null;
  }
  const mid = Math.floor(sortedAsc.length / 2);
  if (sortedAsc.length % 2 === 1) {
    return sortedAsc[mid] ?? null;
  }
  const left = sortedAsc[mid - 1] ?? 0;
  const right = sortedAsc[mid] ?? 0;
  return (left + right) / 2;
}

function buildOverviewRecommendations(params: {
  readonly matchingSessionCount: number;
  readonly failedSessions: number;
  readonly terminalFailureRate: number | null;
  readonly observedLateSessions: number;
  readonly totalDiagnostics: number;
  readonly totalAgentFailures: number;
  readonly tools: readonly ToolMetricSummary[];
  readonly isTruncated: boolean;
}): readonly ImprovementRecommendation[] {
  const recs: ImprovementRecommendation[] = [];

  if (params.matchingSessionCount === 0) {
    return [
      {
        id: 'empty-scope',
        priority: 'informativa',
        title: 'Nenhuma sessão no recorte atual',
        evidence: '0 sessões correspondem aos filtros aplicados.',
        action:
          'Amplie o período ou limpe os filtros para gerar recomendações baseadas em execuções gravadas.',
      },
    ];
  }

  const failingTools = params.tools
    .filter((t) => t.failed > 0)
    .sort((a, b) => {
      if (b.failed !== a.failed) {
        return b.failed - a.failed;
      }
      return (b.failureRate ?? 0) - (a.failureRate ?? 0);
    });

  if (failingTools.length > 0) {
    const top = failingTools[0];
    if (top) {
      const rateText = formatPercent(top.failureRate);
      const isHigh = top.failed >= 3 || (top.failureRate ?? 0) >= 0.25;
      recs.push({
        id: `tool-failure-${top.toolName}`,
        priority: isHigh ? 'alta' : 'media',
        title: `Reduzir falhas na ferramenta ${top.toolName}`,
        evidence: `${top.failed} falha(s) em ${top.invocations} invocação(ões) (${rateText} das execuções encerradas).`,
        action: `Inspecione os eventos tool.failed de ${top.toolName} na aba Pesquisa de eventos e documente pré-condições/flags corretas nas instruções operacionais do projeto.`,
      });
    }
  }

  if (params.failedSessions > 0 || params.totalAgentFailures > 0) {
    recs.push({
      id: 'session-agent-failures',
      priority:
        params.failedSessions >= 2 || (params.terminalFailureRate ?? 0) >= 0.2
          ? 'alta'
          : 'media',
      title: 'Investigar encerramentos com falha',
      evidence: `${params.failedSessions} sessão(ões) com falha (${formatPercent(params.terminalFailureRate)} das encerradas) e ${params.totalAgentFailures} falha(s) de agente.`,
      action:
        'Compare uma sessão com falha contra uma sessão concluída com sucesso em Comparar execuções para isolar divergências de ferramentas e arquivos.',
    });
  }

  if (params.observedLateSessions > 0) {
    recs.push({
      id: 'observed-late',
      priority: 'media',
      title: 'Configurar captura antes do início das sessões',
      evidence: `${params.observedLateSessions} de ${params.matchingSessionCount} sessão(ões) foram observadas tardiamente (sem session.started nativo).`,
      action:
        'Verifique na aba Integração e Eventos se os Lifecycle Hooks do harness estão ativos para registrar o início e o término nativos de cada execução.',
    });
  }

  if (params.totalDiagnostics > 0) {
    recs.push({
      id: 'adapter-diagnostics',
      priority: 'media',
      title: 'Revisar diagnósticos emitidos pelo adaptador',
      evidence: `${params.totalDiagnostics} evento(s) adapter.diagnostic registrados no recorte.`,
      action:
        'Filtre a categoria Diagnóstico em Pesquisa de eventos para verificar linhas truncadas, eventos desconhecidos ou erros de leitura de transcript.',
    });
  }

  const slowTool = params.tools
    .filter((t) => t.maxDurationMs !== null && t.maxDurationMs >= 30_000)
    .sort((a, b) => (b.maxDurationMs ?? 0) - (a.maxDurationMs ?? 0))[0];
  if (slowTool) {
    recs.push({
      id: `tool-latency-${slowTool.toolName}`,
      priority: 'informativa',
      title: `Avaliar pico de latência em ${slowTool.toolName}`,
      evidence: `Duração máxima medida de ${formatDurationMs(slowTool.maxDurationMs)} (média ${formatDurationMs(slowTool.avgDurationMs)} em ${slowTool.measuredCount} execução(ões)).`,
      action: `Considere dividir chamadas longas de ${slowTool.toolName} ou restringir o escopo de arquivos/comandos.`,
    });
  }

  if (params.isTruncated) {
    recs.push({
      id: 'truncated-scan',
      priority: 'informativa',
      title: 'Refinar recorte por período',
      evidence: `A varredura analítica atingiu o limite de ${MAX_ANALYTICS_EVENTS.toLocaleString('pt-BR')} eventos.`,
      action:
        'Aplique filtros de data (De/Até) para analisar períodos específicos sem truncamento.',
    });
  }

  if (recs.length === 0) {
    recs.push({
      id: 'clean-scope',
      priority: 'informativa',
      title: 'Nenhuma falha ou anomalia detectada no recorte',
      evidence: `${params.matchingSessionCount} sessão(ões) analisada(s) sem falhas de sessão, agente, ferramenta ou diagnósticos.`,
      action:
        'Mantenha o monitoramento ativo. Use Comparar execuções sempre que introduzir novas regras ou workflows.',
    });
  }

  return recs;
}

export function buildOverviewMarkdownReport(
  overview: Omit<ProjectAnalyticsOverview, 'markdownReport'>,
): string {
  const lines: string[] = [
    `# Relatório de Histórico e Métricas — ${overview.projectName}`,
    '',
    `- **Gerado em:** ${overview.generatedAt}`,
    `- **Sessões analisadas:** ${overview.matchingSessionCount} de ${overview.totalSessionsInProject}`,
    `- **Eventos analisados:** ${overview.analyzedEventCount}${overview.isTruncated ? ` *(truncado no limite de ${MAX_ANALYTICS_EVENTS})*` : ''}`,
    `- **Concluídas / Falhas / Em andamento / Desconhecidas:** ${overview.completedSessions} / ${overview.failedSessions} / ${overview.runningSessions} / ${overview.unknownSessions}`,
    `- **Taxa de falha (encerradas):** ${formatPercent(overview.terminalFailureRate)}`,
    `- **Duração (mediana / média / máxima):** ${formatDurationMs(overview.medianDurationMs)} / ${formatDurationMs(overview.avgDurationMs)} / ${formatDurationMs(overview.maxDurationMs)}`,
    `- **Invocações de ferramentas / Falhas:** ${overview.totalToolInvocations} / ${overview.totalToolFailures}`,
    `- **Falhas de agente / Diagnósticos:** ${overview.totalAgentFailures} / ${overview.totalDiagnostics}`,
  ];

  if (overview.observedLateSessions > 0) {
    lines.push(
      `- **Ressalva:** ${overview.observedLateSessions} sessão(ões) foram observadas tardiamente (duração pode representar intervalo observado).`,
    );
  }
  if (overview.unassignedEventCount > 0) {
    lines.push(
      `- **Eventos sem sessão associada:** ${overview.unassignedEventCount} (${overview.unassignedFileChangeCount} de filesystem/arquivos).`,
    );
  }

  lines.push(
    '',
    '> *Nota de escopo: tokens, custo estimado e métricas de desempenho de skills não são coletados neste aplicativo.*',
    '',
    '## Ferramentas mais utilizadas',
    '',
  );

  if (overview.tools.length === 0) {
    lines.push('Nenhuma invocação de ferramenta registrada no recorte.');
  } else {
    lines.push(
      '| Ferramenta | Invocações | Sucesso | Falhas | Taxa de falha | Duração média | Duração máx |',
      '|---|---:|---:|---:|---:|---:|---:|',
    );
    for (const tool of overview.tools.slice(0, 20)) {
      lines.push(
        `| ${tool.toolName} | ${tool.invocations} | ${tool.succeeded} | ${tool.failed} | ${formatPercent(tool.failureRate)} | ${formatDurationMs(tool.avgDurationMs)} | ${formatDurationMs(tool.maxDurationMs)} |`,
      );
    }
  }

  lines.push('', '## Plano de Melhoria Baseado em Evidências', '');
  for (const rec of overview.improvementRecommendations) {
    lines.push(
      `### [${rec.priority.toUpperCase()}] ${rec.title}`,
      `- **Evidência:** ${rec.evidence}`,
      `- **Ação sugerida:** ${rec.action}`,
      '',
    );
  }

  return `${lines.join('\n').trim()}\n`;
}

export interface BuildProjectAnalyticsOverviewInput {
  readonly projectId: string;
  readonly projectName: string;
  readonly projectRootPath?: string;
  readonly sessions: readonly SessionRecord[];
  readonly eventFacts: readonly AnalyticsEventFact[];
  readonly filter: HistoryFilterCriteria;
  readonly isTruncated: boolean;
  readonly generatedAt?: string;
}

export function buildProjectAnalyticsOverview(
  input: BuildProjectAnalyticsOverviewInput,
): ProjectAnalyticsOverview {
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const factsBySession = new Map<string, AnalyticsEventFact[]>();
  let unassignedEventCount = 0;
  let unassignedFileChangeCount = 0;
  const knownToolsSet = new Set<string>();

  for (const fact of input.eventFacts) {
    if (fact.toolName) {
      knownToolsSet.add(fact.toolName);
    }
    if (!fact.sessionId) {
      unassignedEventCount += 1;
      if (fact.type.startsWith('file.')) {
        unassignedFileChangeCount += 1;
      }
      continue;
    }
    const bucket = factsBySession.get(fact.sessionId);
    if (bucket) {
      bucket.push(fact);
    } else {
      factsBySession.set(fact.sessionId, [fact]);
    }
  }

  const bundles: ComputedSessionBundle[] = input.sessions.map((session) =>
    computeSessionBundle(
      session,
      factsBySession.get(session.id) ?? [],
      input.projectRootPath,
    ),
  );

  const dateRange = normalizeHistoryDateRange(
    input.filter.fromDate,
    input.filter.toDate,
  );
  const fromIso = dateRange.ok ? dateRange.fromIso : undefined;
  const toIso = dateRange.ok ? dateRange.toIso : undefined;
  const normalizedQuery = input.filter.query?.trim().toLowerCase() ?? '';
  const normalizedTool = input.filter.toolName?.trim() ?? '';

  const matching = bundles.filter((bundle) => {
    const { session } = bundle.summary;
    if (input.filter.status && session.status !== input.filter.status) {
      return false;
    }
    if (input.filter.harness && session.harness !== input.filter.harness) {
      return false;
    }
    if (
      input.filter.observedLate !== undefined &&
      session.observedLate !== input.filter.observedLate
    ) {
      return false;
    }
    if (input.filter.onlyFailures && bundle.summary.totalFailureSignals === 0) {
      return false;
    }
    if (
      normalizedTool.length > 0 &&
      !bundle.summary.toolsUsed.includes(normalizedTool)
    ) {
      return false;
    }
    if (fromIso && session.lastEventAt < fromIso) {
      return false;
    }
    if (toIso && session.firstEventAt > toIso) {
      return false;
    }
    if (
      normalizedQuery.length > 0 &&
      !bundle.searchableText.includes(normalizedQuery)
    ) {
      return false;
    }
    return true;
  });

  matching.sort((a, b) => {
    if (b.summary.session.lastEventAt !== a.summary.session.lastEventAt) {
      return b.summary.session.lastEventAt.localeCompare(
        a.summary.session.lastEventAt,
      );
    }
    return a.summary.session.id.localeCompare(b.summary.session.id);
  });

  let completedSessions = 0;
  let failedSessions = 0;
  let runningSessions = 0;
  let unknownSessions = 0;
  let observedLateSessions = 0;
  let totalToolInvocations = 0;
  let totalToolFailures = 0;
  let totalAgentFailures = 0;
  let totalDiagnostics = 0;
  const durations: number[] = [];
  const toolAggMap = new Map<string, MutableToolAgg>();
  const allFailures: FailureRecord[] = [];

  for (const bundle of matching) {
    const s = bundle.summary;
    if (s.session.status === 'completed') {
      completedSessions += 1;
    } else if (s.session.status === 'failed') {
      failedSessions += 1;
    } else if (s.session.status === 'running') {
      runningSessions += 1;
    } else {
      unknownSessions += 1;
    }
    if (s.session.observedLate) {
      observedLateSessions += 1;
    }
    durations.push(s.durationMs);
    totalToolInvocations += s.toolInvocationCount;
    totalToolFailures += s.toolFailedCount;
    totalAgentFailures += s.agentFailureCount;
    totalDiagnostics += s.diagnosticCount;
    accumulateToolInvocations(bundle.invocations, toolAggMap);
    allFailures.push(...bundle.failures);
  }

  durations.sort((a, b) => a - b);
  const sumDuration = durations.reduce((acc, v) => acc + v, 0);
  const terminalSessions = completedSessions + failedSessions;
  const terminalFailureRate =
    terminalSessions > 0 ? failedSessions / terminalSessions : null;
  const tools = finalizeToolMetrics(toolAggMap);

  allFailures.sort((a, b) => {
    if (b.occurredAt !== a.occurredAt) {
      return b.occurredAt.localeCompare(a.occurredAt);
    }
    return a.eventId.localeCompare(b.eventId);
  });

  const improvementRecommendations = buildOverviewRecommendations({
    matchingSessionCount: matching.length,
    failedSessions,
    terminalFailureRate,
    observedLateSessions,
    totalDiagnostics,
    totalAgentFailures,
    tools,
    isTruncated: input.isTruncated,
  });

  const baseOverview: Omit<ProjectAnalyticsOverview, 'markdownReport'> = {
    projectId: input.projectId,
    projectName: input.projectName,
    generatedAt,
    filter: input.filter,
    isTruncated: input.isTruncated,
    analyzedEventCount: input.eventFacts.length,
    totalSessionsInProject: input.sessions.length,
    matchingSessionCount: matching.length,
    completedSessions,
    failedSessions,
    runningSessions,
    unknownSessions,
    observedLateSessions,
    terminalFailureRate,
    avgDurationMs: durations.length > 0 ? sumDuration / durations.length : null,
    medianDurationMs: computeMedian(durations),
    maxDurationMs:
      durations.length > 0 ? (durations[durations.length - 1] ?? null) : null,
    totalToolInvocations,
    totalToolFailures,
    totalAgentFailures,
    totalDiagnostics,
    unassignedEventCount,
    unassignedFileChangeCount,
    knownToolNames: Array.from(knownToolsSet).sort((a, b) =>
      a.localeCompare(b),
    ),
    tools,
    failures: allFailures.slice(0, MAX_RECENT_FAILURES),
    sessions: matching.map((b) => b.summary),
    improvementRecommendations,
  };

  return {
    ...baseOverview,
    markdownReport: buildOverviewMarkdownReport(baseOverview),
  };
}

function formatSignedNumber(value: number): string {
  if (value > 0) {
    return `+${value}`;
  }
  return String(value);
}

function formatSignedDurationMs(value: number): string {
  if (value === 0) {
    return '0 ms';
  }
  const sign = value > 0 ? '+' : '-';
  return `${sign}${formatDurationMs(Math.abs(value))}`;
}

export function buildComparisonMarkdownReport(
  report: Omit<SessionComparisonReport, 'markdownReport'>,
): string {
  const baseLabel = report.base.session.title ?? report.base.session.id;
  const candLabel =
    report.candidate.session.title ?? report.candidate.session.id;

  const lines: string[] = [
    `# Comparação de Execuções — ${report.projectName}`,
    '',
    `- **Gerado em:** ${report.generatedAt}`,
    `- **Sessão A (base):** ${baseLabel} (\`${report.base.session.id}\`, status \`${report.base.session.status}\`, duração ${formatDurationMs(report.base.durationMs)} — ${formatDurationKindLabel(report.base.durationKind)})`,
    `- **Sessão B (comparada):** ${candLabel} (\`${report.candidate.session.id}\`, status \`${report.candidate.session.status}\`, duração ${formatDurationMs(report.candidate.durationMs)} — ${formatDurationKindLabel(report.candidate.durationKind)})`,
    '',
  ];

  if (report.caveats.length > 0) {
    lines.push('## Ressalvas de Fidelidade', '');
    for (const caveat of report.caveats) {
      lines.push(`- ${caveat}`);
    }
    lines.push('');
  }

  lines.push(
    '## Deltas (B − A)',
    '',
    '| Métrica | Base (A) | Comparada (B) | Delta |',
    '|---|---:|---:|---:|',
    `| Duração | ${formatDurationMs(report.base.durationMs)} | ${formatDurationMs(report.candidate.durationMs)} | ${formatSignedDurationMs(report.deltas.durationDeltaMs)} |`,
    `| Eventos | ${report.base.session.eventCount} | ${report.candidate.session.eventCount} | ${formatSignedNumber(report.deltas.eventCountDelta)} |`,
    `| Invocações de ferramentas | ${report.base.toolInvocationCount} | ${report.candidate.toolInvocationCount} | ${formatSignedNumber(report.deltas.toolInvocationDelta)} |`,
    `| Falhas de ferramenta | ${report.base.toolFailedCount} | ${report.candidate.toolFailedCount} | ${formatSignedNumber(report.deltas.toolFailureDelta)} |`,
    `| Falhas de agente | ${report.base.agentFailureCount} | ${report.candidate.agentFailureCount} | ${formatSignedNumber(report.deltas.agentFailureDelta)} |`,
    `| Subagentes | ${report.base.subagentCount} | ${report.candidate.subagentCount} | ${formatSignedNumber(report.deltas.subagentCountDelta)} |`,
    `| Delegações | ${report.base.delegationCount} | ${report.candidate.delegationCount} | ${formatSignedNumber(report.deltas.delegationCountDelta)} |`,
    `| Mensagens | ${report.base.messageCount} | ${report.candidate.messageCount} | ${formatSignedNumber(report.deltas.messageCountDelta)} |`,
    `| Arquivos tocados | ${report.base.fileChangeCount} | ${report.candidate.fileChangeCount} | ${formatSignedNumber(report.deltas.fileChangeDelta)} |`,
    '',
    '## Arquivos Tocados',
    '',
    `- **Em ambas:** ${report.files.shared.length}`,
    `- **Somente em A:** ${report.files.onlyBase.length}`,
    `- **Somente em B:** ${report.files.onlyCandidate.length}`,
    '',
    '## Plano de Melhoria Baseado em Evidências',
    '',
  );

  for (const rec of report.recommendations) {
    lines.push(
      `### [${rec.priority.toUpperCase()}] ${rec.title}`,
      `- **Evidência:** ${rec.evidence}`,
      `- **Ação sugerida:** ${rec.action}`,
      '',
    );
  }

  return `${lines.join('\n').trim()}\n`;
}

export interface CompareSessionExecutionsInput {
  readonly projectId: string;
  readonly projectName: string;
  readonly projectRootPath?: string;
  readonly baseSession: SessionRecord;
  readonly baseFacts: readonly AnalyticsEventFact[];
  readonly candidateSession: SessionRecord;
  readonly candidateFacts: readonly AnalyticsEventFact[];
  readonly isTruncatedBase?: boolean;
  readonly isTruncatedCandidate?: boolean;
  readonly generatedAt?: string;
}

export function compareSessionExecutions(
  input: CompareSessionExecutionsInput,
): SessionComparisonReport {
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const baseBundle = computeSessionBundle(
    input.baseSession,
    input.baseFacts,
    input.projectRootPath,
  );
  const candBundle = computeSessionBundle(
    input.candidateSession,
    input.candidateFacts,
    input.projectRootPath,
  );

  const baseToolsMap = new Map<string, MutableToolAgg>();
  const candToolsMap = new Map<string, MutableToolAgg>();
  accumulateToolInvocations(baseBundle.invocations, baseToolsMap);
  accumulateToolInvocations(candBundle.invocations, candToolsMap);
  const baseMetrics = new Map(
    finalizeToolMetrics(baseToolsMap).map((m) => [m.toolName, m]),
  );
  const candMetrics = new Map(
    finalizeToolMetrics(candToolsMap).map((m) => [m.toolName, m]),
  );
  const allToolNames = Array.from(
    new Set([...baseMetrics.keys(), ...candMetrics.keys()]),
  ).sort((a, b) => a.localeCompare(b));

  const toolComparisons: ToolComparisonRow[] = allToolNames.map((toolName) => {
    const b = baseMetrics.get(toolName);
    const c = candMetrics.get(toolName);
    const baseInv = b?.invocations ?? 0;
    const candInv = c?.invocations ?? 0;
    const baseFail = b?.failed ?? 0;
    const candFail = c?.failed ?? 0;
    const baseAvg = b?.avgDurationMs ?? null;
    const candAvg = c?.avgDurationMs ?? null;
    return {
      toolName,
      baseInvocations: baseInv,
      candidateInvocations: candInv,
      invocationDelta: candInv - baseInv,
      baseFailed: baseFail,
      candidateFailed: candFail,
      failureDelta: candFail - baseFail,
      baseAvgDurationMs: baseAvg,
      candidateAvgDurationMs: candAvg,
      avgDurationDeltaMs:
        baseAvg !== null && candAvg !== null ? candAvg - baseAvg : null,
    };
  });

  const baseFileSet = new Set(baseBundle.summary.distinctFilesTouched);
  const candFileSet = new Set(candBundle.summary.distinctFilesTouched);
  const shared: string[] = [];
  const onlyBase: string[] = [];
  const onlyCandidate: string[] = [];
  for (const f of baseFileSet) {
    if (candFileSet.has(f)) {
      shared.push(f);
    } else {
      onlyBase.push(f);
    }
  }
  for (const f of candFileSet) {
    if (!baseFileSet.has(f)) {
      onlyCandidate.push(f);
    }
  }

  const caveats: string[] = [];
  if (
    baseBundle.summary.session.observedLate ||
    candBundle.summary.session.observedLate
  ) {
    caveats.push(
      'Pelo menos uma das sessões foi observada tardiamente; a duração e as contagens iniciais podem estar parciais.',
    );
  }
  if (
    baseBundle.summary.session.status === 'running' ||
    candBundle.summary.session.status === 'running'
  ) {
    caveats.push(
      'Uma das sessões ainda está em andamento; os deltas refletem o estado até o último evento persistido.',
    );
  }
  if (
    baseBundle.summary.inferredEventCount > 0 ||
    candBundle.summary.inferredEventCount > 0
  ) {
    caveats.push(
      `Há eventos inferidos (${baseBundle.summary.inferredEventCount} em A, ${candBundle.summary.inferredEventCount} em B).`,
    );
  }
  if (input.isTruncatedBase || input.isTruncatedCandidate) {
    caveats.push(
      `Uma das sessões excedeu o limite de ${MAX_ANALYTICS_EVENTS.toLocaleString('pt-BR')} eventos na leitura analítica.`,
    );
  }

  const deltas: SessionComparisonDeltas = {
    durationDeltaMs:
      candBundle.summary.durationMs - baseBundle.summary.durationMs,
    eventCountDelta:
      candBundle.summary.session.eventCount -
      baseBundle.summary.session.eventCount,
    toolInvocationDelta:
      candBundle.summary.toolInvocationCount -
      baseBundle.summary.toolInvocationCount,
    toolFailureDelta:
      candBundle.summary.toolFailedCount - baseBundle.summary.toolFailedCount,
    agentFailureDelta:
      candBundle.summary.agentFailureCount -
      baseBundle.summary.agentFailureCount,
    subagentCountDelta:
      candBundle.summary.subagentCount - baseBundle.summary.subagentCount,
    delegationCountDelta:
      candBundle.summary.delegationCount - baseBundle.summary.delegationCount,
    messageCountDelta:
      candBundle.summary.messageCount - baseBundle.summary.messageCount,
    fileChangeDelta:
      candBundle.summary.fileChangeCount - baseBundle.summary.fileChangeCount,
  };

  const recommendations: ImprovementRecommendation[] = [];
  if (deltas.toolFailureDelta > 0) {
    const regressed = toolComparisons
      .filter((t) => t.failureDelta > 0)
      .map((t) => `${t.toolName} (${formatSignedNumber(t.failureDelta)})`)
      .join(', ');
    recommendations.push({
      id: 'compare-tool-regression',
      priority: 'alta',
      title: 'Regressão de falhas de ferramenta na sessão B',
      evidence: `A sessão B teve ${formatSignedNumber(deltas.toolFailureDelta)} falha(s) de ferramenta em relação à sessão A: ${regressed}.`,
      action:
        'Inspecione os eventos tool.failed da sessão B e os arquivos tocados exclusivamente em B para identificar a causa da regressão.',
    });
  }
  if (deltas.durationDeltaMs > 0 && baseBundle.summary.durationMs > 0) {
    const ratio = deltas.durationDeltaMs / baseBundle.summary.durationMs;
    if (ratio >= 0.3 && deltas.durationDeltaMs >= 5_000) {
      recommendations.push({
        id: 'compare-duration-regression',
        priority: 'media',
        title: 'Aumento expressivo de duração na sessão B',
        evidence: `Duração passou de ${formatDurationMs(baseBundle.summary.durationMs)} para ${formatDurationMs(candBundle.summary.durationMs)} (${formatSignedDurationMs(deltas.durationDeltaMs)}, +${(ratio * 100).toFixed(0)}%).`,
        action:
          'Verifique na tabela de ferramentas se houve mais invocações repetidas ou aumento de latência média em uma ferramenta específica.',
      });
    }
  }
  if (recommendations.length === 0) {
    recommendations.push({
      id: 'compare-no-regression',
      priority: 'informativa',
      title: 'Nenhuma regressão relevante detectada em B',
      evidence: `Falhas de ferramenta: ${formatSignedNumber(deltas.toolFailureDelta)}; duração: ${formatSignedDurationMs(deltas.durationDeltaMs)}.`,
      action:
        'Preserve a configuração e as instruções utilizadas na sessão B como referência.',
    });
  }

  const baseReport: Omit<SessionComparisonReport, 'markdownReport'> = {
    projectId: input.projectId,
    projectName: input.projectName,
    generatedAt,
    base: baseBundle.summary,
    candidate: candBundle.summary,
    deltas,
    toolComparisons,
    files: { shared, onlyBase, onlyCandidate },
    caveats,
    recommendations,
  };

  return {
    ...baseReport,
    markdownReport: buildComparisonMarkdownReport(baseReport),
  };
}
