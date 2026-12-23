import { join } from 'node:path';
import { app, safeStorage } from 'electron';
import { HttpAiGateway } from '../adapters/ai';
import { AntigravityAdapter } from '../adapters/harness/antigravity';
import { createClaudeCodeAdapter } from '../adapters/harness/claude-code';
import { createCodexAdapter } from '../adapters/harness/codex';
import type { HarnessAdapterPort } from '../core/ports/adapter-port';
import type { AiGatewayPort } from '../core/ports/ai-gateway-port';
import type { CredentialStorePort } from '../core/ports/credential-store-port';
import { GetSessionGraphUseCase } from '../core/use-cases/get-session-graph';
import { GetSystemHealthUseCase } from '../core/use-cases/get-system-health';
import { GetUsageOverviewUseCase } from '../core/use-cases/get-usage-overview';
import {
  CompareSessionsUseCase,
  DeleteHistorySessionUseCase,
  GetProjectHistoryOverviewUseCase,
  SearchHistoryEventsUseCase,
} from '../core/use-cases/history-analytics';
import { IngestEventsUseCase } from '../core/use-cases/ingest-events';
import {
  ListProjectsUseCase,
  RegisterProjectUseCase,
  RelocateProjectUseCase,
  UpdateProjectMemoryLocationUseCase,
} from '../core/use-cases/manage-projects';
import {
  ListSessionsUseCase,
  QueryEventsUseCase,
} from '../core/use-cases/query-events';
import { SessionInsightsReader } from '../core/use-cases/session-insights';
import { SafeStorageCredentialStore } from '../infrastructure/credentials';
import { createCaptureLog } from '../infrastructure/diagnostics/capture-log';
import {
  inspectSqliteStorageBytes,
  MarkdownMemoryStore,
  MarkdownSkillsStore,
  sha256Hex,
} from '../infrastructure/filesystem';
import {
  ALL_MIGRATIONS,
  SqlitePersistence,
} from '../infrastructure/persistence';
import {
  SkillsTerminalRunner,
  type SkillsTerminalStreamEvent,
} from '../infrastructure/process';
import { WatcherCoordinator } from './watcher-coordinator';
import { MAIN_WINDOW_SECURITY_PREFERENCES } from './window';

export interface MainRuntimeContext {
  readonly captureLog: ReturnType<typeof createCaptureLog>;
  readonly persistence: SqlitePersistence;
  readonly getSystemHealth: GetSystemHealthUseCase;
  readonly listProjects: ListProjectsUseCase;
  readonly registerProject: RegisterProjectUseCase;
  readonly relocateProject: RelocateProjectUseCase;
  readonly updateProjectMemoryLocation: UpdateProjectMemoryLocationUseCase;
  readonly memoryStore: MarkdownMemoryStore;
  readonly skillsStore: MarkdownSkillsStore;
  readonly skillsTerminal: SkillsTerminalRunner;
  readonly credentialStore: CredentialStorePort;
  readonly aiGateway: AiGatewayPort;
  readonly ingestEvents: IngestEventsUseCase;
  readonly listSessions: ListSessionsUseCase;
  readonly queryEvents: QueryEventsUseCase;
  readonly getSessionGraph: GetSessionGraphUseCase;
  readonly getUsageOverview: GetUsageOverviewUseCase;
  readonly getHistoryOverview: GetProjectHistoryOverviewUseCase;
  readonly compareSessions: CompareSessionsUseCase;
  readonly searchHistoryEvents: SearchHistoryEventsUseCase;
  readonly deleteHistorySession: DeleteHistorySessionUseCase;
  readonly getHistoryStorageInfo: (projectId?: string) => {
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
  };
  readonly watchers: WatcherCoordinator;
  readonly harnessAdapters: readonly HarnessAdapterPort[];
  readonly startWatchers: () => void;
  readonly shutdown: () => void;
}

export function resolveDataDirectory(): string {
  const override = process.env.AGENT_CONTROL_DATA_DIR?.trim();
  if (override && override.length > 0) {
    return override;
  }
  return join(app.getPath('userData'), 'data');
}

export function bootstrapMainRuntime(
  options: {
    readonly enableWatchers?: boolean;
    readonly onSkillsTerminalEvent?: (event: SkillsTerminalStreamEvent) => void;
  } = {},
): MainRuntimeContext {
  const dataDir = resolveDataDirectory();
  const dbPath = join(dataDir, 'agent-control.sqlite');

  const persistence = new SqlitePersistence(dbPath);
  try {
    persistence.migrate(ALL_MIGRATIONS);
  } catch (error) {
    persistence.close();
    throw error;
  }

  const getSystemHealth = new GetSystemHealthUseCase(persistence, {
    appVersion: app.getVersion(),
    platform: process.platform,
    electronVersion: process.versions.electron ?? 'unknown',
    nodeVersion: process.versions.node ?? 'unknown',
    ipc: {
      contextIsolated: MAIN_WINDOW_SECURITY_PREFERENCES.contextIsolation,
      sandboxed: MAIN_WINDOW_SECURITY_PREFERENCES.sandbox,
    },
  });

  const listProjects = new ListProjectsUseCase(persistence.projects);
  const registerProject = new RegisterProjectUseCase(
    persistence.projects,
    sha256Hex,
  );
  const relocateProject = new RelocateProjectUseCase(persistence);
  const updateProjectMemoryLocation = new UpdateProjectMemoryLocationUseCase(
    persistence.projects,
  );
  const memoryStore = new MarkdownMemoryStore(dataDir);
  const skillsStore = new MarkdownSkillsStore(dataDir);
  const captureLog = createCaptureLog(join(dataDir, 'capture.log'));
  const skillsTerminal = new SkillsTerminalRunner({
    onEvent: options.onSkillsTerminalEvent,
  });
  const credentialStore = new SafeStorageCredentialStore({
    dataDir,
    backend: safeStorage,
    preferences: persistence.preferences,
  });
  const aiGateway = new HttpAiGateway({
    preferences: persistence.preferences,
    credentialStore,
  });
  const ingestEvents = new IngestEventsUseCase(persistence, sha256Hex);
  const listSessions = new ListSessionsUseCase(
    persistence.sessions,
    persistence.events,
  );
  const queryEvents = new QueryEventsUseCase(persistence.events);
  const sessionInsights = new SessionInsightsReader(persistence);
  const getSessionGraph = new GetSessionGraphUseCase(
    persistence,
    sessionInsights,
  );
  const getHistoryOverview = new GetProjectHistoryOverviewUseCase(
    persistence.projects,
    persistence.sessions,
    persistence.history,
  );
  const compareSessions = new CompareSessionsUseCase(
    persistence.projects,
    persistence.sessions,
    persistence.history,
    { insights: sessionInsights },
  );
  const searchHistoryEvents = new SearchHistoryEventsUseCase(
    persistence.projects,
    persistence.history,
  );
  const deleteHistorySession = new DeleteHistorySessionUseCase(
    persistence.projects,
    persistence.sessions,
    persistence.history,
  );
  const getHistoryStorageInfo = (projectId?: string) => {
    const bytes = inspectSqliteStorageBytes(persistence.dbFilePath);
    const counts = persistence.history.getStorageCounts(projectId);
    return {
      ...bytes,
      retentionPolicy: 'indefinite' as const,
      ...counts,
      ...(projectId ? { projectId } : {}),
    };
  };
  const watchers = new WatcherCoordinator(ingestEvents);
  const harnessAdapters: readonly HarnessAdapterPort[] = [
    new AntigravityAdapter({ persistence, ingestEvents, dataDir }),
    createClaudeCodeAdapter({ persistence, ingestEvents }),
    createCodexAdapter({ persistence, ingestEvents }),
  ];

  let closed = false;
  const startWatchers = (): void => {
    if (closed || options.enableWatchers === false) {
      return;
    }
    for (const project of listProjects.execute()) {
      watchers.watchProject(project);
    }
  };

  const shutdown = (): void => {
    if (closed) {
      return;
    }
    closed = true;
    aiGateway.cancelAll();
    skillsTerminal.stopAll();
    watchers.stopAll();
    persistence.close();
  };

  return {
    persistence,
    getSystemHealth,
    listProjects,
    registerProject,
    relocateProject,
    updateProjectMemoryLocation,
    memoryStore,
    skillsStore,
    captureLog,
    skillsTerminal,
    credentialStore,
    aiGateway,
    ingestEvents,
    listSessions,
    queryEvents,
    getSessionGraph,
    getUsageOverview: new GetUsageOverviewUseCase(persistence),
    getHistoryOverview,
    compareSessions,
    searchHistoryEvents,
    deleteHistorySession,
    getHistoryStorageInfo,
    watchers,
    harnessAdapters,
    startWatchers,
    shutdown,
  };
}
