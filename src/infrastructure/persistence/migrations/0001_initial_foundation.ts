import type { MigrationDefinition } from '../../../core/ports/persistence-port';

export const migration0001InitialFoundation: MigrationDefinition = {
  version: 1,
  name: '0001_initial_foundation',
  sql: `
    CREATE TABLE projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      root_path TEXT NOT NULL UNIQUE,
      memory_location TEXT NOT NULL CHECK (memory_location IN ('project', 'central')) DEFAULT 'project',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX idx_projects_name ON projects (name);

    CREATE TABLE app_preferences (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `,
};
