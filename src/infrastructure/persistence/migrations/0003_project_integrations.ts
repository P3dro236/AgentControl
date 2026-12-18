import type { MigrationDefinition } from '../../../core/ports/persistence-port';

export const migration0003ProjectIntegrations: MigrationDefinition = {
  version: 3,
  name: '0003_project_integrations',
  sql: `
    CREATE TABLE project_integrations (
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      harness TEXT NOT NULL CHECK (harness IN ('antigravity', 'claude-code', 'codex')),
      enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
      detail_profile TEXT NOT NULL CHECK (detail_profile IN ('essential', 'detailed', 'diagnostic')),
      enable_diagnostic_rule INTEGER NOT NULL CHECK (enable_diagnostic_rule IN (0, 1)) DEFAULT 0,
      authorized_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (project_id, harness)
    );
  `,
};
