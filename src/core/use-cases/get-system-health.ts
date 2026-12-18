import type { SystemStatus } from '../../shared/ipc/contracts';
import type { PersistencePort } from '../ports/persistence-port';

export interface RuntimeMetadata {
  readonly appVersion: string;
  readonly platform: string;
  readonly electronVersion: string;
  readonly nodeVersion: string;
}

export class GetSystemHealthUseCase {
  readonly #persistence: PersistencePort;
  readonly #runtime: RuntimeMetadata;
  readonly #now: () => Date;

  constructor(
    persistence: PersistencePort,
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
        contextIsolated: true,
        sandboxed: true,
      },
      checkedAt: this.#now().toISOString(),
    };
  }
}
