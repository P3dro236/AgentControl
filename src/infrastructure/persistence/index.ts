import type { HistoryRepositoryPort } from '../../core/ports/history-repository-port';
import type {
  AppliedMigration,
  CursorRepositoryPort,
  DatabaseHealth,
  EventRepositoryPort,
  IntegrationRepositoryPort,
  MigrationDefinition,
  PersistencePort,
  PreferencesRepositoryPort,
  ProjectRepositoryPort,
  SessionRepositoryPort,
  UsageRepositoryPort,
} from '../../core/ports/persistence-port';
import { MigrationRunner } from './migration-runner';
import { ALL_MIGRATIONS } from './migrations';
import { SqliteCursorRepository } from './sqlite-cursor-repository';
import { SqliteDatabase } from './sqlite-database';
import { SqliteEventRepository } from './sqlite-event-repository';
import { SqliteHistoryRepository } from './sqlite-history-repository';
import { SqliteIntegrationRepository } from './sqlite-integration-repository';
import { SqlitePreferencesRepository } from './sqlite-preferences-repository';
import { SqliteProjectRepository } from './sqlite-project-repository';
import { SqliteSessionRepository } from './sqlite-session-repository';
import { SqliteUsageRepository } from './sqlite-usage-repository';

export class SqlitePersistence implements PersistencePort {
  readonly #db: SqliteDatabase;
  readonly #migrationRunner: MigrationRunner;
  readonly projects: ProjectRepositoryPort;
  readonly sessions: SessionRepositoryPort;
  readonly events: EventRepositoryPort;
  readonly usage: UsageRepositoryPort;
  readonly cursors: CursorRepositoryPort;
  readonly integrations: IntegrationRepositoryPort;
  readonly preferences: PreferencesRepositoryPort;
  readonly history: HistoryRepositoryPort;

  constructor(filePath: string) {
    this.#db = new SqliteDatabase(filePath);
    this.#migrationRunner = new MigrationRunner(this.#db);
    this.projects = new SqliteProjectRepository(this.#db);
    this.sessions = new SqliteSessionRepository(this.#db);
    this.events = new SqliteEventRepository(this.#db);
    this.usage = new SqliteUsageRepository(this.#db);
    this.cursors = new SqliteCursorRepository(this.#db);
    this.integrations = new SqliteIntegrationRepository(this.#db);
    this.preferences = new SqlitePreferencesRepository(this.#db);
    this.history = new SqliteHistoryRepository(this.#db);
  }

  get dbFilePath(): string {
    return this.#db.filePath;
  }

  migrate(
    migrations: readonly MigrationDefinition[] = ALL_MIGRATIONS,
  ): readonly AppliedMigration[] {
    return this.#migrationRunner.run(migrations);
  }

  runInTransaction<T>(work: () => T): T {
    return this.#db.runInTransaction(work);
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
export { SqliteCursorRepository } from './sqlite-cursor-repository';
export { SqliteDatabase } from './sqlite-database';
export { SqliteEventRepository } from './sqlite-event-repository';
export {
  escapeSqlLikePattern,
  SqliteHistoryRepository,
} from './sqlite-history-repository';
export { SqliteIntegrationRepository } from './sqlite-integration-repository';
export { SqlitePreferencesRepository } from './sqlite-preferences-repository';
export { SqliteProjectRepository } from './sqlite-project-repository';
export { SqliteSessionRepository } from './sqlite-session-repository';
export { SqliteUsageRepository } from './sqlite-usage-repository';
