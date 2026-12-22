import {
  type ActorKind,
  CANONICAL_EVENT_TYPES,
  type EventFidelity,
  type HarnessSourceId,
} from '../events/canonical-event';
import type { PersistedEvent } from './event-query';
import {
  buildComparisonMarkdownReport,
  buildOverviewMarkdownReport,
  buildOverviewRecommendations,
  formatDurationKindLabel,
  formatDurationMs,
  formatSignedDurationMs,
  formatSignedNumber,
  MAX_ANALYTICS_EVENTS,
} from './history-reports';
import { type AppLocaleId, DEFAULT_APP_LOCALE } from './locale';
import type { SessionRecord, SessionStatus } from './session';
import {
  normalizeProjectRelativePath,
  type ProjectRootPaths,
} from './session-graph';
import type { SessionInsights } from './session-usage';

export {
  buildComparisonMarkdownReport,
  buildOverviewMarkdownReport,
  formatDurationKindLabel,
  formatDurationMs,
  MAX_ANALYTICS_EVENTS,
};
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
  readonly eventsOmittedByTruncation?: boolean;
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
  /** Consumo e loops das duas execuções, com os subagentes delas. */
  readonly insights?: {
    readonly base: SessionInsights;
    readonly candidate: SessionInsights;
  };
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
const STRICT_ISO_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function parseValidIsoMs(raw: string | undefined): number | null {
  if (!raw) {
    return null;
  }
  const match = STRICT_ISO_REGEX.exec(raw);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  // Rejeita datas/horários impossíveis que sofreriam rollover silencioso (ex.: 2026-02-30).
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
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

  if (fromIso && toIso && Date.parse(fromIso) > Date.parse(toIso)) {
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
  projectRootPath?: ProjectRootPaths,
  eventsOmittedByTruncation = false,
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
      ...(eventsOmittedByTruncation ? { eventsOmittedByTruncation: true } : {}),
    },
    invocations,
    failures,
    searchableText: Array.from(searchTokens).join(' '),
  };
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

export interface BuildProjectAnalyticsOverviewInput {
  readonly projectId: string;
  readonly projectName: string;
  readonly projectRootPath?: ProjectRootPaths;
  readonly sessions: readonly SessionRecord[];
  readonly eventFacts: readonly AnalyticsEventFact[];
  readonly filter: HistoryFilterCriteria;
  readonly isTruncated: boolean;
  readonly generatedAt?: string;
  readonly locale?: AppLocaleId;
}

export function buildProjectAnalyticsOverview(
  input: BuildProjectAnalyticsOverviewInput,
): ProjectAnalyticsOverview {
  const locale = input.locale ?? DEFAULT_APP_LOCALE;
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

  const bundles: ComputedSessionBundle[] = input.sessions.map((session) => {
    const sessionFacts = factsBySession.get(session.id) ?? [];
    const omitted = Boolean(
      input.isTruncated &&
        session.eventCount > 0 &&
        sessionFacts.length < session.eventCount,
    );
    return computeSessionBundle(
      session,
      sessionFacts,
      input.projectRootPath,
      omitted,
    );
  });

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
    locale,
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
    markdownReport: buildOverviewMarkdownReport(baseOverview, locale),
  };
}

export interface CompareSessionExecutionsInput {
  readonly projectId: string;
  readonly projectName: string;
  readonly projectRootPath?: ProjectRootPaths;
  readonly baseSession: SessionRecord;
  readonly baseFacts: readonly AnalyticsEventFact[];
  readonly candidateSession: SessionRecord;
  readonly candidateFacts: readonly AnalyticsEventFact[];
  readonly isTruncatedBase?: boolean;
  readonly isTruncatedCandidate?: boolean;
  readonly insights?: SessionComparisonReport['insights'];
  readonly generatedAt?: string;
  readonly locale?: AppLocaleId;
}

export function compareSessionExecutions(
  input: CompareSessionExecutionsInput,
): SessionComparisonReport {
  const locale = input.locale ?? DEFAULT_APP_LOCALE;
  const isEn = locale === 'en-US';
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const baseBundle = computeSessionBundle(
    input.baseSession,
    input.baseFacts,
    input.projectRootPath,
    Boolean(input.isTruncatedBase),
  );
  const candBundle = computeSessionBundle(
    input.candidateSession,
    input.candidateFacts,
    input.projectRootPath,
    Boolean(input.isTruncatedCandidate),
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
      isEn
        ? 'Session observed late: duration and counts may be partial.'
        : 'Sessão observada tardiamente: duração e contagens podem ser parciais.',
    );
  }
  if (
    baseBundle.summary.session.status === 'running' ||
    candBundle.summary.session.status === 'running'
  ) {
    caveats.push(
      isEn
        ? 'Session still running: partial deltas.'
        : 'Sessão em andamento: deltas parciais.',
    );
  }
  if (
    baseBundle.summary.inferredEventCount > 0 ||
    candBundle.summary.inferredEventCount > 0
  ) {
    caveats.push(
      isEn
        ? `Inferred events: ${baseBundle.summary.inferredEventCount} in A, ${candBundle.summary.inferredEventCount} in B.`
        : `Eventos inferidos: ${baseBundle.summary.inferredEventCount} em A, ${candBundle.summary.inferredEventCount} em B.`,
    );
  }
  if (input.isTruncatedBase || input.isTruncatedCandidate) {
    caveats.push(
      isEn
        ? `Limit of ${MAX_ANALYTICS_EVENTS.toLocaleString(locale)} events exceeded.`
        : `Limite de ${MAX_ANALYTICS_EVENTS.toLocaleString(locale)} eventos excedido.`,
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
      title: isEn
        ? 'More tool failures in B'
        : 'Mais falhas de ferramenta em B',
      evidence: isEn
        ? `${formatSignedNumber(deltas.toolFailureDelta)} failures in B vs A: ${regressed}.`
        : `${formatSignedNumber(deltas.toolFailureDelta)} falhas em B vs A: ${regressed}.`,
      action: isEn
        ? 'Review tool.failed events and files exclusive to B.'
        : 'Revise tool.failed e arquivos exclusivos de B.',
    });
  }
  if (deltas.durationDeltaMs > 0 && baseBundle.summary.durationMs > 0) {
    const ratio = deltas.durationDeltaMs / baseBundle.summary.durationMs;
    if (ratio >= 0.3 && deltas.durationDeltaMs >= 5_000) {
      recommendations.push({
        id: 'compare-duration-regression',
        priority: 'media',
        title: isEn ? 'Longer duration in B' : 'Maior duração em B',
        evidence: `${formatDurationMs(baseBundle.summary.durationMs)} → ${formatDurationMs(candBundle.summary.durationMs)} (${formatSignedDurationMs(deltas.durationDeltaMs)}, +${(ratio * 100).toFixed(0)}%).`,
        action: isEn
          ? 'Check tools with more calls or higher latency.'
          : 'Verifique ferramentas com mais chamadas ou maior latência.',
      });
    }
  }
  if (recommendations.length === 0) {
    recommendations.push({
      id: 'compare-no-regression',
      priority: 'informativa',
      title: isEn ? 'No regression in B' : 'Sem regressão em B',
      evidence: isEn
        ? `Failures: ${formatSignedNumber(deltas.toolFailureDelta)} · Duration: ${formatSignedDurationMs(deltas.durationDeltaMs)}.`
        : `Falhas: ${formatSignedNumber(deltas.toolFailureDelta)} · Duração: ${formatSignedDurationMs(deltas.durationDeltaMs)}.`,
      action: isEn
        ? 'Keep the configuration from B.'
        : 'Mantenha a configuração de B.',
    });
  }

  const baseReport: Omit<SessionComparisonReport, 'markdownReport'> = {
    projectId: input.projectId,
    projectName: input.projectName,
    generatedAt,
    base: baseBundle.summary,
    candidate: candBundle.summary,
    deltas,
    ...(input.insights ? { insights: input.insights } : {}),
    toolComparisons,
    files: { shared, onlyBase, onlyCandidate },
    caveats,
    recommendations,
  };

  return {
    ...baseReport,
    markdownReport: buildComparisonMarkdownReport(baseReport, locale),
  };
}
