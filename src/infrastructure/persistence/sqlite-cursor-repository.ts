import type {
  CursorRepositoryPort,
  IngestionCursor,
} from '../../core/ports/persistence-port';
import type { SqliteDatabase } from './sqlite-database';

interface RawCursorRow {
  readonly source_key?: unknown;
  readonly project_id?: unknown;
  readonly source_path?: unknown;
  readonly byte_offset?: unknown;
  readonly line_number?: unknown;
  readonly file_size?: unknown;
  readonly header_fingerprint?: unknown;
  readonly updated_at?: unknown;
}

function mapCursorRow(row: RawCursorRow): IngestionCursor {
  if (
    typeof row.source_key !== 'string' ||
    typeof row.project_id !== 'string' ||
    typeof row.source_path !== 'string' ||
    typeof row.byte_offset !== 'number' ||
    typeof row.line_number !== 'number' ||
    typeof row.file_size !== 'number' ||
    typeof row.updated_at !== 'string'
  ) {
    throw new Error(
      'Registro invalido encontrado na tabela ingestion_cursors.',
    );
  }

  return {
    sourceKey: row.source_key,
    projectId: row.project_id,
    sourcePath: row.source_path,
    byteOffset: row.byte_offset,
    lineNumber: row.line_number,
    fileSize: row.file_size,
    ...(typeof row.header_fingerprint === 'string'
      ? { headerFingerprint: row.header_fingerprint }
      : {}),
    updatedAt: row.updated_at,
  };
}

export class SqliteCursorRepository implements CursorRepositoryPort {
  readonly #db: SqliteDatabase;

  constructor(db: SqliteDatabase) {
    this.#db = db;
  }

  findByKey(sourceKey: string): IngestionCursor | null {
    const row = this.#db.connection
      .prepare(
        `SELECT source_key, project_id, source_path, byte_offset, line_number,
                file_size, header_fingerprint, updated_at
         FROM ingestion_cursors
         WHERE source_key = ?;`,
      )
      .get(sourceKey) as RawCursorRow | undefined;

    return row ? mapCursorRow(row) : null;
  }

  save(cursor: IngestionCursor): void {
    this.#db.connection
      .prepare(
        `INSERT INTO ingestion_cursors (
           source_key, project_id, source_path, byte_offset, line_number,
           file_size, header_fingerprint, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(source_key) DO UPDATE SET
           source_path = excluded.source_path,
           byte_offset = excluded.byte_offset,
           line_number = excluded.line_number,
           file_size = excluded.file_size,
           header_fingerprint = excluded.header_fingerprint,
           updated_at = excluded.updated_at;`,
      )
      .run(
        cursor.sourceKey,
        cursor.projectId,
        cursor.sourcePath,
        cursor.byteOffset,
        cursor.lineNumber,
        cursor.fileSize,
        cursor.headerFingerprint ?? null,
        cursor.updatedAt,
      );
  }
}
