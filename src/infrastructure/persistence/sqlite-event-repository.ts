import type { SQLInputValue } from 'node:sqlite';
import type { CanonicalEvent } from '../../core/events/canonical-event';
import type {
  EventQueryFilter,
  EventRepositoryPort,
  PersistedEvent,
  SessionDelegationLink,
  SessionEventMeta,
  SessionVisibilityStats,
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
    if (filter.harness !== undefined) {
      clauses.push('harness = ?');
      params.push(filter.harness);
    }
    if (filter.afterRowSeq !== undefined) {
      clauses.push('rowid_seq > ?');
      params.push(filter.afterRowSeq);
    }
    if (filter.fromOccurredAt !== undefined) {
      clauses.push('occurred_at >= ?');
      params.push(filter.fromOccurredAt);
    }
    if (filter.toOccurredAt !== undefined) {
      clauses.push('occurred_at <= ?');
      params.push(filter.toOccurredAt);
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

  findLastOccurredAt(
    projectId: string,
    sessionId: string,
    adapterVersion: string,
  ): string | null {
    const row = this.#db.connection
      .prepare(
        `SELECT MAX(occurred_at) AS last_at FROM events
         WHERE project_id = ? AND session_id = ? AND adapter_version = ?;`,
      )
      .get(projectId, sessionId, adapterVersion);
    return typeof row?.last_at === 'string' ? row.last_at : null;
  }

  listSessionEventMetas(
    projectId: string,
    sessionId: string,
  ): readonly SessionEventMeta[] {
    interface RawMetaRow {
      readonly rowid_seq?: unknown;
      readonly id?: unknown;
      readonly occurred_at?: unknown;
      readonly sequence?: unknown;
      readonly type?: unknown;
      readonly actor_kind?: unknown;
    }

    const rows = this.#db.connection
      .prepare(
        `SELECT rowid_seq, id, occurred_at, sequence, type, actor_kind
         FROM events
         WHERE project_id = ? AND session_id = ?
         ORDER BY occurred_at ASC, rowid_seq ASC;`,
      )
      .all(projectId, sessionId) as RawMetaRow[];

    const metas: SessionEventMeta[] = [];
    for (const row of rows) {
      if (
        typeof row.rowid_seq !== 'number' ||
        typeof row.id !== 'string' ||
        typeof row.occurred_at !== 'string' ||
        typeof row.type !== 'string'
      ) {
        continue;
      }
      metas.push({
        rowSeq: row.rowid_seq,
        id: row.id,
        occurredAt: row.occurred_at,
        ...(typeof row.sequence === 'number' ? { sequence: row.sequence } : {}),
        type: row.type,
        ...(typeof row.actor_kind === 'string'
          ? { actorKind: row.actor_kind }
          : {}),
      });
    }
    return metas;
  }

  listDelegatedSubagentIds(projectId: string): ReadonlySet<string> {
    interface RawDelegatedRow {
      readonly to_agent_id?: unknown;
    }

    const rows = this.#db.connection
      .prepare(
        `SELECT DISTINCT json_extract(data_json, '$.toAgentId') AS to_agent_id
         FROM events
         WHERE project_id = ?
           AND type = 'agent.delegated'
           AND json_valid(data_json) = 1
           AND json_type(data_json, '$.toAgentId') = 'text';`,
      )
      .all(projectId) as RawDelegatedRow[];

    const ids = new Set<string>();
    for (const row of rows) {
      if (
        typeof row.to_agent_id === 'string' &&
        row.to_agent_id.trim().length > 0
      ) {
        ids.add(row.to_agent_id.trim());
      }
    }
    return ids;
  }

  listSessionDelegations(projectId: string): readonly SessionDelegationLink[] {
    interface RawLinkRow {
      readonly session_id?: unknown;
      readonly to_agent_id?: unknown;
      readonly occurred_at?: unknown;
      readonly sequence?: unknown;
      readonly rowid_seq?: unknown;
    }

    const rows = this.#db.connection
      .prepare(
        `SELECT session_id,
                json_extract(data_json, '$.toAgentId') AS to_agent_id,
                occurred_at,
                sequence,
                rowid_seq
         FROM events
         WHERE project_id = ?
           AND type = 'agent.delegated'
           AND session_id IS NOT NULL
           AND json_valid(data_json) = 1
           AND json_type(data_json, '$.toAgentId') = 'text'
         ORDER BY occurred_at ASC, rowid_seq ASC;`,
      )
      .all(projectId) as RawLinkRow[];

    const links: SessionDelegationLink[] = [];
    for (const row of rows) {
      if (
        typeof row.session_id === 'string' &&
        typeof row.to_agent_id === 'string'
      ) {
        const parentSessionId = row.session_id.trim();
        const childAgentId = row.to_agent_id.trim();
        if (
          parentSessionId.length > 0 &&
          childAgentId.length > 0 &&
          parentSessionId !== childAgentId
        ) {
          links.push({
            parentSessionId,
            childAgentId,
            ...(typeof row.occurred_at === 'string'
              ? { occurredAt: row.occurred_at }
              : {}),
            ...(typeof row.sequence === 'number'
              ? { sequence: row.sequence }
              : {}),
            ...(typeof row.rowid_seq === 'number'
              ? { rowSeq: row.rowid_seq }
              : {}),
          });
        }
      }
    }
    return links;
  }

  listUserPromptEvents(
    projectId: string,
    sessionId?: string,
  ): readonly PersistedEvent[] {
    const clauses: string[] = [
      'project_id = ?',
      "type = 'agent.message.received'",
      "actor_kind = 'user'",
    ];
    const params: SQLInputValue[] = [projectId];
    if (sessionId !== undefined) {
      clauses.push('session_id = ?');
      params.push(sessionId);
    }

    const rows = this.#db.connection
      .prepare(
        `SELECT rowid_seq, id, dedup_key, schema_version, project_id, session_id,
                harness, adapter_version, original_event_type, source_path,
                occurred_at, received_at, sequence, correlation_id, causation_id,
                actor_id, actor_label, actor_kind, type, data_json, fidelity
         FROM events
         WHERE ${clauses.join(' AND ')}
         ORDER BY occurred_at ASC, rowid_seq ASC;`,
      )
      .all(...params) as RawEventRow[];

    return rows.map((row) => mapPersistedEventRow(row));
  }

  listSessionVisibilityStats(
    projectId: string,
  ): ReadonlyMap<string, SessionVisibilityStats> {
    interface RawStatsRow {
      readonly session_id?: unknown;
      readonly has_non_diagnostic?: unknown;
      readonly has_session_started?: unknown;
      readonly has_diagnostic?: unknown;
      readonly first_type?: unknown;
      readonly first_actor_kind?: unknown;
    }

    const rows = this.#db.connection
      .prepare(
        `SELECT
           s.id AS session_id,
           EXISTS (
             SELECT 1 FROM events
             WHERE project_id = s.project_id AND session_id = s.id
               AND type NOT IN ('adapter.diagnostic', 'session.started', 'session.completed', 'session.failed', 'phase.changed')
           ) AS has_non_diagnostic,
           s.id IN (
             SELECT session_id FROM events
             WHERE project_id = ?1 AND type = 'session.started' AND session_id IS NOT NULL
           ) AS has_session_started,
           s.id IN (
             SELECT session_id FROM events
             WHERE project_id = ?1 AND type = 'adapter.diagnostic' AND session_id IS NOT NULL
           ) AS has_diagnostic,
           first_ev.type AS first_type,
           first_ev.actor_kind AS first_actor_kind
         FROM sessions s
         LEFT JOIN events first_ev ON first_ev.rowid_seq = (
           SELECT rowid_seq FROM events
           WHERE project_id = s.project_id AND session_id = s.id
             AND type NOT IN ('session.started', 'adapter.diagnostic', 'phase.changed')
           ORDER BY occurred_at ASC, COALESCE(sequence, 9223372036854775807) ASC, rowid_seq ASC
           LIMIT 1
         )
         WHERE s.project_id = ?1;`,
      )
      .all(projectId) as RawStatsRow[];

    const result = new Map<string, SessionVisibilityStats>();
    for (const row of rows) {
      if (typeof row.session_id !== 'string') {
        continue;
      }
      result.set(row.session_id, {
        hasNonDiagnosticActivity: row.has_non_diagnostic === 1,
        hasSessionStarted: row.has_session_started === 1,
        hasDiagnostic: row.has_diagnostic === 1,
        ...(typeof row.first_type === 'string'
          ? { firstEventType: row.first_type }
          : {}),
        ...(typeof row.first_actor_kind === 'string'
          ? { firstEventActorKind: row.first_actor_kind }
          : {}),
      });
    }
    return result;
  }
}
