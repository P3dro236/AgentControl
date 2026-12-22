import { existsSync, statSync } from 'node:fs';
import type { ProjectRecord } from '../core/domain/project';
import type { IngestEventsUseCase } from '../core/use-cases/ingest-events';
import { LocalFileObserver } from '../infrastructure/filesystem';

export class WatcherCoordinator {
  readonly #ingestEvents: IngestEventsUseCase;
  readonly #observers = new Map<string, LocalFileObserver>();
  readonly #onError: (projectId: string, error: unknown) => void;

  constructor(
    ingestEvents: IngestEventsUseCase,
    onError?: (projectId: string, error: unknown) => void,
  ) {
    this.#ingestEvents = ingestEvents;
    this.#onError =
      onError ??
      ((projectId, error) => {
        const detail = error instanceof Error ? error.message : String(error);
        process.stderr.write(`[Watcher:${projectId}] ${detail}\n`);
      });
  }

  watchProject(project: ProjectRecord): boolean {
    if (this.#observers.has(project.id)) {
      return true;
    }

    if (!existsSync(project.rootPath)) {
      return false;
    }

    try {
      if (!statSync(project.rootPath).isDirectory()) {
        return false;
      }

      const observer = new LocalFileObserver({
        projectId: project.id,
        rootPath: project.rootPath,
        onEvents: (events) => {
          this.#ingestEvents.execute(events);
        },
        onError: (error) => {
          this.#onError(project.id, error);
        },
        onFatalError: () => {
          if (this.#observers.get(project.id) === observer) {
            this.#observers.delete(project.id);
          }
        },
      });
      observer.start();
      this.#observers.set(project.id, observer);
      return true;
    } catch (error) {
      this.#onError(project.id, error);
      return false;
    }
  }

  unwatchProject(projectId: string): void {
    this.#observers.get(projectId)?.stop();
    this.#observers.delete(projectId);
  }

  stopAll(): void {
    for (const observer of this.#observers.values()) {
      observer.stop();
    }
    this.#observers.clear();
  }
}
