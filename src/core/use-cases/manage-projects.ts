import type { MemoryLocation, ProjectRecord } from '../domain/project';
import type { HashFunction } from '../events/deduplication';
import type { ProjectRepositoryPort } from '../ports/persistence-port';

export interface RegisterProjectRequest {
  readonly name: string;
  readonly rootPath: string;
  readonly memoryLocation?: MemoryLocation;
}

export class RegisterProjectUseCase {
  readonly #projects: ProjectRepositoryPort;
  readonly #hashFn: HashFunction;
  readonly #now: () => Date;

  constructor(
    projects: ProjectRepositoryPort,
    hashFn: HashFunction,
    now: () => Date = () => new Date(),
  ) {
    this.#projects = projects;
    this.#hashFn = hashFn;
    this.#now = now;
  }

  execute(request: RegisterProjectRequest): {
    readonly project: ProjectRecord;
    readonly created: boolean;
  } {
    const name = request.name.trim();
    const rootPath = request.rootPath.trim();
    if (name.length === 0) {
      throw new Error('O nome do projeto não pode estar vazio.');
    }
    if (rootPath.length === 0) {
      throw new Error('O caminho do projeto não pode estar vazio.');
    }

    const existing = this.#projects.findByRootPath(rootPath);
    if (existing) {
      return { project: existing, created: false };
    }

    const nowIso = this.#now().toISOString();
    const project: ProjectRecord = {
      id: `proj_${this.#hashFn(rootPath).slice(0, 16)}`,
      name,
      rootPath,
      memoryLocation: request.memoryLocation ?? 'project',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.#projects.save(project);
    return { project, created: true };
  }
}

export class ListProjectsUseCase {
  readonly #projects: ProjectRepositoryPort;

  constructor(projects: ProjectRepositoryPort) {
    this.#projects = projects;
  }

  execute(): readonly ProjectRecord[] {
    return this.#projects.listAll();
  }
}

export class UpdateProjectMemoryLocationUseCase {
  readonly #projects: ProjectRepositoryPort;
  readonly #now: () => Date;

  constructor(
    projects: ProjectRepositoryPort,
    now: () => Date = () => new Date(),
  ) {
    this.#projects = projects;
    this.#now = now;
  }

  execute(input: {
    readonly projectId: string;
    readonly memoryLocation: MemoryLocation;
  }): ProjectRecord | null {
    const existing = this.#projects.findById(input.projectId);
    if (!existing) {
      return null;
    }
    if (existing.memoryLocation === input.memoryLocation) {
      return existing;
    }
    const updated: ProjectRecord = {
      ...existing,
      memoryLocation: input.memoryLocation,
      updatedAt: this.#now().toISOString(),
    };
    this.#projects.save(updated);
    return updated;
  }
}
