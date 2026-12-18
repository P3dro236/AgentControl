import type { ProjectRecord } from '../domain/project';
import type { DatabaseHealth } from '../domain/system-status';

export type { DatabaseHealth };

export interface MigrationDefinition {
  readonly version: number;
  readonly name: string;
  readonly sql: string;
}

export interface AppliedMigration {
  readonly version: number;
  readonly name: string;
  readonly checksum: string;
  readonly appliedAt: string;
}

export interface PersistencePort {
  getHealth(): DatabaseHealth;
  getAppliedMigrations(): readonly AppliedMigration[];
  close(): void;
}

export interface ProjectRepositoryPort {
  listAll(): readonly ProjectRecord[];
  findById(id: string): ProjectRecord | null;
  save(project: ProjectRecord): void;
}
