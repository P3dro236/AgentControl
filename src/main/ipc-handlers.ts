import { existsSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { type BrowserWindow, dialog, ipcMain } from 'electron';
import {
  type AiMarkdownEditTarget,
  type AiQuestionAnswer,
  isAiProviderId,
  isValidAiRequestId,
  MAX_ADAPTIVE_QUESTIONS,
  MAX_AI_ANSWER_CHARS,
  MAX_AI_DESCRIPTION_CHARS,
  MAX_AI_DOCUMENT_BYTES,
  MAX_AI_INSTRUCTION_CHARS,
  normalizeOrRejectModelId,
} from '../core/domain/ai';
import {
  type ConsistencyReport,
  MEMORY_SCOPES,
  type MemoryDocument,
  type MemoryScope,
  type MemoryStatusReport,
} from '../core/domain/context-memory';
import {
  isValidCredentialKey,
  MAX_CREDENTIAL_LABEL_LENGTH,
  MAX_CREDENTIAL_SECRET_BYTES,
} from '../core/domain/credentials';
import {
  EVENT_CATEGORY_FILTERS,
  type EventCategoryFilter,
  type HistoryFilterCriteria,
  type HistoryStorageInfo,
  MAX_EVENT_SEARCH_LIMIT,
  MAX_HISTORY_SEARCH_QUERY_LENGTH,
} from '../core/domain/history-analytics';
import {
  DETAIL_PROFILES,
  type DetailProfile,
  getDetailProfileSpecs,
  INTEGRATION_HARNESS_LABELS,
  type IntegrationHarnessId,
  isLocalTranscriptHarness,
  type ProjectIntegrationRecord,
} from '../core/domain/integration';
import {
  APP_LOCALE_PREF_KEY,
  type AppLocaleId,
  isAppLocaleId,
  parseAppLocale,
} from '../core/domain/locale';
import type { MemoryLocation, ProjectRecord } from '../core/domain/project';
import type {
  ProjectFileDiff,
  ProjectFileTree,
} from '../core/domain/project-files';
import { SESSION_STATUSES, type SessionStatus } from '../core/domain/session';
import {
  DEFAULT_GRAPH_LAYOUT,
  GRAPH_LAYOUT_IDS,
  type GraphLayoutId,
} from '../core/domain/session-graph';
import {
  SKILL_SCOPES,
  type SkillDocument,
  type SkillScope,
  type SkillsLibraryReport,
  type SkillTransferMode,
  type SkillTransferResult,
  slugifySkillSegment,
} from '../core/domain/skills';
import {
  APP_THEME_PREF_KEY,
  type AppThemeId,
  isAppThemeId,
  parseAppTheme,
} from '../core/domain/theme';
import { parseUsageOverviewFilter } from '../core/domain/usage-overview';
import { parseUsageSettings } from '../core/domain/usage-settings';
import {
  EVENT_FIDELITIES,
  type EventFidelity,
  HARNESS_SOURCES,
  type HarnessSourceId,
} from '../core/events/canonical-event';
import type { HarnessAdapterPort } from '../core/ports/adapter-port';
import type { AiGatewayPort } from '../core/ports/ai-gateway-port';
import type { CredentialStorePort } from '../core/ports/credential-store-port';
import type { PreferencesRepositoryPort } from '../core/ports/persistence-port';
import type { GetSessionGraphUseCase } from '../core/use-cases/get-session-graph';
import type { GetSystemHealthUseCase } from '../core/use-cases/get-system-health';
import type { GetUsageOverviewUseCase } from '../core/use-cases/get-usage-overview';
import type {
  CompareSessionsUseCase,
  DeleteHistorySessionUseCase,
  GetProjectHistoryOverviewUseCase,
  SearchHistoryEventsUseCase,
} from '../core/use-cases/history-analytics';
import type {
  ListProjectsUseCase,
  RegisterProjectUseCase,
  RelocateProjectUseCase,
  UpdateProjectMemoryLocationUseCase,
} from '../core/use-cases/manage-projects';
import {
  loadUsageSettings,
  saveUsageSettings,
} from '../core/use-cases/manage-usage-settings';
import type {
  ListSessionsUseCase,
  QueryEventsUseCase,
} from '../core/use-cases/query-events';
import type { CaptureLog } from '../infrastructure/diagnostics/capture-log';
import { INTEGRATION_CHANNELS, IPC_CHANNELS } from '../shared/ipc/channels';
import type {
  ExportHistoryProjectJsonResponse,
  ExportHistoryReportResponse,
  IpcResult,
  PickDirectoryResponse,
  RelocateProjectResponse,
  SkillExportResponse,
  SkillImportResponse,
  SkillsTerminalSessionSnapshot,
  SystemStatus,
} from '../shared/ipc/contracts';
import type { WatcherCoordinator } from './watcher-coordinator';

const LOCALHOST_HOSTS = new Set(['localhost', '127.0.0.1']);
const FIDELITY_SET = new Set<string>(EVENT_FIDELITIES);
const DETAIL_PROFILE_SET = new Set<string>(DETAIL_PROFILES);
const GRAPH_LAYOUT_SET = new Set<string>(GRAPH_LAYOUT_IDS);
const MEMORY_SCOPE_SET = new Set<string>(MEMORY_SCOPES);
const SKILL_SCOPE_SET = new Set<string>(SKILL_SCOPES);
const SESSION_STATUS_SET = new Set<string>(SESSION_STATUSES);
const HARNESS_SOURCE_SET = new Set<string>(HARNESS_SOURCES);
const EVENT_CATEGORY_SET = new Set<string>(EVENT_CATEGORY_FILTERS);
const GRAPH_LAYOUT_PREF_KEY = 'graph.layout';
const MAX_STRING_LENGTH = 512;
const MAX_MARKDOWN_IPC_BYTES = 512 * 1024;

export interface TrustedOriginPolicy {
  readonly allowedFileUrl?: string;
  readonly allowedDevOrigin?: string;
  readonly platform?: string;
}

export function parseAllowedDevOrigin(
  rendererUrl?: string,
): string | undefined {
  if (!rendererUrl) {
    return undefined;
  }

  try {
    const parsed = new URL(rendererUrl);
    if (parsed.protocol === 'http:' && LOCALHOST_HOSTS.has(parsed.hostname)) {
      return parsed.origin;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function normalizeFilePathname(pathname: string, platform: string): string {
  const decoded = decodeURIComponent(pathname);
  return platform === 'win32' ? decoded.toLowerCase() : decoded;
}

export function isTrustedSenderUrl(
  senderUrl: string | undefined,
  policy: TrustedOriginPolicy = {},
): boolean {
  if (!senderUrl) {
    return false;
  }

  const platform = policy.platform ?? process.platform;

  try {
    const parsed = new URL(senderUrl);

    if (parsed.protocol === 'file:' && policy.allowedFileUrl) {
      const allowed = new URL(policy.allowedFileUrl);
      if (allowed.protocol !== 'file:') {
        return false;
      }
      if (parsed.hostname.toLowerCase() !== allowed.hostname.toLowerCase()) {
        return false;
      }
      return (
        normalizeFilePathname(parsed.pathname, platform) ===
        normalizeFilePathname(allowed.pathname, platform)
      );
    }

    if (policy.allowedDevOrigin && parsed.origin === policy.allowedDevOrigin) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

export interface SenderFrameInfo {
  readonly url: string;
  readonly parent: unknown;
}

export interface SystemStatusHandlerOptions extends TrustedOriginPolicy {
  readonly onFirstStatusServed?: (status: SystemStatus) => void;
  readonly onError?: (channel: string, error: unknown) => void;
}

export interface MemoryStorePort {
  getStatus(
    scope: MemoryScope,
    project?: ProjectRecord,
    locale?: AppLocaleId,
  ): MemoryStatusReport;
  initializeStructure(
    scope: MemoryScope,
    project?: ProjectRecord,
  ): MemoryStatusReport;
  readDocument(
    scope: MemoryScope,
    project: ProjectRecord | undefined,
    relativePath: string,
  ): MemoryDocument;
  writeDocument(
    scope: MemoryScope,
    project: ProjectRecord | undefined,
    relativePath: string,
    content: string,
    createOnly?: boolean,
  ): MemoryDocument;
  validateProjectConsistency(project: ProjectRecord): ConsistencyReport;
}

export interface SkillsStorePort {
  listSkills(scope: SkillScope, project?: ProjectRecord): SkillsLibraryReport;
  readSkill(
    scope: SkillScope,
    project: ProjectRecord | undefined,
    relativePath: string,
  ): SkillDocument;
  createSkill(
    scope: SkillScope,
    project: ProjectRecord | undefined,
    input: {
      readonly name: string;
      readonly category: string;
      readonly description?: string;
    },
  ): SkillDocument;
  writeSkill(
    scope: SkillScope,
    project: ProjectRecord | undefined,
    relativePath: string,
    content: string,
  ): SkillDocument;
  duplicateSkill(
    scope: SkillScope,
    project: ProjectRecord | undefined,
    relativePath: string,
    targetSlug: string,
  ): SkillDocument;
  deleteSkill(
    scope: SkillScope,
    project: ProjectRecord | undefined,
    relativePath: string,
  ): void;
  transferSkill(params: {
    readonly sourceScope: SkillScope;
    readonly targetScope: SkillScope;
    readonly project: ProjectRecord;
    readonly relativePath: string;
    readonly mode: SkillTransferMode;
    readonly targetCategory?: string;
    readonly targetSlug?: string;
  }): SkillTransferResult;
  importSkillFromPath(
    sourceAbsPath: string,
    scope: SkillScope,
    project: ProjectRecord | undefined,
    options?: { readonly category?: string; readonly targetSlug?: string },
  ): SkillDocument;
  exportSkillToPath(
    scope: SkillScope,
    project: ProjectRecord | undefined,
    relativePath: string,
    destAbsPath: string,
  ): string;
  resolveTerminalCwd(scope: SkillScope, project?: ProjectRecord): string;
}

export interface SkillsTerminalPort {
  getState(): SkillsTerminalSessionSnapshot;
  run(params: {
    readonly scope: SkillScope;
    readonly projectId?: string;
    readonly cwd: string;
    readonly command: string;
  }): SkillsTerminalSessionSnapshot;
  writeStdin(sessionId: string, data: string): void;
  cancel(sessionId: string): SkillsTerminalSessionSnapshot;
}

export interface HistoryIpcDependencies {
  readonly getOverview: GetProjectHistoryOverviewUseCase;
  readonly compareSessions: CompareSessionsUseCase;
  readonly searchEvents: SearchHistoryEventsUseCase;
  readonly deleteSession: DeleteHistorySessionUseCase;
  readonly getStorageInfo: (projectId?: string) => HistoryStorageInfo;
  readonly exportReportToPath: (
    destAbsPath: string,
    markdown: string,
  ) => string;
  readonly exportProjectJsonToPath: (
    project: ProjectRecord,
    destAbsPath: string,
  ) => {
    readonly exportedPath: string;
    readonly sessionCount: number;
    readonly eventCount: number;
  };
}

export interface IpcHandlersDependencies {
  readonly getSystemHealth: GetSystemHealthUseCase;
  readonly listProjects?: ListProjectsUseCase;
  readonly registerProject?: RegisterProjectUseCase;
  readonly relocateProject?: RelocateProjectUseCase;
  readonly updateProjectMemoryLocation?: UpdateProjectMemoryLocationUseCase;
  readonly memoryStore?: MemoryStorePort;
  readonly skillsStore?: SkillsStorePort;
  readonly skillsTerminal?: SkillsTerminalPort;
  readonly credentialStore?: CredentialStorePort;
  readonly aiGateway?: AiGatewayPort;
  readonly listSessions?: ListSessionsUseCase;
  readonly queryEvents?: QueryEventsUseCase;
  readonly getSessionGraph?: GetSessionGraphUseCase;
  readonly getUsageOverview?: GetUsageOverviewUseCase;
  readonly history?: HistoryIpcDependencies;
  readonly preferences?: PreferencesRepositoryPort;
  readonly listUsageModels?: () => readonly string[];
  readonly onThemeChanged?: (theme: AppThemeId) => void;
  readonly listProjectFiles?: (project: ProjectRecord) => ProjectFileTree;
  readonly getProjectFileDiff?: (
    project: ProjectRecord,
    relativePath: string,
  ) => ProjectFileDiff | Promise<ProjectFileDiff>;
  readonly watchers?: WatcherCoordinator;
  readonly captureLog?: CaptureLog;
  readonly harnessAdapters?: readonly HarnessAdapterPort[];
  readonly findProjectById?: (projectId: string) => ProjectRecord | null;
  readonly findIntegration?: (
    projectId: string,
    harness: IntegrationHarnessId,
  ) => ProjectIntegrationRecord | null;
  readonly getWindow?: () => BrowserWindow | null;
  readonly confirmTerminalCommand?: (params: {
    readonly command: string;
    readonly cwd: string;
    readonly scope: SkillScope;
  }) => Promise<boolean> | boolean;
}

function readErrorCode(error: unknown): string | undefined {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as { code?: unknown }).code === 'string'
  ) {
    return (error as { code: string }).code;
  }
  return undefined;
}

function resolveScopedProject<S extends 'project' | 'global'>(
  payload: Record<string, unknown>,
  scopeSet: ReadonlySet<string>,
  label: string,
  findProjectById: (projectId: string) => ProjectRecord | null,
): { readonly scope: S; readonly project?: ProjectRecord } | IpcResult<never> {
  if (typeof payload.scope !== 'string' || !scopeSet.has(payload.scope)) {
    return invalidArgsResult(`Escopo de ${label} inválido.`);
  }
  const scope = payload.scope as S;
  if (scope === 'global') {
    if (payload.projectId !== undefined) {
      return invalidArgsResult('Escopo global não deve informar projectId.');
    }
    return { scope };
  }
  if (!isBoundedNonEmptyString(payload.projectId)) {
    return invalidArgsResult(
      `Informe projectId válido para operar em ${label} do projeto.`,
    );
  }
  const project = findProjectById(payload.projectId);
  if (!project) {
    return errorResult(
      'PROJECT_NOT_FOUND',
      'Projeto informado não foi encontrado.',
    );
  }
  return { scope, project };
}

function defaultErrorLogger(channel: string, error: unknown): void {
  const detail =
    error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`[IPC:${channel}] ${detail}\n`);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBoundedNonEmptyString(
  value: unknown,
  maxLength: number = MAX_STRING_LENGTH,
): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= maxLength
  );
}

function errorResult<T>(code: string, message: string): IpcResult<T> {
  return {
    ok: false,
    error: { code, message },
  };
}

function unauthorizedResult<T>(): IpcResult<T> {
  return errorResult('UNAUTHORIZED_SENDER', 'Origem IPC não autorizada.');
}

function invalidArgsResult<T>(message: string): IpcResult<T> {
  return errorResult('INVALID_ARGUMENTS', message);
}

function isAuthorizedFrame(
  senderFrame: SenderFrameInfo | null | undefined,
  policy: TrustedOriginPolicy,
): boolean {
  return Boolean(
    senderFrame &&
      senderFrame.parent === null &&
      isTrustedSenderUrl(senderFrame.url, policy),
  );
}

/** Valida a pasta escolhida para um projeto e devolve seu caminho canônico. */
function resolveProjectDirectory(rootPath: string): string | IpcResult<never> {
  const resolvedRoot = resolve(rootPath.trim());
  let canonicalRoot = resolvedRoot;
  try {
    if (!statSync(resolvedRoot).isDirectory()) {
      return invalidArgsResult(
        'O caminho informado deve ser um diretório existente.',
      );
    }
    canonicalRoot = realpathSync.native(resolvedRoot);
  } catch {
    return invalidArgsResult('Diretório informado não foi encontrado.');
  }
  if (dirname(canonicalRoot) === canonicalRoot) {
    return invalidArgsResult(
      'Não é permitido registrar a raiz do sistema de arquivos como projeto.',
    );
  }
  return canonicalRoot;
}

function registerAuthorizedHandler<T>(
  channel: string,
  policy: TrustedOriginPolicy,
  logError: (channel: string, error: unknown) => void,
  errorCode: string,
  errorMessage: string,
  handler: (args: readonly unknown[]) => IpcResult<T> | Promise<IpcResult<T>>,
): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isAuthorizedFrame(event.senderFrame, policy)) {
      return unauthorizedResult<T>();
    }
    try {
      const result = handler(args);
      if (result instanceof Promise) {
        return result.catch((error: unknown) => {
          logError(channel, error);
          return errorResult<T>(errorCode, errorMessage);
        });
      }
      return result;
    } catch (error) {
      logError(channel, error);
      return errorResult<T>(errorCode, errorMessage);
    }
  });
}

export function createSystemStatusHandler(
  useCase: GetSystemHealthUseCase,
  options: SystemStatusHandlerOptions = {},
) {
  let notified = false;
  const logError = options.onError ?? defaultErrorLogger;

  return (
    senderFrame: SenderFrameInfo | null | undefined,
    args: readonly unknown[],
  ): IpcResult<SystemStatus> => {
    if (!isAuthorizedFrame(senderFrame, options)) {
      return unauthorizedResult();
    }
    if (args.length > 0) {
      return invalidArgsResult('Este canal não aceita argumentos.');
    }

    try {
      const status = useCase.execute();
      if (!notified && options.onFirstStatusServed) {
        notified = true;
        options.onFirstStatusServed(status);
      }
      return { ok: true, data: status };
    } catch (error) {
      logError(IPC_CHANNELS.SYSTEM_GET_STATUS, error);
      return {
        ok: false,
        error: {
          code: 'INTERNAL_STATUS_ERROR',
          message: 'Falha ao consultar estado local do runtime.',
        },
      };
    }
  };
}

export function registerIpcHandlers(
  depsOrUseCase: GetSystemHealthUseCase | IpcHandlersDependencies,
  options: SystemStatusHandlerOptions = {},
): void {
  const deps: IpcHandlersDependencies =
    'execute' in depsOrUseCase
      ? { getSystemHealth: depsOrUseCase }
      : depsOrUseCase;
  const logError = options.onError ?? defaultErrorLogger;
  const getActiveLocale = (): AppLocaleId =>
    parseAppLocale(deps.preferences?.get(APP_LOCALE_PREF_KEY));

  const handleSystemStatus = createSystemStatusHandler(
    deps.getSystemHealth,
    options,
  );
  ipcMain.handle(IPC_CHANNELS.SYSTEM_GET_STATUS, (event, ...args) =>
    handleSystemStatus(event.senderFrame, args),
  );

  if (deps.listProjects) {
    const listProjects = deps.listProjects;
    registerAuthorizedHandler(
      IPC_CHANNELS.PROJECTS_LIST,
      options,
      logError,
      'PROJECTS_LIST_ERROR',
      'Falha ao listar projetos registrados.',
      (args) => {
        if (args.length > 0) {
          return invalidArgsResult('Este canal não aceita argumentos.');
        }
        return { ok: true, data: listProjects.execute() };
      },
    );
  }

  if (deps.registerProject) {
    const registerProject = deps.registerProject;
    registerAuthorizedHandler(
      IPC_CHANNELS.PROJECTS_REGISTER,
      options,
      logError,
      'PROJECTS_REGISTER_ERROR',
      'Falha ao registrar projeto.',
      (args) => {
        const payload = args[0];
        if (args.length !== 1 || !isPlainObject(payload)) {
          return invalidArgsResult(
            'Payload inválido para registro de projeto.',
          );
        }
        if (!isBoundedNonEmptyString(payload.rootPath, 4096)) {
          return invalidArgsResult('Informe um caminho de diretório válido.');
        }
        if (
          payload.name !== undefined &&
          !isBoundedNonEmptyString(payload.name, 200)
        ) {
          return invalidArgsResult('Nome do projeto inválido.');
        }
        if (
          payload.memoryLocation !== undefined &&
          payload.memoryLocation !== 'project' &&
          payload.memoryLocation !== 'central'
        ) {
          return invalidArgsResult('Localização de memória inválida.');
        }

        const root = resolveProjectDirectory(payload.rootPath);
        if (typeof root !== 'string') {
          return root;
        }
        const canonicalRoot = root;

        const resolvedName =
          typeof payload.name === 'string' && payload.name.trim().length > 0
            ? payload.name.trim()
            : basename(canonicalRoot) || canonicalRoot;

        const result = registerProject.execute({
          name: resolvedName,
          rootPath: canonicalRoot,
          ...(payload.memoryLocation
            ? { memoryLocation: payload.memoryLocation }
            : {}),
        });
        deps.watchers?.watchProject(result.project);
        return { ok: true, data: result };
      },
    );
  }

  if (deps.relocateProject) {
    const relocateProject = deps.relocateProject;
    registerAuthorizedHandler<RelocateProjectResponse>(
      IPC_CHANNELS.PROJECTS_RELOCATE,
      options,
      logError,
      'PROJECTS_RELOCATE_ERROR',
      'Falha ao trocar a pasta do projeto.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.projectId) ||
          !isBoundedNonEmptyString(payload.rootPath, 4096) ||
          (payload.mergeExisting !== undefined &&
            typeof payload.mergeExisting !== 'boolean')
        ) {
          return invalidArgsResult(
            'Informe projectId e um caminho de diretório válidos.',
          );
        }
        const root = resolveProjectDirectory(payload.rootPath);
        if (typeof root !== 'string') {
          return root;
        }
        const result = relocateProject.execute({
          projectId: payload.projectId,
          rootPath: root,
          mergeExisting: payload.mergeExisting === true,
        });
        if (result.kind === 'not-found') {
          return errorResult(
            'PROJECT_NOT_FOUND',
            'Projeto informado não foi encontrado.',
          );
        }
        if (result.kind === 'other-has-hooks') {
          return errorResult(
            'PROJECT_HAS_HOOKS',
            `Esta pasta já é do projeto "${result.other.name}", que tem o Antigravity ativo. Remova essa integração dele antes de juntar os dois.`,
          );
        }
        if (result.kind === 'path-in-use') {
          return {
            ok: true,
            data: { relocated: false, otherProjectName: result.other.name },
          };
        }
        const { project, mergedProjectId } = result;
        if (mergedProjectId) {
          deps.watchers?.unwatchProject(mergedProjectId);
        }
        deps.watchers?.unwatchProject(project.id);
        deps.watchers?.watchProject(project);
        for (const adapter of deps.harnessAdapters ?? []) {
          try {
            adapter.handleProjectRelocated?.(project);
          } catch (error) {
            // A troca de pasta já foi gravada; a integração pode ser reativada na tela dela.
            logError(IPC_CHANNELS.PROJECTS_RELOCATE, error);
          }
        }
        return {
          ok: true,
          data: {
            relocated: true,
            project,
            ...(mergedProjectId ? { mergedProjectId } : {}),
          },
        };
      },
    );
  }

  if (deps.getWindow) {
    const getWindow = deps.getWindow;
    registerAuthorizedHandler<PickDirectoryResponse>(
      IPC_CHANNELS.PROJECTS_PICK_DIRECTORY,
      options,
      logError,
      'PICK_DIRECTORY_ERROR',
      'Falha ao abrir seletor de diretório.',
      async (args) => {
        if (args.length > 0) {
          return invalidArgsResult('Este canal não aceita argumentos.');
        }
        const parent = getWindow();
        const result = parent
          ? await dialog.showOpenDialog(parent, {
              properties: ['openDirectory'],
            })
          : await dialog.showOpenDialog({ properties: ['openDirectory'] });
        if (result.canceled || !result.filePaths[0]) {
          return { ok: true, data: { canceled: true } };
        }
        return {
          ok: true,
          data: { canceled: false, directoryPath: result.filePaths[0] },
        };
      },
    );
  }

  if (deps.listSessions) {
    const listSessions = deps.listSessions;
    registerAuthorizedHandler(
      IPC_CHANNELS.SESSIONS_LIST,
      options,
      logError,
      'SESSIONS_LIST_ERROR',
      'Falha ao listar sessões do projeto.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.projectId)
        ) {
          return invalidArgsResult(
            'Informe projectId válido para listar sessões.',
          );
        }
        return { ok: true, data: listSessions.execute(payload.projectId) };
      },
    );
  }

  if (deps.queryEvents) {
    const queryEvents = deps.queryEvents;
    registerAuthorizedHandler(
      IPC_CHANNELS.EVENTS_QUERY,
      options,
      logError,
      'EVENTS_QUERY_ERROR',
      'Falha ao consultar eventos persistidos.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.projectId)
        ) {
          return invalidArgsResult(
            'Informe projectId válido para consultar eventos.',
          );
        }
        if (
          payload.sessionId !== undefined &&
          !isBoundedNonEmptyString(payload.sessionId)
        ) {
          return invalidArgsResult('Campo sessionId inválido.');
        }
        if (
          payload.type !== undefined &&
          !isBoundedNonEmptyString(payload.type)
        ) {
          return invalidArgsResult('Campo type inválido.');
        }
        if (
          payload.fidelity !== undefined &&
          (typeof payload.fidelity !== 'string' ||
            !FIDELITY_SET.has(payload.fidelity))
        ) {
          return invalidArgsResult('Campo fidelity inválido.');
        }
        if (
          payload.harness !== undefined &&
          (typeof payload.harness !== 'string' ||
            !HARNESS_SOURCE_SET.has(payload.harness))
        ) {
          return invalidArgsResult('Campo harness inválido.');
        }
        if (
          payload.order !== undefined &&
          payload.order !== 'asc' &&
          payload.order !== 'desc'
        ) {
          return invalidArgsResult('Campo order inválido.');
        }
        if (
          payload.afterRowSeq !== undefined &&
          (typeof payload.afterRowSeq !== 'number' ||
            !Number.isInteger(payload.afterRowSeq) ||
            payload.afterRowSeq < 0)
        ) {
          return invalidArgsResult('Campo afterRowSeq inválido.');
        }
        if (
          payload.limit !== undefined &&
          (typeof payload.limit !== 'number' || !Number.isFinite(payload.limit))
        ) {
          return invalidArgsResult('Campo limit inválido.');
        }

        return {
          ok: true,
          data: queryEvents.execute({
            projectId: payload.projectId,
            ...(payload.sessionId !== undefined
              ? { sessionId: payload.sessionId }
              : {}),
            ...(payload.type !== undefined ? { type: payload.type } : {}),
            ...(payload.fidelity !== undefined
              ? { fidelity: payload.fidelity as EventFidelity }
              : {}),
            ...(payload.harness !== undefined
              ? { harness: payload.harness as HarnessSourceId }
              : {}),
            ...(payload.order !== undefined ? { order: payload.order } : {}),
            ...(payload.afterRowSeq !== undefined
              ? { afterRowSeq: payload.afterRowSeq }
              : {}),
            ...(payload.limit !== undefined ? { limit: payload.limit } : {}),
          }),
        };
      },
    );
  }

  if (deps.harnessAdapters && deps.findProjectById && deps.findIntegration) {
    const harnessAdapters = deps.harnessAdapters;
    const findProjectById = deps.findProjectById;
    const findIntegration = deps.findIntegration;

    const resolveProject = (
      payload: Record<string, unknown>,
    ): ProjectRecord | IpcResult<never> => {
      if (!isBoundedNonEmptyString(payload.projectId)) {
        return invalidArgsResult('Informe projectId válido.');
      }
      const project = findProjectById(payload.projectId);
      if (!project) {
        return errorResult(
          'PROJECT_NOT_FOUND',
          'Projeto informado não foi encontrado.',
        );
      }
      return project;
    };

    for (const adapter of harnessAdapters) {
      const channels = INTEGRATION_CHANNELS[adapter.id];
      const label = INTEGRATION_HARNESS_LABELS[adapter.id];
      const errorPrefix = adapter.id.toUpperCase().replace('-', '_');

      registerAuthorizedHandler(
        channels.status,
        options,
        logError,
        `${errorPrefix}_STATUS_ERROR`,
        `Falha ao consultar estado da integração ${label}.`,
        (args) => {
          const payload = args[0];
          if (args.length !== 1 || !isPlainObject(payload)) {
            return invalidArgsResult(
              `Payload inválido para status do ${label}.`,
            );
          }
          const project = resolveProject(payload);
          if ('ok' in project) {
            return project;
          }
          return {
            ok: true,
            data: {
              projectFolderExists: existsSync(project.rootPath),
              detection: adapter.detect(),
              integration: findIntegration(project.id, adapter.id),
              profiles: getDetailProfileSpecs(adapter.id),
            },
          };
        },
      );

      registerAuthorizedHandler(
        channels.preview,
        options,
        logError,
        `${errorPrefix}_PREVIEW_ERROR`,
        `Falha ao gerar pré-visualização da configuração ${label}.`,
        (args) => {
          const payload = args[0];
          if (args.length !== 1 || !isPlainObject(payload)) {
            return invalidArgsResult(
              `Payload inválido para pré-visualização do ${label}.`,
            );
          }
          const project = resolveProject(payload);
          if ('ok' in project) {
            return project;
          }
          if (
            typeof payload.detailProfile !== 'string' ||
            !DETAIL_PROFILE_SET.has(payload.detailProfile)
          ) {
            return invalidArgsResult('Perfil de detalhamento inválido.');
          }
          if (typeof payload.enableDiagnosticRule !== 'boolean') {
            return invalidArgsResult(
              'Campo enableDiagnosticRule deve ser booleano.',
            );
          }
          return {
            ok: true,
            data: adapter.previewConfiguration({
              project,
              detailProfile: payload.detailProfile as DetailProfile,
              enableDiagnosticRule: payload.enableDiagnosticRule,
              locale: getActiveLocale(),
            }),
          };
        },
      );

      registerAuthorizedHandler(
        channels.configure,
        options,
        logError,
        `${errorPrefix}_CONFIGURE_ERROR`,
        isLocalTranscriptHarness(adapter.id)
          ? `Falha ao aplicar configuração do ${label}.`
          : `Falha ao aplicar configuração do ${label}. Verifique se os arquivos alvo são regulares e tente novamente.`,
        (args) => {
          const payload = args[0];
          if (args.length !== 1 || !isPlainObject(payload)) {
            return invalidArgsResult(
              `Payload inválido para configuração do ${label}.`,
            );
          }
          if (payload.authorized !== true) {
            return errorResult(
              'AUTHORIZATION_REQUIRED',
              isLocalTranscriptHarness(adapter.id)
                ? 'Autorização explícita é obrigatória antes de ler os registros locais.'
                : 'Autorização explícita é obrigatória antes de alterar arquivos do projeto.',
            );
          }
          const project = resolveProject(payload);
          if ('ok' in project) {
            return project;
          }
          if (
            typeof payload.detailProfile !== 'string' ||
            !DETAIL_PROFILE_SET.has(payload.detailProfile)
          ) {
            return invalidArgsResult('Perfil de detalhamento inválido.');
          }
          if (typeof payload.enableDiagnosticRule !== 'boolean') {
            return invalidArgsResult(
              'Campo enableDiagnosticRule deve ser booleano.',
            );
          }
          return {
            ok: true,
            data: adapter.applyConfiguration({
              project,
              detailProfile: payload.detailProfile as DetailProfile,
              enableDiagnosticRule: payload.enableDiagnosticRule,
              authorized: true,
            }),
          };
        },
      );

      registerAuthorizedHandler(
        channels.sync,
        options,
        logError,
        `${errorPrefix}_SYNC_ERROR`,
        `Falha ao sincronizar eventos do ${label}.`,
        (args) => {
          const payload = args[0];
          if (args.length !== 1 || !isPlainObject(payload)) {
            return invalidArgsResult(
              `Payload inválido para sincronização do ${label}.`,
            );
          }
          const project = resolveProject(payload);
          if ('ok' in project) {
            return project;
          }
          // Volta a observar arquivos de uma pasta que estava ausente e reapareceu.
          deps.watchers?.watchProject(project);
          return {
            ok: true,
            data: deps.captureLog
              ? deps.captureLog(adapter.id, () => adapter.syncProject(project))
              : adapter.syncProject(project),
          };
        },
      );

      registerAuthorizedHandler(
        channels.uninstall,
        options,
        logError,
        `${errorPrefix}_UNINSTALL_ERROR`,
        `Falha ao remover integração do ${label}.`,
        (args) => {
          const payload = args[0];
          if (args.length !== 1 || !isPlainObject(payload)) {
            return invalidArgsResult(
              `Payload inválido para remoção do ${label}.`,
            );
          }
          const project = resolveProject(payload);
          if ('ok' in project) {
            return project;
          }
          adapter.uninstall(project);
          return { ok: true, data: { removed: true as const } };
        },
      );
    }
  }

  if (deps.getSessionGraph) {
    const getSessionGraph = deps.getSessionGraph;
    registerAuthorizedHandler(
      IPC_CHANNELS.SESSIONS_GET_GRAPH,
      options,
      logError,
      'SESSION_GRAPH_ERROR',
      'Falha ao projetar fluxograma da sessão.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.projectId) ||
          !isBoundedNonEmptyString(payload.sessionId)
        ) {
          return invalidArgsResult(
            'Informe projectId e sessionId válidos para consultar o fluxograma.',
          );
        }
        const graph = getSessionGraph.execute({
          projectId: payload.projectId,
          sessionId: payload.sessionId,
          locale: getActiveLocale(),
        });
        if (!graph) {
          return errorResult(
            'SESSION_NOT_FOUND',
            'Sessão informada não foi encontrada para este projeto.',
          );
        }
        return { ok: true, data: graph };
      },
    );
  }

  if (deps.preferences) {
    const preferences = deps.preferences;
    registerAuthorizedHandler(
      IPC_CHANNELS.PREFERENCES_GET_GRAPH_LAYOUT,
      options,
      logError,
      'PREFERENCES_GET_ERROR',
      'Falha ao consultar layout do fluxograma.',
      (args) => {
        if (args.length > 0) {
          return invalidArgsResult('Este canal não aceita argumentos.');
        }
        const stored = preferences.get(GRAPH_LAYOUT_PREF_KEY);
        const layout: GraphLayoutId =
          stored && GRAPH_LAYOUT_SET.has(stored)
            ? (stored as GraphLayoutId)
            : DEFAULT_GRAPH_LAYOUT;
        return { ok: true, data: { layout } };
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.PREFERENCES_SET_GRAPH_LAYOUT,
      options,
      logError,
      'PREFERENCES_SET_ERROR',
      'Falha ao salvar preferência de layout do fluxograma.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          typeof payload.layout !== 'string' ||
          !GRAPH_LAYOUT_SET.has(payload.layout)
        ) {
          return invalidArgsResult('Layout de fluxograma inválido.');
        }
        const layout = payload.layout as GraphLayoutId;
        preferences.set(
          GRAPH_LAYOUT_PREF_KEY,
          layout,
          new Date().toISOString(),
        );
        return { ok: true, data: { layout } };
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.PREFERENCES_GET_THEME,
      options,
      logError,
      'PREFERENCES_GET_ERROR',
      'Falha ao consultar tema da interface.',
      (args) => {
        if (args.length > 0) {
          return invalidArgsResult('Este canal não aceita argumentos.');
        }
        const theme = parseAppTheme(preferences.get(APP_THEME_PREF_KEY));
        return { ok: true, data: { theme } };
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.PREFERENCES_SET_THEME,
      options,
      logError,
      'PREFERENCES_SET_ERROR',
      'Falha ao salvar preferência de tema da interface.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isAppThemeId(payload.theme)
        ) {
          return invalidArgsResult('Tema da interface inválido.');
        }
        const theme = payload.theme;
        preferences.set(APP_THEME_PREF_KEY, theme, new Date().toISOString());
        deps.onThemeChanged?.(theme);
        return { ok: true, data: { theme } };
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.PREFERENCES_GET_LOCALE,
      options,
      logError,
      'PREFERENCES_GET_ERROR',
      'Falha ao consultar idioma da interface.',
      (args) => {
        if (args.length > 0) {
          return invalidArgsResult('Este canal não aceita argumentos.');
        }
        const locale = parseAppLocale(preferences.get(APP_LOCALE_PREF_KEY));
        return { ok: true, data: { locale } };
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.PREFERENCES_SET_LOCALE,
      options,
      logError,
      'PREFERENCES_SET_ERROR',
      'Falha ao salvar preferência de idioma da interface.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isAppLocaleId(payload.locale)
        ) {
          return invalidArgsResult('Idioma da interface inválido.');
        }
        const locale = payload.locale;
        preferences.set(APP_LOCALE_PREF_KEY, locale, new Date().toISOString());
        return { ok: true, data: { locale } };
      },
    );

    const { getUsageOverview } = deps;
    if (getUsageOverview) {
      registerAuthorizedHandler(
        IPC_CHANNELS.USAGE_GET_OVERVIEW,
        options,
        logError,
        'USAGE_OVERVIEW_ERROR',
        'Falha ao consultar o consumo total.',
        (args) => {
          const filter =
            args.length === 1 ? parseUsageOverviewFilter(args[0]) : null;
          return filter
            ? { ok: true, data: getUsageOverview.execute(filter) }
            : invalidArgsResult('Período ou projeto inválido.');
        },
      );
    }

    const describeUsageSettings = () => ({
      settings: loadUsageSettings(preferences),
      observedModels: deps.listUsageModels?.() ?? [],
    });
    registerAuthorizedHandler(
      IPC_CHANNELS.USAGE_GET_SETTINGS,
      options,
      logError,
      'USAGE_SETTINGS_GET_ERROR',
      'Falha ao consultar as opções de consumo.',
      (args) =>
        args.length > 0
          ? invalidArgsResult('Este canal não aceita argumentos.')
          : { ok: true, data: describeUsageSettings() },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.USAGE_SAVE_SETTINGS,
      options,
      logError,
      'USAGE_SETTINGS_SAVE_ERROR',
      'Falha ao salvar as opções de consumo.',
      (args) => {
        const settings = args.length === 1 ? parseUsageSettings(args[0]) : null;
        if (!settings) {
          return invalidArgsResult('Preços ou limites de consumo inválidos.');
        }
        saveUsageSettings(preferences, settings, new Date().toISOString());
        return { ok: true, data: describeUsageSettings() };
      },
    );
  }

  if (deps.listProjectFiles && deps.findProjectById) {
    const listProjectFiles = deps.listProjectFiles;
    const findProjectById = deps.findProjectById;
    registerAuthorizedHandler(
      IPC_CHANNELS.FILES_LIST_TREE,
      options,
      logError,
      'FILES_TREE_ERROR',
      'Falha ao listar árvore de arquivos do projeto.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.projectId)
        ) {
          return invalidArgsResult(
            'Informe projectId válido para listar arquivos.',
          );
        }
        const project = findProjectById(payload.projectId);
        if (!project) {
          return errorResult(
            'PROJECT_NOT_FOUND',
            'Projeto informado não foi encontrado.',
          );
        }
        return { ok: true, data: listProjectFiles(project) };
      },
    );
  }

  if (deps.getProjectFileDiff && deps.findProjectById) {
    const getProjectFileDiff = deps.getProjectFileDiff;
    const findProjectById = deps.findProjectById;
    registerAuthorizedHandler(
      IPC_CHANNELS.FILES_GET_DIFF,
      options,
      logError,
      'FILES_DIFF_ERROR',
      'Falha ao calcular diff do arquivo.',
      async (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.projectId) ||
          !isBoundedNonEmptyString(payload.relativePath, 1_024)
        ) {
          return invalidArgsResult(
            'Informe projectId e relativePath válidos para consultar diff.',
          );
        }
        const project = findProjectById(payload.projectId);
        if (!project) {
          return errorResult(
            'PROJECT_NOT_FOUND',
            'Projeto informado não foi encontrado.',
          );
        }
        return {
          ok: true,
          data: await getProjectFileDiff(project, payload.relativePath),
        };
      },
    );
  }

  if (deps.memoryStore && deps.findProjectById) {
    const memoryStore = deps.memoryStore;
    const findProjectById = deps.findProjectById;

    const resolveScopeAndProject = (payload: Record<string, unknown>) =>
      resolveScopedProject<MemoryScope>(
        payload,
        MEMORY_SCOPE_SET,
        'memória',
        findProjectById,
      );

    registerAuthorizedHandler(
      IPC_CHANNELS.CONTEXT_GET_STATUS,
      options,
      logError,
      'CONTEXT_STATUS_ERROR',
      'Falha ao consultar estado da memória operacional.',
      (args) => {
        const payload = args[0];
        if (args.length !== 1 || !isPlainObject(payload)) {
          return invalidArgsResult(
            'Payload inválido para status da memória operacional.',
          );
        }
        const resolved = resolveScopeAndProject(payload);
        if ('ok' in resolved) {
          return resolved;
        }
        return {
          ok: true,
          data: memoryStore.getStatus(
            resolved.scope,
            resolved.project,
            getActiveLocale(),
          ),
        };
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.CONTEXT_INIT_STRUCTURE,
      options,
      logError,
      'CONTEXT_INIT_ERROR',
      'Falha ao inicializar estrutura de diretórios da memória.',
      (args) => {
        const payload = args[0];
        if (args.length !== 1 || !isPlainObject(payload)) {
          return invalidArgsResult(
            'Payload inválido para inicialização da memória.',
          );
        }
        const resolved = resolveScopeAndProject(payload);
        if ('ok' in resolved) {
          return resolved;
        }
        return {
          ok: true,
          data: memoryStore.initializeStructure(
            resolved.scope,
            resolved.project,
          ),
        };
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.CONTEXT_READ_FILE,
      options,
      logError,
      'CONTEXT_READ_ERROR',
      'Falha ao ler arquivo Markdown da memória.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.relativePath, MAX_STRING_LENGTH)
        ) {
          return invalidArgsResult(
            'Informe escopo e relativePath válidos para ler o arquivo.',
          );
        }
        const resolved = resolveScopeAndProject(payload);
        if ('ok' in resolved) {
          return resolved;
        }
        try {
          return {
            ok: true,
            data: memoryStore.readDocument(
              resolved.scope,
              resolved.project,
              payload.relativePath,
            ),
          };
        } catch (error) {
          const code = readErrorCode(error);
          if (code === 'FILE_NOT_FOUND') {
            return errorResult(
              'FILE_NOT_FOUND',
              'Arquivo Markdown não encontrado na memória.',
            );
          }
          if (code === 'MEMORY_NOT_INITIALIZED') {
            return errorResult(
              'MEMORY_NOT_INITIALIZED',
              'Diretório de memória ainda não foi inicializado.',
            );
          }
          if (code === 'NOT_A_FILE') {
            return errorResult(
              'NOT_A_FILE',
              'O destino informado não é um arquivo regular.',
            );
          }
          if (
            code === 'INVALID_PATH' ||
            code === 'SYMLINK_BLOCKED' ||
            code === 'PATH_OUTSIDE_ROOT'
          ) {
            return invalidArgsResult(
              'Caminho de arquivo Markdown inválido ou bloqueado.',
            );
          }
          if (code === 'FILE_TOO_LARGE') {
            return errorResult(
              'FILE_TOO_LARGE',
              'Arquivo excede o limite máximo de 512 KB.',
            );
          }
          throw error;
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.CONTEXT_WRITE_FILE,
      options,
      logError,
      'CONTEXT_WRITE_ERROR',
      'Falha ao gravar arquivo Markdown da memória.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.relativePath, MAX_STRING_LENGTH) ||
          typeof payload.content !== 'string'
        ) {
          return invalidArgsResult(
            'Informe escopo, relativePath e content válidos para salvar o arquivo.',
          );
        }
        if (
          payload.createOnly !== undefined &&
          typeof payload.createOnly !== 'boolean'
        ) {
          return invalidArgsResult('Campo createOnly deve ser booleano.');
        }
        if (
          Buffer.byteLength(payload.content, 'utf8') > MAX_MARKDOWN_IPC_BYTES
        ) {
          return errorResult(
            'FILE_TOO_LARGE',
            'Conteúdo excede o limite máximo de 512 KB.',
          );
        }
        const resolved = resolveScopeAndProject(payload);
        if ('ok' in resolved) {
          return resolved;
        }
        try {
          return {
            ok: true,
            data: memoryStore.writeDocument(
              resolved.scope,
              resolved.project,
              payload.relativePath,
              payload.content,
              payload.createOnly === true,
            ),
          };
        } catch (error) {
          const code = readErrorCode(error);
          if (code === 'FILE_ALREADY_EXISTS') {
            return errorResult(
              'FILE_ALREADY_EXISTS',
              'Já existe um arquivo com esse caminho na memória.',
            );
          }
          if (code === 'MEMORY_NOT_INITIALIZED') {
            return errorResult(
              'MEMORY_NOT_INITIALIZED',
              'Diretório de memória ainda não foi inicializado.',
            );
          }
          if (code === 'NOT_A_FILE') {
            return errorResult(
              'NOT_A_FILE',
              'O destino informado não é um arquivo regular.',
            );
          }
          if (
            code === 'INVALID_PATH' ||
            code === 'SYMLINK_BLOCKED' ||
            code === 'PATH_OUTSIDE_ROOT'
          ) {
            return invalidArgsResult(
              'Caminho de arquivo Markdown inválido ou bloqueado.',
            );
          }
          if (code === 'FILE_TOO_LARGE') {
            return errorResult(
              'FILE_TOO_LARGE',
              'Conteúdo excede o limite máximo de 512 KB.',
            );
          }
          throw error;
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.CONTEXT_VALIDATE_CONSISTENCY,
      options,
      logError,
      'CONTEXT_CONSISTENCY_ERROR',
      'Falha ao validar consistência da memória operacional.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.projectId)
        ) {
          return invalidArgsResult(
            'Informe projectId válido para validar consistência.',
          );
        }
        const project = findProjectById(payload.projectId);
        if (!project) {
          return errorResult(
            'PROJECT_NOT_FOUND',
            'Projeto informado não foi encontrado.',
          );
        }
        return {
          ok: true,
          data: memoryStore.validateProjectConsistency(project),
        };
      },
    );
  }

  if (deps.updateProjectMemoryLocation) {
    const updateLocation = deps.updateProjectMemoryLocation;
    registerAuthorizedHandler(
      IPC_CHANNELS.CONTEXT_SET_LOCATION,
      options,
      logError,
      'CONTEXT_SET_LOCATION_ERROR',
      'Falha ao atualizar localização da memória do projeto.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.projectId) ||
          (payload.memoryLocation !== 'project' &&
            payload.memoryLocation !== 'central')
        ) {
          return invalidArgsResult(
            'Informe projectId e memoryLocation válidos ("project" ou "central").',
          );
        }
        const updated = updateLocation.execute({
          projectId: payload.projectId,
          memoryLocation: payload.memoryLocation as MemoryLocation,
        });
        if (!updated) {
          return errorResult(
            'PROJECT_NOT_FOUND',
            'Projeto informado não foi encontrado.',
          );
        }
        return { ok: true, data: updated };
      },
    );
  }

  const resolveSkillScope = (
    payload: Record<string, unknown>,
    findProjectById: (projectId: string) => ProjectRecord | null,
  ) =>
    resolveScopedProject<SkillScope>(
      payload,
      SKILL_SCOPE_SET,
      'skills',
      findProjectById,
    );

  if (deps.skillsStore && deps.findProjectById) {
    const skillsStore = deps.skillsStore;
    const findProjectById = deps.findProjectById;

    const mapSkillError = <T>(error: unknown): IpcResult<T> | null => {
      const code = readErrorCode(error);
      const message =
        error instanceof Error ? error.message : 'Operação de skill inválida.';
      if (
        code === 'SKILL_CONFLICT' ||
        code === 'FILE_NOT_FOUND' ||
        code === 'FILE_TOO_LARGE' ||
        code === 'NON_EMPTY_SKILL_DIR'
      ) {
        return errorResult(code, message);
      }
      if (
        code === 'INVALID_PATH' ||
        code === 'INVALID_NAME' ||
        code === 'INVALID_CATEGORY' ||
        code === 'SAME_SCOPE' ||
        code === 'SYMLINK_BLOCKED' ||
        code === 'PATH_OUTSIDE_ROOT'
      ) {
        return invalidArgsResult(message);
      }
      return null;
    };

    registerAuthorizedHandler(
      IPC_CHANNELS.SKILLS_LIST,
      options,
      logError,
      'SKILLS_LIST_ERROR',
      'Falha ao listar biblioteca de skills.',
      (args) => {
        const payload = args[0];
        if (args.length !== 1 || !isPlainObject(payload)) {
          return invalidArgsResult('Payload inválido para listar skills.');
        }
        const resolved = resolveSkillScope(payload, findProjectById);
        if ('ok' in resolved) {
          return resolved;
        }
        return {
          ok: true,
          data: skillsStore.listSkills(resolved.scope, resolved.project),
        };
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.SKILLS_READ,
      options,
      logError,
      'SKILLS_READ_ERROR',
      'Falha ao ler arquivo SKILL.md.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.relativePath, MAX_STRING_LENGTH)
        ) {
          return invalidArgsResult('Informe escopo e relativePath válidos.');
        }
        const resolved = resolveSkillScope(payload, findProjectById);
        if ('ok' in resolved) {
          return resolved;
        }
        try {
          return {
            ok: true,
            data: skillsStore.readSkill(
              resolved.scope,
              resolved.project,
              payload.relativePath,
            ),
          };
        } catch (error) {
          const mapped = mapSkillError<SkillDocument>(error);
          if (mapped) {
            return mapped;
          }
          throw error;
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.SKILLS_CREATE,
      options,
      logError,
      'SKILLS_CREATE_ERROR',
      'Falha ao criar skill.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.name, 120) ||
          !isBoundedNonEmptyString(payload.category, 120)
        ) {
          return invalidArgsResult('Informe nome e categoria válidos.');
        }
        if (
          payload.description !== undefined &&
          (typeof payload.description !== 'string' ||
            payload.description.length > 500)
        ) {
          return invalidArgsResult(
            'Descrição inválida (máximo 500 caracteres).',
          );
        }
        const resolved = resolveSkillScope(payload, findProjectById);
        if ('ok' in resolved) {
          return resolved;
        }
        try {
          return {
            ok: true,
            data: skillsStore.createSkill(resolved.scope, resolved.project, {
              name: payload.name,
              category: payload.category,
              ...(typeof payload.description === 'string'
                ? { description: payload.description }
                : {}),
            }),
          };
        } catch (error) {
          const mapped = mapSkillError<SkillDocument>(error);
          if (mapped) {
            return mapped;
          }
          throw error;
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.SKILLS_WRITE,
      options,
      logError,
      'SKILLS_WRITE_ERROR',
      'Falha ao salvar skill.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.relativePath, MAX_STRING_LENGTH) ||
          typeof payload.content !== 'string'
        ) {
          return invalidArgsResult(
            'Informe escopo, relativePath e content válidos.',
          );
        }
        if (
          Buffer.byteLength(payload.content, 'utf8') > MAX_MARKDOWN_IPC_BYTES
        ) {
          return errorResult(
            'FILE_TOO_LARGE',
            'Conteúdo excede o limite máximo de 512 KB.',
          );
        }
        const resolved = resolveSkillScope(payload, findProjectById);
        if ('ok' in resolved) {
          return resolved;
        }
        try {
          return {
            ok: true,
            data: skillsStore.writeSkill(
              resolved.scope,
              resolved.project,
              payload.relativePath,
              payload.content,
            ),
          };
        } catch (error) {
          const mapped = mapSkillError<SkillDocument>(error);
          if (mapped) {
            return mapped;
          }
          throw error;
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.SKILLS_DUPLICATE,
      options,
      logError,
      'SKILLS_DUPLICATE_ERROR',
      'Falha ao duplicar skill.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.relativePath, MAX_STRING_LENGTH) ||
          !isBoundedNonEmptyString(payload.targetSlug, 120)
        ) {
          return invalidArgsResult(
            'Informe relativePath e targetSlug válidos.',
          );
        }
        const resolved = resolveSkillScope(payload, findProjectById);
        if ('ok' in resolved) {
          return resolved;
        }
        try {
          return {
            ok: true,
            data: skillsStore.duplicateSkill(
              resolved.scope,
              resolved.project,
              payload.relativePath,
              payload.targetSlug,
            ),
          };
        } catch (error) {
          const mapped = mapSkillError<SkillDocument>(error);
          if (mapped) {
            return mapped;
          }
          throw error;
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.SKILLS_DELETE,
      options,
      logError,
      'SKILLS_DELETE_ERROR',
      'Falha ao excluir skill.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.relativePath, MAX_STRING_LENGTH)
        ) {
          return invalidArgsResult('Payload inválido para excluir skill.');
        }
        if (payload.confirmed !== true) {
          return errorResult(
            'CONFIRMATION_REQUIRED',
            'Confirmação explícita é obrigatória para excluir uma skill.',
          );
        }
        const resolved = resolveSkillScope(payload, findProjectById);
        if ('ok' in resolved) {
          return resolved;
        }
        try {
          skillsStore.deleteSkill(
            resolved.scope,
            resolved.project,
            payload.relativePath,
          );
          return { ok: true, data: { removed: true as const } };
        } catch (error) {
          const mapped = mapSkillError<{ readonly removed: true }>(error);
          if (mapped) {
            return mapped;
          }
          throw error;
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.SKILLS_TRANSFER,
      options,
      logError,
      'SKILLS_TRANSFER_ERROR',
      'Falha ao transferir skill entre escopos.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          typeof payload.sourceScope !== 'string' ||
          !SKILL_SCOPE_SET.has(payload.sourceScope) ||
          typeof payload.targetScope !== 'string' ||
          !SKILL_SCOPE_SET.has(payload.targetScope) ||
          !isBoundedNonEmptyString(payload.projectId) ||
          !isBoundedNonEmptyString(payload.relativePath, MAX_STRING_LENGTH) ||
          (payload.mode !== 'copy' && payload.mode !== 'move')
        ) {
          return invalidArgsResult(
            'Payload inválido para transferir skill entre escopos.',
          );
        }
        if (
          payload.targetCategory !== undefined &&
          !isBoundedNonEmptyString(payload.targetCategory, 120)
        ) {
          return invalidArgsResult('Campo targetCategory inválido.');
        }
        if (
          payload.targetSlug !== undefined &&
          !isBoundedNonEmptyString(payload.targetSlug, 120)
        ) {
          return invalidArgsResult('Campo targetSlug inválido.');
        }
        const project = findProjectById(payload.projectId);
        if (!project) {
          return errorResult(
            'PROJECT_NOT_FOUND',
            'Projeto informado não foi encontrado.',
          );
        }
        try {
          return {
            ok: true,
            data: skillsStore.transferSkill({
              sourceScope: payload.sourceScope as SkillScope,
              targetScope: payload.targetScope as SkillScope,
              project,
              relativePath: payload.relativePath,
              mode: payload.mode as SkillTransferMode,
              ...(typeof payload.targetCategory === 'string'
                ? { targetCategory: payload.targetCategory }
                : {}),
              ...(typeof payload.targetSlug === 'string'
                ? { targetSlug: payload.targetSlug }
                : {}),
            }),
          };
        } catch (error) {
          const mapped = mapSkillError<SkillTransferResult>(error);
          if (mapped) {
            return mapped;
          }
          throw error;
        }
      },
    );

    registerAuthorizedHandler<SkillImportResponse>(
      IPC_CHANNELS.SKILLS_IMPORT,
      options,
      logError,
      'SKILLS_IMPORT_ERROR',
      'Falha ao importar skill.',
      async (args) => {
        const payload = args[0];
        if (args.length !== 1 || !isPlainObject(payload)) {
          return invalidArgsResult('Payload inválido para importar skill.');
        }
        if (
          payload.category !== undefined &&
          !isBoundedNonEmptyString(payload.category, 120)
        ) {
          return invalidArgsResult('Campo category inválido.');
        }
        if (
          payload.targetSlug !== undefined &&
          !isBoundedNonEmptyString(payload.targetSlug, 120)
        ) {
          return invalidArgsResult('Campo targetSlug inválido.');
        }
        const resolved = resolveSkillScope(payload, findProjectById);
        if ('ok' in resolved) {
          return resolved;
        }
        const parent = deps.getWindow?.() ?? null;
        const isEn = getActiveLocale() === 'en-US';
        const dialogOpts = {
          title: isEn
            ? 'Import Markdown skill (.md)'
            : 'Importar skill Markdown (.md)',
          properties: ['openFile' as const],
          filters: [{ name: 'Markdown', extensions: ['md'] }],
        };
        const picked = parent
          ? await dialog.showOpenDialog(parent, dialogOpts)
          : await dialog.showOpenDialog(dialogOpts);
        const filePath = picked.filePaths[0];
        if (picked.canceled || !filePath) {
          return { ok: true, data: { canceled: true } };
        }
        try {
          const document = skillsStore.importSkillFromPath(
            filePath,
            resolved.scope,
            resolved.project,
            {
              ...(typeof payload.category === 'string'
                ? { category: payload.category }
                : {}),
              ...(typeof payload.targetSlug === 'string'
                ? { targetSlug: payload.targetSlug }
                : {}),
            },
          );
          return { ok: true, data: { canceled: false, document } };
        } catch (error) {
          const mapped = mapSkillError<SkillImportResponse>(error);
          if (mapped) {
            return mapped;
          }
          throw error;
        }
      },
    );

    registerAuthorizedHandler<SkillExportResponse>(
      IPC_CHANNELS.SKILLS_EXPORT,
      options,
      logError,
      'SKILLS_EXPORT_ERROR',
      'Falha ao exportar skill.',
      async (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.relativePath, MAX_STRING_LENGTH)
        ) {
          return invalidArgsResult('Payload inválido para exportar skill.');
        }
        const resolved = resolveSkillScope(payload, findProjectById);
        if ('ok' in resolved) {
          return resolved;
        }
        try {
          // Valida caminho e existência da skill antes de abrir o diálogo nativo do SO.
          skillsStore.readSkill(
            resolved.scope,
            resolved.project,
            payload.relativePath,
          );
        } catch (error) {
          const mapped = mapSkillError<SkillExportResponse>(error);
          if (mapped) {
            return mapped;
          }
          throw error;
        }
        const segments = payload.relativePath.replace(/\\/g, '/').split('/');
        const slugHint =
          slugifySkillSegment(segments[segments.length - 2] ?? '') ?? 'skill';
        const parent = deps.getWindow?.() ?? null;
        const isEn = getActiveLocale() === 'en-US';
        const saveOpts = {
          title: isEn ? 'Export Markdown skill' : 'Exportar skill Markdown',
          defaultPath: `${slugHint}-SKILL.md`,
          filters: [{ name: 'Markdown', extensions: ['md'] }],
        };
        const saved = parent
          ? await dialog.showSaveDialog(parent, saveOpts)
          : await dialog.showSaveDialog(saveOpts);
        if (saved.canceled || !saved.filePath) {
          return { ok: true, data: { canceled: true } };
        }
        try {
          const exportedPath = skillsStore.exportSkillToPath(
            resolved.scope,
            resolved.project,
            payload.relativePath,
            saved.filePath,
          );
          return { ok: true, data: { canceled: false, exportedPath } };
        } catch (error) {
          const mapped = mapSkillError<SkillExportResponse>(error);
          if (mapped) {
            return mapped;
          }
          throw error;
        }
      },
    );
  }

  if (deps.skillsTerminal && deps.skillsStore && deps.findProjectById) {
    const terminal = deps.skillsTerminal;
    const skillsStore = deps.skillsStore;
    const findProjectById = deps.findProjectById;

    registerAuthorizedHandler(
      IPC_CHANNELS.SKILLS_TERMINAL_RUN,
      options,
      logError,
      'SKILLS_TERMINAL_ERROR',
      'Falha ao executar comando no terminal de skills.',
      async (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.command, 2_048)
        ) {
          return invalidArgsResult('Informe escopo e comando válidos.');
        }
        if (payload.confirmed !== true) {
          return errorResult(
            'CONFIRMATION_REQUIRED',
            'Confirmação explícita é obrigatória para executar comandos locais.',
          );
        }
        const resolved = resolveSkillScope(payload, findProjectById);
        if ('ok' in resolved) {
          return resolved;
        }
        try {
          const cwd = skillsStore.resolveTerminalCwd(
            resolved.scope,
            resolved.project,
          );
          const command = payload.command.trim();
          if (/[\r\n\0]/.test(command)) {
            return invalidArgsResult(
              'O comando deve ser uma única linha sem caracteres de controle.',
            );
          }
          const hasShellMeta = /[|&;<>`$()]/.test(command);
          const approved = deps.confirmTerminalCommand
            ? await deps.confirmTerminalCommand({
                command,
                cwd,
                scope: resolved.scope,
              })
            : await (async () => {
                const parent = deps.getWindow?.() ?? null;
                const isEn = getActiveLocale() === 'en-US';
                const scopeLabel =
                  resolved.scope === 'global'
                    ? 'Global'
                    : isEn
                      ? 'Project'
                      : 'Projeto';
                const dialogOpts = {
                  type: 'warning' as const,
                  title: isEn
                    ? 'Confirm local command execution'
                    : 'Confirmar execução de comando local',
                  message: isEn
                    ? 'Do you want to run this command on the local system?'
                    : 'Deseja executar este comando no sistema local?',
                  detail: [
                    `${isEn ? 'Scope' : 'Escopo'}: ${scopeLabel}`,
                    `${isEn ? 'Directory' : 'Diretório'}: ${cwd}`,
                    `${isEn ? 'Command' : 'Comando'}: ${command}`,
                    ...(hasShellMeta
                      ? [
                          '',
                          isEn
                            ? 'Warning: this command contains shell operators (| & ; < > ` $ ()). Review carefully before continuing.'
                            : 'Atenção: o comando contém operadores de shell (| & ; < > ` $ ()). Revise cuidadosamente antes de continuar.',
                        ]
                      : []),
                  ].join('\n'),
                  buttons: isEn ? ['Cancel', 'Run'] : ['Cancelar', 'Executar'],
                  defaultId: 0,
                  cancelId: 0,
                  noLink: true,
                };
                const picked = parent
                  ? await dialog.showMessageBox(parent, dialogOpts)
                  : await dialog.showMessageBox(dialogOpts);
                return picked.response === 1;
              })();
          if (!approved) {
            return errorResult(
              'CONFIRMATION_REQUIRED',
              'Execução cancelada na confirmação local.',
            );
          }
          return {
            ok: true,
            data: terminal.run({
              scope: resolved.scope,
              ...(resolved.project ? { projectId: resolved.project.id } : {}),
              cwd,
              command,
            }),
          };
        } catch (error) {
          const code = readErrorCode(error);
          if (code === 'TERMINAL_BUSY') {
            return errorResult(
              'TERMINAL_BUSY',
              error instanceof Error ? error.message : 'Terminal ocupado.',
            );
          }
          if (code === 'INVALID_COMMAND' || code === 'INVALID_CWD') {
            return invalidArgsResult(
              error instanceof Error ? error.message : 'Comando inválido.',
            );
          }
          throw error;
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.SKILLS_TERMINAL_WRITE_STDIN,
      options,
      logError,
      'SKILLS_TERMINAL_STDIN_ERROR',
      'Falha ao enviar entrada para o terminal.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.sessionId, 120) ||
          typeof payload.data !== 'string'
        ) {
          return invalidArgsResult('Informe sessionId e data válidos.');
        }
        try {
          terminal.writeStdin(payload.sessionId, payload.data);
          return { ok: true, data: { written: true as const } };
        } catch (error) {
          const code = readErrorCode(error);
          if (code === 'SESSION_NOT_RUNNING' || code === 'INVALID_STDIN') {
            return errorResult(
              code,
              error instanceof Error ? error.message : 'Sessão inativa.',
            );
          }
          throw error;
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.SKILLS_TERMINAL_CANCEL,
      options,
      logError,
      'SKILLS_TERMINAL_CANCEL_ERROR',
      'Falha ao cancelar comando no terminal.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.sessionId, 120)
        ) {
          return invalidArgsResult('Informe sessionId válido.');
        }
        return { ok: true, data: terminal.cancel(payload.sessionId) };
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.SKILLS_TERMINAL_GET_STATE,
      options,
      logError,
      'SKILLS_TERMINAL_STATE_ERROR',
      'Falha ao consultar estado do terminal de skills.',
      (args) => {
        if (args.length > 0) {
          return invalidArgsResult('Este canal não aceita argumentos.');
        }
        return { ok: true, data: terminal.getState() };
      },
    );
  }

  if (deps.credentialStore) {
    const credentialStore = deps.credentialStore;
    const safeCredLogger = (channel: string, error: unknown): void => {
      const code = readErrorCode(error) ?? 'UNKNOWN';
      logError(channel, new Error(`Credential operation failed (${code})`));
    };

    registerAuthorizedHandler(
      IPC_CHANNELS.CREDENTIALS_STATUS,
      options,
      safeCredLogger,
      'CREDENTIALS_STATUS_ERROR',
      'Falha ao consultar estado do cofre de credenciais.',
      (args) => {
        if (args.length > 0) {
          return invalidArgsResult('Este canal não aceita argumentos.');
        }
        return { ok: true, data: credentialStore.getStatus(getActiveLocale()) };
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.CREDENTIALS_LIST,
      options,
      safeCredLogger,
      'CREDENTIALS_LIST_ERROR',
      'Falha ao listar referências de credenciais.',
      (args) => {
        if (args.length > 0) {
          return invalidArgsResult('Este canal não aceita argumentos.');
        }
        return { ok: true, data: credentialStore.listReferences() };
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.CREDENTIALS_SET,
      options,
      safeCredLogger,
      'CREDENTIALS_SET_ERROR',
      'Falha ao salvar credencial no cofre seguro do sistema.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          typeof payload.key !== 'string' ||
          !isValidCredentialKey(payload.key.trim()) ||
          !isBoundedNonEmptyString(
            payload.label,
            MAX_CREDENTIAL_LABEL_LENGTH,
          ) ||
          typeof payload.secret !== 'string' ||
          payload.secret.trim().length === 0 ||
          Buffer.byteLength(payload.secret.trim(), 'utf8') >
            MAX_CREDENTIAL_SECRET_BYTES
        ) {
          return invalidArgsResult(
            'Informe identificador, rótulo e segredo válidos (até 8 KB).',
          );
        }
        try {
          return {
            ok: true,
            data: credentialStore.setSecret({
              key: payload.key.trim(),
              label: payload.label.trim(),
              secret: payload.secret.trim(),
            }),
          };
        } catch (error) {
          const code = readErrorCode(error);
          if (code === 'CREDENTIAL_STORE_UNAVAILABLE') {
            return errorResult(
              code,
              'Cofre de criptografia do sistema operacional indisponível.',
            );
          }
          if (code === 'VAULT_CORRUPTED' || code === 'VAULT_IO_ERROR') {
            return errorResult(
              code,
              code === 'VAULT_CORRUPTED'
                ? 'O arquivo do cofre de credenciais está corrompido.'
                : 'Não foi possível acessar o arquivo do cofre de credenciais.',
            );
          }
          if (
            code === 'INVALID_CREDENTIAL_KEY' ||
            code === 'INVALID_CREDENTIAL_LABEL' ||
            code === 'INVALID_CREDENTIAL_SECRET' ||
            code === 'SYMLINK_BLOCKED'
          ) {
            return invalidArgsResult('Parâmetros de credencial inválidos.');
          }
          throw error;
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.CREDENTIALS_DELETE,
      options,
      safeCredLogger,
      'CREDENTIALS_DELETE_ERROR',
      'Falha ao remover credencial.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          typeof payload.key !== 'string' ||
          !isValidCredentialKey(payload.key.trim())
        ) {
          return invalidArgsResult(
            'Informe um identificador de credencial válido.',
          );
        }
        try {
          return {
            ok: true,
            data: { removed: credentialStore.deleteSecret(payload.key.trim()) },
          };
        } catch (error) {
          const code = readErrorCode(error);
          if (code === 'VAULT_CORRUPTED' || code === 'VAULT_IO_ERROR') {
            return errorResult(
              code,
              code === 'VAULT_CORRUPTED'
                ? 'O arquivo do cofre de credenciais está corrompido.'
                : 'Não foi possível acessar o arquivo do cofre de credenciais.',
            );
          }
          throw error;
        }
      },
    );
  }

  if (deps.aiGateway) {
    const aiGateway = deps.aiGateway;
    const safeAiLogger = (channel: string, error: unknown): void => {
      const code = readErrorCode(error) ?? 'UNKNOWN';
      logError(channel, new Error(`AI gateway operation failed (${code})`));
    };

    const mapAiError = (error: unknown): IpcResult<never> => {
      const code = readErrorCode(error) ?? 'AI_GATEWAY_ERROR';
      const safeCodes = new Set([
        'INVALID_PROVIDER',
        'INVALID_MODEL_ID',
        'DEPRECATED_MODEL',
        'INVALID_CREDENTIAL_KEY',
        'AI_CREDENTIAL_MISSING',
        'AI_CONFIG_CHANGED',
        'INVALID_REQUEST_ID',
        'DUPLICATE_REQUEST_ID',
        'AI_PROVIDER_HTTP_ERROR',
        'AI_RESPONSE_TOO_LARGE',
        'AI_INVALID_RESPONSE',
        'AI_OUTPUT_TRUNCATED',
        'AI_CANCELED',
        'AI_TIMEOUT',
        'AI_NETWORK_ERROR',
        'INVALID_AI_JSON',
        'INVALID_QUESTIONNAIRE',
        'INVALID_QUESTION_COUNT',
        'INVALID_SKILL_MARKDOWN',
        'SKILL_TOO_LARGE',
        'INVALID_EDIT_MARKDOWN',
        'DOCUMENT_TOO_LARGE',
      ]);
      if (safeCodes.has(code)) {
        const message =
          error instanceof Error && error.message.trim().length > 0
            ? error.message
            : 'Falha na operação de IA.';
        return errorResult(code, message);
      }
      throw error;
    };

    const parseOptionalExpectedConfig = (
      value: unknown,
    ):
      | {
          readonly providerId: 'google-gemini' | 'openai' | 'anthropic';
          readonly model: string;
          readonly credentialKey: string | null;
        }
      | undefined
      | symbol => {
      if (value === undefined) {
        return undefined;
      }
      if (
        !isPlainObject(value) ||
        !isAiProviderId(value.providerId) ||
        typeof value.model !== 'string' ||
        value.model.length > 160 ||
        (value.credentialKey !== null &&
          typeof value.credentialKey !== 'string')
      ) {
        return Symbol.for('invalid');
      }
      return {
        providerId: value.providerId,
        model: value.model,
        credentialKey: value.credentialKey,
      };
    };

    const parseOptionalProjectName = (
      value: unknown,
    ): string | null | undefined | symbol => {
      if (value === undefined || value === null) {
        return value;
      }
      if (typeof value === 'string' && value.length <= 200) {
        return value.trim() || null;
      }
      return Symbol.for('invalid');
    };

    registerAuthorizedHandler(
      IPC_CHANNELS.AI_GET_CONFIG,
      options,
      safeAiLogger,
      'AI_GET_CONFIG_ERROR',
      'Falha ao ler configuração de IA.',
      (args) => {
        if (args.length > 0) {
          return invalidArgsResult('Este canal não aceita argumentos.');
        }
        return { ok: true, data: aiGateway.getConfigSnapshot() };
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.AI_SET_CONFIG,
      options,
      safeAiLogger,
      'AI_SET_CONFIG_ERROR',
      'Falha ao salvar configuração de IA.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isAiProviderId(payload.providerId) ||
          typeof payload.model !== 'string' ||
          (payload.credentialKey !== null &&
            typeof payload.credentialKey !== 'string')
        ) {
          return invalidArgsResult(
            'Informe provedor, modelo e referência de credencial válidos.',
          );
        }
        const modelCheck = normalizeOrRejectModelId(
          payload.providerId,
          payload.model,
          undefined,
          getActiveLocale(),
        );
        if (!modelCheck.ok) {
          return errorResult(modelCheck.code, modelCheck.message);
        }
        if (
          typeof payload.credentialKey === 'string' &&
          payload.credentialKey.trim().length > 0 &&
          !isValidCredentialKey(payload.credentialKey.trim())
        ) {
          return invalidArgsResult('Identificador de credencial inválido.');
        }
        try {
          return {
            ok: true,
            data: aiGateway.setConfig({
              providerId: payload.providerId,
              model: modelCheck.model,
              credentialKey:
                payload.credentialKey && payload.credentialKey.trim().length > 0
                  ? payload.credentialKey.trim()
                  : null,
            }),
          };
        } catch (error) {
          return mapAiError(error);
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.AI_LIST_MODELS,
      options,
      safeAiLogger,
      'AI_LIST_MODELS_ERROR',
      'Falha ao consultar modelos remotos do provedor.',
      async (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isValidAiRequestId(payload.requestId) ||
          !isAiProviderId(payload.providerId) ||
          typeof payload.credentialKey !== 'string' ||
          !isValidCredentialKey(payload.credentialKey.trim())
        ) {
          return invalidArgsResult(
            'Informe requestId, provedor e credencial válidos.',
          );
        }
        if (payload.confirmed !== true) {
          return errorResult(
            'CONFIRMATION_REQUIRED',
            'Confirmação explícita obrigatória antes de consultar a API do provedor.',
          );
        }
        try {
          return {
            ok: true,
            data: await aiGateway.listRemoteModels({
              requestId: payload.requestId,
              providerId: payload.providerId,
              credentialKey: payload.credentialKey.trim(),
            }),
          };
        } catch (error) {
          return mapAiError(error);
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.AI_GENERATE_SKILL_QUESTIONS,
      options,
      safeAiLogger,
      'AI_GENERATE_SKILL_QUESTIONS_ERROR',
      'Falha ao gerar questionário adaptativo.',
      async (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isValidAiRequestId(payload.requestId) ||
          !isBoundedNonEmptyString(
            payload.description,
            MAX_AI_DESCRIPTION_CHARS,
          ) ||
          typeof payload.scope !== 'string' ||
          !SKILL_SCOPE_SET.has(payload.scope)
        ) {
          return invalidArgsResult(
            'Informe requestId, descrição (até 8000 caracteres) e escopo válidos.',
          );
        }
        const projectName = parseOptionalProjectName(payload.projectName);
        if (typeof projectName === 'symbol') {
          return invalidArgsResult('Nome de projeto inválido.');
        }
        if (payload.confirmed !== true) {
          return errorResult(
            'CONFIRMATION_REQUIRED',
            'Confirmação explícita obrigatória após revisão do escopo enviado.',
          );
        }
        const expectedConfig = parseOptionalExpectedConfig(
          payload.expectedConfig,
        );
        if (typeof expectedConfig === 'symbol') {
          return invalidArgsResult('expectedConfig inválido.');
        }
        try {
          return {
            ok: true,
            data: await aiGateway.generateSkillQuestions({
              requestId: payload.requestId,
              description: payload.description.trim(),
              scope: payload.scope as SkillScope,
              projectName,
              expectedConfig,
            }),
          };
        } catch (error) {
          return mapAiError(error);
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.AI_GENERATE_SKILL_MARKDOWN,
      options,
      safeAiLogger,
      'AI_GENERATE_SKILL_MARKDOWN_ERROR',
      'Falha ao gerar Markdown da skill.',
      async (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isValidAiRequestId(payload.requestId) ||
          !isBoundedNonEmptyString(
            payload.description,
            MAX_AI_DESCRIPTION_CHARS,
          ) ||
          typeof payload.scope !== 'string' ||
          !SKILL_SCOPE_SET.has(payload.scope) ||
          !Array.isArray(payload.answers) ||
          payload.answers.length > MAX_ADAPTIVE_QUESTIONS
        ) {
          return invalidArgsResult(
            'Informe requestId, descrição, escopo e respostas válidas.',
          );
        }
        const answers: AiQuestionAnswer[] = [];
        for (const item of payload.answers) {
          if (
            !isPlainObject(item) ||
            !isBoundedNonEmptyString(item.questionId, 64) ||
            !isBoundedNonEmptyString(item.prompt, 1_000) ||
            typeof item.answer !== 'string' ||
            item.answer.length > MAX_AI_ANSWER_CHARS
          ) {
            return invalidArgsResult(
              'Formato inválido nas respostas do questionário.',
            );
          }
          answers.push({
            questionId: item.questionId.trim(),
            prompt: item.prompt.trim(),
            answer: item.answer.trim(),
          });
        }
        const projectName = parseOptionalProjectName(payload.projectName);
        if (typeof projectName === 'symbol') {
          return invalidArgsResult('Nome de projeto inválido.');
        }
        if (payload.confirmed !== true) {
          return errorResult(
            'CONFIRMATION_REQUIRED',
            'Confirmação explícita obrigatória após revisão do escopo enviado.',
          );
        }
        const expectedConfig = parseOptionalExpectedConfig(
          payload.expectedConfig,
        );
        if (typeof expectedConfig === 'symbol') {
          return invalidArgsResult('expectedConfig inválido.');
        }
        try {
          return {
            ok: true,
            data: await aiGateway.generateSkillMarkdown({
              requestId: payload.requestId,
              description: payload.description.trim(),
              scope: payload.scope as SkillScope,
              answers,
              projectName,
              expectedConfig,
            }),
          };
        } catch (error) {
          return mapAiError(error);
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.AI_EDIT_MARKDOWN,
      options,
      safeAiLogger,
      'AI_EDIT_MARKDOWN_ERROR',
      'Falha ao propor edição assistida de Markdown.',
      async (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isValidAiRequestId(payload.requestId) ||
          (payload.targetKind !== 'skill' && payload.targetKind !== 'memory') ||
          !isBoundedNonEmptyString(payload.documentPath, 512) ||
          typeof payload.currentMarkdown !== 'string' ||
          !isBoundedNonEmptyString(
            payload.instruction,
            MAX_AI_INSTRUCTION_CHARS,
          )
        ) {
          return invalidArgsResult(
            'Informe requestId, tipo, caminho, conteúdo atual e instrução válidos.',
          );
        }
        if (
          Buffer.byteLength(payload.currentMarkdown, 'utf8') >
          MAX_AI_DOCUMENT_BYTES
        ) {
          return errorResult(
            'FILE_TOO_LARGE',
            'O documento excede o limite de 512 KB para envio à IA.',
          );
        }
        const projectName = parseOptionalProjectName(payload.projectName);
        if (typeof projectName === 'symbol') {
          return invalidArgsResult('Nome de projeto inválido.');
        }
        if (payload.confirmed !== true) {
          return errorResult(
            'CONFIRMATION_REQUIRED',
            'Confirmação explícita obrigatória após revisão do escopo enviado.',
          );
        }
        const expectedConfig = parseOptionalExpectedConfig(
          payload.expectedConfig,
        );
        if (typeof expectedConfig === 'symbol') {
          return invalidArgsResult('expectedConfig inválido.');
        }
        try {
          return {
            ok: true,
            data: await aiGateway.editMarkdown({
              requestId: payload.requestId,
              targetKind: payload.targetKind as AiMarkdownEditTarget,
              documentPath: payload.documentPath.trim(),
              currentMarkdown: payload.currentMarkdown,
              instruction: payload.instruction.trim(),
              projectName,
              expectedConfig,
            }),
          };
        } catch (error) {
          return mapAiError(error);
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.AI_CANCEL,
      options,
      safeAiLogger,
      'AI_CANCEL_ERROR',
      'Falha ao cancelar requisição de IA.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isValidAiRequestId(payload.requestId)
        ) {
          return invalidArgsResult('Informe requestId válido.');
        }
        return {
          ok: true,
          data: { canceled: aiGateway.cancelRequest(payload.requestId) },
        };
      },
    );
  }

  if (deps.history && deps.findProjectById) {
    const history = deps.history;
    const findProjectById = deps.findProjectById;

    const mapHistoryError = <T>(error: unknown): IpcResult<T> | null => {
      const code = readErrorCode(error);
      if (
        code === 'PROJECT_NOT_FOUND' ||
        code === 'SESSION_NOT_FOUND' ||
        code === 'INVALID_DATE_RANGE' ||
        code === 'INVALID_PATH' ||
        code === 'SYMLINK_BLOCKED' ||
        code === 'PATH_NOT_DIRECTORY' ||
        code === 'NOT_A_FILE'
      ) {
        const message =
          error instanceof Error && error.message.trim().length > 0
            ? error.message
            : 'Falha ao operar no histórico.';
        return errorResult<T>(code, message);
      }
      return null;
    };

    const parseOptionalBoundedString = (
      value: unknown,
      maxLength: number,
    ): string | undefined | symbol => {
      if (value === undefined) {
        return undefined;
      }
      if (typeof value !== 'string' || value.length > maxLength) {
        return Symbol.for('invalid');
      }
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    };

    const parseOverviewFilter = (
      projectId: string,
      raw: Record<string, unknown>,
    ): HistoryFilterCriteria | IpcResult<never> => {
      const query = parseOptionalBoundedString(
        raw.query,
        MAX_HISTORY_SEARCH_QUERY_LENGTH,
      );
      const toolName = parseOptionalBoundedString(raw.toolName, 128);
      const fromDate = parseOptionalBoundedString(raw.fromDate, 64);
      const toDate = parseOptionalBoundedString(raw.toDate, 64);
      if (
        typeof query === 'symbol' ||
        typeof toolName === 'symbol' ||
        typeof fromDate === 'symbol' ||
        typeof toDate === 'symbol'
      ) {
        return invalidArgsResult('Parâmetros textuais de filtro inválidos.');
      }
      if (
        raw.status !== undefined &&
        (typeof raw.status !== 'string' || !SESSION_STATUS_SET.has(raw.status))
      ) {
        return invalidArgsResult('Filtro de status de sessão inválido.');
      }
      if (
        raw.harness !== undefined &&
        (typeof raw.harness !== 'string' ||
          !HARNESS_SOURCE_SET.has(raw.harness))
      ) {
        return invalidArgsResult('Filtro de harness inválido.');
      }
      if (
        raw.onlyFailures !== undefined &&
        typeof raw.onlyFailures !== 'boolean'
      ) {
        return invalidArgsResult('Filtro onlyFailures deve ser booleano.');
      }
      if (
        raw.observedLate !== undefined &&
        typeof raw.observedLate !== 'boolean'
      ) {
        return invalidArgsResult('Filtro observedLate deve ser booleano.');
      }
      return {
        projectId,
        ...(query ? { query } : {}),
        ...(raw.status ? { status: raw.status as SessionStatus } : {}),
        ...(raw.harness ? { harness: raw.harness as HarnessSourceId } : {}),
        ...(toolName ? { toolName } : {}),
        ...(raw.onlyFailures ? { onlyFailures: true } : {}),
        ...(raw.observedLate !== undefined
          ? { observedLate: raw.observedLate }
          : {}),
        ...(fromDate ? { fromDate } : {}),
        ...(toDate ? { toDate } : {}),
      };
    };

    registerAuthorizedHandler(
      IPC_CHANNELS.HISTORY_GET_OVERVIEW,
      options,
      logError,
      'HISTORY_GET_OVERVIEW_ERROR',
      'Falha ao consultar resumo analítico do histórico.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.projectId)
        ) {
          return invalidArgsResult('Informe projectId válido.');
        }
        const parsed = parseOverviewFilter(payload.projectId, payload);
        if ('ok' in parsed) {
          return parsed;
        }
        try {
          return {
            ok: true,
            data: history.getOverview.execute(
              parsed,
              undefined,
              getActiveLocale(),
            ),
          };
        } catch (error) {
          const mapped = mapHistoryError(error);
          if (mapped) {
            return mapped;
          }
          throw error;
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.HISTORY_COMPARE_SESSIONS,
      options,
      logError,
      'HISTORY_COMPARE_SESSIONS_ERROR',
      'Falha ao comparar execuções.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.projectId) ||
          !isBoundedNonEmptyString(payload.baseSessionId) ||
          !isBoundedNonEmptyString(payload.candidateSessionId)
        ) {
          return invalidArgsResult(
            'Informe projectId, baseSessionId e candidateSessionId válidos.',
          );
        }
        try {
          return {
            ok: true,
            data: history.compareSessions.execute(
              {
                projectId: payload.projectId,
                baseSessionId: payload.baseSessionId,
                candidateSessionId: payload.candidateSessionId,
              },
              undefined,
              getActiveLocale(),
            ),
          };
        } catch (error) {
          const mapped = mapHistoryError(error);
          if (mapped) {
            return mapped;
          }
          throw error;
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.HISTORY_SEARCH_EVENTS,
      options,
      logError,
      'HISTORY_SEARCH_EVENTS_ERROR',
      'Falha ao pesquisar eventos do histórico.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.projectId)
        ) {
          return invalidArgsResult('Informe projectId válido.');
        }
        const sessionId = parseOptionalBoundedString(payload.sessionId, 256);
        const type = parseOptionalBoundedString(payload.type, 128);
        const toolName = parseOptionalBoundedString(payload.toolName, 128);
        const query = parseOptionalBoundedString(
          payload.query,
          MAX_HISTORY_SEARCH_QUERY_LENGTH,
        );
        const fromDate = parseOptionalBoundedString(payload.fromDate, 64);
        const toDate = parseOptionalBoundedString(payload.toDate, 64);
        if (
          typeof sessionId === 'symbol' ||
          typeof type === 'symbol' ||
          typeof toolName === 'symbol' ||
          typeof query === 'symbol' ||
          typeof fromDate === 'symbol' ||
          typeof toDate === 'symbol'
        ) {
          return invalidArgsResult('Parâmetros de busca inválidos.');
        }
        if (
          payload.category !== undefined &&
          (typeof payload.category !== 'string' ||
            !EVENT_CATEGORY_SET.has(payload.category))
        ) {
          return invalidArgsResult('Categoria de evento inválida.');
        }
        if (
          payload.fidelity !== undefined &&
          (typeof payload.fidelity !== 'string' ||
            !FIDELITY_SET.has(payload.fidelity))
        ) {
          return invalidArgsResult('Fidelidade de evento inválida.');
        }
        if (
          payload.harness !== undefined &&
          (typeof payload.harness !== 'string' ||
            !HARNESS_SOURCE_SET.has(payload.harness))
        ) {
          return invalidArgsResult('Harness inválido.');
        }
        if (
          payload.onlyFailures !== undefined &&
          typeof payload.onlyFailures !== 'boolean'
        ) {
          return invalidArgsResult('onlyFailures deve ser booleano.');
        }
        if (
          payload.limit !== undefined &&
          (typeof payload.limit !== 'number' ||
            !Number.isSafeInteger(payload.limit) ||
            payload.limit < 1 ||
            payload.limit > MAX_EVENT_SEARCH_LIMIT)
        ) {
          return invalidArgsResult(
            `limit deve estar entre 1 e ${MAX_EVENT_SEARCH_LIMIT}.`,
          );
        }
        if (
          payload.offset !== undefined &&
          (typeof payload.offset !== 'number' ||
            !Number.isSafeInteger(payload.offset) ||
            payload.offset < 0 ||
            payload.offset > 1_000_000_000)
        ) {
          return invalidArgsResult(
            'offset deve ser um inteiro entre 0 e 1000000000.',
          );
        }
        try {
          return {
            ok: true,
            data: history.searchEvents.execute({
              projectId: payload.projectId,
              ...(sessionId ? { sessionId } : {}),
              ...(payload.category
                ? { category: payload.category as EventCategoryFilter }
                : {}),
              ...(type ? { type } : {}),
              ...(payload.fidelity
                ? { fidelity: payload.fidelity as EventFidelity }
                : {}),
              ...(payload.harness
                ? { harness: payload.harness as HarnessSourceId }
                : {}),
              ...(toolName ? { toolName } : {}),
              ...(payload.onlyFailures ? { onlyFailures: true } : {}),
              ...(query ? { query } : {}),
              ...(fromDate ? { fromDate } : {}),
              ...(toDate ? { toDate } : {}),
              ...(payload.limit !== undefined ? { limit: payload.limit } : {}),
              ...(payload.offset !== undefined
                ? { offset: payload.offset }
                : {}),
            }),
          };
        } catch (error) {
          const mapped = mapHistoryError(error);
          if (mapped) {
            return mapped;
          }
          throw error;
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.HISTORY_GET_STORAGE_INFO,
      options,
      logError,
      'HISTORY_GET_STORAGE_INFO_ERROR',
      'Falha ao consultar informações de armazenamento local.',
      (args) => {
        if (args.length === 0) {
          return { ok: true, data: history.getStorageInfo() };
        }
        const payload = args[0];
        if (args.length !== 1 || !isPlainObject(payload)) {
          return invalidArgsResult('Payload inválido.');
        }
        const projectId = parseOptionalBoundedString(payload.projectId, 256);
        if (typeof projectId === 'symbol') {
          return invalidArgsResult('projectId inválido.');
        }
        if (projectId && !findProjectById(projectId)) {
          return errorResult(
            'PROJECT_NOT_FOUND',
            'Projeto informado não foi encontrado.',
          );
        }
        return { ok: true, data: history.getStorageInfo(projectId) };
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.HISTORY_EXPORT_REPORT,
      options,
      logError,
      'HISTORY_EXPORT_REPORT_ERROR',
      'Falha ao exportar relatório de histórico.',
      async (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.projectId) ||
          (payload.mode !== 'overview' && payload.mode !== 'comparison')
        ) {
          return invalidArgsResult('Payload inválido para exportar relatório.');
        }
        const project = findProjectById(payload.projectId);
        if (!project) {
          return errorResult<ExportHistoryReportResponse>(
            'PROJECT_NOT_FOUND',
            'Projeto informado não foi encontrado.',
          );
        }

        let markdown: string;
        try {
          if (payload.mode === 'comparison') {
            if (
              !isBoundedNonEmptyString(payload.baseSessionId) ||
              !isBoundedNonEmptyString(payload.candidateSessionId)
            ) {
              return invalidArgsResult(
                'Informe baseSessionId e candidateSessionId para exportar comparação.',
              );
            }
            markdown = history.compareSessions.execute(
              {
                projectId: project.id,
                baseSessionId: payload.baseSessionId,
                candidateSessionId: payload.candidateSessionId,
              },
              undefined,
              getActiveLocale(),
            ).markdownReport;
          } else {
            if (
              payload.filter !== undefined &&
              !isPlainObject(payload.filter)
            ) {
              return invalidArgsResult('Filtro de relatório inválido.');
            }
            const rawFilter = isPlainObject(payload.filter)
              ? payload.filter
              : {};
            const parsed = parseOverviewFilter(project.id, rawFilter);
            if ('ok' in parsed) {
              return parsed;
            }
            markdown = history.getOverview.execute(
              parsed,
              undefined,
              getActiveLocale(),
            ).markdownReport;
          }
        } catch (error) {
          const mapped = mapHistoryError<ExportHistoryReportResponse>(error);
          if (mapped) {
            return mapped;
          }
          throw error;
        }

        const isEn = getActiveLocale() === 'en-US';
        const slug =
          slugifySkillSegment(project.name) ?? (isEn ? 'project' : 'projeto');
        const defaultName =
          payload.mode === 'comparison'
            ? isEn
              ? `${slug}-run-comparison.md`
              : `${slug}-comparacao-execucoes.md`
            : isEn
              ? `${slug}-history-report.md`
              : `${slug}-relatorio-historico.md`;
        const win = deps.getWindow?.() ?? null;
        const dialogOpts = {
          title: isEn
            ? 'Export history report (Markdown)'
            : 'Exportar relatório de histórico (Markdown)',
          defaultPath: defaultName,
          filters: [{ name: 'Markdown', extensions: ['md'] }],
        };
        const chosen = win
          ? await dialog.showSaveDialog(win, dialogOpts)
          : await dialog.showSaveDialog(dialogOpts);
        if (chosen.canceled || !chosen.filePath) {
          return { ok: true, data: { canceled: true } };
        }
        try {
          const exportedPath = history.exportReportToPath(
            chosen.filePath,
            markdown,
          );
          return { ok: true, data: { canceled: false, exportedPath } };
        } catch (error) {
          const mapped = mapHistoryError<ExportHistoryReportResponse>(error);
          if (mapped) {
            return mapped;
          }
          throw error;
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.HISTORY_EXPORT_PROJECT_JSON,
      options,
      logError,
      'HISTORY_EXPORT_PROJECT_JSON_ERROR',
      'Falha ao exportar backup JSON do histórico.',
      async (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.projectId)
        ) {
          return invalidArgsResult('Informe projectId válido.');
        }
        const project = findProjectById(payload.projectId);
        if (!project) {
          return errorResult<ExportHistoryProjectJsonResponse>(
            'PROJECT_NOT_FOUND',
            'Projeto informado não foi encontrado.',
          );
        }
        const isEn = getActiveLocale() === 'en-US';
        const slug =
          slugifySkillSegment(project.name) ?? (isEn ? 'project' : 'projeto');
        const win = deps.getWindow?.() ?? null;
        const dialogOpts = {
          title: isEn
            ? 'Export local history backup (JSON)'
            : 'Exportar backup local do histórico (JSON)',
          defaultPath: `${slug}-history-backup.json`,
          filters: [{ name: 'JSON', extensions: ['json'] }],
        };
        const chosen = win
          ? await dialog.showSaveDialog(win, dialogOpts)
          : await dialog.showSaveDialog(dialogOpts);
        if (chosen.canceled || !chosen.filePath) {
          return { ok: true, data: { canceled: true } };
        }
        try {
          const result = history.exportProjectJsonToPath(
            project,
            chosen.filePath,
          );
          return { ok: true, data: { canceled: false, ...result } };
        } catch (error) {
          const mapped =
            mapHistoryError<ExportHistoryProjectJsonResponse>(error);
          if (mapped) {
            return mapped;
          }
          throw error;
        }
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.HISTORY_DELETE_SESSION,
      options,
      logError,
      'HISTORY_DELETE_SESSION_ERROR',
      'Falha ao excluir sessão do histórico.',
      (args) => {
        const payload = args[0];
        if (
          args.length !== 1 ||
          !isPlainObject(payload) ||
          !isBoundedNonEmptyString(payload.projectId) ||
          !isBoundedNonEmptyString(payload.sessionId)
        ) {
          return invalidArgsResult('Informe projectId e sessionId válidos.');
        }
        if (payload.confirmed !== true) {
          return errorResult(
            'CONFIRMATION_REQUIRED',
            'Confirmação explícita obrigatória para excluir uma sessão do histórico.',
          );
        }
        try {
          return {
            ok: true,
            data: history.deleteSession.execute(
              payload.projectId,
              payload.sessionId,
            ),
          };
        } catch (error) {
          const mapped = mapHistoryError(error);
          if (mapped) {
            return mapped;
          }
          throw error;
        }
      },
    );
  }
}
