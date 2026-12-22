import type { MemoryLocation, ProjectRecord } from '../domain/project';
import type { HashFunction } from '../events/deduplication';
import type {
  PersistencePort,
  ProjectRepositoryPort,
} from '../ports/persistence-port';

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
    // A pasta deixada por um projeto movido volta a ser só do novo projeto.
    for (const other of this.#projects.listAll()) {
      if (other.previousRootPaths?.includes(rootPath)) {
        this.#projects.save({
          ...other,
          previousRootPaths: other.previousRootPaths.filter(
            (path) => path !== rootPath,
          ),
        });
      }
    }
    // Um projeto movido conserva o id derivado da pasta original.
    const pathId = `proj_${this.#hashFn(rootPath).slice(0, 16)}`;
    const id = this.#projects.findById(pathId)
      ? `proj_${this.#hashFn(`${rootPath}\n${nowIso}`).slice(0, 16)}`
      : pathId;
    const project: ProjectRecord = {
      id,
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

export type RelocateProjectResult =
  | {
      readonly kind: 'relocated';
      readonly project: ProjectRecord;
      readonly mergedProjectId?: string;
    }
  | { readonly kind: 'not-found' }
  /** A pasta já é de outro projeto e a união não foi confirmada. */
  | { readonly kind: 'path-in-use'; readonly other: ProjectRecord }
  /** Os hooks do Antigravity do outro projeto apontam para o id que deixaria de existir. */
  | { readonly kind: 'other-has-hooks'; readonly other: ProjectRecord };

/** Troca a pasta de um projeto e mantém id, histórico e integrações. */
export class RelocateProjectUseCase {
  readonly #persistence: Pick<
    PersistencePort,
    'projects' | 'integrations' | 'runInTransaction'
  >;
  readonly #now: () => Date;

  constructor(
    persistence: Pick<
      PersistencePort,
      'projects' | 'integrations' | 'runInTransaction'
    >,
    now: () => Date = () => new Date(),
  ) {
    this.#persistence = persistence;
    this.#now = now;
  }

  execute(input: {
    readonly projectId: string;
    readonly rootPath: string;
    readonly mergeExisting?: boolean;
  }): RelocateProjectResult {
    const { projects, integrations } = this.#persistence;
    const project = projects.findById(input.projectId);
    if (!project) {
      return { kind: 'not-found' };
    }
    if (project.rootPath === input.rootPath) {
      return { kind: 'relocated', project };
    }
    const other = projects.findByRootPath(input.rootPath);
    if (
      other &&
      integrations.findByProjectAndHarness(other.id, 'antigravity')
    ) {
      return { kind: 'other-has-hooks', other };
    }
    if (other && input.mergeExisting !== true) {
      return { kind: 'path-in-use', other };
    }

    const previousRootPaths = [
      ...new Set([
        project.rootPath,
        ...(project.previousRootPaths ?? []),
        ...(other?.previousRootPaths ?? []),
      ]),
    ].filter((path) => path !== input.rootPath);
    const updated: ProjectRecord = {
      ...project,
      rootPath: input.rootPath,
      previousRootPaths,
      updatedAt: this.#now().toISOString(),
    };
    this.#persistence.runInTransaction(() => {
      if (other) {
        projects.absorbInto(other.id, updated);
      } else {
        projects.save(updated);
      }
    });
    return {
      kind: 'relocated',
      project: updated,
      ...(other ? { mergedProjectId: other.id } : {}),
    };
  }
}
