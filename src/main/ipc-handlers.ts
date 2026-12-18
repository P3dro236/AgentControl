import { ipcMain } from 'electron';
import type { GetSystemHealthUseCase } from '../core/use-cases/get-system-health';
import { IPC_CHANNELS } from '../shared/ipc/channels';
import type { IpcResult, SystemStatus } from '../shared/ipc/contracts';

const LOCALHOST_HOSTS = new Set(['localhost', '127.0.0.1']);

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

function defaultErrorLogger(channel: string, error: unknown): void {
  const detail =
    error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`[IPC:${channel}] ${detail}\n`);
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
    if (
      !senderFrame ||
      senderFrame.parent !== null ||
      !isTrustedSenderUrl(senderFrame.url, options)
    ) {
      return {
        ok: false,
        error: {
          code: 'UNAUTHORIZED_SENDER',
          message: 'Origem IPC não autorizada.',
        },
      };
    }

    if (args.length > 0) {
      return {
        ok: false,
        error: {
          code: 'INVALID_ARGUMENTS',
          message: 'Este canal não aceita argumentos.',
        },
      };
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
  useCase: GetSystemHealthUseCase,
  options: SystemStatusHandlerOptions = {},
): void {
  const handleSystemStatus = createSystemStatusHandler(useCase, options);

  ipcMain.handle(IPC_CHANNELS.SYSTEM_GET_STATUS, (event, ...args) => {
    return handleSystemStatus(event.senderFrame, args);
  });
}
