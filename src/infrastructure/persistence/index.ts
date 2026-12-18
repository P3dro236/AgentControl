import type {
  AppliedMigration,
  DatabaseHealth,
  MigrationDefinition,
  PersistencePort,
  ProjectRepositoryPort,
} from '../../core/ports/persistence-port';
import { MigrationRunner } from './migration-runner';
import { ALL_MIGRATIONS } from './migrations';
import { SqliteDatabase } from './sqlite-database';
import { SqliteProjectRepository } from './sqlite-project-repository';

export class SqlitePersistence implements PersistencePort {
  readonly #db: SqliteDatabase;
  readonly #migrationRunner: MigrationRunner;
  readonly projects: ProjectRepositoryPort;

  constructor(filePath: string) {
    this.#db = new SqliteDatabase(filePath);
    this.#migrationRunner = new MigrationRunner(this.#db);
    this.projects = new SqliteProjectRepository(this.#db);
  }

  migrate(
    migrations: readonly MigrationDefinition[] = ALL_MIGRATIONS,
  ): readonly AppliedMigration[] {
    return this.#migrationRunner.run(migrations);
  }

  getAppliedMigrations(): readonly AppliedMigration[] {
    return this.#migrationRunner.getAppliedMigrations();
  }

  getHealth(): DatabaseHealth {
    const applied = this.#migrationRunner.getAppliedMigrations();
    const latest = applied.at(-1);

    return {
      engine: 'node:sqlite',
      journalMode: this.#db.getJournalMode(),
      schemaVersion: latest ? latest.version : 0,
      appliedMigrations: applied.length,
      healthy: this.#db.isOpen() && latest !== undefined,
    };
  }

  close(): void {
    this.#db.close();
  }
}

export { MigrationIntegrityError, MigrationRunner } from './migration-runner';
export { ALL_MIGRATIONS } from './migrations';
export { SqliteDatabase } from './sqlite-database';
export { SqliteProjectRepository } from './sqlite-project-repository';
