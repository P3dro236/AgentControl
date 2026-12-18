import type { MigrationDefinition } from '../../../core/ports/persistence-port';

export const migration0002EventCore: MigrationDefinition = {
  version: 2,
  name: '0002_event_core',
  sql: `
    CREATE TABLE sessions (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      harness TEXT NOT NULL,
      title TEXT,
      status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed', 'unknown')),
      started_at TEXT,
      ended_at TEXT,
      observed_late INTEGER NOT NULL CHECK (observed_late IN (0, 1)) DEFAULT 0,
      first_event_at TEXT NOT NULL,
      last_event_at TEXT NOT NULL,
      event_count INTEGER NOT NULL CHECK (event_count >= 0) DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX idx_sessions_project_last_event
      ON sessions (project_id, last_event_at DESC);

    CREATE TABLE events (
      rowid_seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      dedup_key TEXT NOT NULL UNIQUE,
      schema_version INTEGER NOT NULL CHECK (schema_version = 1),
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
      harness TEXT NOT NULL,
      adapter_version TEXT NOT NULL,
      original_event_type TEXT,
      source_path TEXT,
      occurred_at TEXT NOT NULL,
      received_at TEXT NOT NULL,
      sequence INTEGER,
      correlation_id TEXT,
      causation_id TEXT,
      actor_id TEXT,
      actor_label TEXT,
      actor_kind TEXT CHECK (actor_kind IS NULL OR actor_kind IN ('agent', 'subagent', 'tool', 'user', 'system', 'unknown')),
      type TEXT NOT NULL,
      data_json TEXT NOT NULL,
      fidelity TEXT NOT NULL CHECK (fidelity IN ('native', 'derived', 'inferred'))
    );

    CREATE INDEX idx_events_project_occurred
      ON events (project_id, occurred_at ASC, rowid_seq ASC);

    CREATE INDEX idx_events_session_occurred
      ON events (session_id, occurred_at ASC, rowid_seq ASC);

    CREATE INDEX idx_events_project_type
      ON events (project_id, type);

    CREATE TABLE ingestion_cursors (
      source_key TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      source_path TEXT NOT NULL,
      byte_offset INTEGER NOT NULL CHECK (byte_offset >= 0),
      line_number INTEGER NOT NULL CHECK (line_number >= 0),
      file_size INTEGER NOT NULL CHECK (file_size >= 0),
      header_fingerprint TEXT,
      updated_at TEXT NOT NULL
    );
  `,
};
