import type { MigrationDefinition } from '../../../core/ports/persistence-port';

export const migration0004EventQueryIndexes: MigrationDefinition = {
  version: 4,
  name: '0004_event_query_indexes',
  sql: `
    CREATE INDEX IF NOT EXISTS idx_events_project_rowseq
      ON events (project_id, rowid_seq ASC);

    CREATE INDEX IF NOT EXISTS idx_events_project_type_occ
      ON events (project_id, type, occurred_at ASC, rowid_seq ASC);

    CREATE INDEX IF NOT EXISTS idx_events_project_session_occ
      ON events (project_id, session_id, occurred_at ASC, rowid_seq ASC);
  `,
};
