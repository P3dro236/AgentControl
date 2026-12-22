import type { MigrationDefinition } from '../../../core/ports/persistence-port';

export const migration0005ProjectPreviousRoots: MigrationDefinition = {
  version: 5,
  name: '0005_project_previous_roots',
  sql: `
    ALTER TABLE projects
      ADD COLUMN previous_root_paths_json TEXT NOT NULL DEFAULT '[]';
  `,
};
