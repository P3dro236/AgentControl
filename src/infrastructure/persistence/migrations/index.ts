import type { MigrationDefinition } from '../../../core/ports/persistence-port';
import { migration0001InitialFoundation } from './0001_initial_foundation';
import { migration0002EventCore } from './0002_event_core';

export const ALL_MIGRATIONS: readonly MigrationDefinition[] = [
  migration0001InitialFoundation,
  migration0002EventCore,
] as const;
