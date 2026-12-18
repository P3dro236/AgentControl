import { ipcMain } from 'electron';
import type { GetSystemHealthUseCase } from '../core/use-cases/get-system-health';
import { IPC_CHANNELS } from '../shared/ipc/channels';
import type { IpcResult, SystemStatus } from '../shared/ipc/contracts';

const LOCALHOST_HOSTS = new Set(['localhost', '127.0.0.1']);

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

export function isTrustedSenderUrl(
  senderUrl: string | undefined,
  allowedDevOrigin?: string,
): boolean {
  if (!senderUrl) {
    return false;
  }

  try {
    const parsed = new URL(senderUrl);
    if (parsed.protocol === 'file:') {
      return true;
    }
    if (allowedDevOrigin && parsed.origin === allowedDevOrigin) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export interface SystemStatusHandlerOptions {
  readonly allowedDevOrigin?: string;
  readonly onFirstStatusServed?: (status: SystemStatus) => void;
}

export function createSystemStatusHandler(
  useCase: GetSystemHealthUseCase,
  options: SystemStatusHandlerOptions = {},
) {
  let notified = false;

  return (
    senderUrl: string | undefined,
    args: readonly unknown[],
  ): IpcResult<SystemStatus> => {
    if (!isTrustedSenderUrl(senderUrl, options.allowedDevOrigin)) {
      return {
        ok: false,
        error: {
          code: 'UNAUTHORIZED_SENDER',
          message: 'Origem IPC nao autorizada.',
        },
      };
    }

    if (args.length > 0) {
      return {
        ok: false,
        error: {
          code: 'INVALID_ARGUMENTS',
          message: 'Este canal nao aceita argumentos.',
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
    } catch {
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
    return handleSystemStatus(event.senderFrame?.url, args);
  });
}
