import type {
  EventFidelity,
  HarnessSourceId,
  UsageReport,
} from '../events/canonical-event';
import { sumUsage, type UsageSlice, type UsageTotals } from './session-usage';
import type { UsageSettings } from './usage-settings';

const DAY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MAX_TOP_SESSIONS = 20;

/** Dias no fuso do computador, com as duas pontas incluídas. */
export interface UsageOverviewFilter {
  readonly projectId?: string;
  readonly fromDay?: string;
  readonly toDay?: string;
}

/** Consumo já somado de uma sessão, em um dia, com um modelo. */
export interface UsageBucket extends UsageReport {
  readonly projectId: string;
  readonly sessionId: string;
  readonly harness: HarnessSourceId;
  readonly day: string;
  readonly responseCount: number;
  readonly fidelity: EventFidelity;
}

export interface UsageDay extends UsageSlice {
  readonly day: string;
}

export interface UsageGroup extends UsageSlice {
  readonly id: string;
  readonly label?: string;
}

export interface UsageSessionGroup extends UsageGroup {
  readonly projectId: string;
  readonly harness: HarnessSourceId;
}

export interface UsageOverview {
  readonly filter: UsageOverviewFilter;
  /** Ausente quando não há medição no período. */
  readonly total?: UsageTotals;
  /** Só os dias com consumo, do mais antigo ao mais novo. */
  readonly days: readonly UsageDay[];
  readonly harnesses: readonly UsageGroup[];
  readonly models: readonly UsageGroup[];
  readonly projects: readonly UsageGroup[];
  /** As sessões que mais consumiram, cada uma com os subagentes dela. */
  readonly topSessions: readonly UsageSessionGroup[];
  readonly sessionCount: number;
}

function isRealDay(value: string): boolean {
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    DAY_REGEX.test(value) &&
    !Number.isNaN(date.getTime()) &&
    date.toISOString().startsWith(value)
  );
}

/** `null` quando algum campo está fora do formato ou o período está invertido. */
export function parseUsageOverviewFilter(
  raw: unknown,
): UsageOverviewFilter | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const { projectId, fromDay, toDay } = raw as Record<string, unknown>;
  const isDay = (value: unknown): value is string | undefined =>
    value === undefined || (typeof value === 'string' && isRealDay(value));
  if (
    (projectId !== undefined &&
      (typeof projectId !== 'string' ||
        projectId.length === 0 ||
        projectId.length > 200)) ||
    !isDay(fromDay) ||
    !isDay(toDay) ||
    (fromDay && toDay && fromDay > toDay)
  ) {
    return null;
  }
  return {
    ...(projectId ? { projectId } : {}),
    ...(fromDay ? { fromDay } : {}),
    ...(toDay ? { toDay } : {}),
  };
}

export function buildUsageOverview(input: {
  readonly filter: UsageOverviewFilter;
  readonly buckets: readonly UsageBucket[];
  readonly settings: UsageSettings;
  /** Sessão principal de cada subagente; sem entrada, a sessão é a própria raiz. */
  readonly rootBySession: ReadonlyMap<string, string>;
  readonly projectNames: ReadonlyMap<string, string>;
}): UsageOverview {
  const { filter, buckets, settings, rootBySession, projectNames } = input;
  const total = sumUsage(buckets, settings);
  if (!total) {
    return {
      filter,
      days: [],
      harnesses: [],
      models: [],
      projects: [],
      topSessions: [],
      sessionCount: 0,
    };
  }

  const groupBy = (keyOf: (bucket: UsageBucket) => string) => {
    const lists = new Map<string, UsageBucket[]>();
    for (const bucket of buckets) {
      const key = keyOf(bucket);
      const list = lists.get(key) ?? [];
      list.push(bucket);
      lists.set(key, list);
    }
    return [...lists].flatMap(([id, list]) => {
      const totals = sumUsage(list, settings);
      const share =
        totals && total.newTokens > 0 ? totals.newTokens / total.newTokens : 0;
      return totals ? [{ list, usage: { ...totals, id, share } }] : [];
    });
  };
  const rankBy = (keyOf: (bucket: UsageBucket) => string) =>
    groupBy(keyOf).sort((a, b) => b.usage.newTokens - a.usage.newTokens);

  const sessions = rankBy(
    ({ sessionId }) => rootBySession.get(sessionId) ?? sessionId,
  );
  return {
    filter,
    total,
    days: groupBy(({ day }) => day)
      .map(({ usage: { id, ...usage } }) => ({ ...usage, day: id }))
      .sort((a, b) => a.day.localeCompare(b.day)),
    harnesses: rankBy(({ harness }) => harness).map(({ usage }) => usage),
    models: rankBy(({ model }) => model ?? '').map(({ usage }) => usage),
    projects: rankBy(({ projectId }) => projectId).map(({ usage }) => {
      const label = projectNames.get(usage.id);
      return { ...usage, ...(label ? { label } : {}) };
    }),
    topSessions: sessions
      .slice(0, MAX_TOP_SESSIONS)
      .flatMap(({ usage, list: [first] }) =>
        first
          ? [{ ...usage, projectId: first.projectId, harness: first.harness }]
          : [],
      ),
    sessionCount: sessions.length,
  };
}
