import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const IN_MEMORY_PATH = ':memory:';
/** Curto porque o SQLite síncrono congela a interface enquanto espera outro processo. */
const BUSY_TIMEOUT_MS = 1500;

export class SqliteDatabase {
  readonly #connection: DatabaseSync;
  readonly #filePath: string;
  #open = true;

  constructor(filePath: string) {
    const trimmedPath = filePath.trim();
    if (trimmedPath.length === 0) {
      throw new Error('O caminho do banco SQLite nao pode estar vazio.');
    }

    if (trimmedPath !== IN_MEMORY_PATH) {
      mkdirSync(dirname(trimmedPath), { recursive: true });
    }

    this.#filePath = trimmedPath;
    this.#connection = new DatabaseSync(trimmedPath);

    try {
      this.#configurePragmas();
    } catch (error) {
      this.close();
      throw error;
    }
  }

  #configurePragmas(): void {
    this.#connection.exec('PRAGMA foreign_keys = ON;');
    this.#connection.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS};`);
    if (this.#filePath !== IN_MEMORY_PATH) {
      this.#connection.exec('PRAGMA journal_mode = WAL;');
    }
  }

  get connection(): DatabaseSync {
    this.#assertOpen();
    return this.#connection;
  }

  get filePath(): string {
    return this.#filePath;
  }

  isOpen(): boolean {
    return this.#open;
  }

  getJournalMode(): string {
    this.#assertOpen();
    const row = this.#connection.prepare('PRAGMA journal_mode;').get() as
      | { journal_mode?: unknown }
      | undefined;
    return typeof row?.journal_mode === 'string'
      ? row.journal_mode.toUpperCase()
      : 'UNKNOWN';
  }

  runInTransaction<T>(work: () => T): T {
    this.#assertOpen();
    this.#connection.exec('BEGIN IMMEDIATE;');
    try {
      const result = work();
      this.#connection.exec('COMMIT;');
      return result;
    } catch (error) {
      try {
        this.#connection.exec('ROLLBACK;');
      } catch {
        // Preserva o erro original da transacao se o SQLite ja tiver revertido automaticamente.
      }
      throw error;
    }
  }

  close(): void {
    if (!this.#open) {
      return;
    }
    this.#connection.close();
    this.#open = false;
  }

  #assertOpen(): void {
    if (!this.#open) {
      throw new Error('A conexao SQLite ja foi encerrada.');
    }
  }
}
