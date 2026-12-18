import type { ProjectRecord } from '../domain/project';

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

export interface DatabaseHealth {
  readonly engine: 'node:sqlite';
  readonly journalMode: string;
  readonly schemaVersion: number;
  readonly appliedMigrations: number;
  readonly healthy: boolean;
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
