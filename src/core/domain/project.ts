export type MemoryLocation = 'project' | 'central';

export interface ProjectRecord {
  readonly id: string;
  readonly name: string;
  readonly rootPath: string;
  /** Pastas em que o projeto já esteve; o histórico gravado nelas continua dele. */
  readonly previousRootPaths?: readonly string[];
  readonly memoryLocation: MemoryLocation;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Pasta atual seguida das anteriores. */
export function listProjectRoots(project: ProjectRecord): readonly string[] {
  return [project.rootPath, ...(project.previousRootPaths ?? [])];
}
