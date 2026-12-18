import { join } from 'node:path';
import { app } from 'electron';
import { GetSystemHealthUseCase } from '../core/use-cases/get-system-health';
import {
  ALL_MIGRATIONS,
  SqlitePersistence,
} from '../infrastructure/persistence';
import { MAIN_WINDOW_SECURITY_PREFERENCES } from './window';

export interface MainRuntimeContext {
  readonly persistence: SqlitePersistence;
  readonly getSystemHealth: GetSystemHealthUseCase;
  readonly shutdown: () => void;
}

export function resolveDataDirectory(): string {
  const override = process.env.AGENT_CONTROL_DATA_DIR?.trim();
  if (override && override.length > 0) {
    return override;
  }
  return join(app.getPath('userData'), 'data');
}

export function bootstrapMainRuntime(): MainRuntimeContext {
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

  let closed = false;
  const shutdown = (): void => {
    if (closed) {
      return;
    }
    closed = true;
    persistence.close();
  };

  return { persistence, getSystemHealth, shutdown };
}
