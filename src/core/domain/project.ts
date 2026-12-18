export type MemoryLocation = 'project' | 'central';

export interface ProjectRecord {
  readonly id: string;
  readonly name: string;
  readonly rootPath: string;
  readonly memoryLocation: MemoryLocation;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CreateProjectInput {
  readonly id: string;
  readonly name: string;
  readonly rootPath: string;
  readonly memoryLocation?: MemoryLocation;
}
