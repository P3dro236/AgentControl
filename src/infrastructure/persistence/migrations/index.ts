import type { MigrationDefinition } from '../../../core/ports/persistence-port';
import { migration0001InitialFoundation } from './0001_initial_foundation';
import { migration0002EventCore } from './0002_event_core';
import { migration0003ProjectIntegrations } from './0003_project_integrations';
import { migration0004EventQueryIndexes } from './0004_event_query_indexes';
import { migration0005ProjectPreviousRoots } from './0005_project_previous_roots';
import { migration0006UsageRecords } from './0006_usage_records';

export const ALL_MIGRATIONS: readonly MigrationDefinition[] = [
  migration0001InitialFoundation,
  migration0002EventCore,
  migration0003ProjectIntegrations,
  migration0004EventQueryIndexes,
  migration0005ProjectPreviousRoots,
  migration0006UsageRecords,
] as const;
