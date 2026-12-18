import { realpathSync, statSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { type BrowserWindow, dialog, ipcMain } from 'electron';
import {
  type ConsistencyReport,
  MEMORY_SCOPES,
  type MemoryDocument,
  type MemoryScope,
  type MemoryStatusReport,
} from '../core/domain/context-memory';
import {
  DETAIL_PROFILE_SPECS,
  DETAIL_PROFILES,
  type DetailProfile,
  type IntegrationHarnessId,
  type ProjectIntegrationRecord,
} from '../core/domain/integration';
import type { MemoryLocation, ProjectRecord } from '../core/domain/project';
import type {
  ProjectFileDiff,
  ProjectFileTree,
} from '../core/domain/project-files';
import {
  DEFAULT_GRAPH_LAYOUT,
  GRAPH_LAYOUT_IDS,
  type GraphLayoutId,
} from '../core/domain/session-graph';
import {
  EVENT_FIDELITIES,
  type EventFidelity,
} from '../core/events/canonical-event';
import type { HarnessAdapterPort } from '../core/ports/adapter-port';
import type { PreferencesRepositoryPort } from '../core/ports/persistence-port';
import type { GetSessionGraphUseCase } from '../core/use-cases/get-session-graph';
import type { GetSystemHealthUseCase } from '../core/use-cases/get-system-health';
import type {
  ListProjectsUseCase,
  RegisterProjectUseCase,
  UpdateProjectMemoryLocationUseCase,
} from '../core/use-cases/manage-projects';
import type {
  ListSessionsUseCase,
  QueryEventsUseCase,
} from '../core/use-cases/query-events';
import { IPC_CHANNELS } from '../shared/ipc/channels';
import type {
  IpcResult,
  PickDirectoryResponse,
  SystemStatus,
} from '../shared/ipc/contracts';
import type { WatcherCoordinator } from './watcher-coordinator';

const LOCALHOST_HOSTS = new Set(['localhost', '127.0.0.1']);
const FIDELITY_SET = new Set<string>(EVENT_FIDELITIES);
const DETAIL_PROFILE_SET = new Set<string>(DETAIL_PROFILES);
const GRAPH_LAYOUT_SET = new Set<string>(GRAPH_LAYOUT_IDS);
const MEMORY_SCOPE_SET = new Set<string>(MEMORY_SCOPES);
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
  getStatus(scope: MemoryScope, project?: ProjectRecord): MemoryStatusReport;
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

export interface IpcHandlersDependencies {
  readonly getSystemHealth: GetSystemHealthUseCase;
  readonly listProjects?: ListProjectsUseCase;
  readonly registerProject?: RegisterProjectUseCase;
  readonly updateProjectMemoryLocation?: UpdateProjectMemoryLocationUseCase;
  readonly memoryStore?: MemoryStorePort;
  readonly listSessions?: ListSessionsUseCase;
  readonly queryEvents?: QueryEventsUseCase;
  readonly getSessionGraph?: GetSessionGraphUseCase;
  readonly preferences?: PreferencesRepositoryPort;
  readonly listProjectFiles?: (project: ProjectRecord) => ProjectFileTree;
  readonly getProjectFileDiff?: (
    project: ProjectRecord,
    relativePath: string,
  ) => ProjectFileDiff;
  readonly watchers?: WatcherCoordinator;
  readonly antigravity?: HarnessAdapterPort;
  readonly findProjectById?: (projectId: string) => ProjectRecord | null;
  readonly findIntegration?: (
    projectId: string,
    harness: IntegrationHarnessId,
  ) => ProjectIntegrationRecord | null;
  readonly getWindow?: () => BrowserWindow | null;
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

        const resolvedRoot = resolve(payload.rootPath.trim());
        let canonicalRoot = resolvedRoot;
        try {
          const stats = statSync(resolvedRoot);
          if (!stats.isDirectory()) {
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
            ...(payload.afterRowSeq !== undefined
              ? { afterRowSeq: payload.afterRowSeq }
              : {}),
            ...(payload.limit !== undefined ? { limit: payload.limit } : {}),
          }),
        };
      },
    );
  }

  if (deps.antigravity && deps.findProjectById && deps.findIntegration) {
    const antigravity = deps.antigravity;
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

    registerAuthorizedHandler(
      IPC_CHANNELS.INTEGRATIONS_ANTIGRAVITY_STATUS,
      options,
      logError,
      'ANTIGRAVITY_STATUS_ERROR',
      'Falha ao consultar estado da integração Antigravity.',
      (args) => {
        const payload = args[0];
        if (args.length !== 1 || !isPlainObject(payload)) {
          return invalidArgsResult(
            'Payload inválido para status do Antigravity.',
          );
        }
        const project = resolveProject(payload);
        if ('ok' in project) {
          return project;
        }
        return {
          ok: true,
          data: {
            detection: antigravity.detect(),
            integration: findIntegration(project.id, 'antigravity'),
            profiles: DETAIL_PROFILE_SPECS,
          },
        };
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.INTEGRATIONS_ANTIGRAVITY_PREVIEW,
      options,
      logError,
      'ANTIGRAVITY_PREVIEW_ERROR',
      'Falha ao gerar pré-visualização da configuração Antigravity.',
      (args) => {
        const payload = args[0];
        if (args.length !== 1 || !isPlainObject(payload)) {
          return invalidArgsResult(
            'Payload inválido para pré-visualização do Antigravity.',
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
          data: antigravity.previewConfiguration({
            project,
            detailProfile: payload.detailProfile as DetailProfile,
            enableDiagnosticRule: payload.enableDiagnosticRule,
          }),
        };
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.INTEGRATIONS_ANTIGRAVITY_CONFIGURE,
      options,
      logError,
      'ANTIGRAVITY_CONFIGURE_ERROR',
      'Falha ao aplicar configuração do Antigravity. Verifique se os arquivos alvo são regulares e tente novamente.',
      (args) => {
        const payload = args[0];
        if (args.length !== 1 || !isPlainObject(payload)) {
          return invalidArgsResult(
            'Payload inválido para configuração do Antigravity.',
          );
        }
        if (payload.authorized !== true) {
          return errorResult(
            'AUTHORIZATION_REQUIRED',
            'Autorização explícita é obrigatória antes de alterar arquivos do projeto.',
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
          data: antigravity.applyConfiguration({
            project,
            detailProfile: payload.detailProfile as DetailProfile,
            enableDiagnosticRule: payload.enableDiagnosticRule,
            authorized: true,
          }),
        };
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.INTEGRATIONS_ANTIGRAVITY_SYNC,
      options,
      logError,
      'ANTIGRAVITY_SYNC_ERROR',
      'Falha ao sincronizar eventos do Antigravity.',
      (args) => {
        const payload = args[0];
        if (args.length !== 1 || !isPlainObject(payload)) {
          return invalidArgsResult(
            'Payload inválido para sincronização do Antigravity.',
          );
        }
        const project = resolveProject(payload);
        if ('ok' in project) {
          return project;
        }
        return {
          ok: true,
          data: antigravity.syncProject(project),
        };
      },
    );

    registerAuthorizedHandler(
      IPC_CHANNELS.INTEGRATIONS_ANTIGRAVITY_UNINSTALL,
      options,
      logError,
      'ANTIGRAVITY_UNINSTALL_ERROR',
      'Falha ao remover integração do Antigravity.',
      (args) => {
        const payload = args[0];
        if (args.length !== 1 || !isPlainObject(payload)) {
          return invalidArgsResult(
            'Payload inválido para remoção do Antigravity.',
          );
        }
        const project = resolveProject(payload);
        if ('ok' in project) {
          return project;
        }
        antigravity.uninstall(project);
        return { ok: true, data: { removed: true as const } };
      },
    );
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
      (args) => {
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
          data: getProjectFileDiff(project, payload.relativePath),
        };
      },
    );
  }

  if (deps.memoryStore && deps.findProjectById) {
    const memoryStore = deps.memoryStore;
    const findProjectById = deps.findProjectById;

    const resolveScopeAndProject = (
      payload: Record<string, unknown>,
    ):
      | { readonly scope: MemoryScope; readonly project?: ProjectRecord }
      | IpcResult<never> => {
      if (
        typeof payload.scope !== 'string' ||
        !MEMORY_SCOPE_SET.has(payload.scope)
      ) {
        return invalidArgsResult('Escopo de memória inválido.');
      }
      const scope = payload.scope as MemoryScope;
      if (scope === 'global') {
        if (payload.projectId !== undefined) {
          return invalidArgsResult(
            'Escopo global não deve informar projectId.',
          );
        }
        return { scope };
      }
      if (!isBoundedNonEmptyString(payload.projectId)) {
        return invalidArgsResult(
          'Informe projectId válido para operar na memória do projeto.',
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
    };

    const readErrorCode = (error: unknown): string | undefined => {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        typeof (error as { code?: unknown }).code === 'string'
      ) {
        return (error as { code: string }).code;
      }
      return undefined;
    };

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
          data: memoryStore.getStatus(resolved.scope, resolved.project),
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
          if (code === 'INVALID_PATH' || code === 'SYMLINK_BLOCKED') {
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
          if (code === 'INVALID_PATH' || code === 'SYMLINK_BLOCKED') {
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
}
