import { isHarnessMarkupTitle } from '../../core/domain/message-text';
import {
  SESSION_STATUSES,
  type SessionRecord,
  type SessionStatus,
} from '../../core/domain/session';
import {
  HARNESS_SOURCES,
  type HarnessSourceId,
} from '../../core/events/canonical-event';
import type { SessionRepositoryPort } from '../../core/ports/persistence-port';
import type { SqliteDatabase } from './sqlite-database';

const HARNESS_SET = new Set<string>(HARNESS_SOURCES);
const STATUS_SET = new Set<string>(SESSION_STATUSES);

interface RawSessionRow {
  readonly id?: unknown;
  readonly project_id?: unknown;
  readonly harness?: unknown;
  readonly title?: unknown;
  readonly status?: unknown;
  readonly started_at?: unknown;
  readonly ended_at?: unknown;
  readonly observed_late?: unknown;
  readonly first_event_at?: unknown;
  readonly last_event_at?: unknown;
  readonly event_count?: unknown;
  readonly created_at?: unknown;
  readonly updated_at?: unknown;
}

function mapSessionRow(row: RawSessionRow): SessionRecord {
  if (
    typeof row.id !== 'string' ||
    typeof row.project_id !== 'string' ||
    typeof row.harness !== 'string' ||
    !HARNESS_SET.has(row.harness) ||
    typeof row.status !== 'string' ||
    !STATUS_SET.has(row.status) ||
    typeof row.observed_late !== 'number' ||
    typeof row.first_event_at !== 'string' ||
    typeof row.last_event_at !== 'string' ||
    typeof row.event_count !== 'number' ||
    typeof row.created_at !== 'string' ||
    typeof row.updated_at !== 'string'
  ) {
    throw new Error('Registro invalido encontrado na tabela sessions.');
  }

  return {
    id: row.id,
    projectId: row.project_id,
    harness: row.harness as HarnessSourceId,
    // Sem título gravado, a leitura volta a derivá-lo do prompt já limpo.
    ...(typeof row.title === 'string' && !isHarnessMarkupTitle(row.title)
      ? { title: row.title }
      : {}),
    status: row.status as SessionStatus,
    ...(typeof row.started_at === 'string'
      ? { startedAt: row.started_at }
      : {}),
    ...(typeof row.ended_at === 'string' ? { endedAt: row.ended_at } : {}),
    observedLate: row.observed_late === 1,
    firstEventAt: row.first_event_at,
    lastEventAt: row.last_event_at,
    eventCount: row.event_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class SqliteSessionRepository implements SessionRepositoryPort {
  readonly #db: SqliteDatabase;

  constructor(db: SqliteDatabase) {
    this.#db = db;
  }

  findById(id: string): SessionRecord | null {
    const row = this.#db.connection
      .prepare(
        `SELECT id, project_id, harness, title, status, started_at, ended_at,
                observed_late, first_event_at, last_event_at, event_count, created_at, updated_at
         FROM sessions WHERE id = ?;`,
      )
      .get(id) as RawSessionRow | undefined;

    return row ? mapSessionRow(row) : null;
  }

  listByProject(projectId: string): readonly SessionRecord[] {
    const rows = this.#db.connection
      .prepare(
        `SELECT id, project_id, harness, title, status, started_at, ended_at,
                observed_late, first_event_at, last_event_at, event_count, created_at, updated_at
         FROM sessions
         WHERE project_id = ?
         ORDER BY last_event_at DESC, id ASC;`,
      )
      .all(projectId) as RawSessionRow[];

    return rows.map(mapSessionRow);
  }

  save(session: SessionRecord): void {
    this.#db.connection
      .prepare(
        `INSERT INTO sessions (
           id, project_id, harness, title, status, started_at, ended_at,
           observed_late, first_event_at, last_event_at, event_count, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           harness = excluded.harness,
           title = excluded.title,
           status = excluded.status,
           started_at = excluded.started_at,
           ended_at = excluded.ended_at,
           observed_late = excluded.observed_late,
           first_event_at = excluded.first_event_at,
           last_event_at = excluded.last_event_at,
           event_count = excluded.event_count,
           updated_at = excluded.updated_at;`,
      )
      .run(
        session.id,
        session.projectId,
        session.harness,
        session.title ?? null,
        session.status,
        session.startedAt ?? null,
        session.endedAt ?? null,
        session.observedLate ? 1 : 0,
        session.firstEventAt,
        session.lastEventAt,
        session.eventCount,
        session.createdAt,
        session.updatedAt,
      );
  }

  deleteById(id: string): void {
    this.#db.connection.prepare('DELETE FROM sessions WHERE id = ?;').run(id);
  }
}
