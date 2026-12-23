import type { MigrationDefinition } from '../../../core/ports/persistence-port';

/** Um registro por resposta do modelo. Excluir a sessão ou o projeto remove o consumo dela. */
export const migration0006UsageRecords: MigrationDefinition = {
  version: 6,
  name: '0006_usage_records',
  sql: `
    CREATE TABLE usage_records (
      rowid_seq INTEGER PRIMARY KEY AUTOINCREMENT,
      dedup_key TEXT NOT NULL UNIQUE,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      harness TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      sequence INTEGER,
      model TEXT,
      input_tokens INTEGER NOT NULL CHECK (input_tokens >= 0),
      output_tokens INTEGER NOT NULL CHECK (output_tokens >= 0),
      cache_read_tokens INTEGER NOT NULL CHECK (cache_read_tokens >= 0),
      cache_creation_tokens INTEGER NOT NULL CHECK (cache_creation_tokens >= 0),
      fidelity TEXT NOT NULL CHECK (fidelity IN ('native', 'derived', 'inferred'))
    );

    CREATE INDEX idx_usage_session_occurred
      ON usage_records (session_id, occurred_at ASC, rowid_seq ASC);

    CREATE INDEX idx_usage_project
      ON usage_records (project_id);
  `,
};
