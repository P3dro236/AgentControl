import type { SystemStatus } from '../domain/system-status';
import type { HealthReadablePort } from '../ports/persistence-port';

export interface RuntimeMetadata {
  readonly appVersion: string;
  readonly platform: string;
  readonly electronVersion: string;
  readonly nodeVersion: string;
  readonly ipc: {
    readonly contextIsolated: boolean;
    readonly sandboxed: boolean;
  };
}

export class GetSystemHealthUseCase {
  readonly #persistence: HealthReadablePort;
  readonly #runtime: RuntimeMetadata;
  readonly #now: () => Date;

  constructor(
    persistence: HealthReadablePort,
    runtime: RuntimeMetadata,
    now: () => Date = () => new Date(),
  ) {
    this.#persistence = persistence;
    this.#runtime = runtime;
    this.#now = now;
  }

  execute(): SystemStatus {
    const persistence = this.#persistence.getHealth();

    return {
      appVersion: this.#runtime.appVersion,
      platform: this.#runtime.platform,
      runtime: {
        electron: this.#runtime.electronVersion,
        node: this.#runtime.nodeVersion,
      },
      persistence,
      ipc: {
        contextIsolated: this.#runtime.ipc.contextIsolated,
        sandboxed: this.#runtime.ipc.sandboxed,
      },
      checkedAt: this.#now().toISOString(),
    };
  }
}
