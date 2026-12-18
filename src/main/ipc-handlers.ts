import { realpathSync, statSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { type BrowserWindow, dialog, ipcMain } from 'electron';
import {
  EVENT_FIDELITIES,
  type EventFidelity,
} from '../core/events/canonical-event';
import type { GetSystemHealthUseCase } from '../core/use-cases/get-system-health';
import type {
  ListProjectsUseCase,
  RegisterProjectUseCase,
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
const MAX_STRING_LENGTH = 512;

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

export interface IpcHandlersDependencies {
  readonly getSystemHealth: GetSystemHealthUseCase;
  readonly listProjects?: ListProjectsUseCase;
  readonly registerProject?: RegisterProjectUseCase;
  readonly listSessions?: ListSessionsUseCase;
  readonly queryEvents?: QueryEventsUseCase;
  readonly watchers?: WatcherCoordinator;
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

function unauthorizedResult<T>(): IpcResult<T> {
  return {
    ok: false,
    error: {
      code: 'UNAUTHORIZED_SENDER',
      message: 'Origem IPC não autorizada.',
    },
  };
}

function invalidArgsResult<T>(message: string): IpcResult<T> {
  return {
    ok: false,
    error: {
      code: 'INVALID_ARGUMENTS',
      message,
    },
  };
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
    ipcMain.handle(IPC_CHANNELS.PROJECTS_LIST, (event, ...args) => {
      if (!isAuthorizedFrame(event.senderFrame, options)) {
        return unauthorizedResult();
      }
      if (args.length > 0) {
        return invalidArgsResult('Este canal não aceita argumentos.');
      }
      try {
        return { ok: true, data: listProjects.execute() };
      } catch (error) {
        logError(IPC_CHANNELS.PROJECTS_LIST, error);
        return {
          ok: false,
          error: {
            code: 'PROJECTS_LIST_ERROR',
            message: 'Falha ao listar projetos registrados.',
          },
        };
      }
    });
  }

  if (deps.registerProject) {
    const registerProject = deps.registerProject;
    ipcMain.handle(IPC_CHANNELS.PROJECTS_REGISTER, (event, ...args) => {
      if (!isAuthorizedFrame(event.senderFrame, options)) {
        return unauthorizedResult();
      }
      const payload = args[0];
      if (args.length !== 1 || !isPlainObject(payload)) {
        return invalidArgsResult('Payload inválido para registro de projeto.');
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

      try {
        const result = registerProject.execute({
          name: resolvedName,
          rootPath: canonicalRoot,
          ...(payload.memoryLocation
            ? { memoryLocation: payload.memoryLocation }
            : {}),
        });
        deps.watchers?.watchProject(result.project);
        return { ok: true, data: result };
      } catch (error) {
        logError(IPC_CHANNELS.PROJECTS_REGISTER, error);
        return {
          ok: false,
          error: {
            code: 'PROJECTS_REGISTER_ERROR',
            message: 'Falha ao registrar projeto.',
          },
        };
      }
    });
  }

  if (deps.getWindow) {
    const getWindow = deps.getWindow;
    ipcMain.handle(
      IPC_CHANNELS.PROJECTS_PICK_DIRECTORY,
      async (event, ...args): Promise<IpcResult<PickDirectoryResponse>> => {
        if (!isAuthorizedFrame(event.senderFrame, options)) {
          return unauthorizedResult();
        }
        if (args.length > 0) {
          return invalidArgsResult('Este canal não aceita argumentos.');
        }
        try {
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
        } catch (error) {
          logError(IPC_CHANNELS.PROJECTS_PICK_DIRECTORY, error);
          return {
            ok: false,
            error: {
              code: 'PICK_DIRECTORY_ERROR',
              message: 'Falha ao abrir seletor de diretório.',
            },
          };
        }
      },
    );
  }

  if (deps.listSessions) {
    const listSessions = deps.listSessions;
    ipcMain.handle(IPC_CHANNELS.SESSIONS_LIST, (event, ...args) => {
      if (!isAuthorizedFrame(event.senderFrame, options)) {
        return unauthorizedResult();
      }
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
      try {
        return { ok: true, data: listSessions.execute(payload.projectId) };
      } catch (error) {
        logError(IPC_CHANNELS.SESSIONS_LIST, error);
        return {
          ok: false,
          error: {
            code: 'SESSIONS_LIST_ERROR',
            message: 'Falha ao listar sessões do projeto.',
          },
        };
      }
    });
  }

  if (deps.queryEvents) {
    const queryEvents = deps.queryEvents;
    ipcMain.handle(IPC_CHANNELS.EVENTS_QUERY, (event, ...args) => {
      if (!isAuthorizedFrame(event.senderFrame, options)) {
        return unauthorizedResult();
      }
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

      try {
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
      } catch (error) {
        logError(IPC_CHANNELS.EVENTS_QUERY, error);
        return {
          ok: false,
          error: {
            code: 'EVENTS_QUERY_ERROR',
            message: 'Falha ao consultar eventos persistidos.',
          },
        };
      }
    });
  }
}
