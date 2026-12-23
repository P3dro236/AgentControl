import type { UsageRecord } from '../../core/domain/session-usage';
import type {
  UsageBucket,
  UsageOverviewFilter,
} from '../../core/domain/usage-overview';
import type {
  CanonicalEvent,
  EventFidelity,
  HarnessSourceId,
} from '../../core/events/canonical-event';
import type { UsageRepositoryPort } from '../../core/ports/persistence-port';
import type { SqliteDatabase } from './sqlite-database';

interface RawUsageRow {
  readonly rowid_seq: number;
  readonly session_id: string;
  readonly harness: HarnessSourceId;
  readonly occurred_at: string;
  readonly sequence: number | null;
  readonly model: string | null;
  readonly input_tokens: number;
  readonly output_tokens: number;
  readonly cache_read_tokens: number;
  readonly cache_creation_tokens: number;
  readonly fidelity: EventFidelity;
}

export class SqliteUsageRepository implements UsageRepositoryPort {
  readonly #db: SqliteDatabase;

  constructor(db: SqliteDatabase) {
    this.#db = db;
  }

  record(event: CanonicalEvent, dedupKey: string): boolean {
    const { data } = event;
    if (!event.sessionId) {
      return false;
    }
    const result = this.#db.connection
      .prepare(
        `INSERT INTO usage_records (
           dedup_key, project_id, session_id, harness, occurred_at, sequence, model,
           input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens, fidelity
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(dedup_key) DO UPDATE SET
           input_tokens = MAX(input_tokens, excluded.input_tokens),
           output_tokens = MAX(output_tokens, excluded.output_tokens),
           cache_read_tokens = MAX(cache_read_tokens, excluded.cache_read_tokens),
           cache_creation_tokens = MAX(cache_creation_tokens, excluded.cache_creation_tokens)
         WHERE excluded.input_tokens > input_tokens
            OR excluded.output_tokens > output_tokens
            OR excluded.cache_read_tokens > cache_read_tokens
            OR excluded.cache_creation_tokens > cache_creation_tokens;`,
      )
      .run(
        dedupKey,
        event.projectId,
        event.sessionId,
        event.source.harness,
        event.occurredAt,
        event.sequence ?? null,
        typeof data.model === 'string' ? data.model : null,
        Number(data.inputTokens),
        Number(data.outputTokens),
        Number(data.cacheReadTokens),
        Number(data.cacheCreationTokens),
        event.fidelity,
      );
    return Number(result.changes) === 1;
  }

  listBySessions(
    projectId: string,
    sessionIds: readonly string[],
  ): readonly UsageRecord[] {
    // `json_each` evita o limite de parâmetros com muitos subagentes.
    const rows = this.#db.connection
      .prepare(
        `SELECT rowid_seq, session_id, harness, occurred_at, sequence, model,
                input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens, fidelity
         FROM usage_records
         WHERE project_id = ?
           AND session_id IN (SELECT value FROM json_each(?))
         ORDER BY occurred_at ASC, rowid_seq ASC;`,
      )
      .all(
        projectId,
        JSON.stringify(sessionIds),
      ) as unknown as readonly RawUsageRow[];
    return rows.map((row) => ({
      rowSeq: row.rowid_seq,
      sessionId: row.session_id,
      harness: row.harness,
      occurredAt: row.occurred_at,
      ...(row.sequence !== null ? { sequence: row.sequence } : {}),
      ...(row.model !== null ? { model: row.model } : {}),
      inputTokens: row.input_tokens,
      outputTokens: row.output_tokens,
      cacheReadTokens: row.cache_read_tokens,
      cacheCreationTokens: row.cache_creation_tokens,
      fidelity: row.fidelity,
    }));
  }

  listBuckets(filter: UsageOverviewFilter): readonly UsageBucket[] {
    const { projectId = null, fromDay = null, toDay = null } = filter;
    return this.#db.connection
      .prepare(
        `SELECT project_id, session_id, harness, model,
                strftime('%Y-%m-%d', occurred_at, 'localtime') AS day,
                COUNT(*) AS response_count,
                SUM(input_tokens) AS input_tokens,
                SUM(output_tokens) AS output_tokens,
                SUM(cache_read_tokens) AS cache_read_tokens,
                SUM(cache_creation_tokens) AS cache_creation_tokens,
                MIN(fidelity = 'native') AS all_native
         FROM usage_records
         WHERE (:projectId IS NULL OR project_id = :projectId)
           AND (:fromDay IS NULL OR strftime('%Y-%m-%d', occurred_at, 'localtime') >= :fromDay)
           AND (:toDay IS NULL OR strftime('%Y-%m-%d', occurred_at, 'localtime') <= :toDay)
         GROUP BY project_id, session_id, harness, model, day;`,
      )
      .all({ projectId, fromDay, toDay })
      .map((row) => ({
        projectId: String(row.project_id),
        sessionId: String(row.session_id),
        harness: row.harness as HarnessSourceId,
        ...(row.model !== null ? { model: String(row.model) } : {}),
        day: String(row.day),
        responseCount: Number(row.response_count),
        inputTokens: Number(row.input_tokens),
        outputTokens: Number(row.output_tokens),
        cacheReadTokens: Number(row.cache_read_tokens),
        cacheCreationTokens: Number(row.cache_creation_tokens),
        fidelity: Number(row.all_native) === 1 ? 'native' : 'derived',
      }));
  }

  listModels(): readonly string[] {
    return this.#db.connection
      .prepare(
        'SELECT DISTINCT model FROM usage_records WHERE model IS NOT NULL ORDER BY model;',
      )
      .all()
      .map((row) => String(row.model));
  }
}
