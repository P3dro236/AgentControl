import {
  buildProjectAnalyticsOverview,
  compareSessionExecutions,
  DEFAULT_EVENT_SEARCH_LIMIT,
  type HistoryEventSearchFilter,
  type HistoryEventSearchResult,
  type HistoryFilterCriteria,
  MAX_ANALYTICS_EVENTS,
  MAX_EVENT_SEARCH_LIMIT,
  normalizeHistoryDateRange,
  type ProjectAnalyticsOverview,
  type SessionComparisonReport,
} from '../domain/history-analytics';
import { type AppLocaleId, DEFAULT_APP_LOCALE } from '../domain/locale';
import { listProjectRoots } from '../domain/project';
import type {
  DeleteSessionResult,
  HistoryRepositoryPort,
} from '../ports/history-repository-port';
import type {
  ProjectRepositoryPort,
  SessionRepositoryPort,
} from '../ports/persistence-port';
import type { SessionInsightsReader } from './session-insights';

export class HistoryAnalyticsError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'HistoryAnalyticsError';
    this.code = code;
  }
}

export class GetProjectHistoryOverviewUseCase {
  readonly #projects: ProjectRepositoryPort;
  readonly #sessions: SessionRepositoryPort;
  readonly #history: HistoryRepositoryPort;
  readonly #maxEvents: number;

  constructor(
    projects: ProjectRepositoryPort,
    sessions: SessionRepositoryPort,
    history: HistoryRepositoryPort,
    options: { readonly maxEvents?: number } = {},
  ) {
    this.#projects = projects;
    this.#sessions = sessions;
    this.#history = history;
    this.#maxEvents = options.maxEvents ?? MAX_ANALYTICS_EVENTS;
  }

  execute(
    filter: HistoryFilterCriteria,
    generatedAt?: string,
    locale: AppLocaleId = DEFAULT_APP_LOCALE,
  ): ProjectAnalyticsOverview {
    const project = this.#projects.findById(filter.projectId);
    if (!project) {
      throw new HistoryAnalyticsError(
        'PROJECT_NOT_FOUND',
        locale === 'en-US'
          ? 'The specified project was not found.'
          : 'Projeto informado não foi encontrado.',
      );
    }

    const range = normalizeHistoryDateRange(filter.fromDate, filter.toDate);
    if (!range.ok) {
      throw new HistoryAnalyticsError('INVALID_DATE_RANGE', range.message);
    }

    const sessions = this.#sessions.listByProject(project.id);
    const { facts, isTruncated } = this.#history.queryProjectAnalyticsFacts(
      project.id,
      {
        maxEvents: this.#maxEvents,
        ...(range.fromIso ? { fromIso: range.fromIso } : {}),
        ...(range.toIso ? { toIso: range.toIso } : {}),
      },
    );

    return buildProjectAnalyticsOverview({
      projectId: project.id,
      projectName: project.name,
      projectRootPath: listProjectRoots(project),
      sessions,
      eventFacts: facts,
      filter,
      isTruncated,
      generatedAt,
      locale,
    });
  }
}

export interface CompareSessionsInput {
  readonly projectId: string;
  readonly baseSessionId: string;
  readonly candidateSessionId: string;
}

export class CompareSessionsUseCase {
  readonly #projects: ProjectRepositoryPort;
  readonly #sessions: SessionRepositoryPort;
  readonly #history: HistoryRepositoryPort;
  readonly #maxEvents: number;
  readonly #insights?: SessionInsightsReader;

  constructor(
    projects: ProjectRepositoryPort,
    sessions: SessionRepositoryPort,
    history: HistoryRepositoryPort,
    options: {
      readonly maxEvents?: number;
      readonly insights?: SessionInsightsReader;
    } = {},
  ) {
    this.#projects = projects;
    this.#sessions = sessions;
    this.#history = history;
    this.#maxEvents = options.maxEvents ?? MAX_ANALYTICS_EVENTS;
    this.#insights = options.insights;
  }

  execute(
    input: CompareSessionsInput,
    generatedAt?: string,
    locale: AppLocaleId = DEFAULT_APP_LOCALE,
  ): SessionComparisonReport {
    const isEn = locale === 'en-US';
    const project = this.#projects.findById(input.projectId);
    if (!project) {
      throw new HistoryAnalyticsError(
        'PROJECT_NOT_FOUND',
        isEn
          ? 'The specified project was not found.'
          : 'Projeto informado não foi encontrado.',
      );
    }
    const baseSession = this.#sessions.findById(input.baseSessionId);
    if (!baseSession || baseSession.projectId !== project.id) {
      throw new HistoryAnalyticsError(
        'SESSION_NOT_FOUND',
        isEn
          ? 'Base session not found in this project.'
          : 'Sessão base não encontrada neste projeto.',
      );
    }
    const candidateSession = this.#sessions.findById(input.candidateSessionId);
    if (!candidateSession || candidateSession.projectId !== project.id) {
      throw new HistoryAnalyticsError(
        'SESSION_NOT_FOUND',
        isEn
          ? 'Target session not found in this project.'
          : 'Sessão comparada não encontrada neste projeto.',
      );
    }

    const baseRes = this.#history.queryProjectAnalyticsFacts(project.id, {
      sessionId: baseSession.id,
      maxEvents: this.#maxEvents,
    });
    const candRes = this.#history.queryProjectAnalyticsFacts(project.id, {
      sessionId: candidateSession.id,
      maxEvents: this.#maxEvents,
    });

    return compareSessionExecutions({
      projectId: project.id,
      projectName: project.name,
      projectRootPath: listProjectRoots(project),
      baseSession,
      baseFacts: baseRes.facts,
      candidateSession,
      candidateFacts: candRes.facts,
      isTruncatedBase: baseRes.isTruncated,
      isTruncatedCandidate: candRes.isTruncated,
      ...(this.#insights
        ? {
            insights: {
              base: this.#insights.read({ project, session: baseSession }),
              candidate: this.#insights.read({
                project,
                session: candidateSession,
              }),
            },
          }
        : {}),
      generatedAt,
      locale,
    });
  }
}

export class SearchHistoryEventsUseCase {
  readonly #projects: ProjectRepositoryPort;
  readonly #history: HistoryRepositoryPort;

  constructor(projects: ProjectRepositoryPort, history: HistoryRepositoryPort) {
    this.#projects = projects;
    this.#history = history;
  }

  execute(filter: HistoryEventSearchFilter): HistoryEventSearchResult {
    const project = this.#projects.findById(filter.projectId);
    if (!project) {
      throw new HistoryAnalyticsError(
        'PROJECT_NOT_FOUND',
        'Projeto informado não foi encontrado.',
      );
    }

    const range = normalizeHistoryDateRange(filter.fromDate, filter.toDate);
    if (!range.ok) {
      throw new HistoryAnalyticsError('INVALID_DATE_RANGE', range.message);
    }

    const rawLimit = filter.limit ?? DEFAULT_EVENT_SEARCH_LIMIT;
    const limit = Math.min(
      MAX_EVENT_SEARCH_LIMIT,
      Math.max(
        1,
        Number.isFinite(rawLimit)
          ? Math.trunc(rawLimit)
          : DEFAULT_EVENT_SEARCH_LIMIT,
      ),
    );
    const rawOffset = filter.offset ?? 0;
    const offset = Math.max(
      0,
      Number.isFinite(rawOffset) ? Math.trunc(rawOffset) : 0,
    );

    return this.#history.searchEvents({
      ...filter,
      limit,
      offset,
      fromIso: range.fromIso,
      toIso: range.toIso,
    });
  }
}

export class DeleteHistorySessionUseCase {
  readonly #projects: ProjectRepositoryPort;
  readonly #sessions: SessionRepositoryPort;
  readonly #history: HistoryRepositoryPort;

  constructor(
    projects: ProjectRepositoryPort,
    sessions: SessionRepositoryPort,
    history: HistoryRepositoryPort,
  ) {
    this.#projects = projects;
    this.#sessions = sessions;
    this.#history = history;
  }

  execute(projectId: string, sessionId: string): DeleteSessionResult {
    const project = this.#projects.findById(projectId);
    if (!project) {
      throw new HistoryAnalyticsError(
        'PROJECT_NOT_FOUND',
        'Projeto informado não foi encontrado.',
      );
    }
    const session = this.#sessions.findById(sessionId);
    if (!session || session.projectId !== project.id) {
      throw new HistoryAnalyticsError(
        'SESSION_NOT_FOUND',
        'Sessão informada não pertence a este projeto.',
      );
    }
    return this.#history.deleteSessionWithEvents(project.id, session.id);
  }
}
