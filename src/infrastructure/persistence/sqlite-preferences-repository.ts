import type { PreferencesRepositoryPort } from '../../core/ports/persistence-port';
import type { SqliteDatabase } from './sqlite-database';

interface RawPreferenceRow {
  readonly value_json?: unknown;
}

export class SqlitePreferencesRepository implements PreferencesRepositoryPort {
  readonly #db: SqliteDatabase;

  constructor(db: SqliteDatabase) {
    this.#db = db;
  }

  get(key: string): string | null {
    const row = this.#db.connection
      .prepare('SELECT value_json FROM app_preferences WHERE key = ?;')
      .get(key) as RawPreferenceRow | undefined;

    if (!row || typeof row.value_json !== 'string') {
      return null;
    }

    try {
      const parsed: unknown = JSON.parse(row.value_json);
      return typeof parsed === 'string' ? parsed : null;
    } catch {
      return null;
    }
  }

  set(key: string, value: string, updatedAt: string): void {
    this.#db.connection
      .prepare(
        `INSERT INTO app_preferences (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = excluded.updated_at;`,
      )
      .run(key, JSON.stringify(value), updatedAt);
  }
}
