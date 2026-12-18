import type { PersistedEvent } from '../domain/event-query';
import type {
  AnalyticsEventFact,
  HistoryEventSearchFilter,
  HistoryEventSearchResult,
} from '../domain/history-analytics';

export interface QueryAnalyticsFactsOptions {
  readonly sessionId?: string;
  readonly fromIso?: string;
  readonly toIso?: string;
  readonly maxEvents?: number;
}

export interface QueryAnalyticsFactsResult {
  readonly facts: readonly AnalyticsEventFact[];
  readonly isTruncated: boolean;
}

export interface HistoryStorageCounts {
  readonly totalProjects: number;
  readonly totalSessions: number;
  readonly totalEvents: number;
  readonly projectSessions?: number;
  readonly projectEvents?: number;
}

export interface DeleteSessionResult {
  readonly removed: boolean;
  readonly deletedEvents: number;
}

export interface HistoryRepositoryPort {
  queryProjectAnalyticsFacts(
    projectId: string,
    options?: QueryAnalyticsFactsOptions,
  ): QueryAnalyticsFactsResult;
  searchEvents(
    filter: HistoryEventSearchFilter & {
      readonly fromIso?: string;
      readonly toIso?: string;
    },
  ): HistoryEventSearchResult;
  getStorageCounts(projectId?: string): HistoryStorageCounts;
  deleteSessionWithEvents(
    projectId: string,
    sessionId: string,
  ): DeleteSessionResult;
  iterateProjectEvents(
    projectId: string,
    pageSize?: number,
  ): Iterable<readonly PersistedEvent[]>;
}
