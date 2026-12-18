import type { SQLInputValue } from 'node:sqlite';
import {
  ACTOR_KINDS,
  type ActorKind,
  type CanonicalEvent,
  EVENT_FIDELITIES,
  type EventActor,
  type EventFidelity,
  HARNESS_SOURCES,
  type HarnessSourceId,
} from '../../core/events/canonical-event';
import type {
  EventQueryFilter,
  EventRepositoryPort,
  PersistedEvent,
} from '../../core/ports/persistence-port';
import type { SqliteDatabase } from './sqlite-database';

const HARNESS_SET = new Set<string>(HARNESS_SOURCES);
const FIDELITY_SET = new Set<string>(EVENT_FIDELITIES);
const ACTOR_KIND_SET = new Set<string>(ACTOR_KINDS);

interface RawEventRow {
  readonly rowid_seq?: unknown;
  readonly id?: unknown;
  readonly dedup_key?: unknown;
  readonly schema_version?: unknown;
  readonly project_id?: unknown;
  readonly session_id?: unknown;
  readonly harness?: unknown;
  readonly adapter_version?: unknown;
  readonly original_event_type?: unknown;
  readonly source_path?: unknown;
  readonly occurred_at?: unknown;
  readonly received_at?: unknown;
  readonly sequence?: unknown;
  readonly correlation_id?: unknown;
  readonly causation_id?: unknown;
  readonly actor_id?: unknown;
  readonly actor_label?: unknown;
  readonly actor_kind?: unknown;
  readonly type?: unknown;
  readonly data_json?: unknown;
  readonly fidelity?: unknown;
}

function parseActor(row: RawEventRow): EventActor | undefined {
  if (row.actor_kind === null || row.actor_kind === undefined) {
    return undefined;
  }
  if (
    typeof row.actor_kind !== 'string' ||
    !ACTOR_KIND_SET.has(row.actor_kind)
  ) {
    throw new Error('Registro invalido: actor_kind desconhecido em events.');
  }
  return {
    kind: row.actor_kind as ActorKind,
    ...(typeof row.actor_id === 'string' ? { id: row.actor_id } : {}),
    ...(typeof row.actor_label === 'string' ? { label: row.actor_label } : {}),
  };
}

function mapEventRow(row: RawEventRow): PersistedEvent {
  if (
    typeof row.rowid_seq !== 'number' ||
    typeof row.id !== 'string' ||
    typeof row.dedup_key !== 'string' ||
    row.schema_version !== 1 ||
    typeof row.project_id !== 'string' ||
    typeof row.harness !== 'string' ||
    !HARNESS_SET.has(row.harness) ||
    typeof row.adapter_version !== 'string' ||
    typeof row.occurred_at !== 'string' ||
    typeof row.received_at !== 'string' ||
    typeof row.type !== 'string' ||
    typeof row.data_json !== 'string' ||
    typeof row.fidelity !== 'string' ||
    !FIDELITY_SET.has(row.fidelity)
  ) {
    throw new Error('Registro invalido encontrado na tabela events.');
  }

  const parsedData: unknown = JSON.parse(row.data_json);
  if (
    typeof parsedData !== 'object' ||
    parsedData === null ||
    Array.isArray(parsedData)
  ) {
    throw new Error('Campo data_json invalido encontrado na tabela events.');
  }

  const actor = parseActor(row);
  const event: CanonicalEvent = {
    id: row.id,
    schemaVersion: 1,
    source: {
      harness: row.harness as HarnessSourceId,
      adapterVersion: row.adapter_version,
      ...(typeof row.original_event_type === 'string'
        ? { originalEventType: row.original_event_type }
        : {}),
      ...(typeof row.source_path === 'string'
        ? { sourcePath: row.source_path }
        : {}),
    },
    projectId: row.project_id,
    ...(typeof row.session_id === 'string'
      ? { sessionId: row.session_id }
      : {}),
    occurredAt: row.occurred_at,
    receivedAt: row.received_at,
    ...(typeof row.sequence === 'number' ? { sequence: row.sequence } : {}),
    ...(typeof row.correlation_id === 'string'
      ? { correlationId: row.correlation_id }
      : {}),
    ...(typeof row.causation_id === 'string'
      ? { causationId: row.causation_id }
      : {}),
    ...(actor !== undefined ? { actor } : {}),
    type: row.type,
    data: parsedData as Record<string, unknown>,
    fidelity: row.fidelity as EventFidelity,
  };

  return {
    rowSeq: row.rowid_seq,
    dedupKey: row.dedup_key,
    event,
  };
}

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

    return rows.map(mapEventRow);
  }
}
