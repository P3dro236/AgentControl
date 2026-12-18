import { createHash } from 'node:crypto';
import type {
  AppliedMigration,
  MigrationDefinition,
} from '../../core/ports/persistence-port';
import type { SqliteDatabase } from './sqlite-database';

export class MigrationIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationIntegrityError';
  }
}

function normalizeSql(sql: string): string {
  return sql.replace(/\r\n/g, '\n').trim();
}

export function computeMigrationChecksum(sql: string): string {
  return createHash('sha256').update(normalizeSql(sql), 'utf8').digest('hex');
}

function validateDefinitions(migrations: readonly MigrationDefinition[]): void {
  let previousVersion = 0;

  for (const migration of migrations) {
    if (!Number.isInteger(migration.version) || migration.version <= 0) {
      throw new MigrationIntegrityError(
        `Versao de migracao invalida: ${migration.version}.`,
      );
    }
    if (migration.version <= previousVersion) {
      throw new MigrationIntegrityError(
        `Migracoes devem estar em ordem estritamente crescente (conflito na versao ${migration.version}).`,
      );
    }
    if (migration.name.trim().length === 0) {
      throw new MigrationIntegrityError(
        `Nome da migracao ${migration.version} nao pode estar vazio.`,
      );
    }
    if (migration.sql.trim().length === 0) {
      throw new MigrationIntegrityError(
        `SQL da migracao ${migration.version} nao pode estar vazio.`,
      );
    }
    previousVersion = migration.version;
  }
}

interface RawMigrationRow {
  readonly version?: unknown;
  readonly name?: unknown;
  readonly checksum?: unknown;
  readonly applied_at?: unknown;
}

function parseAppliedMigration(row: RawMigrationRow): AppliedMigration {
  if (
    typeof row.version !== 'number' ||
    typeof row.name !== 'string' ||
    typeof row.checksum !== 'string' ||
    typeof row.applied_at !== 'string'
  ) {
    throw new MigrationIntegrityError(
      'Registro invalido encontrado na tabela schema_migrations.',
    );
  }

  return {
    version: row.version,
    name: row.name,
    checksum: row.checksum,
    appliedAt: row.applied_at,
  };
}

export class MigrationRunner {
  readonly #db: SqliteDatabase;
  readonly #now: () => Date;

  constructor(db: SqliteDatabase, now: () => Date = () => new Date()) {
    this.#db = db;
    this.#now = now;
  }

  #ensureMigrationsTable(): void {
    this.#db.connection.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        checksum TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `);
  }

  #hasMigrationsTable(): boolean {
    const row = this.#db.connection
      .prepare(
        "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations';",
      )
      .get();
    return row !== undefined;
  }

  getAppliedMigrations(): readonly AppliedMigration[] {
    if (!this.#hasMigrationsTable()) {
      return [];
    }

    const rows = this.#db.connection
      .prepare(
        'SELECT version, name, checksum, applied_at FROM schema_migrations ORDER BY version ASC;',
      )
      .all() as RawMigrationRow[];

    return rows.map(parseAppliedMigration);
  }

  getCurrentVersion(): number {
    const applied = this.getAppliedMigrations();
    const latest = applied.at(-1);
    return latest ? latest.version : 0;
  }

  run(migrations: readonly MigrationDefinition[]): readonly AppliedMigration[] {
    validateDefinitions(migrations);

    const definitionsByVersion = new Map<number, MigrationDefinition>();
    for (const migration of migrations) {
      definitionsByVersion.set(migration.version, migration);
    }

    return this.#db.runInTransaction(() => {
      this.#ensureMigrationsTable();

      const applied = this.getAppliedMigrations();
      const appliedByVersion = new Map<number, AppliedMigration>();
      let maxAppliedVersion = 0;

      for (const record of applied) {
        const definition = definitionsByVersion.get(record.version);
        if (!definition) {
          throw new MigrationIntegrityError(
            `Migracao aplicada v${record.version} (${record.name}) nao existe mais no codigo.`,
          );
        }

        const expectedChecksum = computeMigrationChecksum(definition.sql);
        if (record.checksum !== expectedChecksum) {
          throw new MigrationIntegrityError(
            `Checksum divergente na migracao v${record.version} (${record.name}).`,
          );
        }

        appliedByVersion.set(record.version, record);
        if (record.version > maxAppliedVersion) {
          maxAppliedVersion = record.version;
        }
      }

      const insertStatement = this.#db.connection.prepare(
        'INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?);',
      );

      const newlyApplied: AppliedMigration[] = [];
      for (const migration of migrations) {
        if (appliedByVersion.has(migration.version)) {
          continue;
        }

        if (migration.version < maxAppliedVersion) {
          throw new MigrationIntegrityError(
            `Migracao pendente v${migration.version} (${migration.name}) esta fora de ordem em relacao a v${maxAppliedVersion}.`,
          );
        }

        const checksum = computeMigrationChecksum(migration.sql);
        const appliedAt = this.#now().toISOString();

        this.#db.connection.exec(migration.sql);
        insertStatement.run(
          migration.version,
          migration.name,
          checksum,
          appliedAt,
        );

        newlyApplied.push({
          version: migration.version,
          name: migration.name,
          checksum,
          appliedAt,
        });
      }

      return newlyApplied;
    });
  }
}
