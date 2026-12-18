import type { SQLInputValue } from 'node:sqlite';
import type { PersistedEvent } from '../../core/domain/event-query';
import {
  type AnalyticsEventFact,
  type HistoryEventSearchFilter,
  type HistoryEventSearchResult,
  MAX_ANALYTICS_EVENTS,
  UNASSIGNED_SESSION_FILTER,
} from '../../core/domain/history-analytics';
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
  DeleteSessionResult,
  HistoryRepositoryPort,
  HistoryStorageCounts,
  QueryAnalyticsFactsOptions,
  QueryAnalyticsFactsResult,
} from '../../core/ports/history-repository-port';
import type { SqliteDatabase } from './sqlite-database';

const HARNESS_SET = new Set<string>(HARNESS_SOURCES);
const FIDELITY_SET = new Set<string>(EVENT_FIDELITIES);
const ACTOR_KIND_SET = new Set<string>(ACTOR_KINDS);

export function escapeSqlLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&');
}

interface RawAnalyticsRow {
  readonly rowid_seq?: unknown;
  readonly id?: unknown;
  readonly session_id?: unknown;
  readonly harness?: unknown;
  readonly occurred_at?: unknown;
  readonly correlation_id?: unknown;
  readonly actor_id?: unknown;
  readonly actor_label?: unknown;
  readonly actor_kind?: unknown;
  readonly type?: unknown;
  readonly fidelity?: unknown;
  readonly tool_name?: unknown;
  readonly invocation_id?: unknown;
  readonly tool_started_at?: unknown;
  readonly tool_completed_at?: unknown;
  readonly file_path?: unknown;
  readonly failure_detail?: unknown;
}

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

function readOptionalText(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function mapAnalyticsRow(row: RawAnalyticsRow): AnalyticsEventFact {
  if (
    typeof row.rowid_seq !== 'number' ||
    typeof row.id !== 'string' ||
    typeof row.harness !== 'string' ||
    !HARNESS_SET.has(row.harness) ||
    typeof row.occurred_at !== 'string' ||
    typeof row.type !== 'string' ||
    typeof row.fidelity !== 'string' ||
    !FIDELITY_SET.has(row.fidelity)
  ) {
    throw new Error('Registro analitico invalido encontrado em events.');
  }

  const actorKind =
    typeof row.actor_kind === 'string' && ACTOR_KIND_SET.has(row.actor_kind)
      ? (row.actor_kind as ActorKind)
      : undefined;

  const toolName = readOptionalText(row.tool_name);
  const invocationId = readOptionalText(row.invocation_id);
  const toolStartedAt = readOptionalText(row.tool_started_at);
  const toolCompletedAt = readOptionalText(row.tool_completed_at);
  const filePath = readOptionalText(row.file_path);
  const failureDetail = readOptionalText(row.failure_detail);

  return {
    rowSeq: row.rowid_seq,
    id: row.id,
    ...(typeof row.session_id === 'string'
      ? { sessionId: row.session_id }
      : {}),
    harness: row.harness as HarnessSourceId,
    occurredAt: row.occurred_at,
    ...(typeof row.correlation_id === 'string'
      ? { correlationId: row.correlation_id }
      : {}),
    ...(typeof row.actor_id === 'string' ? { actorId: row.actor_id } : {}),
    ...(typeof row.actor_label === 'string'
      ? { actorLabel: row.actor_label }
      : {}),
    ...(actorKind ? { actorKind } : {}),
    type: row.type,
    fidelity: row.fidelity as EventFidelity,
    ...(toolName ? { toolName } : {}),
    ...(invocationId ? { invocationId } : {}),
    ...(toolStartedAt ? { toolStartedAt } : {}),
    ...(toolCompletedAt ? { toolCompletedAt } : {}),
    ...(filePath ? { filePath } : {}),
    ...(failureDetail ? { failureDetail } : {}),
  };
}

function mapPersistedEventRow(row: RawEventRow): PersistedEvent {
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

  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(row.data_json);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      data = parsed as Record<string, unknown>;
    }
  } catch {
    data = {};
  }

  let actor: EventActor | undefined;
  if (
    typeof row.actor_kind === 'string' &&
    ACTOR_KIND_SET.has(row.actor_kind)
  ) {
    actor = {
      kind: row.actor_kind as ActorKind,
      ...(typeof row.actor_id === 'string' ? { id: row.actor_id } : {}),
      ...(typeof row.actor_label === 'string'
        ? { label: row.actor_label }
        : {}),
    };
  }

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
    ...(actor ? { actor } : {}),
    type: row.type,
    data,
    fidelity: row.fidelity as EventFidelity,
  };

  return {
    rowSeq: row.rowid_seq,
    dedupKey: row.dedup_key,
    event,
  };
}

function readCount(row: unknown): number {
  if (
    row &&
    typeof row === 'object' &&
    'cnt' in row &&
    typeof (row as { cnt?: unknown }).cnt === 'number'
  ) {
    return (row as { cnt: number }).cnt;
  }
  return 0;
}

export class SqliteHistoryRepository implements HistoryRepositoryPort {
  readonly #db: SqliteDatabase;

  constructor(db: SqliteDatabase) {
    this.#db = db;
  }

  queryProjectAnalyticsFacts(
    projectId: string,
    options: QueryAnalyticsFactsOptions = {},
  ): QueryAnalyticsFactsResult {
    const maxEvents = Math.max(
      1,
      Math.trunc(options.maxEvents ?? MAX_ANALYTICS_EVENTS),
    );
    const clauses = ['project_id = ?'];
    const params: SQLInputValue[] = [projectId];
    if (options.sessionId !== undefined) {
      clauses.push('session_id = ?');
      params.push(options.sessionId);
    }
    params.push(maxEvents + 1);

    const sql = `
      SELECT
        rowid_seq,
        id,
        session_id,
        harness,
        occurred_at,
        correlation_id,
        actor_id,
        actor_label,
        actor_kind,
        type,
        fidelity,
        CASE WHEN type LIKE 'tool.%' AND json_type(data_json, '$.toolName') = 'text'
          THEN SUBSTR(json_extract(data_json, '$.toolName'), 1, 128)
          ELSE NULL END AS tool_name,
        CASE WHEN type LIKE 'tool.%' AND json_type(data_json, '$.invocationId') = 'text'
          THEN SUBSTR(json_extract(data_json, '$.invocationId'), 1, 160)
          ELSE NULL END AS invocation_id,
        CASE WHEN type LIKE 'tool.%' AND json_type(data_json, '$.startedAt') = 'text'
          THEN SUBSTR(json_extract(data_json, '$.startedAt'), 1, 64)
          ELSE NULL END AS tool_started_at,
        CASE WHEN type LIKE 'tool.%' AND json_type(data_json, '$.completedAt') = 'text'
          THEN SUBSTR(json_extract(data_json, '$.completedAt'), 1, 64)
          ELSE NULL END AS tool_completed_at,
        CASE WHEN type LIKE 'file.%' AND json_type(data_json, '$.path') = 'text'
          THEN SUBSTR(json_extract(data_json, '$.path'), 1, 512)
          ELSE NULL END AS file_path,
        CASE WHEN type IN ('session.failed', 'agent.failed', 'tool.failed', 'adapter.diagnostic')
          THEN SUBSTR(
            COALESCE(
              CASE WHEN json_type(data_json, '$.message') = 'text' THEN json_extract(data_json, '$.message') ELSE NULL END,
              CASE WHEN json_type(data_json, '$.error') = 'text' THEN json_extract(data_json, '$.error') ELSE NULL END,
              CASE WHEN json_type(data_json, '$.summary') = 'text' THEN json_extract(data_json, '$.summary') ELSE NULL END,
              CASE WHEN json_type(data_json, '$.code') = 'text' THEN json_extract(data_json, '$.code') ELSE NULL END
            ),
            1,
            300
          )
          ELSE NULL END AS failure_detail
      FROM events
      WHERE ${clauses.join(' AND ')}
      ORDER BY occurred_at ASC, rowid_seq ASC
      LIMIT ?;
    `;

    const rows = this.#db.connection
      .prepare(sql)
      .all(...params) as RawAnalyticsRow[];
    const isTruncated = rows.length > maxEvents;
    const bounded = isTruncated ? rows.slice(0, maxEvents) : rows;
    return {
      facts: bounded.map(mapAnalyticsRow),
      isTruncated,
    };
  }

  searchEvents(
    filter: HistoryEventSearchFilter & {
      readonly fromIso?: string;
      readonly toIso?: string;
    },
  ): HistoryEventSearchResult {
    const clauses: string[] = ['project_id = ?'];
    const params: SQLInputValue[] = [filter.projectId];

    if (filter.sessionId !== undefined && filter.sessionId.length > 0) {
      if (filter.sessionId === UNASSIGNED_SESSION_FILTER) {
        clauses.push('session_id IS NULL');
      } else {
        clauses.push('session_id = ?');
        params.push(filter.sessionId);
      }
    }

    if (filter.category && filter.category !== 'all') {
      if (filter.category === 'diagnostic') {
        clauses.push("type = 'adapter.diagnostic'");
      } else {
        clauses.push('type LIKE ?');
        params.push(`${filter.category}.%`);
      }
    }

    if (filter.type !== undefined && filter.type.trim().length > 0) {
      clauses.push('type = ?');
      params.push(filter.type.trim());
    }

    if (filter.fidelity !== undefined) {
      clauses.push('fidelity = ?');
      params.push(filter.fidelity);
    }

    if (filter.harness !== undefined) {
      clauses.push('harness = ?');
      params.push(filter.harness);
    }

    if (filter.toolName !== undefined && filter.toolName.trim().length > 0) {
      clauses.push(
        "json_type(data_json, '$.toolName') = 'text' AND json_extract(data_json, '$.toolName') = ?",
      );
      params.push(filter.toolName.trim());
    }

    if (filter.onlyFailures) {
      clauses.push("type IN ('session.failed', 'agent.failed', 'tool.failed')");
    }

    if (filter.fromIso !== undefined) {
      clauses.push('occurred_at >= ?');
      params.push(filter.fromIso);
    }

    if (filter.toIso !== undefined) {
      clauses.push('occurred_at <= ?');
      params.push(filter.toIso);
    }

    const trimmedQuery = filter.query?.trim() ?? '';
    if (trimmedQuery.length > 0) {
      const pattern = `%${escapeSqlLikePattern(trimmedQuery.toLowerCase())}%`;
      clauses.push(
        `(LOWER(id) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(session_id, '')) LIKE ? ESCAPE '\\' OR LOWER(type) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(actor_label, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(actor_id, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(source_path, '')) LIKE ? ESCAPE '\\' OR LOWER(data_json) LIKE ? ESCAPE '\\')`,
      );
      for (let i = 0; i < 7; i += 1) {
        params.push(pattern);
      }
    }

    const whereSql = clauses.join(' AND ');
    const countRow = this.#db.connection
      .prepare(`SELECT COUNT(*) AS cnt FROM events WHERE ${whereSql};`)
      .get(...params);
    const totalMatching = readCount(countRow);

    const limit = filter.limit ?? 100;
    const offset = filter.offset ?? 0;
    const rows = this.#db.connection
      .prepare(
        `SELECT rowid_seq, id, dedup_key, schema_version, project_id, session_id,
                harness, adapter_version, original_event_type, source_path,
                occurred_at, received_at, sequence, correlation_id, causation_id,
                actor_id, actor_label, actor_kind, type, data_json, fidelity
         FROM events
         WHERE ${whereSql}
         ORDER BY occurred_at DESC, rowid_seq DESC
         LIMIT ? OFFSET ?;`,
      )
      .all(...params, limit, offset) as RawEventRow[];

    return {
      totalMatching,
      limit,
      offset,
      hasMore: offset + rows.length < totalMatching,
      events: rows.map(mapPersistedEventRow),
    };
  }

  getStorageCounts(projectId?: string): HistoryStorageCounts {
    const conn = this.#db.connection;
    const totalProjects = readCount(
      conn.prepare('SELECT COUNT(*) AS cnt FROM projects;').get(),
    );
    const totalSessions = readCount(
      conn.prepare('SELECT COUNT(*) AS cnt FROM sessions;').get(),
    );
    const totalEvents = readCount(
      conn.prepare('SELECT COUNT(*) AS cnt FROM events;').get(),
    );

    if (!projectId) {
      return { totalProjects, totalSessions, totalEvents };
    }

    const projectSessions = readCount(
      conn
        .prepare('SELECT COUNT(*) AS cnt FROM sessions WHERE project_id = ?;')
        .get(projectId),
    );
    const projectEvents = readCount(
      conn
        .prepare('SELECT COUNT(*) AS cnt FROM events WHERE project_id = ?;')
        .get(projectId),
    );
    return {
      totalProjects,
      totalSessions,
      totalEvents,
      projectSessions,
      projectEvents,
    };
  }

  deleteSessionWithEvents(
    projectId: string,
    sessionId: string,
  ): DeleteSessionResult {
    return this.#db.runInTransaction(() => {
      const conn = this.#db.connection;
      const existing = conn
        .prepare('SELECT id FROM sessions WHERE id = ? AND project_id = ?;')
        .get(sessionId, projectId);
      if (!existing) {
        return { removed: false, deletedEvents: 0 };
      }
      const eventsRes = conn
        .prepare('DELETE FROM events WHERE project_id = ? AND session_id = ?;')
        .run(projectId, sessionId);
      const sessionRes = conn
        .prepare('DELETE FROM sessions WHERE id = ? AND project_id = ?;')
        .run(sessionId, projectId);
      return {
        removed: Number(sessionRes.changes) > 0,
        deletedEvents: Number(eventsRes.changes),
      };
    });
  }

  *iterateProjectEvents(
    projectId: string,
    pageSize = 500,
  ): Iterable<readonly PersistedEvent[]> {
    const safePage = Math.max(1, Math.min(2000, Math.trunc(pageSize)));
    const stmt = this.#db.connection.prepare(
      `SELECT rowid_seq, id, dedup_key, schema_version, project_id, session_id,
              harness, adapter_version, original_event_type, source_path,
              occurred_at, received_at, sequence, correlation_id, causation_id,
              actor_id, actor_label, actor_kind, type, data_json, fidelity
       FROM events
       WHERE project_id = ? AND rowid_seq > ?
       ORDER BY rowid_seq ASC
       LIMIT ?;`,
    );

    let afterRowSeq = 0;
    while (true) {
      const rows = stmt.all(projectId, afterRowSeq, safePage) as RawEventRow[];
      if (rows.length === 0) {
        break;
      }
      const mapped = rows.map(mapPersistedEventRow);
      yield mapped;
      const last = mapped.at(-1);
      if (!last || rows.length < safePage) {
        break;
      }
      afterRowSeq = last.rowSeq;
    }
  }
}
