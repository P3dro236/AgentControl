import type { SQLInputValue } from 'node:sqlite';
import type { CanonicalEvent } from '../../core/events/canonical-event';
import type {
  EventQueryFilter,
  EventRepositoryPort,
  PersistedEvent,
} from '../../core/ports/persistence-port';
import { mapPersistedEventRow, type RawEventRow } from './event-row-mapper';
import type { SqliteDatabase } from './sqlite-database';

export class SqliteEventRepository implements EventRepositoryPort {
  readonly #db: SqliteDatabase;

  constructor(db: SqliteDatabase) {
    this.#db = db;
  }

  insertIfAbsent(event: CanonicalEvent, dedupKey: string): boolean {
    const result = this.#db.connection
      .prepare(
        `INSERT INTO events (
           id, dedup_key, schema_version, project_id, session_id,
           harness, adapter_version, original_event_type, source_path,
           occurred_at, received_at, sequence, correlation_id, causation_id,
           actor_id, actor_label, actor_kind, type, data_json, fidelity
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT DO NOTHING;`,
      )
      .run(
        event.id,
        dedupKey,
        event.schemaVersion,
        event.projectId,
        event.sessionId ?? null,
        event.source.harness,
        event.source.adapterVersion,
        event.source.originalEventType ?? null,
        event.source.sourcePath ?? null,
        event.occurredAt,
        event.receivedAt,
        event.sequence ?? null,
        event.correlationId ?? null,
        event.causationId ?? null,
        event.actor?.id ?? null,
        event.actor?.label ?? null,
        event.actor?.kind ?? null,
        event.type,
        JSON.stringify(event.data),
        event.fidelity,
      );

    return Number(result.changes) === 1;
  }

  query(filter: EventQueryFilter): readonly PersistedEvent[] {
    const clauses: string[] = ['project_id = ?'];
    const params: SQLInputValue[] = [filter.projectId];

    if (filter.sessionId !== undefined) {
      clauses.push('session_id = ?');
      params.push(filter.sessionId);
    }
    if (filter.type !== undefined) {
      clauses.push('type = ?');
      params.push(filter.type);
    }
    if (filter.fidelity !== undefined) {
      clauses.push('fidelity = ?');
      params.push(filter.fidelity);
    }
    if (filter.afterRowSeq !== undefined) {
      clauses.push('rowid_seq > ?');
      params.push(filter.afterRowSeq);
    }

    const limit = filter.limit ?? 100;
    params.push(limit);

    const orderBy =
      filter.afterRowSeq !== undefined
        ? 'rowid_seq ASC'
        : filter.order === 'desc'
          ? 'occurred_at DESC, rowid_seq DESC'
          : 'occurred_at ASC, rowid_seq ASC';

    const rows = this.#db.connection
      .prepare(
        `SELECT rowid_seq, id, dedup_key, schema_version, project_id, session_id,
                harness, adapter_version, original_event_type, source_path,
                occurred_at, received_at, sequence, correlation_id, causation_id,
                actor_id, actor_label, actor_kind, type, data_json, fidelity
         FROM events
         WHERE ${clauses.join(' AND ')}
         ORDER BY ${orderBy}
         LIMIT ?;`,
      )
      .all(...params) as RawEventRow[];

    return rows.map((row) => mapPersistedEventRow(row));
  }
}
