import {
  DETAIL_PROFILES,
  type DetailProfile,
  INTEGRATION_HARNESS_IDS,
  type IntegrationHarnessId,
  type ProjectIntegrationRecord,
} from '../../core/domain/integration';
import type { IntegrationRepositoryPort } from '../../core/ports/persistence-port';
import type { SqliteDatabase } from './sqlite-database';

const HARNESS_SET = new Set<string>(INTEGRATION_HARNESS_IDS);
const PROFILE_SET = new Set<string>(DETAIL_PROFILES);

interface RawIntegrationRow {
  readonly project_id?: unknown;
  readonly harness?: unknown;
  readonly enabled?: unknown;
  readonly detail_profile?: unknown;
  readonly enable_diagnostic_rule?: unknown;
  readonly authorized_at?: unknown;
  readonly updated_at?: unknown;
}

function mapRow(row: RawIntegrationRow): ProjectIntegrationRecord {
  if (
    typeof row.project_id !== 'string' ||
    typeof row.harness !== 'string' ||
    !HARNESS_SET.has(row.harness) ||
    typeof row.enabled !== 'number' ||
    typeof row.detail_profile !== 'string' ||
    !PROFILE_SET.has(row.detail_profile) ||
    typeof row.enable_diagnostic_rule !== 'number' ||
    typeof row.authorized_at !== 'string' ||
    typeof row.updated_at !== 'string'
  ) {
    throw new Error(
      'Registro invalido encontrado na tabela project_integrations.',
    );
  }

  return {
    projectId: row.project_id,
    harness: row.harness as IntegrationHarnessId,
    enabled: row.enabled === 1,
    detailProfile: row.detail_profile as DetailProfile,
    enableDiagnosticRule: row.enable_diagnostic_rule === 1,
    authorizedAt: row.authorized_at,
    updatedAt: row.updated_at,
  };
}

export class SqliteIntegrationRepository implements IntegrationRepositoryPort {
  readonly #db: SqliteDatabase;

  constructor(db: SqliteDatabase) {
    this.#db = db;
  }

  findByProjectAndHarness(
    projectId: string,
    harness: IntegrationHarnessId,
  ): ProjectIntegrationRecord | null {
    const row = this.#db.connection
      .prepare(
        `SELECT project_id, harness, enabled, detail_profile, enable_diagnostic_rule,
                authorized_at, updated_at
         FROM project_integrations
         WHERE project_id = ? AND harness = ?;`,
      )
      .get(projectId, harness) as RawIntegrationRow | undefined;

    return row ? mapRow(row) : null;
  }

  listByProject(projectId: string): readonly ProjectIntegrationRecord[] {
    const rows = this.#db.connection
      .prepare(
        `SELECT project_id, harness, enabled, detail_profile, enable_diagnostic_rule,
                authorized_at, updated_at
         FROM project_integrations
         WHERE project_id = ?
         ORDER BY harness ASC;`,
      )
      .all(projectId) as RawIntegrationRow[];

    return rows.map(mapRow);
  }

  save(record: ProjectIntegrationRecord): void {
    this.#db.connection
      .prepare(
        `INSERT INTO project_integrations (
           project_id, harness, enabled, detail_profile, enable_diagnostic_rule,
           authorized_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id, harness) DO UPDATE SET
           enabled = excluded.enabled,
           detail_profile = excluded.detail_profile,
           enable_diagnostic_rule = excluded.enable_diagnostic_rule,
           authorized_at = excluded.authorized_at,
           updated_at = excluded.updated_at;`,
      )
      .run(
        record.projectId,
        record.harness,
        record.enabled ? 1 : 0,
        record.detailProfile,
        record.enableDiagnosticRule ? 1 : 0,
        record.authorizedAt,
        record.updatedAt,
      );
  }

  deleteByProjectAndHarness(
    projectId: string,
    harness: IntegrationHarnessId,
  ): void {
    this.#db.connection
      .prepare(
        'DELETE FROM project_integrations WHERE project_id = ? AND harness = ?;',
      )
      .run(projectId, harness);
  }
}
